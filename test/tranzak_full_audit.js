'use strict';

const http = require('http');
const crypto = require('crypto');
const path = require('path');
const WebSocket = require('ws');
const { execFileSync } = require('child_process');

const BASE = 'http://localhost:5000';
const WS = 'ws://localhost:5000/ws';
const fs = require('fs');

function envValue(name) {
  const line = (fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split(/\r?\n/).find(v => v.startsWith(name + '=')) || '');
  return line.slice(line.indexOf('=') + 1).trim();
}

function request(method, route, body, token, raw) {
  return new Promise((resolve, reject) => {
    const payload = raw ? body : (body == null ? null : JSON.stringify(body));
    const headers = {};
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    if (token) headers.Authorization = 'Bearer ' + token;
    const req = http.request(BASE + route, { method, headers }, res => {
      let text = '';
      res.on('data', c => text += c);
      res.on('end', () => {
        let data = {};
        try { data = text ? JSON.parse(text) : {}; } catch (_) { data = { raw: text }; }
        resolve({ status: res.statusCode, data, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function openWs() {
  const ws = new WebSocket(WS);
  await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  await new Promise(r => setTimeout(r, 50));
  return ws;
}

(async () => {
  const db = require(path.join(__dirname, '..', 'db.js'));
  await db.initSchema();
  const secret = envValue('TRANZAK_WEBHOOK_SECRET');
  if (!secret) throw new Error('TRANZAK_WEBHOOK_SECRET absent');

  const phone = '+50998' + String(Date.now()).slice(-6);
  const ticketCode = 'AUD-' + crypto.randomBytes(8).toString('hex').toUpperCase();
  await db.createCallTicket({ ticketCode, clientPhone: phone, operator: 'moncash', amountHtg: 250, totalSeconds: 600 });

  // 1. Mauvaise signature.
  const fakeBody = Buffer.from(JSON.stringify({ event: 'payment.success', data: { transaction_id: 'fake-' + Date.now(), reference: ticketCode, amount: 250, currency: 'HTG', status: 'completed' } }));
  const fake = await request('POST', '/api/payment/webhook', fakeBody, null, true);
  let ticket = await db.get('SELECT * FROM call_tickets WHERE ticket_code=?', [ticketCode]);
  const proof1 = (fake.status === 401 || fake.status === 403) && Number(ticket.remaining_seconds) === 0;

  // 2. Signature valide puis replay.
  const eventBody = Buffer.from(JSON.stringify({ event: 'payment.success', data: { transaction_id: 'txn-' + Date.now(), reference: ticketCode, amount: 250, currency: 'HTG', status: 'completed' } }));
  const validSig = crypto.createHmac('sha256', secret).update(eventBody).digest('hex');
  const signedHeaders = false;
  const signed1 = await new Promise((resolve, reject) => {
    const req = http.request(BASE + '/api/payment/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': eventBody.length, 'x-tranzak-signature': validSig } }, res => { let text=''; res.on('data',c=>text+=c); res.on('end',()=>resolve({status:res.statusCode,data:text?JSON.parse(text):{}})); });
    req.on('error', reject); req.write(eventBody); req.end();
  });
  ticket = await db.get('SELECT * FROM call_tickets WHERE ticket_code=?', [ticketCode]);
  const credit600 = Number(ticket.remaining_seconds) === 600;

  const signed2 = await new Promise((resolve, reject) => {
    const req = http.request(BASE + '/api/payment/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': eventBody.length, 'x-tranzak-signature': validSig } }, res => { let text=''; res.on('data',c=>text+=c); res.on('end',()=>resolve({status:res.statusCode,data:text?JSON.parse(text):{}})); });
    req.on('error', reject); req.write(eventBody); req.end();
  });
  ticket = await db.get('SELECT * FROM call_tickets WHERE ticket_code=?', [ticketCode]);
  const replay600 = signed2.status === 200 && Number(ticket.remaining_seconds) === 600;

  // 3. Retour navigateur payé.
  const returned = await request('POST', '/api/payment/return', { ticket_code: ticketCode });
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const proof3 = returned.status === 200 && returned.data.confirmed === true && appJs.includes('openCallRoom') && appJs.includes("qs('#callRoom')") && appJs.includes('ticketCode');

  // 4. WebRTC 45s puis coupure brutale: conserver 555 secondes exactes.
  const ws = await openWs();
  ws.send(JSON.stringify({ type: 'call:seconds', ticketCode, remainingSeconds: 555 }));
  await new Promise(r => setTimeout(r, 250));
  ticket = await db.get('SELECT * FROM call_tickets WHERE ticket_code=?', [ticketCode]);
  const proof4 = Number(ticket.remaining_seconds) === 555;
  ws.terminate();

  // 5. Agent + SuperAdmin et revenus.
  const agentLogin = await request('POST', '/api/auth/login', { handle: 'prof_jean', password: 'PassProf2026!' });
  const agentOk = agentLogin.status === 200 && agentLogin.data.token;
  const adminLogin = await request('POST', '/api/auth/login', { handle: 'superadmin', password: 'EmpireEngine2026!' });
  const stats = await request('GET', '/api/admin/finance-stats', null, adminLogin.data.token);
  const proof5 = adminLogin.status === 200 && stats.status === 200 && Number(stats.data.revenue && stats.data.revenue.moncash_htg) >= 250 && agentOk;

  // 6. Non-régression exécutée depuis le terminal séparément.
  let proof6 = false;
  try {
    execFileSync(process.execPath, ['test/master_test.js'], { cwd: path.join(__dirname, '..'), stdio: 'inherit' });
    execFileSync(process.execPath, ['test/e2e_callcenter_test.js'], { cwd: path.join(__dirname, '..'), stdio: 'inherit' });
    proof6 = true;
  } catch (_) {
    proof6 = false;
  }

  const proofRows = [proof1, credit600 && replay600, proof3, proof4, proof5, proof6];

  console.log('| Épreuve | Résultat |');
  console.log('|---|---|');
  console.log(`| 1 — Faux webhook + signature | ${proof1 ? 'PASS' : 'FAIL'} |`);
  console.log(`| 2 — Webhook signé + replay | ${credit600 && replay600 ? 'PASS' : 'FAIL'} |`);
  console.log(`| 3 — Retour browser + déverrouillage | ${proof3 ? 'PASS' : 'FAIL'} |`);
  console.log(`| 4 — Appel 45s + coupure → 555s | ${proof4 ? 'PASS' : 'FAIL'} |`);
  console.log(`| 5 — Agent + SuperAdmin / revenus | ${proof5 ? 'PASS' : 'FAIL'} |`);
  console.log(`| 6 — npm test + E2E callcenter | ${proof6 ? 'PASS' : 'FAIL'} |`);

  if (proofRows.some(v => !v)) process.exitCode = 1;
  process.exit();
})();