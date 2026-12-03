'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const root = path.resolve(__dirname, '..');
const sqlite = new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys=ON');

const legacyDb = {
  async run(sql, params) {
    const statement = String(sql).trim();
    if (/^(BEGIN|COMMIT|ROLLBACK|PRAGMA|CREATE|ALTER)\b/i.test(statement)) {
      sqlite.exec(statement);
      return { id: 0, changes: 0 };
    }
    const result = sqlite.prepare(statement).run(...(params || []));
    return { id: Number(result.lastInsertRowid || 0), changes: Number(result.changes || 0) };
  },
  async get(sql, params) {
    return sqlite.prepare(sql).get(...(params || []));
  },
  async all(sql, params) {
    return sqlite.prepare(sql).all(...(params || []));
  },
};

const testBcrypt = {
  async hash(password) {
    return crypto.scryptSync(String(password), 'balart-platform-e2e', 32).toString('hex');
  },
  async compare(password, hash) {
    const actual = crypto.scryptSync(String(password), 'balart-platform-e2e', 32);
    const expected = Buffer.from(String(hash), 'hex');
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  },
};

const testJwt = {
  sign(payload, secret, options) {
    const now = Math.floor(Date.now() / 1000);
    const lifetime = String((options && options.expiresIn) || '1h').match(/^(\d+)([smhd])$/);
    const unitSeconds = { s: 1, m: 60, h: 3600, d: 86400 };
    const claims = Object.assign({}, payload, {
      iat: now,
      exp: now + Number(lifetime[1]) * unitSeconds[lifetime[2]],
    });
    if (options && options.jwtid) claims.jti = options.jwtid;
    const encoded = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const signature = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
    return encoded + '.' + signature;
  },
  verify(token, secret) {
    const parts = String(token).split('.');
    if (parts.length !== 2) throw new Error('invalid token');
    const expected = crypto.createHmac('sha256', secret).update(parts[0]).digest();
    const actual = Buffer.from(parts[1], 'base64url');
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) {
      throw new Error('invalid signature');
    }
    const claims = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (!claims.exp || claims.exp <= Math.floor(Date.now() / 1000)) throw new Error('expired token');
    return claims;
  },
};

process.env.DATABASE_URL = '';
process.env.NODE_ENV = 'test';
process.env.PAYMENT_MODE = 'sandbox';
process.env.ENABLE_PAYMENT_SIMULATION = 'true';
process.env.JWT_SECRET = 'balart-platform-e2e-secret';
process.env.TURN_URL = '';
process.env.TURN_URLS = '';
process.env.TURN_USERNAME = '';
process.env.TURN_CREDENTIAL = '';
delete process.env.PLATFORM_ADMIN_EMAIL;
delete process.env.PLATFORM_ADMIN_HANDLE;
delete process.env.PLATFORM_ADMIN_PASSWORD;

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'bcryptjs') return testBcrypt;
  if (request === 'jsonwebtoken') return testJwt;
  if (request === './db' && parent && path.resolve(parent.filename) === path.join(root, 'platform-db.js')) {
    return legacyDb;
  }
  return originalLoad.call(this, request, parent, isMain);
};

const platform = require('../platform-service');
const platformDb = require('../platform-db');

