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
  ticket_code TEXT,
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
  amount_micro_htg INTEGER NOT NULL DEFAULT 0,
  total_seconds INTEGER NOT NULL DEFAULT 0,
  remaining_seconds INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  payment_mode TEXT NOT NULL DEFAULT 'sandbox',
  source_language TEXT NOT NULL DEFAULT 'ht',
  target_language TEXT NOT NULL DEFAULT 'fr',
  channel TEXT NOT NULL DEFAULT 'audio',
  department_code TEXT NOT NULL DEFAULT 'OPS',
  cost_center TEXT NOT NULL DEFAULT 'BPO',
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
CREATE TABLE IF NOT EXISTS infrastructure_heartbeats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  checked_at TEXT NOT NULL,
  node_ok INTEGER NOT NULL,
  c11_engine_ok INTEGER NOT NULL,
  c11_latency_us INTEGER,
  db_ok INTEGER NOT NULL,
  db_latency_ms REAL,
  gateway_ready INTEGER NOT NULL,
  overall_up INTEGER NOT NULL,
  probe_hash TEXT NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS idx_infrastructure_heartbeats_latency
  ON infrastructure_heartbeats (c11_latency_us);
CREATE TABLE IF NOT EXISTS infrastructure_sla_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS gateway_circuit_state (
  provider TEXT PRIMARY KEY,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'READY',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS gateway_reconciliation_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL,
  ticket_code TEXT NOT NULL,
  action TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(provider, ticket_code, action)
);
CREATE TABLE IF NOT EXISTS agent_withdrawal_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_handle TEXT NOT NULL,
  phone TEXT NOT NULL,
  amount_micro_htg INTEGER NOT NULL,
  provider TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_review',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS contact_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  department TEXT NOT NULL,
  message TEXT NOT NULL,
  ip_address TEXT,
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
  await run(`CREATE TRIGGER IF NOT EXISTS infrastructure_heartbeats_no_update
    BEFORE UPDATE ON infrastructure_heartbeats
    BEGIN SELECT RAISE(ABORT, 'infrastructure heartbeats are append-only'); END`);
  await run(`CREATE TRIGGER IF NOT EXISTS infrastructure_heartbeats_no_delete
    BEFORE DELETE ON infrastructure_heartbeats
    BEGIN SELECT RAISE(ABORT, 'infrastructure heartbeats are append-only'); END`);
  await run(
    'INSERT OR IGNORE INTO infrastructure_sla_state (key, value) VALUES (?, ?)',
    ['started_at', new Date().toISOString()]
  );
  await run(
    'INSERT OR IGNORE INTO infrastructure_sla_state (key, value) VALUES (?, ?)',
    ['failover_recoveries', '0']
  );
  const columns = await all('PRAGMA table_info(call_tickets)');
  const names = new Set(columns.map(column => column.name));
  if (!names.has('tranzak_transaction_id')) await run('ALTER TABLE call_tickets ADD COLUMN tranzak_transaction_id TEXT');
  if (!names.has('payment_status')) await run("ALTER TABLE call_tickets ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'pending'");
  if (!names.has('paid_at')) await run('ALTER TABLE call_tickets ADD COLUMN paid_at TEXT');
  if (!names.has('amount_micro_htg')) await run('ALTER TABLE call_tickets ADD COLUMN amount_micro_htg INTEGER NOT NULL DEFAULT 0');
  if (!names.has('payment_mode')) await run("ALTER TABLE call_tickets ADD COLUMN payment_mode TEXT NOT NULL DEFAULT 'sandbox'");
  if (!names.has('source_language')) await run("ALTER TABLE call_tickets ADD COLUMN source_language TEXT NOT NULL DEFAULT 'ht'");
  if (!names.has('target_language')) await run("ALTER TABLE call_tickets ADD COLUMN target_language TEXT NOT NULL DEFAULT 'fr'");
  if (!names.has('channel')) await run("ALTER TABLE call_tickets ADD COLUMN channel TEXT NOT NULL DEFAULT 'audio'");
  if (!names.has('department_code')) await run("ALTER TABLE call_tickets ADD COLUMN department_code TEXT NOT NULL DEFAULT 'OPS'");
  if (!names.has('cost_center')) await run("ALTER TABLE call_tickets ADD COLUMN cost_center TEXT NOT NULL DEFAULT 'BPO'");
  const languageCallColumns = await all('PRAGMA table_info(language_calls)');
  if (!languageCallColumns.some(column => column.name === 'ticket_code')) {
    await run('ALTER TABLE language_calls ADD COLUMN ticket_code TEXT');
  }
  await run('UPDATE call_tickets SET amount_micro_htg=CAST(ROUND(amount_htg * 1000000) AS INTEGER) WHERE amount_micro_htg=0 AND amount_htg>0');
  await run("UPDATE call_tickets SET payment_mode='tranzak_live' WHERE tranzak_transaction_id IS NOT NULL AND payment_mode='sandbox'");
  await run('CREATE INDEX IF NOT EXISTS idx_call_tickets_mode_status ON call_tickets (payment_mode, status)');
  await run('CREATE INDEX IF NOT EXISTS idx_call_tickets_phone_balance ON call_tickets (client_phone, remaining_seconds, updated_at)');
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

async function createCallTicket({
  ticketCode, clientPhone, operator, amountHtg, amountMicroHtg,
  totalSeconds = 0, paymentMode = 'sandbox', sourceLanguage = 'ht',
  targetLanguage = 'fr', channel = 'audio', departmentCode = 'OPS',
  costCenter = 'BPO',
}) {
  const microAmount = Number.isSafeInteger(amountMicroHtg)
    ? amountMicroHtg
    : Math.round(Number(amountHtg) * 1000000);
  const result = await run(`INSERT INTO call_tickets
    (ticket_code, client_phone, operator, amount_htg, amount_micro_htg, total_seconds,
     remaining_seconds, status, payment_mode, source_language, target_language,
     channel, department_code, cost_center)
    VALUES (?, ?, ?, ?, ?, ?, 0, 'pending', ?, ?, ?, ?, ?, ?)`,
  [ticketCode, clientPhone, operator, amountHtg, microAmount, totalSeconds,
    paymentMode, sourceLanguage, targetLanguage, channel, departmentCode, costCenter]);
  return get('SELECT * FROM call_tickets WHERE ticket_code = ?', [ticketCode]);
}
async function getPhoneBalance(clientPhone, paymentMode = 'sandbox') {
  return get(`SELECT * FROM call_tickets WHERE client_phone = ? AND payment_mode = ? AND remaining_seconds > 0
    ORDER BY updated_at DESC, id DESC LIMIT 1`, [clientPhone, paymentMode]);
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
