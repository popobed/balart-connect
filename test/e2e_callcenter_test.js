'use strict';

const http = require('http');
const WebSocket = require('ws');

const BASE = 'http://localhost:5000';
const WS_URL = 'ws://localhost:5000/ws';

function request(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const headers = {};
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    if (token) headers.Authorization = 'Bearer ' + token;

    const req = http.request(BASE + path, { method, headers }, (res) => {
      let text = '';
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => {
        let data = {};
        try { data = text ? JSON.parse(text) : {}; } catch (e) { data = { raw: text }; }
        if (res.statusCode >= 400) return reject(new Error(method + ' ' + path + ' -> ' + res.statusCode + ': ' + (data.error || text)));
        resolve(data);
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function waitForMessage(ws, predicate, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.removeListener('message', onMessage);
      reject(new Error('Timeout WebSocket'));
    }, timeoutMs || 5000);
    function onMessage(raw) {
      let data;
      try { data = JSON.parse(raw.toString()); } catch (e) { return; }
      if (predicate(data)) {
        clearTimeout(timer);
        ws.removeListener('message', onMessage);
        resolve(data);
      }
    }
    ws.on('message', onMessage);
  });
}

async function main() {
  console.log('============================================================');
  console.log(' E2E CALL CENTER — PAIEMENT, WEBSOCKET, WebRTC, RESERVE');
  console.log('============================================================');

  const phone = '+5093' + String(Date.now()).slice(-7);

  const init = await request('POST', '/api/payment/init', {
    phone,
    operator: 'moncash',
    minutes: 10,
    amount_htg: 250,
  });
  if (!init.ticket_code || !init.payment_signature) throw new Error('Étape A: ticket ou signature absent');
  console.log('PASS Étape A1 — Init MonCash:', init.ticket_code);

  const confirmed = await request('POST', '/api/payment/confirm', {
    ticket_code: init.ticket_code,
    payment_signature: init.payment_signature,
  });
  if (!confirmed.confirmed || confirmed.ticket.remaining_seconds !== 600) throw new Error('Étape A: confirmation/600 secondes incorrectes');
  console.log('PASS Étape A2 — Paiement confirmé: 600 secondes');
  const receipt = await request('GET', '/api/tickets/' + encodeURIComponent(init.ticket_code) + '/receipt?phone=' + encodeURIComponent(phone));
  if (!receipt.receipt || !/^[a-f0-9]{64}$/.test(receipt.sha256) || receipt.receipt.amount_micro_htg !== 250000000) {
    throw new Error('Étape A3: reçu SHA-256 ou montant fixe invalide');
  }
  console.log('PASS Étape A3 — Reçu certifié SHA-256 et montant micro-HTG');

  const login = await request('POST', '/api/auth/login', {
    handle: 'prof_jean',
    password: 'PassProf2026!',
  });
  if (!login.token) throw new Error('Connexion prof_jean impossible');
  const withdrawal = await request('POST', '/api/agents/withdrawals', {
    phone,
    provider: 'moncash',
    amount_htg: '0.000001',
  }, login.token);
  if (withdrawal.status !== 'pending_review' || withdrawal.payout_sent !== false) {
    throw new Error('Demande de retrait non isolée en examen manuel');
  }
  const queue = await request('GET', '/api/language/calls', null, login.token);
  const queuedCall = queue.find((call) => call.ticket_code === init.ticket_code);
  if (!queuedCall) throw new Error('Appel payé absent de la file agent');
  await request('POST', '/api/language/calls/' + queuedCall.id + '/accept', {}, login.token);

  const clientWs = new WebSocket(WS_URL);
  const agentWs = new WebSocket(WS_URL);

  await Promise.all([
    new Promise((resolve, reject) => { clientWs.once('open', resolve); clientWs.once('error', reject); }),
    new Promise((resolve, reject) => { agentWs.once('open', resolve); agentWs.once('error', reject); }),
  ]);

  const clientJoined = waitForMessage(clientWs, (data) => data.type === 'call:joined', 5000);
  clientWs.send(JSON.stringify({
    type: 'call:accept',
    ticketCode: init.ticket_code,
    remainingSeconds: 600,
  }));
  await clientJoined;

  const statusPromise = waitForMessage(agentWs, (data) => data.type === 'agent:status' && data.status === 'in_call', 5000);
  agentWs.send(JSON.stringify({
    type: 'call:accept',
    ticketCode: init.ticket_code,
    remainingSeconds: 600,
    agentHandle: 'prof_jean',
    authToken: login.token,
  }));

  const status = await statusPromise;
  console.log('PASS Étape B1 — Agent passé En appel');

  const agentOffer = waitForMessage(agentWs, (data) => data.type === 'webrtc:offer', 5000);
  const clientAnswer = waitForMessage(clientWs, (data) => data.type === 'webrtc:answer', 5000);
  clientWs.send(JSON.stringify({
    type: 'webrtc:offer',
    ticketCode: init.ticket_code,
    offer: { type: 'offer', sdp: 'e2e-offer-sdp' },
  }));

  await agentOffer;
  agentWs.send(JSON.stringify({
    type: 'webrtc:answer',
    ticketCode: init.ticket_code,
    answer: { type: 'answer', sdp: 'e2e-answer-sdp' },
  }));
  await clientAnswer;
  console.log('PASS Étape B2 — Offer/Answer échangés');

  clientWs.send(JSON.stringify({
    type: 'call:seconds',
    ticketCode: init.ticket_code,
    remainingSeconds: 555,
  }));
  await new Promise((resolve) => setTimeout(resolve, 250));

  const balance = await request('GET', '/api/tickets/balance/' + encodeURIComponent(phone));
  if (Number(balance.remaining_seconds) !== 555) throw new Error('Étape C: réserve attendue 555, reçue ' + balance.remaining_seconds);
  console.log('PASS Étape C — Coupure simulée: 555 secondes sauvegardées');

  agentWs.send(JSON.stringify({
    type: 'call:hangup',
    ticketCode: init.ticket_code,
    remainingSeconds: 555,
    agentHandle: 'prof_jean',
  }));

  const stats = await request('GET', '/api/admin/finance-stats', null, login.token);
  if (Number(stats.sandbox.sessions) < 1 || Number(stats.sandbox.revenue_micro_htg) < 250000000) {
    throw new Error('Étape D: métriques Sandbox MonCash absentes ou mélangées aux revenus live');
  }
  console.log('PASS Étape D — Revenus MonCash isolés du Sandbox:', stats.sandbox.sessions, 'session(s)');

  try { clientWs.close(); } catch (e) {}
  try { agentWs.close(); } catch (e) {}

  console.log('============================================================');
  console.log('E2E CALL CENTER: 4 ÉTAPES VALIDÉES');
  console.log('============================================================');
}

main().catch((error) => {
  console.error('ÉCHEC E2E:', error.message);
  process.exitCode = 1;
});
