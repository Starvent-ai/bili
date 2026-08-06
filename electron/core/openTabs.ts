import type Database from 'better-sqlite3';
import { calcUnitPrice, EFFECTIVE_HOURLY_RATE_SQL } from './pricing.js';

/**
 * حساب باز مشتری (Open Tab) — lets a customer's cafe orders and unit (billiard/PS)
 * game sessions accumulate across a visit and be checked out together at the end,
 * instead of being paid one at a time. Kept in its own module (rather than
 * checkout.ts) since it is a distinct feature with its own tables, even though
 * the final checkout reuses the exact same rounding/payment-method rules.
 */

export interface NewTabInput {
  title?: string;
  customerName?: string;
  phone?: string;
  guestCount?: number;
  note?: string;
}

/** Creates a new open tab. Auto-generates "مهمان N" when no title/customer name was given. */
export function createOpenTab(db: Database.Database, input: NewTabInput, nowIso: () => string): number {
  const typedTitle = input.title?.trim() || input.customerName?.trim();
  const title = typedTitle || nextGuestTitle(db);
  const r = db
    .prepare(
      `INSERT INTO open_tabs (title, customer_name, phone, guest_count, note, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'open', ?)`
    )
    .run(title, input.customerName?.trim() || null, input.phone?.trim() || null, input.guestCount ?? null, input.note?.trim() || null, nowIso());
  return r.lastInsertRowid as number;
}

function nextGuestTitle(db: Database.Database): string {
  const count = (db.prepare('SELECT COUNT(*) c FROM open_tabs').get() as { c: number }).c;
  return `مهمان ${(count + 1).toLocaleString('fa-IR')}`;
}

export interface EndUnitSessionResult {
  sessionId: number;
  tabId: number;
  durationMinutes: number;
  exactAmount: number;
  amount: number;
}

/**
 * Ends a game currently linked to an open tab: computes the exact/rounded
 * price with the same pricing.ts rules as a normal checkout, records it as a
 * pending line item on the tab (open_tab_unit_sessions), and frees the unit —
 * WITHOUT taking payment, since that happens later when the whole tab is
 * checked out.
 */
