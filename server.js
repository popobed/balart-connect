'use strict';

/**
 * BAL'ART PRODUCTION V2 — Serveur Unifié
 * Express + WebSocketServer sur la même instance HTTP (endpoint /ws).
 * Port dédié 5000 — isolation totale des ports 3000/4000.
 */

const path = require('path');
const http = require('http');
const express = require('express');
const cors = require('cors');
const compression = require('compression');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { WebSocketServer } = require('ws');
const fs = require('fs');
const crypto = require('crypto');

const { initSchema, seedDefaultAccounts, run, get, all } = require('./db');
const callTickets = require('./db');

const PORT = process.env.PORT ? Number(process.env.PORT) : 5000;
const JWT_SECRET = process.env.JWT_SECRET || 'balart-production-v2-dev-secret';
const COMMISSION_RATE = 0.20;

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

// --- Middlewares globaux ---
app.use(cors());
app.use(compression());
app.use(express.json());

// En-têtes anti-cache stricts sur TOUTES les routes.
app.use((req, res, next) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
  res.set('Surrogate-Control', 'no-store');
  next();
});

app.use(express.static(path.join(__dirname, 'public'), { etag: false, lastModified: false, cacheControl: false }));

// --- Authentification (JWT Bearer, optionnelle par requête) ---
function authMiddleware(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  req.user = null;
  if (token) {
    try {
      req.user = jwt.verify(token, JWT_SECRET);
    } catch (e) {
      req.user = null;
    }
  }
  next();
}
app.use(authMiddleware);

function requireRole(role) {
  return (req, res, next) => {
    if (!req.user || (req.user.role !== role && req.user.role !== 'superadmin')) {
      return res.status(403).json({ error: 'Accès refusé' });
    }
    next();
  };
}

// ===========================================================================
// WEBSOCKET — hub temps réel unifié (chat stream, appels language, sections)
// ===========================================================================
const clients = new Set();
const agentStatuses = new Map();

wss.on('connection', (ws) => {
  clients.add(ws);
  ws.isAlive = true;

  ws.on('pong', () => { ws.isAlive = true; });

  ws.send(JSON.stringify({ type: 'welcome', message: 'Connecté au hub BAL\'ART Production', ts: Date.now() }));

  ws.on('message', (raw) => {
    let data;
    try {
      data = JSON.parse(raw.toString());
    } catch (e) {
      return ws.send(JSON.stringify({ type: 'error', message: 'JSON invalide' }));
    }
    handleWsMessage(ws, data);
  });

  ws.on('close', () => {
    if (ws.activeTicketCode) {
      const remaining = Math.max(0, Math.floor(Number(ws.remainingSeconds) || 0));
      callTickets.saveRemainingSeconds(ws.activeTicketCode, remaining).catch(() => {});
      broadcast({ type: 'call:peer_disconnected', ticketCode: ws.activeTicketCode, remainingSeconds: remaining, ts: Date.now() });
    }
    clients.delete(ws);
  });
  ws.on('error', () => clients.delete(ws));
});