async function runJourney() {
  const indexHtml = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
  assert.match(indexHtml, /id="marketplace-view"/);
  const marketplaceJs = fs.readFileSync(path.join(root, 'public', 'marketplace.js'), 'utf8');
  assert.match(marketplaceJs, /id="quick-search"/);
  assert.match(marketplaceJs, /value="MONCASH"/);
  assert.match(marketplaceJs, /value="NATCASH"/);
  assert.match(marketplaceJs, /rtc-config/);
  assert.match(marketplaceJs, /resume-pin/);
  assert.match(marketplaceJs, /receiptHash/);

  await platform.initialize();

  const client = await platform.register({
    handle: 'e2e_client',
    email: 'e2e-client@example.test',
    password: 'ClientPassword42!',
    role: 'CLIENT',
    currency: 'USD',
  });
  const clientLogin = await platform.login({ login: client.email, password: 'ClientPassword42!' });
  assert.equal(clientLogin.user.id, client.id);
  const interpreter = await platform.register({
    handle: 'e2e_interpreter',
    email: 'e2e-interpreter@example.test',
    password: 'InterpreterPassword42!',
    role: 'INTERPRETER',
    currency: 'USD',
    rateMinor: '2500',
    languages: ['en', 'fr'],
    specialties: ['medical'],
    bio: 'Interprète de test pour le parcours complet.',
  });

  const adminId = crypto.randomUUID();
  await platformDb.run(
    'INSERT INTO platform_users (id,handle,email,password_hash,role,status) VALUES (?,?,?,?,?,?)',
    [adminId, 'e2e_admin', 'e2e-admin@example.test', 'test-hash', 'ADMIN', 'ACTIVE']
  );
  await platform.approveInterpreter(adminId, interpreter.id, 'APPROVED');
  await platform.setPresence(interpreter.id, 'ONLINE');

  const agents = await platform.searchInterpreters({
    sourceLanguage: 'en',
    language: 'fr',
    specialty: 'medical',
    online: 'true',
  });
  assert.equal(agents.length, 1);
  assert.equal(agents[0].id, interpreter.id);

  const intentId = crypto.randomUUID();
  const intent = await platform.createIntent(client.id, {
    intentId,
    interpreterId: interpreter.id,
    mode: 'INSTANT_OPI',
    sourceLanguage: 'en',
    language: 'fr',
    specialty: 'medical',
    durationSeconds: 600,
  });
  assert.equal((await platform.getIntent(client.id, intentId)).sourceLanguage, 'en');

  const topup = await platform.simulateTopup(client.id, {
    amountMinor: intent.estimatedMinor,
    currency: intent.currency,
    provider: 'MONCASH',
    idempotencyKey: 'e2e-topup-' + crypto.randomUUID(),
  });
  assert.equal(topup.modeLabel, '[SANDBOX / TEST MODE]');
  assert.equal(topup.provider, 'MONCASH_SANDBOX');
  const natcashTopup = await platform.simulateTopup(client.id, {
    amountMinor: '1',
    currency: intent.currency,
    provider: 'NATCASH',
    idempotencyKey: 'e2e-natcash-' + crypto.randomUUID(),
  });
  assert.equal(natcashTopup.provider, 'NATCASH_SANDBOX');
  await assert.rejects(
    platform.simulateTopup(client.id, {
      amountMinor: intent.estimatedMinor,
      currency: intent.currency,
      provider: 'UNKNOWN',
      idempotencyKey: 'e2e-invalid-provider-' + crypto.randomUUID(),
    }),
    /Moyen de paiement sandbox invalide/
  );

  const checkout = await platform.checkout(client.id, intentId);
  assert.equal(checkout.state, 'ESCROW_FUNDED');
  assert.ok(checkout.roomToken);
  assert.match(checkout.resumePin, /^\d{6}$/);
  assert.equal((await platform.getSessionResumePin(interpreter.id, checkout.sessionId)).resumePin, checkout.resumePin);
  await assert.rejects(platform.resumeRoom(client.id, checkout.sessionId, '000000'), /PIN de reprise invalide/);
  await assert.rejects(platform.getSessionResumePin(adminId, checkout.sessionId), /Session introuvable/);

  await assert.rejects(
    platform.transitionSession(checkout.sessionId, interpreter.id, 'IN_PROGRESS'),
    /Illegal session state transition/
  );
  await platform.transitionSession(checkout.sessionId, interpreter.id, 'RINGING');
  await platform.transitionSession(checkout.sessionId, interpreter.id, 'IN_PROGRESS');
  const roomToken = await platform.issueRoomToken(client.id, checkout.sessionId);
  const roomClaims = platform.verifyRoomToken(roomToken.roomToken);
  const roomUser = await platform.authorizeRoomToken(roomClaims, roomToken.roomToken);
  assert.equal(roomUser.sessionId, checkout.sessionId);
  assert.equal((await platform.getRoomState(client.id, checkout.sessionId)).state, 'IN_PROGRESS');
  const startedAt = (await platform.getRoomState(client.id, checkout.sessionId)).startedAt;
  const resumedRoom = await platform.resumeRoom(client.id, checkout.sessionId, checkout.resumePin);
  assert.ok(resumedRoom.roomToken);
  assert.equal((await platform.getRoomState(client.id, checkout.sessionId)).startedAt, startedAt);

  const fallbackRtc = await platform.getRtcConfiguration(client.id, checkout.sessionId);
  await assert.rejects(platform.getRtcConfiguration(adminId, checkout.sessionId), /Salle introuvable/);
  assert.deepEqual(fallbackRtc.iceServers.map((server) => server.urls), [
    'stun:stun.l.google.com:19302',
    'stun:stun1.l.google.com:19302',
  ]);
  process.env.TURN_URL = 'turn:turn.example.test:3478';
  process.env.TURN_USERNAME = 'e2e-user';
  process.env.TURN_CREDENTIAL = 'e2e-credential';
  const turnRtc = await platform.getRtcConfiguration(interpreter.id, checkout.sessionId);
  assert.equal(turnRtc.iceServers[2].urls[0], 'turn:turn.example.test:3478');
  assert.equal(turnRtc.iceServers[2].username, 'e2e-user');
  assert.equal(turnRtc.iceServers[2].credential, 'e2e-credential');
  process.env.TURN_CREDENTIAL = '';
  await assert.rejects(platform.getRtcConfiguration(client.id, checkout.sessionId), /Configuration TURN incomplète/);
  process.env.TURN_CREDENTIAL = 'e2e-credential';
  process.env.TURN_URL = 'https://not-a-turn-server.example.test';
  await assert.rejects(platform.getRtcConfiguration(client.id, checkout.sessionId), /Configuration TURN incomplète/);
  process.env.TURN_URL = '';
  process.env.TURN_USERNAME = '';
  process.env.TURN_CREDENTIAL = '';

  await platform.postMessage(client.id, checkout.sessionId, 'Test de chat persistant.');
  assert.equal((await platform.listMessages(interpreter.id, checkout.sessionId)).length, 1);
  await platform.saveNote(client.id, checkout.sessionId, 'Note privée de test.');
  assert.equal((await platform.getNote(client.id, checkout.sessionId)).body, 'Note privée de test.');

  await new Promise((resolve) => setTimeout(resolve, 1100));
  await platform.completeSession(interpreter.id, checkout.sessionId);
  const recap = await platform.getRecap(client.id, checkout.sessionId);
  assert.equal(recap.state, 'COMPLETED');
  assert.ok(BigInt(recap.grossMinor) > 0n);
  assert.equal(
    BigInt(recap.commissionMinor) + BigInt(recap.interpreterMinor),
    BigInt(recap.grossMinor)
  );
  assert.equal(recap.paymentModeLabel, '[SANDBOX / TEST MODE]');
  assert.match(recap.receiptHash, /^[a-f0-9]{64}$/);
  assert.equal(recap.receiptVerificationId, recap.receiptHash.slice(0, 16).toUpperCase());
  assert.equal((await platform.verifyReceipt(checkout.sessionId, recap.receiptHash)).verified, true);
  assert.equal((await platform.verifyReceipt(checkout.sessionId, '0'.repeat(64))).verified, false);
  await platformDb.run('UPDATE sessions SET gross_minor=? WHERE id=?', [
    (BigInt(recap.grossMinor) + 1n).toString(),
    checkout.sessionId,
  ]);
  assert.equal((await platform.verifyReceipt(checkout.sessionId, recap.receiptHash)).verified, false);
  await platformDb.run('UPDATE sessions SET gross_minor=? WHERE id=?', [recap.grossMinor, checkout.sessionId]);

  await platform.submitReview(client.id, checkout.sessionId, {
    rating: 5,
    comment: 'Parcours d’intégration réussi.',
  });
  const reviewedAgent = await platform.getAgentProfile(interpreter.id);
  assert.equal(reviewedAgent.rating, 5);
  assert.equal(reviewedAgent.ratingCount, 1);
  assert.equal((await platform.listDashboard({ id: client.id, role: 'CLIENT' })).sessions[0].state, 'COMPLETED');

  console.log('Platform service E2E journey passed: home -> checkout -> room -> recap.');
}

runJourney()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    Module._load = originalLoad;
    sqlite.close();
  });
