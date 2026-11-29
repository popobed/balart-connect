'use strict';

require('dotenv').config();

/**
 * BAL'ART Production V2 — moteur hybride SQLite local / Turso LibSQL.
 */
const path = require('path');
const bcrypt = require('bcryptjs');

const TURSO_DATABASE_URL = String(process.env.TURSO_DATABASE_URL || '').trim();
const TURSO_AUTH_TOKEN = String(process.env.TURSO_AUTH_TOKEN || '').trim();
const useTurso = !!TURSO_DATABASE_URL;
const DB_PATH = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(__dirname, 'balart.db');

let sqliteDb = null;
let libsqlClient = null;

if (useTurso) {
  const { createClient } = require('@libsql/client');
  libsqlClient = createClient({ url: TURSO_DATABASE_URL, authToken: TURSO_AUTH_TOKEN || undefined });
  console.log('[DB] Mode Turso LibSQL activé');
} else {
  const sqlite3 = require('sqlite3').verbose();
  sqliteDb = new sqlite3.Database(DB_PATH, (err) => {
    if (err) {
      console.error('[DB] Échec de connexion SQLite:', err.message);
      process.exit(1);
    }
  });
  sqliteDb.serialize(() => {
    sqliteDb.run('PRAGMA journal_mode = WAL;');
    sqliteDb.run('PRAGMA synchronous = NORMAL;');
    sqliteDb.run('PRAGMA foreign_keys = ON;');
  });
  console.log('[DB] Mode SQLite local activé:', DB_PATH);
}

// Export db-compatible pour les suites historiques (callback get/run/all).
const db = {
  get(sql, params, callback) {
    if (typeof params === 'function') { callback = params; params = []; }
    get(sql, params).then(row => callback(null, row)).catch(callback);
  },
  run(sql, params, callback) {
    if (typeof params === 'function') { callback = params; params = []; }
    run(sql, params).then(result => callback.call({ lastID: result.id, changes: result.changes }, null)).catch(callback);
  },
  all(sql, params, callback) {
    if (typeof params === 'function') { callback = params; params = []; }
    all(sql, params).then(rows => callback(null, rows)).catch(callback);
  },
  exec(sql, callback) {
    initSchema().then(() => callback && callback(null)).catch(err => callback && callback(err));
  }
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  handle TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE,
  password_hash TEXT,
  role TEXT NOT NULL DEFAULT 'user',
  lang TEXT NOT NULL DEFAULT 'fr',
  moncash_balance REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS courses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT,
  tier TEXT NOT NULL DEFAULT 'free',
  instructor_handle TEXT,
  price REAL NOT NULL DEFAULT 0,
  stream_live INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS course_enrollments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id INTEGER NOT NULL,
  user_handle TEXT NOT NULL,
  progress REAL NOT NULL DEFAULT 0,
  enrolled_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (course_id) REFERENCES courses(id)
);
CREATE TABLE IF NOT EXISTS language_calls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_handle TEXT NOT NULL,
  target_language TEXT NOT NULL,
  level TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  agent_handle TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS food_products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_handle TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  price REAL NOT NULL,
  commission_rate REAL NOT NULL DEFAULT 0.20,
  stock INTEGER NOT NULL DEFAULT 0,
  image_emoji TEXT DEFAULT '🍽️',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS delivery_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_handle TEXT NOT NULL,
  origin TEXT NOT NULL,
  destination TEXT NOT NULL,
  package_desc TEXT,
  confidential INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'requested',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS system_sections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  icon TEXT DEFAULT '✨',
  content TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS call_tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_code TEXT UNIQUE NOT NULL,
  client_phone TEXT NOT NULL,
  operator TEXT NOT NULL,
  amount_htg REAL NOT NULL,
  total_seconds INTEGER NOT NULL DEFAULT 0,
  remaining_seconds INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  tranzak_transaction_id TEXT,
  payment_status TEXT NOT NULL DEFAULT 'pending',
  paid_at TEXT
);
CREATE TABLE IF NOT EXISTS processed_payment_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id TEXT NOT NULL,
  event TEXT NOT NULL,
  processed_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(transaction_id, event)
);
CREATE TABLE IF NOT EXISTS audit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

async function initSchema() {
  if (useTurso) {
    for (const statement of SCHEMA.split(';').map(s => s.trim()).filter(Boolean)) {
      await tursoExecute(statement);
    }
  } else {
    await new Promise((resolve, reject) => sqliteDb.exec(SCHEMA, err => err ? reject(err) : resolve()));
  }
  const columns = await all('PRAGMA table_info(call_tickets)');
  const names = new Set(columns.map(column => column.name));
  if (!names.has('tranzak_transaction_id')) await run('ALTER TABLE call_tickets ADD COLUMN tranzak_transaction_id TEXT');
  if (!names.has('payment_status')) await run("ALTER TABLE call_tickets ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'pending'");
  if (!names.has('paid_at')) await run('ALTER TABLE call_tickets ADD COLUMN paid_at TEXT');
}

