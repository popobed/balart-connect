'use strict';

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('./platform-db');
const { calculateSessionCharge, splitCommission, toMinorUnits } = require('./domain/finance');
const { assertSessionTransition } = require('./domain/session-state');

const SESSION_SECRET = process.env.JWT_SECRET || 'balart-v2-local-development-secret';
const ROLE_SET = new Set(['CLIENT', 'INTERPRETER', 'ENTERPRISE']);
const LANGUAGE_SET = new Set(['en', 'fr', 'ht', 'es']);
const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const COMMISSION_BASIS_POINTS = 2000;

class PlatformError extends Error {
  constructor(status, message, code) {
    super(message);
    this.name = 'PlatformError';
    this.status = status;
    this.code = code || 'PLATFORM_ERROR';
  }
}

function assertText(value, field, min, max) {
  if (typeof value !== 'string') throw new PlatformError(400, `${field} est requis`, 'INVALID_INPUT');
  const normalized = value.trim();
  if (normalized.length < min || normalized.length > max) {
    throw new PlatformError(400, `${field} doit contenir entre ${min} et ${max} caractères`, 'INVALID_INPUT');
  }
  return normalized;
}

function assertCurrency(value) {
  const currency = String(value || 'USD').toUpperCase();
  if (!CURRENCY_PATTERN.test(currency)) throw new PlatformError(400, 'Devise invalide', 'INVALID_INPUT');
  return currency;
}

