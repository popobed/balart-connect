'use strict';

/**
 * BAL'ART PRODUCTION V2 — Database Engine
 * SQLite3 en mode WAL (Write-Ahead Logging) pour concurrence lecture/écriture.
 */

const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');

const DB_PATH = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(__dirname, 'balart.db');

const db = new sqlite3.Database(DB_PATH, (err) => {
  if (err) {
    console.error('[DB] Échec de connexion SQLite:', err.message);
    process.exit(1);
  }
});

// --- Configuration WAL (Write-Ahead Logging) ---
db.serialize(() => {
  db.run('PRAGMA journal_mode = WAL;');
  db.run('PRAGMA synchronous = NORMAL;');
  db.run('PRAGMA foreign_keys = ON;');
});

/**
 * Schéma idempotent : tables créées uniquement si absentes.
 * Tables : users, courses, course_enrollments, language_calls,
 *          food_products, delivery_requests, system_sections.
 */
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
  tier TEXT NOT NULL DEFAULT 'free', -- 'free' | 'premium'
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
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'active' | 'completed' | 'cancelled'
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
`;

function initSchema() {
  return new Promise((resolve, reject) => {
    db.exec(SCHEMA, async (err) => {
      if (err) return reject(err);
      try {
        const columns = await all('PRAGMA table_info(call_tickets)');
        const names = new Set(columns.map((column) => column.name));
        if (!names.has('tranzak_transaction_id')) {
          await run('ALTER TABLE call_tickets ADD COLUMN tranzak_transaction_id TEXT');
        }
        if (!names.has('payment_status')) {
          await run("ALTER TABLE call_tickets ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'pending'");
        }
        if (!names.has('paid_at')) {
          await run('ALTER TABLE call_tickets ADD COLUMN paid_at TEXT');
        }
        resolve();
      } catch (migrationError) {
        reject(migrationError);
      }
    });
  });
}

// --- Helpers Promise-based ---
function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) return reject(err);
      resolve({ id: this.lastID, changes: this.changes });
    });
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) return reject(err);
      resolve(row);
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) return reject(err);
      resolve(rows);
    });
  });
}

/**
 * Comptes de démonstration re-seedés (UPSERT) à chaque démarrage du serveur.
 * L'UPSERT (ON CONFLICT(handle)) garantit l'idempotence : le mot de passe et
 * le rôle sont ré-alignés sur les valeurs de référence à chaque redémarrage,
 * sans dupliquer ni perdre les autres données du compte (solde MonCash, etc.).
 */
const DEFAULT_ACCOUNTS = [
  { handle: 'superadmin', role: 'superadmin', password: 'EmpireEngine2026!', moncash_balance: 500.00 },
  { handle: 'prof_jean', role: 'teacher', password: 'PassProf2026!', moncash_balance: 0 },
  { handle: 'etudiant_mika', role: 'student', password: 'PassUser2026!', moncash_balance: 0 },
  { handle: 'chef_bonnet', role: 'vendor', password: 'PassFood2026!', moncash_balance: 0 },
];

async function seedDefaultAccounts() {
  for (const account of DEFAULT_ACCOUNTS) {
    const passwordHash = await bcrypt.hash(account.password, 10);
    await run(
      `INSERT INTO users (handle, email, password_hash, role, lang, moncash_balance)
       VALUES (?, ?, ?, ?, 'fr', ?)
       ON CONFLICT(handle) DO UPDATE SET
         password_hash = excluded.password_hash,
         role = excluded.role`,
      [account.handle, `${account.handle}@balart.local`, passwordHash, account.role, account.moncash_balance]
    );
  }
}

async function createCallTicket({ ticketCode, clientPhone, operator, amountHtg, totalSeconds = 0 }) {
  const result = await run(
    `INSERT INTO call_tickets
      (ticket_code, client_phone, operator, amount_htg, total_seconds, remaining_seconds, status)
     VALUES (?, ?, ?, ?, ?, 0, 'pending')`,
    [ticketCode, clientPhone, operator, amountHtg, totalSeconds]
  );
  return get('SELECT * FROM call_tickets WHERE id = ?', [result.id]);
}

async function getPhoneBalance(clientPhone) {
  return get(
    `SELECT * FROM call_tickets
     WHERE client_phone = ? AND remaining_seconds > 0
     ORDER BY updated_at DESC, id DESC LIMIT 1`,
    [clientPhone]
  );
}

async function decrementCallSeconds(ticketCode, secondsConsumed) {
  const consumed = Math.max(0, Math.min(86400, Math.floor(Number(secondsConsumed) || 0)));
  const ticket = await get('SELECT * FROM call_tickets WHERE ticket_code = ?', [ticketCode]);
  if (!ticket) return null;
  const remaining = Math.max(0, Number(ticket.remaining_seconds) - consumed);
  await run(
    `UPDATE call_tickets
     SET remaining_seconds = ?, status = ?, updated_at = datetime('now')
     WHERE ticket_code = ?`,
    [remaining, remaining === 0 ? 'completed' : 'active', ticketCode]
  );
  return get('SELECT * FROM call_tickets WHERE ticket_code = ?', [ticketCode]);
}

async function saveRemainingSeconds(ticketCode, remainingSeconds) {
  const remaining = Math.max(0, Math.floor(Number(remainingSeconds) || 0));
  await run(
    `UPDATE call_tickets
     SET remaining_seconds = ?, status = ?, updated_at = datetime('now')
     WHERE ticket_code = ?`,
    [remaining, remaining === 0 ? 'completed' : 'active', ticketCode]
  );
  return get('SELECT * FROM call_tickets WHERE ticket_code = ?', [ticketCode]);
}

module.exports = {
  db, initSchema, run, get, all, DB_PATH, seedDefaultAccounts, DEFAULT_ACCOUNTS,
  createCallTicket, getPhoneBalance, decrementCallSeconds, saveRemainingSeconds,
};
