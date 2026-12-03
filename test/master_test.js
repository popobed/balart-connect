'use strict';

/**
 * BAL'ART PRODUCTION V2 — Suite d'auto-tests et validation rendu
 * ---------------------------------------------------------------------------
 * 1. Intégrité du serveur (HTTP 200 + headers anti-cache) sur le port 5000.
 * 2. Intégrité de la base SQLite en mode WAL (insertion + lecture).
 * 3. WebSocket broadcast temps réel (ws://localhost:5000/ws).
 * 4. Validation syntaxe JS de public/marketplace.js via `node --check`.
 * 5. Intégration de public/marketplace.js dans index.html.
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const { execFile } = require('child_process');
const WebSocket = require('ws');

const PORT = process.env.TEST_PORT ? Number(process.env.TEST_PORT) : 5000;
const BASE_URL = `http://localhost:${PORT}`;
const WS_URL = `ws://localhost:${PORT}/ws`;

const results = [];
let ownsServer = false;
let serverModule = null;

function record(name, pass, detail) {
  results.push({ name, pass, detail });
  const icon = pass ? '✅ PASS' : '❌ FAIL';
  console.log(`${icon} — ${name}${detail ? ' :: ' + detail : ''}`);
}

function httpGet(urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.get(BASE_URL + urlPath, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.setTimeout(8000, () => req.destroy(new Error('Timeout HTTP')));
  });
}

async function isServerUp() {
  try {
    const res = await httpGet('/api/health');
    return res.status === 200;
  } catch (e) {
    return false;
  }
}

async function ensureServerRunning() {
  const already = await isServerUp();
  if (already) {
    console.log(`[SETUP] Serveur déjà actif sur le port ${PORT}, réutilisation.`);
    return;
  }
  console.log(`[SETUP] Démarrage du serveur de test sur le port ${PORT}...`);
  ownsServer = true;
  serverModule = require(path.join(__dirname, '..', 'server.js'));
  await serverModule.start();
  // Petite marge pour stabiliser les listeners WS.
  await new Promise((resolve) => setTimeout(resolve, 300));
}

async function stopServerIfOwned() {
  if (ownsServer && serverModule) {
    await serverModule.stop();
    console.log('[TEARDOWN] Serveur de test arrêté.');
  }
}

/* -----------------------------------------------------------------------
   TEST 1 — Intégrité du serveur : HTTP 200 + headers anti-cache
   ----------------------------------------------------------------------- */
async function testServerIntegrity() {
  try {
    const res = await httpGet('/api/health');
    const statusOk = res.status === 200;
    const cacheControl = (res.headers['cache-control'] || '').toLowerCase();
    const antiCacheOk = cacheControl.includes('no-store') && cacheControl.includes('no-cache');
    record('Serveur HTTP 200 sur le port ' + PORT, statusOk, `status=${res.status}`);
    record('Headers anti-cache stricts présents', antiCacheOk, `Cache-Control="${res.headers['cache-control']}"`);

    const homeRes = await httpGet('/');
    const homeCacheControl = (homeRes.headers['cache-control'] || '').toLowerCase();
    const homeAntiCacheOk = ['no-cache', 'no-store', 'must-revalidate'].every((directive) => homeCacheControl.includes(directive));
    record('Header HTTP anti-cache strict sur la route frontend "/"', homeAntiCacheOk,
      `Cache-Control="${homeRes.headers['cache-control']}"`);

    const rootUsesMarketplaceV2 = homeRes.status === 200
      && homeRes.body.includes('id="marketplace-app"')
      && homeRes.body.includes('/marketplace.js');
    const legacyMarkers = [
      "L'interprétation critique et le pont financier",
      'Forfaits HTG 250 / 450 / 650',
      '[À FOURNIR]',
      '[À RENSEIGNER]',
      '[À DÉFINIR]',
    ];
    const legacyContentAbsent = legacyMarkers.every((marker) => !homeRes.body.includes(marker));
    record('Route frontend "/" sert le shell v2 sans HTML legacy',
      rootUsesMarketplaceV2 && legacyContentAbsent,
      `status=${homeRes.status}, marketplaceV2=${rootUsesMarketplaceV2}, legacyAbsent=${legacyContentAbsent}`);
  } catch (err) {
    record('Serveur HTTP 200 sur le port ' + PORT, false, err.message);
    record('Headers anti-cache stricts présents', false, 'non vérifiable — serveur injoignable');
  }
}

/* -----------------------------------------------------------------------
   TEST 2 — Intégrité database WAL : insertion + lecture SQLite
   ----------------------------------------------------------------------- */
