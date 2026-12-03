CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS platform_users (
  id TEXT PRIMARY KEY,
  handle TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('CLIENT', 'INTERPRETER', 'ENTERPRISE', 'ADMIN')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PENDING', 'SUSPENDED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS interpreter_profiles (
  user_id TEXT PRIMARY KEY REFERENCES platform_users(id) ON DELETE CASCADE,
  bio TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  rate_minor BIGINT NOT NULL CHECK (rate_minor > 0),
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  rating_sum INTEGER NOT NULL DEFAULT 0 CHECK (rating_sum >= 0),
  rating_count INTEGER NOT NULL DEFAULT 0 CHECK (rating_count >= 0),
  approval_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED'))
);

CREATE TABLE IF NOT EXISTS languages (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS specialties (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS interpreter_languages (
  interpreter_id TEXT NOT NULL REFERENCES interpreter_profiles(user_id) ON DELETE CASCADE,
  language_code TEXT NOT NULL REFERENCES languages(code),
  certified BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (interpreter_id, language_code)
);

CREATE TABLE IF NOT EXISTS interpreter_specialties (
  interpreter_id TEXT NOT NULL REFERENCES interpreter_profiles(user_id) ON DELETE CASCADE,
  specialty_id TEXT NOT NULL REFERENCES specialties(id),
  PRIMARY KEY (interpreter_id, specialty_id)
);

CREATE TABLE IF NOT EXISTS availability_slots (
  id TEXT PRIMARY KEY,
  interpreter_id TEXT NOT NULL REFERENCES interpreter_profiles(user_id) ON DELETE CASCADE,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE', 'BOOKED', 'CANCELLED')),
  CHECK (ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS availability_interpreter_start_idx ON availability_slots (interpreter_id, starts_at);

CREATE TABLE IF NOT EXISTS agent_presence (
  interpreter_id TEXT PRIMARY KEY REFERENCES interpreter_profiles(user_id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'OFFLINE' CHECK (status IN ('ONLINE', 'BUSY', 'OFFLINE')),
  heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS enterprises (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES platform_users(id),
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS enterprise_members (
  enterprise_id TEXT NOT NULL REFERENCES enterprises(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
  department_code TEXT NOT NULL DEFAULT 'GENERAL',
  PRIMARY KEY (enterprise_id, user_id)
);

CREATE TABLE IF NOT EXISTS session_intents (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES platform_users(id),
  interpreter_id TEXT NOT NULL REFERENCES interpreter_profiles(user_id),
  mode TEXT NOT NULL CHECK (mode IN ('SCHEDULED', 'INSTANT_OPI', 'INSTANT_VRI')),
  source_language_code TEXT REFERENCES languages(code),
  language_code TEXT NOT NULL REFERENCES languages(code),
  specialty_id TEXT REFERENCES specialties(id),
  starts_at TIMESTAMPTZ,
  duration_seconds INTEGER NOT NULL CHECK (duration_seconds > 0),
  rate_minor BIGINT NOT NULL CHECK (rate_minor > 0),
  estimated_minor BIGINT NOT NULL CHECK (estimated_minor >= 0),
  currency CHAR(3) NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CHECKED_OUT')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  intent_id TEXT NOT NULL UNIQUE REFERENCES session_intents(id),
  client_id TEXT NOT NULL REFERENCES platform_users(id),
  interpreter_id TEXT NOT NULL REFERENCES interpreter_profiles(user_id),
  state TEXT NOT NULL CHECK (state IN ('REQUESTED', 'ESCROW_FUNDED', 'RINGING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'DISPUTED')),
  rate_minor BIGINT NOT NULL CHECK (rate_minor > 0),
  currency CHAR(3) NOT NULL,
  room_token_hash TEXT NOT NULL,
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  duration_seconds INTEGER NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
  gross_minor BIGINT NOT NULL DEFAULT 0 CHECK (gross_minor >= 0),
  commission_minor BIGINT NOT NULL DEFAULT 0 CHECK (commission_minor >= 0),
  interpreter_minor BIGINT NOT NULL DEFAULT 0 CHECK (interpreter_minor >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS room_tokens (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS room_tokens_session_user_idx ON room_tokens (session_id, user_id, expires_at);

CREATE TABLE IF NOT EXISTS wallet_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES platform_users(id),
  currency CHAR(3) NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('AVAILABLE', 'ESCROW', 'PLATFORM')),
  balance_minor BIGINT NOT NULL DEFAULT 0 CHECK (balance_minor >= 0),
  UNIQUE (user_id, currency, account_type)
);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id BIGSERIAL PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES wallet_accounts(id),
  session_id TEXT REFERENCES sessions(id),
  entry_type TEXT NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor <> 0),
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ledger_account_created_idx ON ledger_entries (account_id, created_at);

CREATE TABLE IF NOT EXISTS payment_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES platform_users(id),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency CHAR(3) NOT NULL,
  provider TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('SIMULATED', 'PENDING', 'SUCCEEDED', 'FAILED')),
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL UNIQUE REFERENCES sessions(id),
  client_id TEXT NOT NULL REFERENCES platform_users(id),
  interpreter_id TEXT NOT NULL REFERENCES interpreter_profiles(user_id),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS session_messages (
  id BIGSERIAL PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES platform_users(id),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS session_messages_order_idx ON session_messages (session_id, id);

CREATE TABLE IF NOT EXISTS session_notes (
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES platform_users(id),
  body TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, user_id)
);

CREATE TABLE IF NOT EXISTS platform_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  actor_id TEXT REFERENCES platform_users(id),
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  previous_hash TEXT NOT NULL,
  entry_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO languages (code, name) VALUES
  ('en', 'English'), ('fr', 'French'), ('ht', 'Haitian Creole'), ('es', 'Spanish')
ON CONFLICT (code) DO NOTHING;

INSERT INTO specialties (id, name) VALUES
  ('medical', 'Medical'), ('legal', 'Legal'), ('business', 'Business'), ('support', 'Support')
ON CONFLICT (id) DO NOTHING;
