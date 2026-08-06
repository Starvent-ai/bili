// @vitest-environment node
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createOpenTab, endUnitSessionToTab, runTabCheckout } from './openTabs';

function freshDb() {
  const db = new Database(':memory:');
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  const schema = fs.readFileSync(path.join(import.meta.dirname, '../db/schema.sql'), 'utf-8');
  db.exec(schema);
  return db;
}

const nowIso = () => new Date().toISOString();

describe('open tabs (حساب باز مشتری)', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = freshDb();
    db.prepare('INSERT INTO unit_types (id, name, kind, hourly_rate, round_minutes) VALUES (1, ?, \'billiard\', 180000, 15)').run('بیلیارد');
    db.prepare("INSERT INTO units (id, name, unit_type_id, status, start_time) VALUES (1, ?, 1, 'playing', ?)").run(
      'میز ۱',
      new Date(Date.now() - 9 * 60_000).toISOString() // started 9 minutes ago → exact 27,000 → rounds to 25,000
    );
    db.prepare('INSERT INTO cafe_items (id, name, category, price, stock) VALUES (1, ?, ?, 50000, 10)').run('اسپرسو', 'قهوه');
    db.prepare('INSERT INTO customers (id, name, balance) VALUES (1, ?, 0)').run('مشتری تست');
  });

  it('auto-generates "مهمان N" when no title or customer name is given', () => {
    const id1 = createOpenTab(db, {}, nowIso);
    const id2 = createOpenTab(db, {}, nowIso);
    const t1 = db.prepare('SELECT * FROM open_tabs WHERE id = ?').get(id1) as any;
    const t2 = db.prepare('SELECT * FROM open_tabs WHERE id = ?').get(id2) as any;
    expect(t1.title).toBe('مهمان ۱');
    expect(t2.title).toBe('مهمان ۲');
  });

  it('uses the given title or customer name instead of auto-generating one', () => {
    const id = createOpenTab(db, { customerName: 'علی رضایی' }, nowIso);
    const t = db.prepare('SELECT * FROM open_tabs WHERE id = ?').get(id) as any;
    expect(t.title).toBe('علی رضایی');
  });

  it('ends a linked unit session onto the tab (rounded, per the same pricing rules) and frees the unit', () => {
    const tabId = createOpenTab(db, { title: 'میز پنجره' }, nowIso);
    db.prepare('UPDATE units SET linked_tab_id = ? WHERE id = 1').run(tabId);

    const result = endUnitSessionToTab(db, 1, nowIso);
    expect(result.tabId).toBe(tabId);
    expect(result.amount).toBe(25_000); // 27,000 exact → nearest 5,000

    const unit = db.prepare('SELECT * FROM units WHERE id = 1').get() as any;
    expect(unit.status).toBe('free');
    expect(unit.start_time).toBeNull();
    expect(unit.linked_tab_id).toBeNull();

    const sessions = db.prepare('SELECT * FROM open_tab_unit_sessions WHERE tab_id = ?').all(tabId) as any[];
    expect(sessions).toHaveLength(1);
    expect(sessions[0].amount).toBe(25_000);
  });

  it('throws when ending a session for a unit that is not linked to a tab', () => {
    expect(() => endUnitSessionToTab(db, 1, nowIso)).toThrow();
  });

  it('combines cafe orders and unit sessions into one checkout, tagging every transaction with the tab id', () => {
    const tabId = createOpenTab(db, { title: 'گروه علی' }, nowIso);
    db.prepare('UPDATE units SET linked_tab_id = ? WHERE id = 1').run(tabId);
    endUnitSessionToTab(db, 1, nowIso); // adds a 25,000 unit session

    db.prepare('INSERT INTO cafe_order_items (tab_id, cafe_item_id, qty, unit_price, created_at) VALUES (?, 1, 2, 50000, ?)').run(
      tabId,
      nowIso()
    );

    const result = runTabCheckout(db, { tabId, paymentMethod: 'cash' }, nowIso);

    expect(result.unitAmount).toBe(25_000);
    expect(result.cafeAmount).toBe(100_000);
    expect(result.totalAmount).toBe(125_000);
    expect(result.transactionIds).toHaveLength(2); // one per unit session + one combined cafe row

    for (const txId of result.transactionIds) {
      const tx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(txId) as any;
      expect(tx.tab_id).toBe(tabId);
    }

    const tab = db.prepare('SELECT * FROM open_tabs WHERE id = ?').get(tabId) as any;
    expect(tab.status).toBe('closed');
    expect(tab.closed_at).not.toBeNull();
  });

  it('charges a credit (حساب دفتری) tab checkout to the customer ledger balance', () => {
    const tabId = createOpenTab(db, { title: 'مشتری نسیه' }, nowIso);
    db.prepare('UPDATE units SET linked_tab_id = ? WHERE id = 1').run(tabId);
    endUnitSessionToTab(db, 1, nowIso);

    const result = runTabCheckout(db, { tabId, paymentMethod: 'credit', customerId: 1 }, nowIso);
    const customer = db.prepare('SELECT * FROM customers WHERE id = 1').get() as any;
    expect(customer.balance).toBe(result.totalAmount);
  });

  it('refuses to check out a tab that is already closed', () => {
    const tabId = createOpenTab(db, {}, nowIso);
    db.prepare('UPDATE units SET linked_tab_id = ? WHERE id = 1').run(tabId);
    endUnitSessionToTab(db, 1, nowIso);
    runTabCheckout(db, { tabId, paymentMethod: 'cash' }, nowIso);

    expect(() => runTabCheckout(db, { tabId, paymentMethod: 'cash' }, nowIso)).toThrow();
  });
});
