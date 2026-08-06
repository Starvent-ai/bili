// @vitest-environment node
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { runCheckout } from './checkout';

function freshDb() {
  const db = new Database(':memory:');
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  const schema = fs.readFileSync(path.join(import.meta.dirname, '../db/schema.sql'), 'utf-8');
  db.exec(schema);
  return db;
}

const nowIso = () => new Date().toISOString();

describe('runCheckout', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = freshDb();
    db.prepare('INSERT INTO unit_types (id, name, hourly_rate, round_minutes) VALUES (1, ?, 180000, 15)').run('بیلیارد');
    db.prepare("INSERT INTO units (id, name, unit_type_id, status, start_time) VALUES (1, ?, 1, 'playing', ?)").run(
      'میز ۱',
      new Date(Date.now() - 20 * 60_000).toISOString() // started 20 minutes ago
    );
    db.prepare('INSERT INTO cafe_items (id, name, category, price, stock) VALUES (1, ?, ?, 50000, 10)').run('اسپرسو', 'قهوه');
    db.prepare('INSERT INTO customers (id, name, balance) VALUES (1, ?, 0)').run('مشتری تست');
  });

  it('bills a playing unit the exact proportional cost, rounded to the nearest 5,000 تومان, and frees it', () => {
    // started 9 minutes ago → exact cost = 180,000 * 9/60 = 27,000 → rounds to 25,000 (per spec example)
    db.prepare('UPDATE units SET start_time = ? WHERE id = 1').run(new Date(Date.now() - 9 * 60_000).toISOString());

    const result = runCheckout(db, { unitId: 1, paymentMethod: 'cash' }, nowIso);

    expect(result.exactUnitAmount).toBeCloseTo(27_000, -1);
    expect(result.unitAmount).toBe(25_000);
    expect(result.totalAmount).toBe(25_000);

    const unit = db.prepare('SELECT * FROM units WHERE id = 1').get() as any;
    expect(unit.status).toBe('free');
    expect(unit.start_time).toBeNull();
  });

  it('folds an open cafe tab into the same checkout total', () => {
    db.prepare('INSERT INTO cafe_order_items (unit_id, cafe_item_id, qty, unit_price, created_at) VALUES (1, 1, 2, 50000, ?)').run(
      nowIso()
    );

    const result = runCheckout(db, { unitId: 1, paymentMethod: 'cash' }, nowIso);

    expect(result.cafeAmount).toBe(100_000);
    expect(result.totalAmount).toBe(result.unitAmount + 100_000);

    const linked = db.prepare('SELECT * FROM cafe_order_items WHERE transaction_id = ?').all(result.transactionId);
    expect(linked).toHaveLength(1);
  });

  it('respects a manual override amount during a power outage (§11)', () => {
    const result = runCheckout(db, { unitId: 1, paymentMethod: 'cash', manualAmount: 50_000 }, nowIso);
    expect(result.unitAmount).toBe(50_000);
    expect(result.totalAmount).toBe(50_000);
  });

  it('adds a credit-method sale to the customer ledger balance', () => {
    const result = runCheckout(db, { unitId: 1, paymentMethod: 'credit', customerId: 1 }, nowIso);
    const customer = db.prepare('SELECT * FROM customers WHERE id = 1').get() as any;
    expect(customer.balance).toBe(result.totalAmount);
  });

  it('supports a standalone cafe-only sale with no unit', () => {
    const result = runCheckout(db, { standaloneCafe: [{ cafeItemId: 1, qty: 3 }], paymentMethod: 'cash' }, nowIso);
    expect(result.unitAmount).toBe(0);
    expect(result.cafeAmount).toBe(150_000);

    const item = db.prepare('SELECT * FROM cafe_items WHERE id = 1').get() as any;
    expect(item.stock).toBe(7); // 10 - 3
  });

  it('bills a PS unit by summing the selected number of cumulative tiers (§ very important)', () => {
    db.prepare(
      `INSERT INTO unit_types (id, name, kind, hourly_rate, ps_tier1_price, ps_tier2_price, ps_tier3_price, ps_tier4_price, round_minutes)
       VALUES (2, 'PS', 'ps', 0, 30000, 25000, 20000, 15000, 15)`
    ).run();
    db.prepare(
      "INSERT INTO units (id, name, unit_type_id, status, start_time, active_tiers) VALUES (2, 'PS1', 2, 'playing', ?, 2)"
    ).run(new Date(Date.now() - 58 * 60_000).toISOString()); // 58 minutes ago (safely inside the 45-60min block), 2 tiers selected

    const result = runCheckout(db, { unitId: 2, paymentMethod: 'cash' }, nowIso);

    // effective hourly rate = tier1 (30,000) + tier2 (25,000) = 55,000/hour
    // exact cost for 58 minutes = 55,000 * 58/60 ≈ 53,166.7 → rounds to nearest 5,000 → 55,000
    expect(result.unitAmount).toBe(55_000);
  });
});
