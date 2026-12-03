'use strict';

const fs = require('fs');
const path = require('path');
const legacyDb = require('./db');

const DATABASE_URL = String(process.env.DATABASE_URL || '').trim();
const usePostgres = Boolean(DATABASE_URL);
const MIGRATIONS = [
  { version: '0001_platform', file: '0001_platform.sql' },
  { version: '0002_platform_settings', file: '0002_platform_settings.sql' },
  { version: '0003_source_language', file: '0003_source_language.sql' },
  { version: '0004_session_receipts', file: '0004_session_receipts.sql' },
];
const SQLITE_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS platform_users (
    id TEXT PRIMARY KEY, handle TEXT NOT NULL UNIQUE, email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('CLIENT','INTERPRETER','ENTERPRISE','ADMIN')),
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','PENDING','SUSPENDED')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS interpreter_profiles (
    user_id TEXT PRIMARY KEY REFERENCES platform_users(id) ON DELETE CASCADE,
    bio TEXT NOT NULL DEFAULT '', avatar_url TEXT, rate_minor INTEGER NOT NULL CHECK (rate_minor > 0),
    currency TEXT NOT NULL DEFAULT 'USD', rating_sum INTEGER NOT NULL DEFAULT 0 CHECK (rating_sum >= 0),
    rating_count INTEGER NOT NULL DEFAULT 0 CHECK (rating_count >= 0),
    approval_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (approval_status IN ('PENDING','APPROVED','REJECTED'))
  )`,
  `CREATE TABLE IF NOT EXISTS languages (code TEXT PRIMARY KEY, name TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS specialties (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE)`,
  `CREATE TABLE IF NOT EXISTS interpreter_languages (
    interpreter_id TEXT NOT NULL REFERENCES interpreter_profiles(user_id) ON DELETE CASCADE,
    language_code TEXT NOT NULL REFERENCES languages(code), certified INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (interpreter_id, language_code)
  )`,
  `CREATE TABLE IF NOT EXISTS interpreter_specialties (
    interpreter_id TEXT NOT NULL REFERENCES interpreter_profiles(user_id) ON DELETE CASCADE,
    specialty_id TEXT NOT NULL REFERENCES specialties(id), PRIMARY KEY (interpreter_id, specialty_id)
  )`,
  `CREATE TABLE IF NOT EXISTS availability_slots (
    id TEXT PRIMARY KEY, interpreter_id TEXT NOT NULL REFERENCES interpreter_profiles(user_id) ON DELETE CASCADE,
    starts_at TEXT NOT NULL, ends_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE','BOOKED','CANCELLED')),
    CHECK (ends_at > starts_at)
  )`,
  `CREATE INDEX IF NOT EXISTS availability_interpreter_start_idx ON availability_slots (interpreter_id, starts_at)`,
  `CREATE TABLE IF NOT EXISTS agent_presence (
    interpreter_id TEXT PRIMARY KEY REFERENCES interpreter_profiles(user_id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'OFFLINE' CHECK (status IN ('ONLINE','BUSY','OFFLINE')),
    heartbeat_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS enterprises (
    id TEXT PRIMARY KEY, owner_user_id TEXT NOT NULL REFERENCES platform_users(id),
    name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS enterprise_members (
    enterprise_id TEXT NOT NULL REFERENCES enterprises(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
    department_code TEXT NOT NULL DEFAULT 'GENERAL', PRIMARY KEY (enterprise_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS session_intents (
    id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES platform_users(id),
    interpreter_id TEXT NOT NULL REFERENCES interpreter_profiles(user_id),
    mode TEXT NOT NULL CHECK (mode IN ('SCHEDULED','INSTANT_OPI','INSTANT_VRI')),
    source_language_code TEXT REFERENCES languages(code), language_code TEXT NOT NULL REFERENCES languages(code),
    specialty_id TEXT REFERENCES specialties(id),
    starts_at TEXT, duration_seconds INTEGER NOT NULL CHECK (duration_seconds > 0),
    rate_minor INTEGER NOT NULL CHECK (rate_minor > 0), estimated_minor INTEGER NOT NULL CHECK (estimated_minor >= 0),
    currency TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','CHECKED_OUT')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY, intent_id TEXT NOT NULL UNIQUE REFERENCES session_intents(id),
    client_id TEXT NOT NULL REFERENCES platform_users(id), interpreter_id TEXT NOT NULL REFERENCES interpreter_profiles(user_id),
    state TEXT NOT NULL CHECK (state IN ('REQUESTED','ESCROW_FUNDED','RINGING','IN_PROGRESS','COMPLETED','CANCELLED','DISPUTED')),
    rate_minor INTEGER NOT NULL CHECK (rate_minor > 0), currency TEXT NOT NULL, room_token_hash TEXT NOT NULL,
    started_at TEXT, ended_at TEXT, duration_seconds INTEGER NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
    gross_minor INTEGER NOT NULL DEFAULT 0 CHECK (gross_minor >= 0),
    commission_minor INTEGER NOT NULL DEFAULT 0 CHECK (commission_minor >= 0),
    interpreter_minor INTEGER NOT NULL DEFAULT 0 CHECK (interpreter_minor >= 0), receipt_hash TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS room_tokens (
    id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS room_tokens_session_user_idx ON room_tokens (session_id,user_id,expires_at)`,
  `CREATE TABLE IF NOT EXISTS wallet_accounts (
    id TEXT PRIMARY KEY, user_id TEXT REFERENCES platform_users(id), currency TEXT NOT NULL,
    account_type TEXT NOT NULL CHECK (account_type IN ('AVAILABLE','ESCROW','PLATFORM')),
    balance_minor INTEGER NOT NULL DEFAULT 0 CHECK (balance_minor >= 0),
    UNIQUE (user_id,currency,account_type)
  )`,
  `CREATE TABLE IF NOT EXISTS ledger_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT NOT NULL REFERENCES wallet_accounts(id),
    session_id TEXT REFERENCES sessions(id), entry_type TEXT NOT NULL,
    amount_minor INTEGER NOT NULL CHECK (amount_minor <> 0), idempotency_key TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS ledger_account_created_idx ON ledger_entries (account_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS payment_events (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES platform_users(id),
    amount_minor INTEGER NOT NULL CHECK (amount_minor > 0), currency TEXT NOT NULL, provider TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('SIMULATED','PENDING','SUCCEEDED','FAILED')),
    idempotency_key TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS reviews (
    id TEXT PRIMARY KEY, session_id TEXT NOT NULL UNIQUE REFERENCES sessions(id),
    client_id TEXT NOT NULL REFERENCES platform_users(id), interpreter_id TEXT NOT NULL REFERENCES interpreter_profiles(user_id),
    rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5), comment TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS session_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    sender_id TEXT NOT NULL REFERENCES platform_users(id), body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS session_messages_order_idx ON session_messages (session_id, id)`,
  `CREATE TABLE IF NOT EXISTS session_notes (
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES platform_users(id), body TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (session_id,user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS platform_settings (
    key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, actor_id TEXT REFERENCES platform_users(id),
    action TEXT NOT NULL, target_type TEXT NOT NULL, target_id TEXT NOT NULL, details TEXT NOT NULL DEFAULT '{}',
    previous_hash TEXT NOT NULL, entry_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
];

let pool;
if (usePostgres) {
  const { Pool } = require('pg');
  pool = new Pool({
    connectionString: DATABASE_URL,
    ssl: process.env.PGSSL_MODE === 'disable' ? false : { rejectUnauthorized: true },
    max: Number(process.env.PG_POOL_SIZE || 5),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });
  pool.on('error', (error) => console.error('[PLATFORM_DB] PostgreSQL pool error:', error.message));
}

function prepareSql(sql) {
  let index = 0;
  return String(sql).replace(/\?/g, () => `$${++index}`).replace(/datetime\('now'\)/gi, 'NOW()');
}

function normalizeParams(params) {
  return params.map((value) => typeof value === 'bigint' ? value.toString() : value);
}

function createPostgresAdapter(client) {
  return {
    async all(sql, params) {
      const result = await client.query(prepareSql(sql), normalizeParams(params || []));
      return result.rows;
    },
    async get(sql, params) {
      const result = await client.query(prepareSql(sql), normalizeParams(params || []));
      return result.rows[0];
    },
    async run(sql, params) {
      const result = await client.query(prepareSql(sql), normalizeParams(params || []));
      return {
        id: result.rows && result.rows[0] && result.rows[0].id != null ? result.rows[0].id : 0,
        changes: result.rowCount || 0,
      };
    },
  };
}

async function init() {
  if (usePostgres) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
      for (const migration of MIGRATIONS) {
        const applied = await client.query('SELECT version FROM schema_migrations WHERE version = $1', [migration.version]);
        if (applied.rowCount === 0) {
          const sql = fs.readFileSync(path.join(__dirname, 'db', 'migrations', migration.file), 'utf8');
          await client.query(sql);
          await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [migration.version]);
        }
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    return;
  }

  await legacyDb.run('CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime(\'now\')))');
  const existing = await legacyDb.get('SELECT version FROM schema_migrations WHERE version=?', ['0001_platform']);
  if (!existing) {
    await legacyDb.run('BEGIN IMMEDIATE');
    try {
      for (const statement of SQLITE_SCHEMA) await legacyDb.run(statement);
      for (const [code, name] of [['en', 'English'], ['fr', 'French'], ['ht', 'Haitian Creole'], ['es', 'Spanish']]) {
        await legacyDb.run('INSERT INTO languages (code,name) VALUES (?,?) ON CONFLICT(code) DO NOTHING', [code, name]);
      }
      for (const [id, name] of [['medical', 'Medical'], ['legal', 'Legal'], ['business', 'Business'], ['support', 'Support']]) {
        await legacyDb.run('INSERT INTO specialties (id,name) VALUES (?,?) ON CONFLICT(id) DO NOTHING', [id, name]);
      }
      await legacyDb.run('INSERT INTO schema_migrations (version) VALUES (?)', ['0001_platform']);
      await legacyDb.run('COMMIT');
    } catch (error) {
      await legacyDb.run('ROLLBACK');
      throw error;
    }
  }
  await legacyDb.run(
    `CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await legacyDb.run('INSERT INTO schema_migrations (version) VALUES (?) ON CONFLICT(version) DO NOTHING', ['0002_platform_settings']);
  const sourceLanguageMigration = await legacyDb.get(
    'SELECT version FROM schema_migrations WHERE version=?',
    ['0003_source_language']
  );
  if (!sourceLanguageMigration) {
    const intentColumns = await legacyDb.all('PRAGMA table_info(session_intents)');
    if (!intentColumns.some((column) => column.name === 'source_language_code')) {
      await legacyDb.run('ALTER TABLE session_intents ADD COLUMN source_language_code TEXT REFERENCES languages(code)');
    }
    await legacyDb.run('INSERT INTO schema_migrations (version) VALUES (?)', ['0003_source_language']);
  }
  const receiptMigration = await legacyDb.get(
    'SELECT version FROM schema_migrations WHERE version=?',
    ['0004_session_receipts']
  );
  if (!receiptMigration) {
    const sessionColumns = await legacyDb.all('PRAGMA table_info(sessions)');
    if (!sessionColumns.some((column) => column.name === 'receipt_hash')) {
      await legacyDb.run('ALTER TABLE sessions ADD COLUMN receipt_hash TEXT');
    }
    await legacyDb.run('INSERT INTO schema_migrations (version) VALUES (?)', ['0004_session_receipts']);
  }
}

async function all(sql, params = []) {
  if (!usePostgres) return legacyDb.all(sql, params);
  return createPostgresAdapter(pool).all(sql, params);
}

async function get(sql, params = []) {
  if (!usePostgres) return legacyDb.get(sql, params);
  return createPostgresAdapter(pool).get(sql, params);
}

async function run(sql, params = []) {
  if (!usePostgres) return legacyDb.run(sql, params);
  return createPostgresAdapter(pool).run(sql, params);
}

async function transaction(callback) {
  if (!usePostgres) {
    await legacyDb.run('BEGIN IMMEDIATE');
    try {
      const result = await callback({ all, get, run });
      await legacyDb.run('COMMIT');
      return result;
    } catch (error) {
      await legacyDb.run('ROLLBACK');
      throw error;
    }
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(createPostgresAdapter(client));
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function close() {
  if (pool) await pool.end();
}

module.exports = { init, all, get, run, transaction, close, isPostgres: usePostgres };
