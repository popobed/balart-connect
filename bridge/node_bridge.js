'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const binaryPath = path.join(__dirname, '..', 'engine',
  process.platform === 'win32' ? 'balart_core.exe' : 'balart_core');

let child = null;
let outputBuffer = '';
let pending = [];
let database = null;
let queue = Promise.resolve();
let recoveryPromise = null;
let recoveryError = null;
let starting = null;
let onFailover = null;
let stopping = false;
const RESPONSE_TIMEOUT_MS = 250;

function rejectPending(error) {
  const waiting = pending;
  pending = [];
  waiting.forEach((request) => {
    clearTimeout(request.timer);
    request.reject(error);
  });
}

function startProcess() {
  if (child) return Promise.resolve();
  if (starting) return starting;
  if (stopping) return Promise.reject(new Error('Bridge natif arrêté.'));
  if (!fs.existsSync(binaryPath)) {
    return Promise.reject(new Error('Moteur C11 absent. Exécutez npm run build:native.'));
  }

  starting = new Promise((resolve, reject) => {
    let started = false;
    const processHandle = spawn(binaryPath, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    child = processHandle;
    outputBuffer = '';

    processHandle.once('spawn', () => {
      started = true;
      resolve();
    });
    processHandle.on('error', (error) => {
      if (!started) reject(error);
      rejectPending(error);
      if (child === processHandle) child = null;
      if (started && !stopping && !recoveryPromise) recoverFromFailure(error)
        .catch(recoveryError => console.error('[native-engine] Récupération impossible:', recoveryError.message));
    });
    processHandle.stdout.setEncoding('utf8');
    processHandle.stdout.on('data', (chunk) => {
      if (child !== processHandle) return;
      outputBuffer += chunk;
      let newline = outputBuffer.indexOf('\n');
      while (newline !== -1) {
        const line = outputBuffer.slice(0, newline);
        outputBuffer = outputBuffer.slice(newline + 1);
        const request = pending.shift();
        if (!request) {
          rejectPending(new Error('Réponse C11 inattendue.'));
        } else {
          clearTimeout(request.timer);
          try {
            const response = JSON.parse(line);
            if (!response.ok) request.reject(new Error('Le moteur C11 a refusé la commande: ' + response.error));
            else request.resolve(response);
          } catch (error) {
            request.reject(new Error('Réponse JSON invalide du moteur C11: ' + error.message));
          }
        }
        newline = outputBuffer.indexOf('\n');
      }
    });
    processHandle.stderr.setEncoding('utf8');
    processHandle.stderr.on('data', (chunk) => {
      console.error('[native-engine]', chunk.trim());
    });
    processHandle.once('close', (code, signal) => {
      const error = new Error('Moteur C11 arrêté (code=' + code + ', signal=' + signal + ').');
      rejectPending(error);
      const wasCurrent = child === processHandle;
      if (wasCurrent) child = null;
      if (wasCurrent && !stopping && !recoveryPromise) recoverFromFailure(error)
        .catch(recoveryError => console.error('[native-engine] Récupération impossible:', recoveryError.message));
    });
  }).finally(() => { starting = null; });
  return starting;
}

async function command(line, duringRecovery) {
  if (!duringRecovery && recoveryPromise) await recoveryPromise;
  if (!duringRecovery && recoveryError) await recoverFromFailure(recoveryError);
  if (stopping) throw new Error('Bridge natif arrêté.');
  await startProcess();
  return new Promise((resolve, reject) => {
    const processHandle = child;
    const request = { resolve, reject, processHandle, timer: null };
    request.timer = setTimeout(() => {
      const error = new Error('Délai de réponse C11 dépassé (' + RESPONSE_TIMEOUT_MS + ' ms).');
      child = null;
      processHandle.kill();
      rejectPending(error);
      if (!stopping) recoverFromFailure(error)
        .catch(recoveryError => console.error('[native-engine] Récupération impossible:', recoveryError.message));
    }, RESPONSE_TIMEOUT_MS);
    pending.push(request);
    processHandle.stdin.write(line + '\n', (error) => {
      if (!error) return;
      const index = pending.indexOf(request);
      if (index !== -1) pending.splice(index, 1);
      clearTimeout(request.timer);
      request.reject(error);
    });
  });
}

async function appendSerialized(eventJson) {
  const encoded = Buffer.from(eventJson, 'utf8').toString('hex');
  return command('A ' + encoded);
}

async function replay() {
  if (!database) throw new Error('Base de données non initialisée pour le journal d’audit.');
  if (recoveryPromise) return recoveryPromise;
  recoveryPromise = restoreFromAudit();
  try {
    await recoveryPromise;
  } finally {
    recoveryPromise = null;
  }
}

async function restoreFromAudit() {
  if (child) {
    const current = child;
    child = null;
    current.kill();
    await new Promise((resolve) => current.once('close', resolve));
  }
  await startProcess();
  const rows = await database.all('SELECT event_json FROM audit_events ORDER BY id ASC');
  for (const row of rows) {
    const encoded = Buffer.from(String(row.event_json), 'utf8').toString('hex');
    await command('A ' + encoded, true);
  }
}

async function recoverFromFailure(cause) {
  if (!database) return;
  if (recoveryPromise) return recoveryPromise;
  recoveryPromise = (async () => {
    let lastError = cause;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        await restoreFromAudit();
        await database.run(
          `INSERT INTO infrastructure_sla_state (key, value) VALUES ('failover_recoveries', '1')
           ON CONFLICT(key) DO UPDATE SET value=CAST(CAST(value AS INTEGER) + 1 AS TEXT)`
        );
        recoveryError = null;
        if (onFailover) await onFailover({ error: cause.message, attempt });
        console.error('[native-engine] Processus restauré depuis audit_events.');
        return;
      } catch (error) {
        lastError = error;
        if (attempt < 3) await new Promise(resolve => setTimeout(resolve, 250 * attempt));
      }
    }
    recoveryError = lastError;
    throw lastError;
  })();
  try {
    await recoveryPromise;
  } finally {
    recoveryPromise = null;
  }
}

function initialize(db) {
  database = db;
  onFailover = db.onFailover || null;
  stopping = false;
  recoveryError = null;
  return replay();
}

function append(event) {
  const operation = queue.then(async () => {
    if (!database) throw new Error('Bridge natif non initialisé.');
    const eventJson = JSON.stringify(event);
    if (!eventJson) throw new Error('Événement d’audit non sérialisable.');
    await database.run('INSERT INTO audit_events (event_json) VALUES (?)', [eventJson]);
    try {
      return await appendSerialized(eventJson);
    } catch (error) {
      await recoverFromFailure(error);
      throw error;
    }
  });
  queue = operation.catch(() => {});
  return operation;
}

function getRoot() {
  return queue.then(() => command('R'));
}

function ping() {
  return queue.then(() => command('PING'));
}

function validatePlan(minutes, amountHtg) {
  if (!Number.isSafeInteger(minutes) || !Number.isSafeInteger(amountHtg)) {
    return Promise.reject(new Error('Le forfait doit utiliser des entiers sûrs.'));
  }
  return queue.then(() => command('P ' + minutes + ' ' + amountHtg));
}

function stop() {
  stopping = true;
  return queue.then(() => {
    if (!child) return;
    const current = child;
    child = null;
    return new Promise((resolve) => {
      current.once('close', resolve);
      current.kill();
    });
  });
}

module.exports = { initialize, append, getRoot, ping, validatePlan, stop };