async function run(sql, params = []) {
  if (useTurso) {
    const result = await tursoExecute({ sql, args: params });
    return { id: Number(result.lastInsertRowid || 0), changes: Number(result.rowsAffected || 0) };
  }
  return new Promise((resolve, reject) => {
    sqliteDb.run(sql, params, function (err) {
      if (err) return reject(err);
      resolve({ id: this.lastID, changes: this.changes });
    });
  });
}

async function get(sql, params = []) {
  if (useTurso) {
    const result = await tursoExecute({ sql, args: params });
    return result.rows[0] ? Object.assign({}, result.rows[0]) : undefined;
  }
  return new Promise((resolve, reject) => sqliteDb.get(sql, params, (err, row) => err ? reject(err) : resolve(row)));
}

async function all(sql, params = []) {
  if (useTurso) {
    const result = await tursoExecute({ sql, args: params });
    return result.rows.map(row => Object.assign({}, row));
  }
  return new Promise((resolve, reject) => {
    sqliteDb.all(sql, params, (err, rows) => err ? reject(err) : resolve(rows));
  });
}

const DEFAULT_ACCOUNTS = [
  { handle: 'superadmin', role: 'superadmin', password: 'EmpireEngine2026!', moncash_balance: 500.00 },
  { handle: 'prof_jean', role: 'teacher', password: 'PassProf2026!', moncash_balance: 0 },
  { handle: 'etudiant_mika', role: 'student', password: 'PassUser2026!', moncash_balance: 0 },
  { handle: 'chef_bonnet', role: 'vendor', password: 'PassFood2026!', moncash_balance: 0 },
];

async function seedDefaultAccounts() {
  for (const account of DEFAULT_ACCOUNTS) {
    const passwordHash = await bcrypt.hash(account.password, 10);
    await run(`INSERT INTO users (handle, email, password_hash, role, lang, moncash_balance)
       VALUES (?, ?, ?, ?, 'fr', ?)
       ON CONFLICT(handle) DO UPDATE SET password_hash=excluded.password_hash, role=excluded.role`,
      [account.handle, `${account.handle}@balart.local`, passwordHash, account.role, account.moncash_balance]);
  }
}

async function createCallTicket({ ticketCode, clientPhone, operator, amountHtg, totalSeconds = 0 }) {
  const result = await run(`INSERT INTO call_tickets (ticket_code, client_phone, operator, amount_htg, total_seconds, remaining_seconds, status)
    VALUES (?, ?, ?, ?, ?, 0, 'pending')`, [ticketCode, clientPhone, operator, amountHtg, totalSeconds]);
  return get('SELECT * FROM call_tickets WHERE ticket_code = ?', [ticketCode]);
}
async function getPhoneBalance(clientPhone) {
  return get(`SELECT * FROM call_tickets WHERE client_phone = ? AND remaining_seconds > 0
    ORDER BY updated_at DESC, id DESC LIMIT 1`, [clientPhone]);
}
async function decrementCallSeconds(ticketCode, secondsConsumed) {
  const consumed = Math.max(0, Math.min(86400, Math.floor(Number(secondsConsumed) || 0)));
  const ticket = await get('SELECT * FROM call_tickets WHERE ticket_code = ?', [ticketCode]);
  if (!ticket) return null;
  const remaining = Math.max(0, Number(ticket.remaining_seconds) - consumed);
  await run(`UPDATE call_tickets SET remaining_seconds=?, status=?, updated_at=datetime('now') WHERE ticket_code=?`,
    [remaining, remaining === 0 ? 'completed' : 'active', ticketCode]);
  return get('SELECT * FROM call_tickets WHERE ticket_code = ?', [ticketCode]);
}
async function saveRemainingSeconds(ticketCode, remainingSeconds) {
  const remaining = Math.max(0, Math.floor(Number(remainingSeconds) || 0));
  await run(`UPDATE call_tickets SET remaining_seconds=?, status=?, updated_at=datetime('now') WHERE ticket_code=?`,
    [remaining, remaining === 0 ? 'completed' : 'active', ticketCode]);
  return get('SELECT * FROM call_tickets WHERE ticket_code = ?', [ticketCode]);
}

async function tursoExecute(statement, retries = 3) {
  let lastError;
  for (let attempt = 0; attempt < retries; attempt += 1) {
    try {
      return await libsqlClient.execute(statement);
    } catch (error) {
      lastError = error;
      const code = String(error && (error.code || error.cause && error.cause.code) || '');
      const transient = code === 'ECONNRESET' || code === 'ECONNREFUSED' || code === 'ETIMEDOUT' || code === 'UND_ERR_SOCKET';
      if (!transient || attempt === retries - 1) throw error;
      await new Promise(resolve => setTimeout(resolve, 150 * (attempt + 1)));
    }
  }
  throw lastError;
}

module.exports = {
  db, initSchema, run, get, all, DB_PATH, seedDefaultAccounts, DEFAULT_ACCOUNTS,
  createCallTicket, getPhoneBalance, decrementCallSeconds, saveRemainingSeconds,
  isTurso: useTurso,
};