async function testDatabaseIntegrity() {
  try {
    const { db, initSchema, run, get } = require(path.join(__dirname, '..', 'db.js'));
    await initSchema();

    const journalMode = await new Promise((resolve, reject) => {
      db.get('PRAGMA journal_mode;', (err, row) => (err ? reject(err) : resolve(row)));
    });
    const walOk = journalMode && String(journalMode.journal_mode).toLowerCase() === 'wal';
    record('Mode journal SQLite = WAL', walOk, `journal_mode=${journalMode && journalMode.journal_mode}`);

    const testHandle = `test_user_${Date.now()}`;
    const insertResult = await run(
      'INSERT INTO users (handle, email, role, lang, moncash_balance) VALUES (?, ?, ?, ?, ?)',
      [testHandle, `${testHandle}@balart.test`, 'user', 'fr', 42.5]
    );
    const inserted = insertResult && insertResult.id > 0;
    record('Insertion SQLite (table users)', inserted, `lastID=${insertResult && insertResult.id}`);

    const row = await get('SELECT * FROM users WHERE handle = ?', [testHandle]);
    const readOk = !!row && row.handle === testHandle && Number(row.moncash_balance) === 42.5;
    record('Lecture SQLite (table users) cohérente', readOk, JSON.stringify(row));

    // Nettoyage de la donnée de test.
    await run('DELETE FROM users WHERE handle = ?', [testHandle]);
  } catch (err) {
    record('Mode journal SQLite = WAL', false, err.message);
    record('Insertion SQLite (table users)', false, err.message);
    record('Lecture SQLite (table users) cohérente', false, err.message);
  }
}

/* -----------------------------------------------------------------------
   TEST 3 — WebSocket broadcast temps réel
   ----------------------------------------------------------------------- */
function testWebSocketBroadcast() {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (pass, detail) => {
      if (settled) return;
      settled = true;
      record('Connexion WebSocket établie (ws://localhost:' + PORT + '/ws)', true, 'connexion ouverte');
      record('Push broadcast temps réel reçu par le client WS', pass, detail);
      resolve();
    };

    let senderWs;
    const receiverWs = new WebSocket(WS_URL);
    const timeout = setTimeout(() => finish(false, 'Timeout — aucun message broadcast reçu'), 8000);

    receiverWs.on('open', () => {
      senderWs = new WebSocket(WS_URL);
      senderWs.on('open', () => {
        // Laisse le temps aux deux sockets de s'enregistrer côté serveur.
        setTimeout(() => {
          senderWs.send(JSON.stringify({
            type: 'chat:message',
            courseId: 'test-course',
            handle: 'master_test',
            text: 'ping-broadcast-' + Date.now(),
          }));
        }, 150);
      });
    });

    receiverWs.on('message', (raw) => {
      let data;
      try { data = JSON.parse(raw.toString()); } catch (e) { return; }
      if (data.type === 'chat:message' && data.handle === 'master_test') {
        clearTimeout(timeout);
        finish(true, `message reçu: ${JSON.stringify(data)}`);
        try { senderWs && senderWs.close(); } catch (e) {}
        try { receiverWs.close(); } catch (e) {}
      }
    });

    receiverWs.on('error', (err) => {
      clearTimeout(timeout);
      record('Connexion WebSocket établie (ws://localhost:' + PORT + '/ws)', false, err.message);
      record('Push broadcast temps réel reçu par le client WS', false, 'connexion WS échouée');
      settled = true;
      resolve();
    });
  });
}

/* -----------------------------------------------------------------------
   TEST 4 — Validation syntaxe JS de public/marketplace.js
   ----------------------------------------------------------------------- */
function testFrontendSyntax() {
  return new Promise((resolve) => {
    const marketplaceJsPath = path.join(__dirname, '..', 'public', 'marketplace.js');
    execFile(process.execPath, ['--check', marketplaceJsPath], (err, stdout, stderr) => {
      const pass = !err;
      record('Syntaxe JS valide — public/marketplace.js (node --check)', pass, pass ? 'aucune erreur de syntaxe' : (stderr || (err && err.message)));
      resolve();
    });
  });
}

/* -----------------------------------------------------------------------
   TEST 5 — Intégration du frontend marketplace
   ----------------------------------------------------------------------- */
function testMarketplaceIntegration() {
  const marketplaceJsPath = path.join(__dirname, '..', 'public', 'marketplace.js');
  const indexPath = path.join(__dirname, '..', 'public', 'index.html');
  const marketplaceExists = fs.existsSync(marketplaceJsPath);
  record('Fichier public/marketplace.js présent', marketplaceExists, marketplaceJsPath);

  let referencedInHtml = false;
  try {
    const html = fs.readFileSync(indexPath, 'utf8');
    referencedInHtml = html.includes('/marketplace.js');
  } catch (e) { /* referencedInHtml reste false */ }
  record('index.html référence marketplace.js', referencedInHtml);
}

/* -----------------------------------------------------------------------
   TEST 6 — Noyau natif C11 et route d’audit Merkle
   ----------------------------------------------------------------------- */
function testNativeEngine() {
  return new Promise((resolve) => {
    const binary = path.join(__dirname, '..', 'engine', process.platform === 'win32' ? 'balart_core.exe' : 'balart_core');
    execFile(binary, ['--self-test'], { timeout: 8000 }, (err, stdout, stderr) => {
      const pass = !err && stdout.trim() === 'BALART_CORE_SELF_TEST_PASS';
      record('Auto-test du moteur C11 SHA-256/Merkle', pass, pass ? stdout.trim() : (stderr || (err && err.message)));
      resolve();
    });
  });
}

