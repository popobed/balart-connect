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

function rejectPending(error) {
  const waiting = pending;
  pending = [];
  waiting.forEach((request) => request.reject(error));
}

function startProcess() {
  if (child) return Promise.resolve();
  if (!fs.existsSync(binaryPath)) {
    return Promise.reject(new Error('Moteur C11 absent. Exécutez npm run build:native.'));
  }

  return new Promise((resolve, reject) => {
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
      child = null;
    });
    processHandle.stdout.setEncoding('utf8');
    processHandle.stdout.on('data', (chunk) => {
      outputBuffer += chunk;
      let newline = outputBuffer.indexOf('\n');
      while (newline !== -1) {
        const line = outputBuffer.slice(0, newline);
        outputBuffer = outputBuffer.slice(newline + 1);
        const request = pending.shift();
        if (!request) {
          rejectPending(new Error('Réponse C11 inattendue.'));
        } else {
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
      if (child === processHandle) child = null;
    });
  });
}

async function command(line) {
  await startProcess();
  return new Promise((resolve, reject) => {
    pending.push({ resolve, reject });
    child.stdin.write(line + '\n', (error) => {
      if (!error) return;
      const request = pending.pop();
      if (request) request.reject(error);
    });
  });
}

async function appendSerialized(eventJson) {
  const encoded = Buffer.from(eventJson, 'utf8').toString('hex');
  return command('A ' + encoded);
}

async function replay() {
  if (!database) throw new Error('Base de données non initialisée pour le journal d’audit.');
  if (child) {
    const current = child;
    child = null;
    current.kill();
    await new Promise((resolve) => current.once('close', resolve));
  }
  await startProcess();
  const rows = await database.all('SELECT event_json FROM audit_events ORDER BY id ASC');
  for (const row of rows) await appendSerialized(String(row.event_json));
}

function initialize(db) {
  database = db;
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
      await replay();
      throw error;
    }
  });
  queue = operation.catch(() => {});
  return operation;
}

function getRoot() {
  return queue.then(() => command('R'));
}

function validatePlan(minutes, amountHtg) {
  if (!Number.isSafeInteger(minutes) || !Number.isSafeInteger(amountHtg)) {
    return Promise.reject(new Error('Le forfait doit utiliser des entiers sûrs.'));
  }
  return queue.then(() => command('P ' + minutes + ' ' + amountHtg));
}

function stop() {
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

module.exports = { initialize, append, getRoot, validatePlan, stop };