// Ping périodique pour purger les connexions mortes.
const heartbeat = setInterval(() => {
  for (const ws of clients) {
    if (ws.isAlive === false) {
      clients.delete(ws);
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);
heartbeat.unref();

function broadcast(payload, predicate) {
  const msg = JSON.stringify(payload);
  for (const ws of clients) {
    if (ws.readyState === ws.OPEN && (!predicate || predicate(ws))) {
      ws.send(msg);
    }
  }
}

function handleWsMessage(ws, data) {
  switch (data.type) {
    case 'chat:message': {
      // Chat temps réel style Twitch pour l'Espace Stream Prof.
      const payload = {
        type: 'chat:message',
        courseId: data.courseId || null,
        handle: data.handle || 'anonyme',
        text: String(data.text || '').slice(0, 500),
        ticketCode: data.ticketCode || null,
        ts: Date.now(),
      };
      broadcast(payload);
      break;
    }
    case 'language:call_request': {
      // Déclencheur d'appel instantané vers l'Agent (BALART LANGUAGE).
      const payload = {
        type: 'language:call_incoming',
        userHandle: data.userHandle || 'anonyme',
        targetLanguage: data.targetLanguage || 'en',
        level: data.level || 'débutant',
        ts: Date.now(),
      };
      broadcast(payload);
      ws.send(JSON.stringify({ type: 'language:call_ack', message: 'Appel envoyé aux agents disponibles', ts: Date.now() }));
      break;
    }
    case 'section:added': {
      broadcast({ type: 'section:added', section: data.section, ts: Date.now() });
      break;
    }
    case 'ping': {
      ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
      break;
    }
    case 'webrtc:offer':
    case 'webrtc:answer':
    case 'webrtc:ice':
    case 'call:accept':
    case 'call:hangup': {
      if (data.ticketCode) {
        ws.activeTicketCode = String(data.ticketCode);
        if (Number.isFinite(Number(data.remainingSeconds))) ws.remainingSeconds = Math.max(0, Math.floor(Number(data.remainingSeconds)));
      }
      if (data.agentHandle) {
        const status = data.type === 'call:accept' ? 'in_call' : 'available';
        agentStatuses.set(data.agentHandle, status);
        broadcast({ type: 'agent:status', agentHandle: data.agentHandle, status, ts: Date.now() });
      }
      broadcast({ ...data, ts: Date.now() }, (peer) => peer !== ws);
      break;
    }
    case 'call:seconds': {
      if (data.ticketCode) {
        ws.activeTicketCode = String(data.ticketCode);
        ws.remainingSeconds = Math.max(0, Math.floor(Number(data.remainingSeconds) || 0));
        callTickets.saveRemainingSeconds(ws.activeTicketCode, ws.remainingSeconds).catch(() => {});
      }
      broadcast({ type: 'call:seconds', ticketCode: data.ticketCode, remainingSeconds: ws.remainingSeconds, ts: Date.now() }, (peer) => peer !== ws);
      break;
    }
    case 'call:resync': {
      if (data.ticketCode) {
        ws.activeTicketCode = String(data.ticketCode);
        ws.remainingSeconds = Math.max(0, Math.floor(Number(data.remainingSeconds) || 0));
        broadcast({ type: 'call:seconds', ticketCode: data.ticketCode, remainingSeconds: ws.remainingSeconds, ts: Date.now() }, (peer) => peer !== ws);
      }
      break;
    }
    default:
      ws.send(JSON.stringify({ type: 'error', message: `Type de message inconnu: ${data.type}` }));
  }
}

// ===========================================================================
// API — AUTH
// ===========================================================================
app.post('/api/auth/register', async (req, res) => {
  try {
    const { handle, email, password, lang } = req.body || {};
    if (!handle || !password) return res.status(400).json({ error: 'handle et password requis' });
    const hash = await bcrypt.hash(password, 10);
    const result = await run(
      'INSERT INTO users (handle, email, password_hash, role, lang, moncash_balance) VALUES (?, ?, ?, ?, ?, ?)',
      [handle, email || null, hash, 'user', lang || 'fr', 0]
    );
    const token = jwt.sign({ id: result.id, handle, role: 'user' }, JWT_SECRET, { expiresIn: '7d' });
    res.status(201).json({ id: result.id, handle, token });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'handle ou email déjà utilisé' });
    }
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { handle, password } = req.body || {};
    const user = await get('SELECT * FROM users WHERE handle = ?', [handle]);
    if (!user || !user.password_hash) return res.status(401).json({ error: 'Identifiants invalides' });
    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(401).json({ error: 'Identifiants invalides' });
    const token = jwt.sign({ id: user.id, handle: user.handle, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ id: user.id, handle: user.handle, role: user.role, lang: user.lang, moncash_balance: user.moncash_balance, token });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/auth/me', async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Non authentifié' });
  try {
    const row = await get('SELECT id, handle, email, role, lang, moncash_balance FROM users WHERE handle = ?', [req.user.handle]);
    if (!row) return res.status(404).json({ error: 'Utilisateur introuvable' });
    res.json(row);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===========================================================================
// API — ADMIN : gestion des utilisateurs (SuperAdmin uniquement)
// ===========================================================================
const ASSIGNABLE_ROLES = ['superadmin', 'teacher', 'student', 'vendor', 'user'];

app.get('/api/users', requireRole('superadmin'), async (req, res) => {
  try {
    const rows = await all('SELECT id, handle, email, role, lang, moncash_balance, created_at FROM users ORDER BY id ASC');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/users/:handle/role', requireRole('superadmin'), async (req, res) => {
  try {
    const { role } = req.body || {};
    if (!ASSIGNABLE_ROLES.includes(role)) return res.status(400).json({ error: 'Rôle invalide' });
    const existing = await get('SELECT * FROM users WHERE handle = ?', [req.params.handle]);
    if (!existing) return res.status(404).json({ error: 'Utilisateur introuvable' });
    await run('UPDATE users SET role = ? WHERE handle = ?', [role, req.params.handle]);
    const user = await get('SELECT id, handle, email, role, lang, moncash_balance FROM users WHERE handle = ?', [req.params.handle]);
    broadcast({ type: 'user:role_updated', handle: user.handle, role: user.role, ts: Date.now() });
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/users/:handle', requireRole('superadmin'), async (req, res) => {
  try {
    if (req.params.handle === 'superadmin') {
      return res.status(400).json({ error: 'Le compte superadmin ne peut pas être supprimé' });
    }
    const result = await run('DELETE FROM users WHERE handle = ?', [req.params.handle]);
    if (!result.changes) return res.status(404).json({ error: 'Utilisateur introuvable' });
    broadcast({ type: 'user:deleted', handle: req.params.handle, ts: Date.now() });
    res.json({ deleted: req.params.handle });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===========================================================================
// API — SANTÉ / SYSTÈME
// ===========================================================================
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'balart-production-v2', port: PORT, ts: Date.now() });
});

// ===========================================================================
// API — BALART EDUCATION (courses, enrollments, stream)
// ===========================================================================
app.get('/api/courses', async (req, res) => {
  try {
    const tier = req.query.tier;
    const rows = tier
      ? await all('SELECT * FROM courses WHERE tier = ? ORDER BY id DESC', [tier])
      : await all('SELECT * FROM courses ORDER BY id DESC');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/courses', async (req, res) => {
  try {
    const { title, description, tier, instructor_handle, price } = req.body || {};
    if (!title) return res.status(400).json({ error: 'title requis' });
    const result = await run(
      'INSERT INTO courses (title, description, tier, instructor_handle, price) VALUES (?, ?, ?, ?, ?)',
      [title, description || '', tier || 'free', instructor_handle || 'superadmin', price || 0]
    );
    const course = await get('SELECT * FROM courses WHERE id = ?', [result.id]);
    res.status(201).json(course);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/courses/:id/stream', async (req, res) => {
  try {
    const { live } = req.body || {};
    await run('UPDATE courses SET stream_live = ? WHERE id = ?', [live ? 1 : 0, req.params.id]);
    const course = await get('SELECT * FROM courses WHERE id = ?', [req.params.id]);
    broadcast({ type: 'course:stream_status', courseId: course.id, live: !!course.stream_live, ts: Date.now() });
    res.json(course);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/courses/:id/enroll', async (req, res) => {
  try {
    const { user_handle } = req.body || {};
    if (!user_handle) return res.status(400).json({ error: 'user_handle requis' });
    const result = await run(
      'INSERT INTO course_enrollments (course_id, user_handle) VALUES (?, ?)',
      [req.params.id, user_handle]
    );
    res.status(201).json({ id: result.id, course_id: Number(req.params.id), user_handle });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===========================================================================
// API — BALART LANGUAGE (appels agent)
// ===========================================================================
app.post('/api/language/calls', async (req, res) => {
  try {
    const { user_handle, target_language, level } = req.body || {};
    if (!user_handle || !target_language) return res.status(400).json({ error: 'user_handle et target_language requis' });
    const result = await run(
      'INSERT INTO language_calls (user_handle, target_language, level, status) VALUES (?, ?, ?, ?)',
      [user_handle, target_language, level || 'débutant', 'pending']
    );
    broadcast({
      type: 'language:call_incoming',
      callId: result.id,
      userHandle: user_handle,
      targetLanguage: target_language,
      level: level || 'débutant',
      ts: Date.now(),
    });
    res.status(201).json({ id: result.id, user_handle, target_language, level: level || 'débutant', status: 'pending' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/language/calls', async (req, res) => {
  try {
    const rows = await all('SELECT * FROM language_calls ORDER BY id DESC');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===========================================================================
// API — BALART FOOD (marketplace + commission 20% MonCash)
// ===========================================================================
app.get('/api/food/products', async (req, res) => {
  try {
    const rows = await all('SELECT * FROM food_products ORDER BY id DESC');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/food/products', async (req, res) => {
  try {
    const { seller_handle, name, description, price, stock, image_emoji } = req.body || {};
    if (!seller_handle || !name || price == null) {
      return res.status(400).json({ error: 'seller_handle, name et price requis' });
    }
    const result = await run(
      'INSERT INTO food_products (seller_handle, name, description, price, commission_rate, stock, image_emoji) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [seller_handle, name, description || '', price, COMMISSION_RATE, stock || 0, image_emoji || '🍽️']
    );
    const product = await get('SELECT * FROM food_products WHERE id = ?', [result.id]);
    broadcast({ type: 'food:product_added', product, ts: Date.now() });
    res.status(201).json(product);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/food/products/:id/purchase', async (req, res) => {
  try {
    const { buyer_handle, quantity } = req.body || {};
    const qty = Number(quantity) || 1;
    const product = await get('SELECT * FROM food_products WHERE id = ?', [req.params.id]);
    if (!product) return res.status(404).json({ error: 'Produit introuvable' });
    if (product.stock < qty) return res.status(409).json({ error: 'Stock insuffisant' });

    const total = product.price * qty;
    const commission = total * product.commission_rate;
    const sellerNet = total - commission;

    await run('UPDATE food_products SET stock = stock - ? WHERE id = ?', [qty, product.id]);
    await run('UPDATE users SET moncash_balance = moncash_balance + ? WHERE handle = ?', [sellerNet, product.seller_handle]);

    broadcast({
      type: 'food:purchase',
      productId: product.id,
      buyer_handle,
      quantity: qty,
      total,
      commission,
      sellerNet,
      ts: Date.now(),
    });

    res.json({ productId: product.id, buyer_handle, quantity: qty, total, commission, sellerNet });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===========================================================================
// API — BALART LIVRAISON & FASHION
// ===========================================================================
app.post('/api/delivery/requests', async (req, res) => {
  try {
    const { sender_handle, origin, destination, package_desc, confidential } = req.body || {};
    if (!sender_handle || !origin || !destination) {
      return res.status(400).json({ error: 'sender_handle, origin et destination requis' });
    }
    const result = await run(
      'INSERT INTO delivery_requests (sender_handle, origin, destination, package_desc, confidential) VALUES (?, ?, ?, ?, ?)',
      [sender_handle, origin, destination, package_desc || '', confidential === false ? 0 : 1]
    );
    const reqRow = await get('SELECT * FROM delivery_requests WHERE id = ?', [result.id]);
    res.status(201).json(reqRow);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/delivery/requests', async (req, res) => {
  try {
    const rows = await all('SELECT * FROM delivery_requests ORDER BY id DESC');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===========================================================================
// API — DYNAMIC SECTION ENGINE (Admin)
// ===========================================================================
app.get('/api/sections', async (req, res) => {
  try {
    const rows = await all('SELECT * FROM system_sections ORDER BY id ASC');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/sections', async (req, res) => {
  try {
    const { key, title, icon, content, created_by } = req.body || {};
    if (!key || !title) return res.status(400).json({ error: 'key et title requis' });
    const result = await run(
      'INSERT INTO system_sections (key, title, icon, content, created_by) VALUES (?, ?, ?, ?, ?)',
      [key, title, icon || '✨', content || '', created_by || 'superadmin']
    );
    const section = await get('SELECT * FROM system_sections WHERE id = ?', [result.id]);
    broadcast({ type: 'section:added', section, ts: Date.now() });
    res.status(201).json(section);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Une section avec cette clé existe déjà' });
    }
    res.status(500).json({ error: err.message });
  }
});

// SPA fallback (routes front hors /api et /ws).
app.get(/^(?!\/api|\/ws).*/, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ===========================================================================
// BOOTSTRAP
// ===========================================================================
async function start() {
  await initSchema();
  await seedDefaultAccounts();
  await new Promise((resolve) => server.listen(PORT, resolve));
  console.log(`[BAL'ART Production V2] Serveur actif sur http://localhost:${PORT} (WS: ws://localhost:${PORT}/ws)`);
  return server;
}

/**
 * Arrêt propre : termine les connexions WebSocket actives et les sockets
 * HTTP persistantes (keep-alive) avant de fermer le serveur, pour que
 * server.close() résolve sans rester bloqué en attente de connexions ouvertes.
 */
function stop() {
  return new Promise((resolve) => {
    for (const ws of clients) {
      try { ws.terminate(); } catch (e) { /* déjà fermé */ }
    }
    clients.clear();
    wss.close(() => {
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      server.close(() => resolve());
    });
  });
}

if (require.main === module) {
  start().catch((err) => {
    console.error('[BOOT] Échec du démarrage:', err);
    process.exit(1);
  });
}

module.exports = { app, server, wss, start, stop, broadcast, PORT };

/**
 * Routes de paiement Sandbox MonCash/NatCash
 */

app.post('/api/payment/init', async (req, res) => {
  try {
    const { phone, operator, minutes, amount_htg } = req.body || {};
    const normalizedPhone = String(phone || '').replace(/\s+/g, '');
    const paymentOperator = String(operator || '').toLowerCase();
    const paidMinutes = Math.floor(Number(minutes));
    const amount = Number(amount_htg);
    if (!normalizedPhone || !['moncash', 'natcash'].includes(paymentOperator)) {
      return res.status(400).json({ error: 'phone et operator (moncash/natcash) requis' });
    }
    if (!Number.isFinite(paidMinutes) || paidMinutes <= 0 || !Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: 'minutes et amount_htg valides requis' });
    }

    const ticketCode = 'BA-' + crypto.randomBytes(12).toString('hex').toUpperCase();
    const ticket = await callTickets.createCallTicket({
      ticketCode,
      clientPhone: normalizedPhone,
      operator: paymentOperator,
      amountHtg: amount,
      totalSeconds: paidMinutes * 60,
    });

    const live = String(process.env.PAYMENT_MODE || 'sandbox').toLowerCase() === 'live';
    let confirmationUrl;
    if (live) {
      confirmationUrl = paymentOperator === 'moncash'
        ? await moncashCreateLivePayment(ticket)
        : await natcashCreateLivePayment(ticket);
    } else {
      confirmationUrl = (process.env.PUBLIC_BASE_URL || `http://localhost:${PORT}`) + '/api/payment/confirm';
    }

    const paymentSecret = process.env.PAYMENT_WEBHOOK_SECRET || JWT_SECRET;
    const paymentSignature = crypto.createHmac('sha256', paymentSecret)
      .update(ticket.ticket_code + '|' + normalizedPhone + '|' + paymentOperator + '|' + amount + '|' + paidMinutes)
      .digest('hex');

    res.status(201).json({
      ticket_code: ticket.ticket_code,
      status: 'pending',
      mode: live ? 'live' : 'sandbox',
      operator: paymentOperator,
      amount_htg: amount,
      minutes: paidMinutes,
      payment_url: confirmationUrl,
      payment_signature: paymentSignature,
      sandbox_confirmation: live ? null : { ticket_code: ticket.ticket_code },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/payment/confirm', async (req, res) => {
  try {
    const ticketCode = String((req.body || {}).ticket_code || '').trim();
    if (!ticketCode) return res.status(400).json({ error: 'ticket_code requis' });

    const ticket = await callTickets.get('SELECT * FROM call_tickets WHERE ticket_code = ?', [ticketCode]);
    if (!ticket) return res.status(404).json({ error: 'Ticket introuvable' });
    if (ticket.status === 'cancelled') return res.status(409).json({ error: 'Ticket annulé' });

    const providedSignature = String((req.body || {}).payment_signature || '').trim();
    if (!providedSignature) return res.status(401).json({ error: 'payment_signature requis' });

    const paymentSecret = process.env.PAYMENT_WEBHOOK_SECRET || JWT_SECRET;
    const expectedSignature = crypto.createHmac('sha256', paymentSecret)
      .update(ticket.ticket_code + '|' + ticket.client_phone + '|' + ticket.operator + '|' + ticket.amount_htg + '|' + Math.floor(ticket.total_seconds / 60))
      .digest('hex');
    if (!/^[a-f0-9]{64}$/i.test(providedSignature)) return res.status(403).json({ error: 'Signature de paiement invalide' });
    if (!crypto.timingSafeEqual(Buffer.from(providedSignature, 'hex'), Buffer.from(expectedSignature, 'hex'))) {
      return res.status(403).json({ error: 'Signature de paiement invalide' });
    }

    let callId = null;
    if (ticket.status !== 'paid' && ticket.status !== 'active' && ticket.status !== 'completed') {
      await callTickets.run(
        `UPDATE call_tickets
         SET status = 'paid', remaining_seconds = total_seconds, updated_at = datetime('now')
         WHERE ticket_code = ?`,
        [ticketCode]
      );

      const callResult = await callTickets.run(
        `INSERT INTO language_calls (user_handle, target_language, level, status)
         VALUES (?, 'fr', ?, 'pending')`,
        ['guest_' + String(ticket.client_phone).slice(-8), `${ticket.operator} · ${Math.floor(ticket.total_seconds / 60)} min`]
      );
      callId = callResult.id;

      broadcast({
        type: 'language:call_incoming',
        callId,
        ticketCode,
        userHandle: 'guest_' + String(ticket.client_phone).slice(-8),
        targetLanguage: 'fr',
        level: `${ticket.operator} · ${Math.floor(ticket.total_seconds / 60)} min`,
        ts: Date.now(),
      });
      broadcast({ type: 'agent:ring', ticketCode, ts: Date.now() });
    }

    const confirmed = await callTickets.get('SELECT * FROM call_tickets WHERE ticket_code = ?', [ticketCode]);
    res.json({ confirmed: true, ticket: confirmed, call_id: callId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/tickets/balance/:phone', async (req, res) => {
  try {
    const phone = String(req.params.phone || '').replace(/\s+/g, '');
    if (!phone) return res.status(400).json({ error: 'Numéro requis' });
    const ticket = await callTickets.getPhoneBalance(phone);
    if (!ticket) {
      return res.json({ phone, remaining_seconds: 0, remaining_minutes: 0, ticket_code: null });
    }
    res.json({
      phone,
      ticket_code: ticket.ticket_code,
      status: ticket.status,
      remaining_seconds: ticket.remaining_seconds,
      remaining_minutes: Math.ceil(ticket.remaining_seconds / 60),
      operator: ticket.operator,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===========================================================================
// API — ADMIN : STATISTIQUES FINANCIÈRES (SuperAdmin, Teacher)
// ===========================================================================
app.get('/api/admin/finance-stats', async (req, res) => {
  try {
    if (!req.user || !['superadmin', 'teacher'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Accès refusé' });
    }

    const revenueRows = await all(`
      SELECT operator, COALESCE(SUM(amount_htg), 0) AS revenue_htg
      FROM call_tickets
      WHERE status IN ('paid', 'active', 'completed')
      GROUP BY operator
    `);
    const totals = await get(`
      SELECT
        COALESCE(SUM(total_seconds), 0) AS total_seconds,
        COALESCE(SUM(total_seconds - remaining_seconds), 0) AS consumed_seconds,
        COALESCE(SUM(remaining_seconds), 0) AS reserve_seconds,
        COUNT(*) AS ticket_count
      FROM call_tickets
    `);
    const recentTickets = await all(`
      SELECT ticket_code, client_phone, operator, amount_htg, total_seconds,
             remaining_seconds, status, created_at, updated_at
      FROM call_tickets
      ORDER BY id DESC
      LIMIT 12
    `);
    const calls = await all(`
      SELECT status, COUNT(*) AS count
      FROM language_calls
      GROUP BY status
    `);
    const advisors = await all(`
      SELECT handle, role, moncash_balance
      FROM users
      WHERE role IN ('superadmin', 'teacher')
      ORDER BY handle ASC
    `);

    const revenues = { moncash: 0, natcash: 0 };
    revenueRows.forEach((row) => {
      if (row.operator === 'moncash') revenues.moncash = Number(row.revenue_htg) || 0;
      if (row.operator === 'natcash') revenues.natcash = Number(row.revenue_htg) || 0;
    });

    const callStatus = {};
    calls.forEach((row) => { callStatus[row.status] = Number(row.count) || 0; });
    const totalSeconds = Number(totals.total_seconds) || 0;
    const consumedSeconds = Math.max(0, Number(totals.consumed_seconds) || 0);
    const reserveSeconds = Math.max(0, Number(totals.reserve_seconds) || 0);

    res.json({
      revenue: { moncash_htg: revenues.moncash, natcash_htg: revenues.natcash, total_htg: revenues.moncash + revenues.natcash },
      minutes: {
        sold: Math.ceil(totalSeconds / 60),
        consumed: Math.floor(consumedSeconds / 60),
        reserve: Math.ceil(reserveSeconds / 60),
        ticket_count: Number(totals.ticket_count) || 0,
      },
      replay_rate: totalSeconds > 0 ? Number((reserveSeconds / totalSeconds * 100).toFixed(2)) : 0,
      recent_tickets: recentTickets,
      call_status: callStatus,
      advisors,
      updated_at: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Charge automatiquement un fichier .env local s’il existe, sans ajouter de dépendance npm.
function loadLocalEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const separator = trimmed.indexOf('=');
    if (separator <= 0) continue;
    const key = trimmed.slice(0, separator).trim();
    const value = trimmed.slice(separator + 1).trim();
    if (!process.env[key]) process.env[key] = value;
  }
}
loadLocalEnv();

async function moncashCreateLivePayment(ticket) {
  const clientId = process.env.MONCASH_CLIENT_ID;
  const clientSecret = process.env.MONCASH_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error('MONCASH_CLIENT_ID/MONCASH_CLIENT_SECRET requis en mode live');

  const oauthUrl = process.env.MONCASH_OAUTH_URL;
  const oauthResponse = await fetch(oauthUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json' },
    body: new URLSearchParams({ grant_type: 'client_credentials', scope: 'read write' }).toString(),
  });
  if (!oauthResponse.ok) throw new Error('OAuth2 MonCash Business refusé');
  const oauth = await oauthResponse.json();

  const paymentResponse = await fetch(process.env.MONCASH_PAYMENT_URL, {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + oauth.access_token, 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({
      amount: ticket.amount_htg,
      orderId: ticket.ticket_code,
      businessNumber: ticket.client_phone,
      returnUrl: (process.env.PUBLIC_BASE_URL || 'http://localhost:5000') + '/api/payment/confirm',
      cancelUrl: (process.env.PUBLIC_BASE_URL || 'http://localhost:5000') + '/?payment=cancelled',
    }),
  });
  if (!paymentResponse.ok) throw new Error('Création PaymentCreator MonCash refusée');
  const payment = await paymentResponse.json();
  return payment.payment_url || payment.redirectUrl || payment.url || null;
}

async function natcashCreateLivePayment(ticket) {
  const merchantId = process.env.NATCASH_MERCHANT_ID;
  const apiKey = process.env.NATCASH_API_KEY;
  const paymentUrl = process.env.NATCASH_PAYMENT_URL;
  if (!merchantId || !apiKey || !paymentUrl) throw new Error('Configuration NatCash live incomplète');
  const response = await fetch(paymentUrl, {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + apiKey, 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({ merchant_id: merchantId, ticket_code: ticket.ticket_code, amount_htg: ticket.amount_htg, phone: ticket.client_phone, webhook_url: process.env.NATCASH_WEBHOOK_URL || '' }),
  });
  if (!response.ok) throw new Error('Création passerelle NatCash refusée');
  const payment = await response.json();
  return payment.payment_url || payment.redirectUrl || payment.url || null;
}

// Webhook NatCash (sandbox)
app.post('/api/payment/webhook/natcash', async (req, res) => {
  try {
    const { ticket_code, status, message } = req.body || {};
    if (!ticket_code || !status) return res.status(400).json({ error: 'ticket_code et status requis' });

    const ticket = await callTickets.get('SELECT * FROM call_tickets WHERE ticket_code = ?', [ticket_code]);
    if (!ticket) return res.status(404).json({ error: 'Ticket introuvable' });

    let newStatus = status;
    if (status === 'payed') newStatus = 'paid';
    if (status === 'cancelled') newStatus = 'cancelled';

    await callTickets.run(
      `UPDATE call_tickets
       SET status = ?, updated_at = datetime('now')
       WHERE ticket_code = ?`,
      [newStatus, ticket_code]
    );

    if (newStatus === 'paid') {
      const callResult = await callTickets.run(
        `INSERT INTO language_calls (user_handle, target_language, level, status)
         VALUES (?, 'fr', ?, 'pending')`,
        ['guest_' + String(ticket.client_phone).slice(-8), `${ticket.operator} · ${Math.floor(ticket.total_seconds / 60)} min`]
      );
      const callId = callResult.id;

      broadcast({
        type: 'language:call_incoming',
        callId,
        ticketCode: ticket_code,
        userHandle: 'guest_' + String(ticket.client_phone).slice(-8),
        targetLanguage: 'fr',
        level: `${ticket.operator} · ${Math.floor(ticket.total_seconds / 60)} min`,
        ts: Date.now(),
      });
    }

    res.json({ received: true, ticket_code, status, message });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Webhook MonCash (sandbox)
app.post('/api/payment/webhook/moncash', async (req, res) => {
  try {
    const { ticket_code, status, message } = req.body || {};
    if (!ticket_code || !status) return res.status(400).json({ error: 'ticket_code et status requis' });

    const ticket = await callTickets.get('SELECT * FROM call_tickets WHERE ticket_code = ?', [ticket_code]);
    if (!ticket) return res.status(404).json({ error: 'Ticket introuvable' });

    let newStatus = status;
    if (status === 'payed') newStatus = 'paid';
    if (status === 'cancelled') newStatus = 'cancelled';

    await callTickets.run(
      `UPDATE call_tickets
       SET status = ?, updated_at = datetime('now')
       WHERE ticket_code = ?`,
      [newStatus, ticket_code]
    );

    if (newStatus === 'paid') {
      const callResult = await callTickets.run(
        `INSERT INTO language_calls (user_handle, target_language, level, status)
         VALUES (?, 'fr', ?, 'pending')`,
        ['guest_' + String(ticket.client_phone).slice(-8), `${ticket.operator} · ${Math.floor(ticket.total_seconds / 60)} min`]
      );
      const callId = callResult.id;

      broadcast({
        type: 'language:call_incoming',
        callId,
        ticketCode: ticket_code,
        userHandle: 'guest_' + String(ticket.client_phone).slice(-8),
        targetLanguage: 'fr',
        level: `${ticket.operator} · ${Math.floor(ticket.total_seconds / 60)} min`,
        ts: Date.now(),
      });
    }

    res.json({ received: true, ticket_code, status, message });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/payment/webhook', async (req, res) => {
  try {
    const body = req.body || {};
    const ticketCode = String(body.ticket_code || body.orderId || body.order_id || body.reference || '').trim();
    if (!ticketCode) return res.status(400).json({ error: 'ticket_code requis' });

    const ticket = await callTickets.get('SELECT * FROM call_tickets WHERE ticket_code = ?', [ticketCode]);
    if (!ticket) return res.status(404).json({ error: 'Ticket introuvable' });

    const statusText = String(body.status || body.payment_status || body.state || '').toLowerCase();
    const paid = body.paid === true || body.confirmed === true || statusText.includes('paid') || statusText.includes('success') || statusText.includes('confirmed');
    const cancelled = statusText.includes('cancel') || statusText.includes('fail') || statusText.includes('expired');

    if (cancelled) {
      await callTickets.run("UPDATE call_tickets SET status='cancelled', updated_at=datetime('now') WHERE ticket_code=?", [ticketCode]);
      return res.json({ received: true, confirmed: false, ticket_code: ticketCode, status: 'cancelled' });
    }
    if (!paid) return res.status(202).json({ received: true, confirmed: false, ticket_code: ticketCode, status: 'pending' });

    await callTickets.run("UPDATE call_tickets SET status='paid', remaining_seconds=total_seconds, updated_at=datetime('now') WHERE ticket_code=?", [ticketCode]);
    const callResult = await callTickets.run(
      `INSERT INTO language_calls (user_handle, target_language, level, status)
       VALUES (?, 'fr', ?, 'pending')`,
      ['guest_' + String(ticket.client_phone).slice(-8), `${ticket.operator} · ${Math.floor(ticket.total_seconds / 60)} min`]
    );
    broadcast({ type: 'language:call_incoming', callId: callResult.id, ticketCode, userHandle: 'guest_' + String(ticket.client_phone).slice(-8), ts: Date.now() });
    res.json({ received: true, confirmed: true, ticket_code: ticketCode, status: 'paid' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===========================================================================
// API — RTC CONFIG (STUN/TURN)
// ===========================================================================
app.get('/api/rtc-config', (req, res) => {
  const iceServers = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];
  if (process.env.TURN_URL) {
    iceServers.push({
      urls: process.env.TURN_URL,
      username: process.env.TURN_USERNAME || undefined,
      credential: process.env.TURN_CREDENTIAL || undefined,
    });
  }
  res.json({ iceServers });
});
