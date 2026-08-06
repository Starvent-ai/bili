import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';

const userDataDir = app.getPath('userData');
if (!fs.existsSync(userDataDir)) fs.mkdirSync(userDataDir, { recursive: true });

export const DB_PATH = path.join(userDataDir, 'club.db');
export const BACKUP_DIR = path.join(userDataDir, 'backups');

export const db = new Database(DB_PATH);
// §11 — power outage resilience: WAL mode survives sudden power loss without corruption
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');
db.pragma('foreign_keys = ON');

const schemaPath = path.join(app.isPackaged ? process.resourcesPath : path.join(import.meta.dirname), 'schema.sql');
const schemaSql = fs.readFileSync(
  fs.existsSync(schemaPath) ? schemaPath : path.join(import.meta.dirname, 'schema.sql'),
  'utf-8'
);
db.exec(schemaSql);

// ===== Defensive migration: add any new columns to a DB created by an
// earlier version of the app (CREATE TABLE IF NOT EXISTS above does not
// retroactively add columns to an already-existing table). =====
function ensureColumn(table: string, column: string, ddl: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  }
}
ensureColumn('unit_types', 'kind', "kind TEXT NOT NULL DEFAULT 'billiard'");
ensureColumn('unit_types', 'is_pro', 'is_pro INTEGER NOT NULL DEFAULT 0');
ensureColumn('unit_types', 'ps_tier1_price', 'ps_tier1_price INTEGER NOT NULL DEFAULT 0');
ensureColumn('unit_types', 'ps_tier2_price', 'ps_tier2_price INTEGER NOT NULL DEFAULT 0');
ensureColumn('unit_types', 'ps_tier3_price', 'ps_tier3_price INTEGER NOT NULL DEFAULT 0');
ensureColumn('unit_types', 'ps_tier4_price', 'ps_tier4_price INTEGER NOT NULL DEFAULT 0');
ensureColumn('units', 'active_tiers', 'active_tiers INTEGER');
ensureColumn('units', 'linked_tab_id', 'linked_tab_id INTEGER');
ensureColumn('transactions', 'tab_id', 'tab_id INTEGER');
ensureColumn('cafe_order_items', 'tab_id', 'tab_id INTEGER');

// These two indexes reference tab_id, which the migration above may have
// just added to a pre-existing table — must run after ensureColumn, never
// inside schema.sql's unconditional exec (see note in schema.sql).
db.exec('CREATE INDEX IF NOT EXISTS idx_tx_tab ON transactions(tab_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_cafe_order_tab ON cafe_order_items(tab_id)');

function nowIso() {
  return new Date().toISOString();
}

/** Inserts a settings default only if the key is missing — used to add new settings to DBs created by an earlier app version. */
function ensureSetting(key: string, value: string) {
  const exists = db.prepare('SELECT 1 FROM settings WHERE key = ?').get(key);
  if (!exists) db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(key, value);
}