function assertIdempotencyKey(value) {
  const key = assertText(value, 'idempotencyKey', 16, 128);
  if (!/^[A-Za-z0-9._:-]+$/.test(key)) throw new PlatformError(400, 'Clé idempotente invalide', 'INVALID_INPUT');
  return key;
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

async function writeAudit(tx, actorId, action, targetType, targetId, details) {
  if (db.isPostgres) await tx.run('SELECT pg_advisory_xact_lock(740201)', []);
  const previous = await tx.get('SELECT entry_hash FROM audit_log ORDER BY id DESC LIMIT 1', []);
  const previousHash = previous ? previous.entry_hash : '0'.repeat(64);
  const canonical = stableJson({ actorId: actorId || null, action, targetType, targetId, details: details || {}, previousHash });
  const entryHash = crypto.createHash('sha256').update(canonical).digest('hex');
  const detailValue = JSON.stringify(details || {});
  await tx.run(
    'INSERT INTO audit_log (actor_id,action,target_type,target_id,details,previous_hash,entry_hash) VALUES (?,?,?,?,?,?,?)',
    [actorId || null, action, targetType, targetId, detailValue, previousHash, entryHash]
  );
}

function isConflict(error) {
  return error && (error.code === '23505' || /UNIQUE constraint failed/i.test(error.message || ''));
}

async function initialize() {
  if (process.env.NODE_ENV === 'production' && !db.isPostgres) {
    throw new Error('DATABASE_URL must point to PostgreSQL in production');
  }
  await db.init();
  const adminEmail = String(process.env.PLATFORM_ADMIN_EMAIL || '').trim().toLowerCase();
  const adminHandle = String(process.env.PLATFORM_ADMIN_HANDLE || '').trim();
  const adminPassword = String(process.env.PLATFORM_ADMIN_PASSWORD || '');
  if ((adminEmail || adminHandle || adminPassword) && !(adminEmail && adminHandle && adminPassword)) {
    throw new Error('PLATFORM_ADMIN_EMAIL, PLATFORM_ADMIN_HANDLE et PLATFORM_ADMIN_PASSWORD doivent être définis ensemble');
  }
  if (adminEmail) {
    const existing = await db.get('SELECT id FROM platform_users WHERE email=? OR handle=?', [adminEmail, adminHandle]);
    if (!existing) {
      if (adminPassword.length < 12) throw new Error('PLATFORM_ADMIN_PASSWORD doit contenir au moins 12 caractères');
      const passwordHash = await bcrypt.hash(adminPassword, 12);
      await db.run(
        'INSERT INTO platform_users (id,handle,email,password_hash,role,status) VALUES (?,?,?,?,?,?)',
        [crypto.randomUUID(), adminHandle, adminEmail, passwordHash, 'ADMIN', 'ACTIVE']
      );
    }
  }
}

async function register(input) {
  const handle = assertText(input.handle, 'Identifiant', 3, 32);
  const email = assertText(input.email, 'E-mail', 5, 254).toLowerCase();
  const password = assertText(input.password, 'Mot de passe', 12, 256);
  const role = String(input.role || '').toUpperCase();
  if (!ROLE_SET.has(role)) throw new PlatformError(400, 'Rôle invalide', 'INVALID_INPUT');
  if (!/^[A-Za-z0-9_-]+$/.test(handle) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new PlatformError(400, 'Identifiant ou e-mail invalide', 'INVALID_INPUT');
  }

  const languages = Array.isArray(input.languages) ? [...new Set(input.languages.map((code) => String(code).toLowerCase()))] : [];
  if (languages.some((code) => !LANGUAGE_SET.has(code))) throw new PlatformError(400, 'Langue invalide', 'INVALID_INPUT');
  const specialties = Array.isArray(input.specialties) ? [...new Set(input.specialties.map((id) => String(id).toLowerCase()))] : [];
  if (specialties.some((id) => !['medical', 'legal', 'business', 'support'].includes(id))) {
    throw new PlatformError(400, 'Spécialité invalide', 'INVALID_INPUT');
  }
  const currency = assertCurrency(input.currency);
  const id = crypto.randomUUID();
  const passwordHash = await bcrypt.hash(password, 12);
  const status = role === 'INTERPRETER' ? 'PENDING' : 'ACTIVE';

  try {
    return await db.transaction(async (tx) => {
      await tx.run(
        'INSERT INTO platform_users (id,handle,email,password_hash,role,status) VALUES (?,?,?,?,?,?)',
        [id, handle, email, passwordHash, role, status]
      );
      if (role === 'INTERPRETER') {
        const rate = toMinorUnits(input.rateMinor, 'rateMinor');
        if (rate === 0n) throw new PlatformError(400, 'Le tarif doit être supérieur à zéro', 'INVALID_INPUT');
        const bio = input.bio == null ? '' : assertText(String(input.bio), 'Présentation', 0, 2000);
        await tx.run(
          'INSERT INTO interpreter_profiles (user_id,bio,avatar_url,rate_minor,currency,approval_status) VALUES (?,?,?,?,?,?)',
          [id, bio, null, rate.toString(), currency, 'PENDING']
        );
        await tx.run('INSERT INTO agent_presence (interpreter_id,status) VALUES (?,?)', [id, 'OFFLINE']);
        for (const language of languages) {
          await tx.run('INSERT INTO interpreter_languages (interpreter_id,language_code) VALUES (?,?)', [id, language]);
        }
        for (const specialty of specialties) {
          await tx.run('INSERT INTO interpreter_specialties (interpreter_id,specialty_id) VALUES (?,?)', [id, specialty]);
        }
      } else if (role === 'CLIENT') {
        await createWalletAccounts(tx, id, currency);
      } else {
        const companyName = assertText(input.companyName, 'Entreprise', 2, 160);
        const enterpriseId = crypto.randomUUID();
        await tx.run('INSERT INTO enterprises (id,owner_user_id,name) VALUES (?,?,?)', [enterpriseId, id, companyName]);
        await tx.run(
          'INSERT INTO enterprise_members (enterprise_id,user_id,department_code) VALUES (?,?,?)',
          [enterpriseId, id, 'GENERAL']
        );
      }
      await writeAudit(tx, id, 'USER_REGISTERED', 'user', id, { role });
      return { id, handle, email, role, status };
    });
  } catch (error) {
    if (isConflict(error)) throw new PlatformError(409, 'Identifiant ou e-mail déjà utilisé', 'ACCOUNT_EXISTS');
    throw error;
  }
}

async function login(input) {
  const loginId = assertText(input.login, 'E-mail ou identifiant', 1, 254);
  const password = assertText(input.password, 'Mot de passe', 1, 256);
  const user = await db.get('SELECT * FROM platform_users WHERE lower(email)=? OR handle=?', [loginId.toLowerCase(), loginId]);
  if (!user || !(await bcrypt.compare(password, user.password_hash)) || user.status === 'SUSPENDED') {
    throw new PlatformError(401, 'Identifiants invalides', 'AUTH_FAILED');
  }
  const token = jwt.sign({ sub: user.id, handle: user.handle, role: user.role, scope: 'platform' }, SESSION_SECRET, { expiresIn: '12h' });
  return { token, user: { id: user.id, handle: user.handle, email: user.email, role: user.role, status: user.status } };
}

async function createWalletAccounts(tx, userId, currency) {
  for (const type of ['AVAILABLE', 'ESCROW']) {
    await tx.run(
      'INSERT INTO wallet_accounts (id,user_id,currency,account_type,balance_minor) VALUES (?,?,?,?,0) ON CONFLICT (user_id,currency,account_type) DO NOTHING',
      [crypto.randomUUID(), userId, currency, type]
    );
  }
  return tx.all('SELECT * FROM wallet_accounts WHERE user_id=? AND currency=?', [userId, currency]);
}

async function getWalletAccounts(tx, userId, currency) {
  const accounts = await createWalletAccounts(tx, userId, currency);
  const available = accounts.find((account) => account.account_type === 'AVAILABLE');
  const escrow = accounts.find((account) => account.account_type === 'ESCROW');
  if (!available || !escrow) throw new Error('Wallet accounts are not initialized');
  return { available, escrow };
}

async function addLedgerEntry(tx, accountId, sessionId, type, amountMinor, idempotencyKey) {
  if (amountMinor === 0n) return;
  await tx.run(
    'INSERT INTO ledger_entries (account_id,session_id,entry_type,amount_minor,idempotency_key) VALUES (?,?,?,?,?)',
    [accountId, sessionId || null, type, amountMinor.toString(), idempotencyKey]
  );
}

async function simulateTopup(userId, input) {
  if (process.env.PAYMENT_MODE !== 'sandbox'
    || (process.env.NODE_ENV === 'production' && process.env.ENABLE_PAYMENT_SIMULATION !== 'true')) {
    throw new PlatformError(403, 'Le paiement simulé est désactivé', 'SIMULATION_DISABLED');
  }
  const amount = toMinorUnits(input.amountMinor, 'amountMinor');
  if (amount <= 0n) throw new PlatformError(400, 'Le montant doit être supérieur à zéro', 'INVALID_INPUT');
  const currency = assertCurrency(input.currency);
  const idempotencyKey = assertIdempotencyKey(input.idempotencyKey);

  return db.transaction(async (tx) => {
    const existing = await tx.get('SELECT * FROM payment_events WHERE idempotency_key=?', [idempotencyKey]);
    if (existing) {
      if (existing.user_id !== userId) throw new PlatformError(409, 'Clé idempotente déjà utilisée', 'IDEMPOTENCY_CONFLICT');
      return { paymentId: existing.id, status: existing.status, amountMinor: String(existing.amount_minor), currency: existing.currency, duplicate: true };
    }
    const { available } = await getWalletAccounts(tx, userId, currency);
    const eventId = crypto.randomUUID();
    const paymentInsert = await tx.run(
      `INSERT INTO payment_events (id,user_id,amount_minor,currency,provider,status,idempotency_key)
       VALUES (?,?,?,?,?,?,?) ON CONFLICT (idempotency_key) DO NOTHING`,
      [eventId, userId, amount.toString(), currency, 'SIMULATION', 'SIMULATED', idempotencyKey]
    );
    if (!paymentInsert.changes) {
      const duplicate = await tx.get('SELECT * FROM payment_events WHERE idempotency_key=?', [idempotencyKey]);
      if (!duplicate || duplicate.user_id !== userId) throw new PlatformError(409, 'Clé idempotente déjà utilisée', 'IDEMPOTENCY_CONFLICT');
      return { paymentId: duplicate.id, status: duplicate.status, amountMinor: String(duplicate.amount_minor), currency: duplicate.currency, duplicate: true };
    }
    await tx.run('UPDATE wallet_accounts SET balance_minor=balance_minor+? WHERE id=?', [amount.toString(), available.id]);
    await addLedgerEntry(tx, available.id, null, 'SIMULATED_TOPUP', amount, `topup:${idempotencyKey}`);
    await writeAudit(tx, userId, 'WALLET_TOPUP_SIMULATED', 'payment', eventId, { amountMinor: amount.toString(), currency });
    const wallet = await tx.get('SELECT balance_minor FROM wallet_accounts WHERE id=?', [available.id]);
    return { paymentId: eventId, status: 'SIMULATED', amountMinor: amount.toString(), currency, balanceMinor: String(wallet.balance_minor), duplicate: false };
  });
}

async function searchInterpreters(filters) {
  const where = [`p.approval_status='APPROVED'`, `u.status='ACTIVE'`];
  const values = [];
  if (filters.language) {
    const language = String(filters.language).toLowerCase();
    if (!LANGUAGE_SET.has(language)) throw new PlatformError(400, 'Langue invalide', 'INVALID_INPUT');
    where.push('EXISTS (SELECT 1 FROM interpreter_languages il WHERE il.interpreter_id=u.id AND il.language_code=?)');
    values.push(language);
  }
  if (filters.specialty) {
    const specialty = String(filters.specialty).toLowerCase();
    if (!['medical', 'legal', 'business', 'support'].includes(specialty)) throw new PlatformError(400, 'Spécialité invalide', 'INVALID_INPUT');
    where.push('EXISTS (SELECT 1 FROM interpreter_specialties ix WHERE ix.interpreter_id=u.id AND ix.specialty_id=?)');
    values.push(specialty);
  }
  if (filters.maxRateMinor != null && filters.maxRateMinor !== '') {
    const maxRate = toMinorUnits(filters.maxRateMinor, 'maxRateMinor');
    where.push('p.rate_minor<=?');
    values.push(maxRate.toString());
  }
  const rows = await db.all(
    `SELECT u.id,u.handle,p.bio,p.avatar_url,p.rate_minor,p.currency,p.rating_sum,p.rating_count,
      COALESCE(ap.status,'OFFLINE') AS presence_status,ap.heartbeat_at
     FROM interpreter_profiles p
     JOIN platform_users u ON u.id=p.user_id
     LEFT JOIN agent_presence ap ON ap.interpreter_id=u.id
     WHERE ${where.join(' AND ')}
     ORDER BY p.rating_count DESC,p.rating_sum DESC,u.handle ASC LIMIT 50`,
    values
  );
  const result = [];
  for (const row of rows) {
    const languages = await db.all('SELECT language_code,certified FROM interpreter_languages WHERE interpreter_id=? ORDER BY language_code', [row.id]);
    const specialties = await db.all(
      'SELECT s.id,s.name FROM interpreter_specialties x JOIN specialties s ON s.id=x.specialty_id WHERE x.interpreter_id=? ORDER BY s.name',
      [row.id]
    );
    const heartbeat = row.heartbeat_at ? new Date(row.heartbeat_at).getTime() : 0;
    const online = row.presence_status === 'ONLINE' && Number.isFinite(heartbeat) && Date.now() - heartbeat <= 45000;
    if (filters.online === 'true' && !online) continue;
    const ratingCount = Number(row.rating_count);
    const ratingSum = Number(row.rating_sum);
    result.push({
      id: row.id,
      handle: row.handle,
      bio: row.bio,
      avatarUrl: row.avatar_url,
      rateMinor: String(row.rate_minor),
      currency: row.currency,
      rating: ratingCount ? ratingSum / ratingCount : null,
      ratingCount,
      status: online ? 'ONLINE' : (row.presence_status === 'BUSY' && Date.now() - heartbeat <= 45000 ? 'BUSY' : 'OFFLINE'),
      languages,
      specialties,
    });
  }
  return result;
}

async function createIntent(clientId, input) {
  const interpreterId = assertText(input.interpreterId, 'Interprète', 1, 64);
  const mode = String(input.mode || '').toUpperCase();
  if (!['INSTANT', 'SCHEDULED'].includes(mode)) throw new PlatformError(400, 'Mode de session invalide', 'INVALID_INPUT');
  const language = String(input.language || '').toLowerCase();
  if (!LANGUAGE_SET.has(language)) throw new PlatformError(400, 'Langue invalide', 'INVALID_INPUT');
  const durationSeconds = Number(input.durationSeconds);
  if (!Number.isSafeInteger(durationSeconds) || durationSeconds < 60 || durationSeconds > 21600) {
    throw new PlatformError(400, 'La durée doit être comprise entre 60 et 21600 secondes', 'INVALID_INPUT');
  }
  const startsAt = mode === 'SCHEDULED' ? new Date(input.startsAt) : null;
  if (mode === 'SCHEDULED' && (!input.startsAt || !Number.isFinite(startsAt.getTime()) || startsAt.getTime() < Date.now() + 60000)) {
    throw new PlatformError(400, 'Un créneau futur valide est requis', 'INVALID_INPUT');
  }
  const specialtyId = input.specialty == null || input.specialty === '' ? null : String(input.specialty).toLowerCase();
  if (specialtyId && !['medical', 'legal', 'business', 'support'].includes(specialtyId)) {
    throw new PlatformError(400, 'Spécialité invalide', 'INVALID_INPUT');
  }
  const result = await db.transaction(async (tx) => {
    const profile = await tx.get(
      'SELECT p.rate_minor,p.currency FROM interpreter_profiles p WHERE p.user_id=? AND p.approval_status=?',
      [interpreterId, 'APPROVED']
    );
    if (!profile) throw new PlatformError(404, 'Interprète indisponible', 'INTERPRETER_NOT_FOUND');
    if (mode === 'INSTANT') {
      const presence = await tx.get('SELECT status,heartbeat_at FROM agent_presence WHERE interpreter_id=?', [interpreterId]);
      if (!presence || presence.status !== 'ONLINE' || Date.now() - new Date(presence.heartbeat_at).getTime() > 45000) {
        throw new PlatformError(409, 'Cet interprète n’est pas disponible en direct', 'INTERPRETER_OFFLINE');
      }
    } else {
      const slot = await tx.get(
        `SELECT id FROM availability_slots WHERE interpreter_id=? AND status='AVAILABLE'
         AND starts_at<=? AND ends_at>=? LIMIT 1`,
        [interpreterId, startsAt.toISOString(), new Date(startsAt.getTime() + durationSeconds * 1000).toISOString()]
      );
      if (!slot) throw new PlatformError(409, 'Créneau indisponible', 'SLOT_UNAVAILABLE');
    }
    const rate = toMinorUnits(profile.rate_minor, 'rateMinor');
    const estimated = calculateSessionCharge(rate, durationSeconds);
    const id = crypto.randomUUID();
    await tx.run(
      `INSERT INTO session_intents
       (id,client_id,interpreter_id,mode,language_code,specialty_id,starts_at,duration_seconds,rate_minor,estimated_minor,currency)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [id, clientId, interpreterId, mode, language, specialtyId, startsAt ? startsAt.toISOString() : null,
        durationSeconds, rate.toString(), estimated.toString(), profile.currency]
    );
    await writeAudit(tx, clientId, 'SESSION_INTENT_CREATED', 'intent', id, { mode, interpreterId, estimatedMinor: estimated.toString() });
    return {
      id,
      interpreterId,
      mode,
      language,
      startsAt: startsAt ? startsAt.toISOString() : null,
      durationSeconds,
      rateMinor: rate.toString(),
      estimatedMinor: estimated.toString(),
      currency: profile.currency,
      status: 'OPEN',
    };
  });
  return result;
}

async function checkout(clientId, intentId) {
  return db.transaction(async (tx) => {
    const lock = db.isPostgres ? ' FOR UPDATE' : '';
    const intent = await tx.get(`SELECT * FROM session_intents WHERE id=?${lock}`, [intentId]);
    if (!intent || intent.client_id !== clientId) throw new PlatformError(404, 'Intention introuvable', 'INTENT_NOT_FOUND');
    if (intent.status !== 'OPEN') throw new PlatformError(409, 'Cette intention a déjà été validée', 'INTENT_ALREADY_USED');
    const amount = toMinorUnits(intent.estimated_minor, 'estimatedMinor');
    const { available, escrow } = await getWalletAccounts(tx, clientId, intent.currency);
    const availableBalance = toMinorUnits(available.balance_minor, 'availableBalance');
    if (availableBalance < amount) throw new PlatformError(402, 'Solde insuffisant : rechargez le portefeuille avant de réserver', 'INSUFFICIENT_FUNDS');

    const sessionId = crypto.randomUUID();
    const roomToken = jwt.sign({
      type: 'room',
      sessionId,
      clientId,
      interpreterId: intent.interpreter_id,
    }, SESSION_SECRET, { expiresIn: '12h', jwtid: crypto.randomUUID() });
    const roomTokenHash = crypto.createHash('sha256').update(roomToken).digest('hex');
    let state = 'REQUESTED';
    await tx.run(
      `INSERT INTO sessions
       (id,intent_id,client_id,interpreter_id,state,rate_minor,currency,room_token_hash)
       VALUES (?,?,?,?,?,?,?,?)`,
      [sessionId, intent.id, clientId, intent.interpreter_id, state, String(intent.rate_minor), intent.currency, roomTokenHash]
    );
    state = assertSessionTransition(state, 'ESCROW_FUNDED');
    await tx.run('UPDATE sessions SET state=? WHERE id=?', [state, sessionId]);
    await tx.run('UPDATE wallet_accounts SET balance_minor=balance_minor-? WHERE id=?', [amount.toString(), available.id]);
    await tx.run('UPDATE wallet_accounts SET balance_minor=balance_minor+? WHERE id=?', [amount.toString(), escrow.id]);
    await addLedgerEntry(tx, available.id, sessionId, 'ESCROW_FUND', -amount, `escrow-out:${sessionId}`);
    await addLedgerEntry(tx, escrow.id, sessionId, 'ESCROW_FUND', amount, `escrow-in:${sessionId}`);
    await tx.run('UPDATE session_intents SET status=? WHERE id=?', ['CHECKED_OUT', intent.id]);
    if (intent.mode === 'SCHEDULED') {
      await tx.run(
        `UPDATE availability_slots SET status='BOOKED'
         WHERE interpreter_id=? AND status='AVAILABLE' AND starts_at<=? AND ends_at>=?`,
        [intent.interpreter_id, intent.starts_at, new Date(new Date(intent.starts_at).getTime() + Number(intent.duration_seconds) * 1000).toISOString()]
      );
    }
    await writeAudit(tx, clientId, 'SESSION_ESCROW_FUNDED', 'session', sessionId, { amountMinor: amount.toString(), currency: intent.currency });
    return { sessionId, state, roomToken, amountMinor: amount.toString(), currency: intent.currency };
  });
}

async function transitionSession(sessionId, actorId, nextState) {
  return db.transaction(async (tx) => {
    const lock = db.isPostgres ? ' FOR UPDATE' : '';
    const session = await tx.get(`SELECT * FROM sessions WHERE id=?${lock}`, [sessionId]);
    if (!session) throw new PlatformError(404, 'Session introuvable', 'SESSION_NOT_FOUND');
    if (session.interpreter_id !== actorId && session.client_id !== actorId) {
      throw new PlatformError(403, 'Accès refusé', 'FORBIDDEN');
    }
    const state = assertSessionTransition(session.state, nextState);
    if (nextState === 'RINGING' && session.interpreter_id !== actorId) {
      throw new PlatformError(403, 'Seul l’interprète peut accepter l’appel', 'FORBIDDEN');
    }
    if (nextState === 'IN_PROGRESS') {
      await tx.run('UPDATE sessions SET state=?,started_at=? WHERE id=?', [state, new Date().toISOString(), sessionId]);
      await tx.run('UPDATE agent_presence SET status=?,heartbeat_at=? WHERE interpreter_id=?', ['BUSY', new Date().toISOString(), session.interpreter_id]);
    } else {
      await tx.run('UPDATE sessions SET state=? WHERE id=?', [state, sessionId]);
    }
    await writeAudit(tx, actorId, `SESSION_${state}`, 'session', sessionId, { previousState: session.state });
    return { sessionId, state };
  });
}

async function extendEscrow(clientId, sessionId, input) {
  const amount = toMinorUnits(input.amountMinor, 'amountMinor');
  if (amount <= 0n) throw new PlatformError(400, 'Le montant doit être supérieur à zéro', 'INVALID_INPUT');
  const idempotencyKey = assertIdempotencyKey(input.idempotencyKey);
  return db.transaction(async (tx) => {
    const lock = db.isPostgres ? ' FOR UPDATE' : '';
    const session = await tx.get(`SELECT * FROM sessions WHERE id=?${lock}`, [sessionId]);
    if (!session || session.client_id !== clientId) throw new PlatformError(404, 'Session introuvable', 'SESSION_NOT_FOUND');
    if (!['ESCROW_FUNDED', 'RINGING', 'IN_PROGRESS'].includes(session.state)) {
      throw new PlatformError(409, 'La session n’accepte plus de fonds', 'SESSION_CLOSED');
    }
    const { available, escrow } = await getWalletAccounts(tx, clientId, session.currency);
    if (toMinorUnits(available.balance_minor, 'availableBalance') < amount) {
      throw new PlatformError(402, 'Solde insuffisant', 'INSUFFICIENT_FUNDS');
    }
    await tx.run('UPDATE wallet_accounts SET balance_minor=balance_minor-? WHERE id=?', [amount.toString(), available.id]);
    await tx.run('UPDATE wallet_accounts SET balance_minor=balance_minor+? WHERE id=?', [amount.toString(), escrow.id]);
    await addLedgerEntry(tx, available.id, sessionId, 'ESCROW_TOPUP', -amount, `escrow-topup-out:${idempotencyKey}`);
    await addLedgerEntry(tx, escrow.id, sessionId, 'ESCROW_TOPUP', amount, `escrow-topup-in:${idempotencyKey}`);
    await writeAudit(tx, clientId, 'SESSION_ESCROW_EXTENDED', 'session', sessionId, { amountMinor: amount.toString() });
    return { sessionId, addedMinor: amount.toString(), currency: session.currency };
  });
}

async function completeSession(actorId, sessionId) {
  return db.transaction(async (tx) => {
    const lock = db.isPostgres ? ' FOR UPDATE' : '';
    const session = await tx.get(`SELECT * FROM sessions WHERE id=?${lock}`, [sessionId]);
    if (!session) throw new PlatformError(404, 'Session introuvable', 'SESSION_NOT_FOUND');
    if (session.client_id !== actorId && session.interpreter_id !== actorId) {
      throw new PlatformError(403, 'Accès refusé', 'FORBIDDEN');
    }
    if (session.state === 'COMPLETED') return buildRecap(tx, session);
    if (session.state !== 'IN_PROGRESS' || !session.started_at) {
      throw new PlatformError(409, 'Seule une session en cours peut être clôturée', 'INVALID_SESSION_STATE');
    }
    const durationSeconds = Math.max(0, Math.floor((Date.now() - new Date(session.started_at).getTime()) / 1000));
    const gross = calculateSessionCharge(session.rate_minor, durationSeconds);
    const split = splitCommission(gross, COMMISSION_BASIS_POINTS);
    const { escrow } = await getWalletAccounts(tx, session.client_id, session.currency);
    const escrowed = await tx.get(
      `SELECT COALESCE(SUM(amount_minor),0) AS held FROM ledger_entries
       WHERE account_id=? AND session_id=? AND amount_minor>0 AND entry_type IN ('ESCROW_FUND','ESCROW_TOPUP')`,
      [escrow.id, sessionId]
    );
    const held = toMinorUnits(escrowed.held, 'escrowedAmount');
    if (held < gross) {
      throw new PlatformError(402, 'Séquestre insuffisant : la session doit être rechargée avant clôture', 'ESCROW_INSUFFICIENT');
    }
    const unused = held - gross;
    const { available } = await getWalletAccounts(tx, session.client_id, session.currency);
    const { available: interpreterAvailable } = await getWalletAccounts(tx, session.interpreter_id, session.currency);
    if (!interpreterAvailable) throw new Error('Interpreter wallet is not initialized');
    const platformId = `platform-revenue-${session.currency}`;
    await tx.run(
      `INSERT INTO wallet_accounts (id,user_id,currency,account_type,balance_minor)
       VALUES (?,NULL,?,'PLATFORM',0) ON CONFLICT (id) DO NOTHING`,
      [platformId, session.currency]
    );
    const platformAccount = await tx.get('SELECT * FROM wallet_accounts WHERE id=?', [platformId]);

    await tx.run('UPDATE wallet_accounts SET balance_minor=balance_minor-? WHERE id=?', [held.toString(), escrow.id]);
    if (unused > 0n) await tx.run('UPDATE wallet_accounts SET balance_minor=balance_minor+? WHERE id=?', [unused.toString(), available.id]);
    if (split.interpreterMinor > 0n) {
      await tx.run('UPDATE wallet_accounts SET balance_minor=balance_minor+? WHERE id=?', [split.interpreterMinor.toString(), interpreterAvailable.id]);
    }
    if (split.commissionMinor > 0n) {
      await tx.run('UPDATE wallet_accounts SET balance_minor=balance_minor+? WHERE id=?', [split.commissionMinor.toString(), platformAccount.id]);
    }
    await addLedgerEntry(tx, escrow.id, sessionId, 'SESSION_SETTLEMENT', -held, `settlement-escrow:${sessionId}`);
    if (unused > 0n) await addLedgerEntry(tx, available.id, sessionId, 'ESCROW_REFUND', unused, `settlement-refund:${sessionId}`);
    if (split.interpreterMinor > 0n) await addLedgerEntry(tx, interpreterAvailable.id, sessionId, 'INTERPRETER_EARNINGS', split.interpreterMinor, `settlement-interpreter:${sessionId}`);
    if (split.commissionMinor > 0n) await addLedgerEntry(tx, platformAccount.id, sessionId, 'PLATFORM_COMMISSION', split.commissionMinor, `settlement-platform:${sessionId}`);
    const state = assertSessionTransition(session.state, 'COMPLETED');
    await tx.run(
      `UPDATE sessions SET state=?,ended_at=?,duration_seconds=?,gross_minor=?,commission_minor=?,interpreter_minor=?
       WHERE id=?`,
      [state, new Date().toISOString(), durationSeconds, gross.toString(), split.commissionMinor.toString(),
        split.interpreterMinor.toString(), sessionId]
    );
    await tx.run('UPDATE agent_presence SET status=?,heartbeat_at=? WHERE interpreter_id=?', ['ONLINE', new Date().toISOString(), session.interpreter_id]);
    await writeAudit(tx, actorId, 'SESSION_COMPLETED', 'session', sessionId, {
      durationSeconds, grossMinor: gross.toString(), commissionMinor: split.commissionMinor.toString(),
      interpreterMinor: split.interpreterMinor.toString(),
    });
    const completed = await tx.get('SELECT * FROM sessions WHERE id=?', [sessionId]);
    return buildRecap(tx, completed);
  });
}

async function buildRecap(tx, session) {
  const review = await tx.get('SELECT rating,comment FROM reviews WHERE session_id=?', [session.id]);
  return {
    sessionId: session.id,
    state: session.state,
    durationSeconds: Number(session.duration_seconds),
    grossMinor: String(session.gross_minor),
    commissionMinor: String(session.commission_minor),
    interpreterMinor: String(session.interpreter_minor),
    currency: session.currency,
    review: review || null,
  };
}

async function submitReview(clientId, sessionId, input) {
  const rating = Number(input.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new PlatformError(400, 'La note doit être comprise entre 1 et 5', 'INVALID_INPUT');
  const comment = input.comment == null ? '' : assertText(String(input.comment), 'Commentaire', 0, 2000);
  return db.transaction(async (tx) => {
    const session = await tx.get('SELECT * FROM sessions WHERE id=?', [sessionId]);
    if (!session || session.client_id !== clientId) throw new PlatformError(404, 'Session introuvable', 'SESSION_NOT_FOUND');
    if (session.state !== 'COMPLETED') throw new PlatformError(409, 'Une session terminée est nécessaire pour laisser un avis', 'SESSION_NOT_COMPLETED');
    const id = crypto.randomUUID();
    await tx.run(
      'INSERT INTO reviews (id,session_id,client_id,interpreter_id,rating,comment) VALUES (?,?,?,?,?,?)',
      [id, sessionId, clientId, session.interpreter_id, rating, comment]
    );
    await tx.run(
      'UPDATE interpreter_profiles SET rating_sum=rating_sum+?,rating_count=rating_count+1 WHERE user_id=?',
      [rating, session.interpreter_id]
    );
    await writeAudit(tx, clientId, 'SESSION_REVIEWED', 'session', sessionId, { rating });
    return { id, sessionId, rating, comment };
  });
}

async function setPresence(interpreterId, status) {
  const normalized = String(status || '').toUpperCase();
  if (!['ONLINE', 'BUSY', 'OFFLINE'].includes(normalized)) throw new PlatformError(400, 'Statut de présence invalide', 'INVALID_INPUT');
  const profile = await db.get('SELECT user_id FROM interpreter_profiles WHERE user_id=?', [interpreterId]);
  if (!profile) throw new PlatformError(404, 'Profil interprète introuvable', 'PROFILE_NOT_FOUND');
  await db.run(
    `INSERT INTO agent_presence (interpreter_id,status,heartbeat_at) VALUES (?,?,?)
     ON CONFLICT (interpreter_id) DO UPDATE SET status=excluded.status,heartbeat_at=excluded.heartbeat_at`,
    [interpreterId, normalized, new Date().toISOString()]
  );
  return { status: normalized, heartbeatAt: new Date().toISOString() };
}

async function setAvailability(interpreterId, slots) {
  if (!Array.isArray(slots) || slots.length < 1 || slots.length > 100) {
    throw new PlatformError(400, 'Fournissez entre 1 et 100 créneaux', 'INVALID_INPUT');
  }
  const normalized = slots.map((slot) => {
    const startsAt = new Date(slot.startsAt);
    const endsAt = new Date(slot.endsAt);
    if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime())
      || startsAt.getTime() < Date.now() + 60000 || endsAt.getTime() <= startsAt.getTime()
      || endsAt.getTime() - startsAt.getTime() > 8 * 60 * 60 * 1000) {
      throw new PlatformError(400, 'Chaque créneau doit être futur, valide et durer au maximum 8 heures', 'INVALID_INPUT');
    }
    return { startsAt, endsAt };
  }).sort((a, b) => a.startsAt - b.startsAt);
  for (let index = 1; index < normalized.length; index += 1) {
    if (normalized[index].startsAt < normalized[index - 1].endsAt) {
      throw new PlatformError(400, 'Les créneaux ne doivent pas se chevaucher', 'INVALID_INPUT');
    }
  }
  return db.transaction(async (tx) => {
    const profile = await tx.get('SELECT user_id FROM interpreter_profiles WHERE user_id=?', [interpreterId]);
    if (!profile) throw new PlatformError(404, 'Profil interprète introuvable', 'PROFILE_NOT_FOUND');
    for (const slot of normalized) {
      const overlap = await tx.get(
        `SELECT id FROM availability_slots
         WHERE interpreter_id=? AND status IN ('AVAILABLE','BOOKED') AND starts_at<? AND ends_at>? LIMIT 1`,
        [interpreterId, slot.endsAt.toISOString(), slot.startsAt.toISOString()]
      );
      if (overlap) throw new PlatformError(409, 'Un créneau chevauche une disponibilité existante', 'SLOT_CONFLICT');
      await tx.run(
        'INSERT INTO availability_slots (id,interpreter_id,starts_at,ends_at) VALUES (?,?,?,?)',
        [crypto.randomUUID(), interpreterId, slot.startsAt.toISOString(), slot.endsAt.toISOString()]
      );
    }
    await writeAudit(tx, interpreterId, 'AVAILABILITY_UPDATED', 'interpreter', interpreterId, { count: normalized.length });
    return normalized.map((slot) => ({ startsAt: slot.startsAt.toISOString(), endsAt: slot.endsAt.toISOString() }));
  });
}

async function listAvailability(interpreterId) {
  return db.all(
    `SELECT id,starts_at,ends_at,status FROM availability_slots
     WHERE interpreter_id=? AND starts_at>=? ORDER BY starts_at ASC LIMIT 100`,
    [interpreterId, new Date().toISOString()]
  );
}

async function approveInterpreter(actorId, interpreterId, approvalStatus) {
  const status = String(approvalStatus || '').toUpperCase();
  if (!['APPROVED', 'REJECTED'].includes(status)) throw new PlatformError(400, 'Décision invalide', 'INVALID_INPUT');
  return db.transaction(async (tx) => {
    const profile = await tx.get('SELECT user_id FROM interpreter_profiles WHERE user_id=?', [interpreterId]);
    if (!profile) throw new PlatformError(404, 'Profil interprète introuvable', 'PROFILE_NOT_FOUND');
    await tx.run('UPDATE interpreter_profiles SET approval_status=? WHERE user_id=?', [status, interpreterId]);
    await writeAudit(tx, actorId, 'INTERPRETER_REVIEWED', 'interpreter', interpreterId, { approvalStatus: status });
    return { interpreterId, approvalStatus: status };
  });
}

async function listDashboard(user) {
  if (user.role === 'CLIENT') {
    const wallets = await db.all('SELECT currency,account_type,balance_minor FROM wallet_accounts WHERE user_id=?', [user.id]);
    const sessions = await db.all(
      `SELECT id,state,interpreter_id,currency,gross_minor,created_at,started_at,ended_at
       FROM sessions WHERE client_id=? ORDER BY created_at DESC LIMIT 100`,
      [user.id]
    );
    return { wallets, sessions };
  }
  if (user.role === 'INTERPRETER') {
    const profile = await db.get('SELECT * FROM interpreter_profiles WHERE user_id=?', [user.id]);
    const presence = await db.get('SELECT * FROM agent_presence WHERE interpreter_id=?', [user.id]);
    const wallets = await db.all('SELECT currency,balance_minor FROM wallet_accounts WHERE user_id=? AND account_type=?', [user.id, 'AVAILABLE']);
    const sessions = await db.all(
      `SELECT id,state,client_id,currency,gross_minor,created_at,started_at,ended_at
       FROM sessions WHERE interpreter_id=? ORDER BY created_at DESC LIMIT 100`,
      [user.id]
    );
    return { profile, presence, wallets, sessions };
  }
  if (user.role === 'ENTERPRISE') {
    const enterprise = await db.get(
      `SELECT e.id,e.name FROM enterprises e JOIN enterprise_members m ON m.enterprise_id=e.id
       WHERE m.user_id=? ORDER BY e.created_at LIMIT 1`,
      [user.id]
    );
    if (!enterprise) return { enterprise: null, members: [], sessions: [] };
    const members = await db.all('SELECT user_id,department_code FROM enterprise_members WHERE enterprise_id=?', [enterprise.id]);
    return { enterprise, members, sessions: [] };
  }
  const pending = await db.all(
    `SELECT u.id,u.handle,p.bio,p.rate_minor,p.currency,p.approval_status
     FROM interpreter_profiles p JOIN platform_users u ON u.id=p.user_id
     WHERE p.approval_status='PENDING' ORDER BY u.created_at ASC`,
    []
  );
  const active = await db.all(
    `SELECT id,client_id,interpreter_id,state,started_at,created_at
     FROM sessions WHERE state IN ('RINGING','IN_PROGRESS') ORDER BY created_at ASC`,
    []
  );
  const audit = await db.all(
    'SELECT id,actor_id,action,target_type,target_id,entry_hash,created_at FROM audit_log ORDER BY id DESC LIMIT 100',
    []
  );
  return { pendingInterpreters: pending, activeSessions: active, audit };
}

async function getRecap(userId, sessionId) {
  const session = await db.get('SELECT * FROM sessions WHERE id=?', [sessionId]);
  if (!session || (session.client_id !== userId && session.interpreter_id !== userId)) {
    throw new PlatformError(404, 'Récapitulatif introuvable', 'SESSION_NOT_FOUND');
  }
  const review = await db.get('SELECT rating,comment FROM reviews WHERE session_id=?', [sessionId]);
  return {
    sessionId,
    state: session.state,
    durationSeconds: Number(session.duration_seconds),
    grossMinor: String(session.gross_minor),
    commissionMinor: String(session.commission_minor),
    interpreterMinor: String(session.interpreter_minor),
    currency: session.currency,
    review: review || null,
  };
}

async function getRoomState(userId, sessionId) {
  const session = await db.get(
    `SELECT id,state,client_id,interpreter_id,currency,rate_minor,duration_seconds,started_at,ended_at
     FROM sessions WHERE id=?`,
    [sessionId]
  );
  if (!session || (session.client_id !== userId && session.interpreter_id !== userId)) {
    throw new PlatformError(404, 'Salle introuvable', 'SESSION_NOT_FOUND');
  }
  return {
    sessionId: session.id,
    state: session.state,
    currency: session.currency,
    rateMinor: String(session.rate_minor),
    plannedDurationSeconds: Number(session.duration_seconds),
    startedAt: session.started_at,
    endedAt: session.ended_at,
  };
}

async function authorizeRoomToken(decoded, token) {
  const session = await db.get('SELECT * FROM sessions WHERE id=?', [decoded.sessionId]);
  if (!session || session.client_id !== decoded.clientId || session.interpreter_id !== decoded.interpreterId) {
    throw new PlatformError(401, 'Jeton de salle invalide', 'INVALID_ROOM_TOKEN');
  }
  const expected = Buffer.from(session.room_token_hash, 'hex');
  const actual = crypto.createHash('sha256').update(token).digest();
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    throw new PlatformError(401, 'Jeton de salle invalide', 'INVALID_ROOM_TOKEN');
  }
  const userId = decoded.clientId === decoded.interpreterId ? null : decoded.clientId;
  const candidate = await db.get('SELECT id,handle,role FROM platform_users WHERE id=?', [userId]);
  const interpreter = await db.get('SELECT id,handle,role FROM platform_users WHERE id=?', [decoded.interpreterId]);
  const client = await db.get('SELECT id,handle,role FROM platform_users WHERE id=?', [decoded.clientId]);
  if (!candidate || !interpreter || !client) throw new PlatformError(401, 'Utilisateur de salle introuvable', 'INVALID_ROOM_TOKEN');
  return {
    id: userId,
    handle: candidate.handle,
    role: candidate.role,
    sessionId: session.id,
    roomPeers: [client.id, interpreter.id],
  };
}

async function listMessages(userId, sessionId) {
  const session = await db.get('SELECT client_id,interpreter_id FROM sessions WHERE id=?', [sessionId]);
  if (!session || (session.client_id !== userId && session.interpreter_id !== userId)) {
    throw new PlatformError(404, 'Salle introuvable', 'SESSION_NOT_FOUND');
  }
  return db.all(
    `SELECT m.id,m.sender_id,u.handle,m.body,m.created_at FROM session_messages m
     JOIN platform_users u ON u.id=m.sender_id WHERE m.session_id=? ORDER BY m.id ASC LIMIT 500`,
    [sessionId]
  );
}

async function postMessage(userId, sessionId, body) {
  const text = assertText(body, 'Message', 1, 4000);
  const session = await db.get('SELECT client_id,interpreter_id,state FROM sessions WHERE id=?', [sessionId]);
  if (!session || (session.client_id !== userId && session.interpreter_id !== userId)) {
    throw new PlatformError(404, 'Salle introuvable', 'SESSION_NOT_FOUND');
  }
  if (session.state === 'COMPLETED') throw new PlatformError(409, 'La session est terminée', 'SESSION_CLOSED');
  await db.run('INSERT INTO session_messages (session_id,sender_id,body) VALUES (?,?,?)', [sessionId, userId, text]);
  return { saved: true };
}

async function saveNote(userId, sessionId, body) {
  const text = body == null ? '' : assertText(String(body), 'Note', 0, 10000);
  const session = await db.get('SELECT client_id,interpreter_id FROM sessions WHERE id=?', [sessionId]);
  if (!session || (session.client_id !== userId && session.interpreter_id !== userId)) {
    throw new PlatformError(404, 'Salle introuvable', 'SESSION_NOT_FOUND');
  }
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO session_notes (session_id,user_id,body,updated_at) VALUES (?,?,?,?)
     ON CONFLICT (session_id,user_id) DO UPDATE SET body=excluded.body,updated_at=excluded.updated_at`,
    [sessionId, userId, text, now]
  );
  return { saved: true, updatedAt: now };
}

async function getNote(userId, sessionId) {
  const session = await db.get('SELECT client_id,interpreter_id FROM sessions WHERE id=?', [sessionId]);
  if (!session || (session.client_id !== userId && session.interpreter_id !== userId)) {
    throw new PlatformError(404, 'Salle introuvable', 'SESSION_NOT_FOUND');
  }
  const note = await db.get('SELECT body,updated_at FROM session_notes WHERE session_id=? AND user_id=?', [sessionId, userId]);
  return note || { body: '', updated_at: null };
}

function verifyRoomToken(token) {
  try {
    const decoded = jwt.verify(token, SESSION_SECRET);
    if (!decoded || decoded.type !== 'room' || !decoded.sessionId || !decoded.clientId || !decoded.interpreterId) {
      throw new Error('invalid room token');
    }
    return decoded;
  } catch (error) {
    throw new PlatformError(401, 'Jeton de salle invalide ou expiré', 'INVALID_ROOM_TOKEN');
  }
}

module.exports = {
  PlatformError,
  initialize,
  register,
  login,
  searchInterpreters,
  createIntent,
  simulateTopup,
  checkout,
  transitionSession,
  extendEscrow,
  completeSession,
  submitReview,
  setPresence,
  setAvailability,
  listAvailability,
  approveInterpreter,
  listDashboard,
  getRecap,
  getRoomState,
  authorizeRoomToken,
  listMessages,
  postMessage,
  saveNote,
  getNote,
  verifyRoomToken,
};