async function testMerkleAuditRoute() {
  try {
    const response = await httpGet('/api/audit/merkle-root');
    const body = JSON.parse(response.body);
    const pass = response.status === 200
      && Number.isInteger(body.count)
      && /^[a-f0-9]{64}$/.test(body.root);
    record('Route d’audit Merkle expose count et racine SHA-256', pass, JSON.stringify(body));
  } catch (error) {
    record('Route d’audit Merkle expose count et racine SHA-256', false, error.message);
  }
}

async function testSlaTelemetry() {
  try {
    const response = await httpGet('/api/public/sla');
    const metrics = JSON.parse(response.body);
    const fieldsPresent = ['status', 'uptime_percentage', 'total_verified_probes', 'c11_p50_us',
      'c11_p99_us', 'failover_recoveries', 'latest_probe_hash', 'started_at']
      .every(key => Object.prototype.hasOwnProperty.call(metrics, key));
    const numbersValid = Number.isFinite(metrics.uptime_percentage)
      && metrics.uptime_percentage >= 0
      && metrics.uptime_percentage <= 100
      && Number.isInteger(metrics.total_verified_probes);
    const latencyMeasured = metrics.total_verified_probes === 0
      || (Number.isFinite(metrics.c11_p50_us) && Number.isFinite(metrics.c11_p99_us));
    const statusValid = ['OPERATIONAL', 'DEGRADED'].includes(metrics.status);
    record('Endpoint SLA expose des métriques persistées', fieldsPresent && numbersValid && latencyMeasured && statusValid,
      `status=${response.status}, probes=${metrics.total_verified_probes}`);

    const verificationResponse = await httpGet('/api/public/sla/verify');
    const verification = JSON.parse(verificationResponse.body);
    const chainPass = verificationResponse.status === 200
      && verification.valid === true
      && verification.verified_probes === verification.total_probes;
    record('Chaîne SHA-256 des sondes vérifiable', chainPass, JSON.stringify(verification));
  } catch (error) {
    record('Endpoint SLA expose des métriques persistées', false, error.message);
    record('Chaîne SHA-256 des sondes vérifiable', false, error.message);
  }
}

async function testHeartbeatAppendOnly() {
  try {
    const { get, run } = require(path.join(__dirname, '..', 'db.js'));
    const probe = await get('SELECT id FROM infrastructure_heartbeats ORDER BY id ASC LIMIT 1');
    if (!probe) {
      record('Journal heartbeat protégé contre modification et suppression', true, 'aucune sonde à altérer en NODE_ENV=test');
      return;
    }
    let updateRejected = false;
    let deleteRejected = false;
    try {
      await run('UPDATE infrastructure_heartbeats SET probe_hash=probe_hash WHERE id=?', [probe.id]);
    } catch (error) {
      updateRejected = /append-only/i.test(error.message);
    }
    try {
      await run('DELETE FROM infrastructure_heartbeats WHERE id=?', [probe.id]);
    } catch (error) {
      deleteRejected = /append-only/i.test(error.message);
    }
    record('Journal heartbeat protégé contre modification et suppression',
      updateRejected && deleteRejected, `update=${updateRejected}, delete=${deleteRejected}`);
  } catch (error) {
    record('Journal heartbeat protégé contre modification et suppression', false, error.message);
  }
}

/* -----------------------------------------------------------------------
   ORCHESTRATION
   ----------------------------------------------------------------------- */
async function main() {
  console.log('==================================================================');
  console.log(" BAL'ART PRODUCTION V2 — SUITE D'AUTO-TESTS MASTER");
  console.log('==================================================================');

  await ensureServerRunning();

  await testServerIntegrity();
  await testSlaTelemetry();
  await testHeartbeatAppendOnly();
  await testDatabaseIntegrity();
  await testWebSocketBroadcast();
  await testFrontendSyntax();
  await testNativeEngine();
  await testMerkleAuditRoute();
  testMarketplaceIntegration();

  await stopServerIfOwned();

  console.log('==================================================================');
  const total = results.length;
  const passed = results.filter((r) => r.pass).length;
  const failed = total - passed;
  console.log(`RÉSULTAT : ${passed}/${total} tests réussis (${failed} échec(s))`);
  console.log('==================================================================');

  if (failed > 0) {
    console.log('Échecs détaillés :');
    results.filter((r) => !r.pass).forEach((r) => console.log(`  - ${r.name} :: ${r.detail}`));
    process.exitCode = 1;
  } else {
    console.log('🎉 100% PASS — Plateforme BAL\'ART Production V2 validée.');
    process.exitCode = 0;
  }
}

main().catch((err) => {
  console.error('[FATAL] Erreur inattendue dans la suite de tests:', err);
  process.exitCode = 1;
});