// ===== First-run seed: default branding + Artuor's unit types (fully editable later) =====
function seedIfEmpty() {
  const settingsCount = (db.prepare('SELECT COUNT(*) c FROM settings').get() as { c: number }).c;
  if (settingsCount === 0) {
    const defaults: Record<string, string> = {
      club_name: 'آرتور',
      club_logo: '',
      overdue_days_warning: '15',
      overdue_days_critical: '30',
      open_tab_warning_hours: '3',
      receipt_printing_enabled: '0',
      pro_billiard_visible: '0',
      settings_pin_hash: '',
      backup_path: '',
    };
    const insert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
    const tx = db.transaction(() => {
      for (const [k, v] of Object.entries(defaults)) insert.run(k, v);
    });
    tx();
  }

  const typeCount = (db.prepare('SELECT COUNT(*) c FROM unit_types').get() as { c: number }).c;
  if (typeCount === 0) {
    const insertType = db.prepare(
      `INSERT INTO unit_types (name, kind, is_pro, hourly_rate, ps_tier1_price, ps_tier2_price, ps_tier3_price, ps_tier4_price, round_minutes, sort_order)
       VALUES (@name, @kind, @is_pro, @hourly_rate, @t1, @t2, @t3, @t4, @round_minutes, @sort_order)`
    );
    const insertUnit = db.prepare(
      'INSERT INTO units (name, unit_type_id, status, sort_order) VALUES (?, ?, ?, ?)'
    );
    const tx = db.transaction(() => {
      const billiard = insertType.run({
        name: 'میز بیلیارد',
        kind: 'billiard',
        is_pro: 0,
        hourly_rate: 180000,
        t1: 0,
        t2: 0,
        t3: 0,
        t4: 0,
        round_minutes: 15,
        sort_order: 0,
      }).lastInsertRowid as number;
      const ps = insertType.run({
        name: 'PS',
        kind: 'ps',
        is_pro: 0,
        hourly_rate: 0,
        t1: 30000,
        t2: 25000,
        t3: 20000,
        t4: 15000,
        round_minutes: 15,
        sort_order: 1,
      }).lastInsertRowid as number;
      insertUnit.run('میز بیلیارد ۱', billiard, 'free', 0);
      insertUnit.run('میز بیلیارد ۲', billiard, 'free', 1);
      insertUnit.run('PS۱', ps, 'free', 2);
      insertUnit.run('PS۲', ps, 'free', 3);
    });
    tx();
  }

  const catCount = (db.prepare('SELECT COUNT(*) c FROM cafe_categories').get() as { c: number }).c;
  if (catCount === 0) {
    const insertCat = db.prepare('INSERT INTO cafe_categories (name, emoji, sort_order) VALUES (?, ?, ?)');
    const tx = db.transaction(() => {
      insertCat.run('نوشیدنی گرم', '☕', 0);
      insertCat.run('نوشیدنی سرد', '🥤', 1);
      insertCat.run('نوشیدنی یخچال', '🧊', 2);
      insertCat.run('ساندویچ', '🥪', 3);
      insertCat.run('کیک', '🍰', 4);
    });
    tx();
  }

  const cafeCount = (db.prepare('SELECT COUNT(*) c FROM cafe_items').get() as { c: number }).c;
  if (cafeCount === 0) {
    const insertItem = db.prepare(
      'INSERT INTO cafe_items (name, category, price, stock, low_stock_threshold) VALUES (?, ?, ?, ?, ?)'
    );
    const tx = db.transaction(() => {
      insertItem.run('اسپرسو', 'نوشیدنی گرم', 45000, 50, 10);
      insertItem.run('کاپوچینو', 'نوشیدنی گرم', 55000, 50, 10);
      insertItem.run('کیک شکلاتی', 'کیک', 65000, 20, 5);
      insertItem.run('نوشابه', 'نوشیدنی سرد', 30000, 60, 12);
      insertItem.run('ساندویچ مرغ', 'ساندویچ', 120000, 15, 4);
      insertItem.run('آب معدنی یخچال', 'نوشیدنی یخچال', 20000, 40, 10);
      insertItem.run('ماءالشعیر یخچال', 'نوشیدنی یخچال', 35000, 30, 8);
    });
    tx();
  }

  const stockCount = (db.prepare('SELECT COUNT(*) c FROM stock_items').get() as { c: number }).c;
  if (stockCount === 0) {
    const insertStock = db.prepare(
      'INSERT INTO stock_items (name, unit_label, quantity, low_stock_threshold) VALUES (?, ?, ?, ?)'
    );
    const tx = db.transaction(() => {
      insertStock.run('نوشابه', 'عدد', 32, 10);
      insertStock.run('قهوه', 'گرم', 580, 100);
      insertStock.run('آب معدنی', 'عدد', 40, 10);
    });
    tx();
  }

  // Deliberately NOT seeding a sample employee: the personnel gate must stay
  // hidden until the club actually defines staff in Settings.
}
seedIfEmpty();
ensureSetting('open_tab_warning_hours', '3');

// ===== §11 recovery: on boot, surface any unit left "playing" through a power outage =====
export function getOrphanedPlayingUnits() {
  return db
    .prepare(
      `SELECT u.*, ut.name as unit_type_name, ut.hourly_rate
       FROM units u JOIN unit_types ut ON ut.id = u.unit_type_id
       WHERE u.status = 'playing' AND u.start_time IS NOT NULL`
    )
    .all();
}

export { nowIso };
