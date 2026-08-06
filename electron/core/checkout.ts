import type Database from 'better-sqlite3';
import { calcUnitPrice, EFFECTIVE_HOURLY_RATE_SQL } from './pricing.js';

export interface CheckoutInput {
  unitId?: number;
  standaloneCafe?: { cafeItemId: number; qty: number }[];
  paymentMethod: 'cash' | 'card' | 'credit' | 'cardTransfer';
  customerId?: number;
  employeeId?: number;
  shiftId?: number;
  manualAmount?: number; // §11 manual override during a power outage
  note?: string;
}

export interface CheckoutResult {
  transactionId: number;
  unitAmount: number;
  exactUnitAmount: number | null;
  cafeAmount: number;
  totalAmount: number;
  durationMinutes: number | null;
}

/**
 * Runs a full checkout (unit time + attached cafe tab + optional standalone
 * cafe sale) as a single SQLite transaction. Takes a plain `better-sqlite3`
 * Database and a `nowIso` clock function so it can be exercised in unit
 * tests without booting Electron (see electron/core/checkout.test.ts).
 * The IPC handler in main.ts is a thin wrapper around this function plus
 * the event-bus emit() call.
 */
export function runCheckout(db: Database.Database, input: CheckoutInput, nowIso: () => string): CheckoutResult {
  return db.transaction(() => {
    let unitAmount = 0;
    let exactUnitAmount: number | null = null;
    let durationMinutes: number | null = null;
    let unitTypeId: number | null = null;

    if (input.unitId) {
      const unit = db
        .prepare(
          `SELECT u.*, (${EFFECTIVE_HOURLY_RATE_SQL}) as hourly_rate FROM units u JOIN unit_types ut ON ut.id = u.unit_type_id WHERE u.id = ?`
        )
        .get(input.unitId) as any;
      if (!unit) throw new Error('unit not found');
      unitTypeId = unit.unit_type_id;

      if (input.manualAmount != null) {
        unitAmount = input.manualAmount;
        if (unit.start_time) {
          durationMinutes = Math.round((Date.now() - new Date(unit.start_time).getTime()) / 60000);
        }
      } else if (unit.start_time) {
        const elapsedMs = Date.now() - new Date(unit.start_time).getTime();
        const priced = calcUnitPrice(elapsedMs, unit.hourly_rate);
        durationMinutes = Math.round(priced.exactMinutes);
        exactUnitAmount = priced.exactAmount;
        unitAmount = priced.roundedAmount;
      }

      db.prepare("UPDATE units SET status = 'free', start_time = NULL, current_customer_id = NULL WHERE id = ?").run(
        input.unitId
      );
    }

    const tabItems = input.unitId
      ? (db.prepare('SELECT * FROM cafe_order_items WHERE unit_id = ? AND transaction_id IS NULL').all(input.unitId) as any[])
      : [];
    let cafeAmount = tabItems.reduce((s, i) => s + i.qty * i.unit_price, 0);

    const standaloneRows: { cafeItemId: number; qty: number; price: number }[] = [];
    for (const line of input.standaloneCafe ?? []) {
      const item = db.prepare('SELECT * FROM cafe_items WHERE id = ?').get(line.cafeItemId) as any;
      if (!item) continue;
      standaloneRows.push({ cafeItemId: line.cafeItemId, qty: line.qty, price: item.price });
      cafeAmount += line.qty * item.price;
      db.prepare('UPDATE cafe_items SET stock = stock - ? WHERE id = ?').run(line.qty, line.cafeItemId);
      db.prepare("INSERT INTO inventory_log (cafe_item_id, change, reason, created_at) VALUES (?, -?, 'sale', ?)").run(
        line.cafeItemId,
        line.qty,
        nowIso()
      );
    }

    const totalAmount = unitAmount + cafeAmount;

    const txRow = db
      .prepare(
        `INSERT INTO transactions
         (kind, unit_id, unit_type_id, duration_minutes, unit_amount, cafe_amount, total_amount, payment_method, customer_id, employee_id, shift_id, manual_override, note, created_at)
         VALUES (@kind, @unit_id, @unit_type_id, @duration_minutes, @unit_amount, @cafe_amount, @total_amount, @payment_method, @customer_id, @employee_id, @shift_id, @manual_override, @note, @created_at)`
      )
      .run({
        kind: input.unitId ? 'unit' : 'cafe',
        unit_id: input.unitId ?? null,
        unit_type_id: unitTypeId,
        duration_minutes: durationMinutes,
        unit_amount: unitAmount,
        cafe_amount: cafeAmount,
        total_amount: totalAmount,
        payment_method: input.paymentMethod,
        customer_id: input.customerId ?? null,
        employee_id: input.employeeId ?? null,
        shift_id: input.shiftId ?? null,
        manual_override: input.manualAmount != null ? 1 : 0,
        note: input.note ?? (input.manualAmount != null ? 'تسویه دستی به‌دلیل قطعی برق' : ''),
        created_at: nowIso(),
      });

    const transactionId = txRow.lastInsertRowid as number;

    if (tabItems.length) {
      const link = db.prepare('UPDATE cafe_order_items SET transaction_id = ? WHERE id = ?');
      for (const it of tabItems) link.run(transactionId, it.id);
    }
    for (const row of standaloneRows) {
      db.prepare(
        'INSERT INTO cafe_order_items (transaction_id, cafe_item_id, qty, unit_price, created_at) VALUES (?, ?, ?, ?, ?)'
      ).run(transactionId, row.cafeItemId, row.qty, row.price, nowIso());
    }

    if (input.paymentMethod === 'credit' && input.customerId) {
      db.prepare('UPDATE customers SET balance = balance + ? WHERE id = ?').run(totalAmount, input.customerId);
      db.prepare("INSERT INTO ledger_entries (customer_id, kind, amount, note, created_at) VALUES (?, 'charge', ?, ?, ?)").run(
        input.customerId,
        totalAmount,
        input.note ?? 'خرید نسیه',
        nowIso()
      );
    }

    return { transactionId, unitAmount, exactUnitAmount, cafeAmount, totalAmount, durationMinutes };
  })();
}