export function endUnitSessionToTab(db: Database.Database, unitId: number, nowIso: () => string): EndUnitSessionResult {
  return db.transaction(() => {
    const unit = db
      .prepare(
        `SELECT u.*, ut.kind as unit_kind, (${EFFECTIVE_HOURLY_RATE_SQL}) as hourly_rate
         FROM units u JOIN unit_types ut ON ut.id = u.unit_type_id WHERE u.id = ?`
      )
      .get(unitId) as any;
    if (!unit) throw new Error('unit not found');
    if (!unit.linked_tab_id) throw new Error('این میز/سیستم به حساب بازی متصل نیست');
    if (!unit.start_time) throw new Error('این میز/سیستم در حال بازی نیست');

    const elapsedMs = Date.now() - new Date(unit.start_time).getTime();
    const priced = calcUnitPrice(elapsedMs, unit.hourly_rate);
    const durationMinutes = Math.round(priced.exactMinutes);
    const tabId = unit.linked_tab_id as number;

    const r = db
      .prepare(
        `INSERT INTO open_tab_unit_sessions
         (tab_id, unit_id, unit_type_id, unit_kind, unit_name, duration_minutes, exact_amount, amount, started_at, ended_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        tabId,
        unit.id,
        unit.unit_type_id,
        unit.unit_kind,
        unit.name,
        durationMinutes,
        Math.round(priced.exactAmount),
        priced.roundedAmount,
        unit.start_time,
        nowIso()
      );

    db.prepare(
      "UPDATE units SET status = 'free', start_time = NULL, current_customer_id = NULL, active_tiers = NULL, linked_tab_id = NULL WHERE id = ?"
    ).run(unitId);

    return {
      sessionId: r.lastInsertRowid as number,
      tabId,
      durationMinutes,
      exactAmount: priced.exactAmount,
      amount: priced.roundedAmount,
    };
  })();
}

export interface TabCheckoutInput {
  tabId: number;
  paymentMethod: 'cash' | 'card' | 'credit' | 'cardTransfer';
  customerId?: number;
  employeeId?: number;
  shiftId?: number;
  note?: string;
}

export interface TabCheckoutResult {
  transactionIds: number[];
  unitAmount: number;
  cafeAmount: number;
  totalAmount: number;
}

/**
 * Closes an open tab: turns every pending unit session and cafe line into
 * normal `transactions` rows (one per unit session, so existing per-unit-type
 * accounting/reports breakdowns keep working unchanged; one combined row for
 * all cafe lines), all tagged with tab_id so گزارش‌ها can pull the whole visit
 * back together. Reuses the exact same rounding (already applied when each
 * session was ended onto the tab) and payment-method handling as a normal
 * checkout — nothing new to learn for staff.
 */
export function runTabCheckout(db: Database.Database, input: TabCheckoutInput, nowIso: () => string): TabCheckoutResult {
  return db.transaction(() => {
    const tab = db.prepare('SELECT * FROM open_tabs WHERE id = ?').get(input.tabId) as any;
    if (!tab) throw new Error('حساب یافت نشد');
    if (tab.status !== 'open') throw new Error('این حساب قبلاً بسته شده است');

    const sessions = db
      .prepare('SELECT * FROM open_tab_unit_sessions WHERE tab_id = ? AND transaction_id IS NULL')
      .all(input.tabId) as any[];
    const cafeLines = db
      .prepare('SELECT * FROM cafe_order_items WHERE tab_id = ? AND transaction_id IS NULL')
      .all(input.tabId) as any[];

    const transactionIds: number[] = [];
    let unitAmount = 0;
    let cafeAmount = 0;

    const insertTx = db.prepare(
      `INSERT INTO transactions
       (kind, unit_id, unit_type_id, duration_minutes, unit_amount, cafe_amount, total_amount, payment_method, customer_id, employee_id, shift_id, manual_override, tab_id, note, created_at)
       VALUES (@kind, @unit_id, @unit_type_id, @duration_minutes, @unit_amount, @cafe_amount, @total_amount, @payment_method, @customer_id, @employee_id, @shift_id, 0, @tab_id, @note, @created_at)`
    );

    const chargeCreditIfNeeded = (amount: number, note: string) => {
      if (input.paymentMethod === 'credit' && input.customerId && amount > 0) {
        db.prepare('UPDATE customers SET balance = balance + ? WHERE id = ?').run(amount, input.customerId);
        db.prepare("INSERT INTO ledger_entries (customer_id, kind, amount, note, created_at) VALUES (?, 'charge', ?, ?, ?)").run(
          input.customerId,
          amount,
          note,
          nowIso()
        );
      }
    };

    for (const s of sessions) {
      const txRow = insertTx.run({
        kind: 'unit',
        unit_id: s.unit_id,
        unit_type_id: s.unit_type_id,
        duration_minutes: s.duration_minutes,
        unit_amount: s.amount,
        cafe_amount: 0,
        total_amount: s.amount,
        payment_method: input.paymentMethod,
        customer_id: input.customerId ?? null,
        employee_id: input.employeeId ?? null,
        shift_id: input.shiftId ?? null,
        tab_id: input.tabId,
        note: input.note ?? `حساب باز «${tab.title}» — ${s.unit_name}`,
        created_at: nowIso(),
      });
      const txId = txRow.lastInsertRowid as number;
      transactionIds.push(txId);
      db.prepare('UPDATE open_tab_unit_sessions SET transaction_id = ? WHERE id = ?').run(txId, s.id);
      unitAmount += s.amount;
      chargeCreditIfNeeded(s.amount, `حساب باز «${tab.title}» — ${s.unit_name}`);
    }

    if (cafeLines.length) {
      const lineTotal = cafeLines.reduce((sum, l) => sum + l.qty * l.unit_price, 0);
      const txRow = insertTx.run({
        kind: 'cafe',
        unit_id: null,
        unit_type_id: null,
        duration_minutes: null,
        unit_amount: 0,
        cafe_amount: lineTotal,
        total_amount: lineTotal,
        payment_method: input.paymentMethod,
        customer_id: input.customerId ?? null,
        employee_id: input.employeeId ?? null,
        shift_id: input.shiftId ?? null,
        tab_id: input.tabId,
        note: input.note ?? `حساب باز «${tab.title}» — کافه`,
        created_at: nowIso(),
      });
      const txId = txRow.lastInsertRowid as number;
      transactionIds.push(txId);
      const link = db.prepare('UPDATE cafe_order_items SET transaction_id = ? WHERE id = ?');
      for (const l of cafeLines) link.run(txId, l.id);
      cafeAmount += lineTotal;
      chargeCreditIfNeeded(lineTotal, `حساب باز «${tab.title}» — کافه`);
    }

    db.prepare("UPDATE open_tabs SET status = 'closed', closed_at = ? WHERE id = ?").run(nowIso(), input.tabId);

    return { transactionIds, unitAmount, cafeAmount, totalAmount: unitAmount + cafeAmount };
  })();
}
