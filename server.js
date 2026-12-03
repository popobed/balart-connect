'use strict';

require('dotenv').config();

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
const platformDb = require('./platform-db');
const platform = require('./platform-service');

const PORT = process.env.PORT ? Number(process.env.PORT) : 5000;
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET is required in production');
}
const JWT_SECRET = process.env.JWT_SECRET || 'balart-local-development-secret';
const COMMISSION_RATE = 0.20;

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function publicBaseUrl(req) {
  return String(process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_BASE_URL || (req && req.protocol + '://' + req.get('host')) || 'http://localhost:' + PORT).replace(/\/$/, '');
}
function safeText(value, max) {
  const text = String(value == null ? '' : value).replace(/[<>]/g, '').replace(/\b(?:OR|UNION|SELECT|DROP|INSERT|DELETE)\b/gi, '').trim();
  return text.slice(0, max || 500);
}
function validHaitiPhone(value) {
  return /^\+509[2-4]\d{7}$/.test(String(value || '').replace(/\s+/g, ''));
}
function validAmountAndPlan(minutes, amount) {
  const plans = {10:250,20:450,30:650};
  return Object.prototype.hasOwnProperty.call(plans, Number(minutes)) && Number(amount) === plans[Number(minutes)];
}

// --- Middlewares globaux ---
app.use(cors());
app.use(compression());
app.use('/api/payment/webhook', express.raw({ type: 'application/json', limit: '1mb' }));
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

function platformAuth(req, res, next) {
  if (!req.user || req.user.scope !== 'platform' || !req.user.sub || !req.user.role) {
    return res.status(401).json({ error: 'Authentification requise' });
  }
  req.platformUser = { id: req.user.sub, handle: req.user.handle, role: req.user.role };
  next();
}

function requirePlatformRole() {
  const allowed = new Set(Array.from(arguments));
  return (req, res, next) => {
    if (!req.platformUser || !allowed.has(req.platformUser.role)) {
      return res.status(403).json({ error: 'Accès refusé' });
    }
    next();
  };
}

function platformHandler(handler, statusCode) {
  return async (req, res, next) => {
    try {
      const result = await handler(req);
      res.status(statusCode || 200).json(result);
    } catch (error) {
      if (error && error.status) {
        return res.status(error.status).json({ error: error.message, code: error.code });
      }
      next(error);
    }
  };
}

function platformRoomAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return res.status(401).json({ error: 'Jeton de salle requis' });
  try {
    const room = platform.verifyRoomToken(token);
    platform.authorizeRoomToken(room, token).then((user) => {
      if (req.params.id && req.params.id !== room.sessionId) {
        return res.status(403).json({ error: 'Le jeton ne correspond pas à cette salle' });
      }
      req.platformUser = user;
      req.roomSession = room;
      next();
    }).catch((error) => {
      if (error && error.status) return res.status(error.status).json({ error: error.message, code: error.code });
      next(error);
    });
  } catch (error) {
    res.status(error.status || 401).json({ error: error.message, code: error.code || 'INVALID_ROOM_TOKEN' });
  }
}

// ===========================================================================
// WEBSOCKET — hub temps réel unifié (chat stream, appels language, sections)
// ===========================================================================
const clients = new Set();
const agentStatuses = new Map();
const activeTicketSessions = new Map();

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
    handleWsMessage(ws, data).catch((error) => {
      ws.send(JSON.stringify({ type: 'error', message: error.message || 'Message refusé' }));
    });
  });

  ws.on('close', () => {
    if (ws.activeTicketCode) {
      if (activeTicketSessions.get(ws.activeTicketCode) === ws) activeTicketSessions.delete(ws.activeTicketCode);
      broadcast({ type: 'call:peer_disconnected', ticketCode: ws.activeTicketCode, ts: Date.now() });
    }
    if (ws.agentHandle) {
      agentStatuses.set(ws.agentHandle, 'available');
      broadcast({ type: 'agent:status', agentHandle: ws.agentHandle, status: 'available', ts: Date.now() });
    }
    clients.delete(ws);
    if (ws.platformUserId && ws.platformRole === 'INTERPRETER') {
      const anotherConnection = Array.from(clients).some((peer) => peer.platformUserId === ws.platformUserId);
      if (!anotherConnection) {
        platform.setPresence(ws.platformUserId, 'OFFLINE').catch((error) => {
          console.error('[PRESENCE] Unable to mark disconnected interpreter offline:', error.message);
        });
      }
    }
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

async function handleWsMessage(ws, data) {
  if (data.type === 'room:auth') {
    if (ws.roomSessionId) {
      ws.send(JSON.stringify({ type: 'error', message: 'Cette connexion est déjà authentifiée' }));
      return;
    }
    const roomToken = String(data.room_token || '');
    const accessToken = String(data.access_token || '');
    if (!roomToken || !accessToken) {
      ws.send(JSON.stringify({ type: 'error', message: 'room_token et access_token sont requis' }));
      return;
    }
    try {
      const room = platform.verifyRoomToken(roomToken);
      const access = jwt.verify(accessToken, JWT_SECRET);
      const authorizedRoom = await platform.authorizeRoomToken(room, roomToken);
      if (access.scope !== 'platform' || access.sub !== room.sub || !authorizedRoom.roomPeers.includes(access.sub)) {
        throw new Error('Utilisateur non autorisé dans cette salle');
      }
      ws.roomToken = roomToken;
      ws.roomClaims = room;
      ws.roomSessionId = room.sessionId;
      ws.platformUserId = access.sub;
      ws.platformRole = access.role;
      ws.send(JSON.stringify({ type: 'room:authenticated', sessionId: room.sessionId, ts: Date.now() }));
      const peerPresent = Array.from(clients).some((peer) => peer !== ws && peer.roomSessionId === room.sessionId);
      if (peerPresent) {
        const joined = { type: 'room:peer_joined', sessionId: room.sessionId, ts: Date.now() };
        ws.send(JSON.stringify(joined));
        broadcast(joined, (peer) => peer !== ws && peer.roomSessionId === room.sessionId);
      }
      return;
    } catch (error) {
      ws.send(JSON.stringify({ type: 'error', message: error.message || 'Authentification de salle refusée' }));
      ws.close(1008, 'Room authentication failed');
      return;
    }
  }

  if (data.type === 'presence:auth') {
    try {
      const access = jwt.verify(String(data.access_token || ''), JWT_SECRET);
      if (access.scope !== 'platform' || access.role !== 'INTERPRETER' || !access.sub) {
        throw new Error('Accès interprète requis');
      }
      ws.platformUserId = access.sub;
      ws.platformRole = access.role;
      const presence = await platform.setPresence(access.sub, 'ONLINE');
      ws.send(JSON.stringify({ type: 'presence:authenticated', ...presence }));
      broadcast({ type: 'agent:presence', userId: access.sub, status: 'ONLINE', ts: Date.now() }, (peer) => peer !== ws);
    } catch (error) {
      ws.send(JSON.stringify({ type: 'error', message: error.message || 'Authentification de présence refusée' }));
      ws.close(1008, 'Presence authentication failed');
    }
    return;
  }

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
      if (!ws.roomToken || !ws.roomClaims || !ws.roomSessionId) {
        ws.send(JSON.stringify({ type: 'error', message: 'Signalisation refusée : authentification room_token requise' }));
        return;
      }
      await platform.authorizeRoomToken(ws.roomClaims, ws.roomToken);
      broadcast(
        { type: data.type, sessionId: ws.roomSessionId, offer: data.offer, answer: data.answer, candidate: data.candidate, ts: Date.now() },
        (peer) => peer !== ws && peer.roomSessionId === ws.roomSessionId
      );
      break;
    case 'call:hangup': {
      if (data.ticketCode) {
        ws.activeTicketCode = String(data.ticketCode);
        if (Number.isFinite(Number(data.remainingSeconds))) ws.remainingSeconds = Math.max(0, Math.floor(Number(data.remainingSeconds)));
        if (data.type === 'call:hangup' && activeTicketSessions.get(data.ticketCode) === ws) activeTicketSessions.delete(data.ticketCode);
      }
      broadcast({ ...data, ts: Date.now() }, (peer) => peer !== ws && (!ws.roomSessionId || peer.roomSessionId === ws.roomSessionId));
      break;
    }
    case 'presence:heartbeat': {
      if (!ws.platformUserId || ws.platformRole !== 'INTERPRETER') {
        ws.send(JSON.stringify({ type: 'error', message: 'Authentification interprète requise' }));
        return;
      }
      const presence = await platform.setPresence(ws.platformUserId, data.status || 'ONLINE');
      ws.send(JSON.stringify({ type: 'presence:heartbeat_ack', ...presence }));
      broadcast({ type: 'agent:presence', userId: ws.platformUserId, status: presence.status, ts: Date.now() }, (peer) => peer !== ws);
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
    case 'call:accept': {
      const ticketCode = String(data.ticketCode || '').trim();
      if (ticketCode) {
        callTickets.get('SELECT * FROM call_tickets WHERE ticket_code=?', [ticketCode]).then((ticket) => {
          if (ticket && (Number(ticket.remaining_seconds) <= 0 || ticket.status === 'completed' || ticket.status === 'cancelled')) {
            ws.send(JSON.stringify({ type: 'call:expired', ticketCode, message: 'Crédit épuisé', ts: Date.now() }));
            return;
          }
          const existing = activeTicketSessions.get(ticketCode);
          if (existing && existing !== ws) { ws.send(JSON.stringify({ type: 'call:blocked', ticketCode, message: 'Ce ticket est déjà consommé par une autre session', ts: Date.now() })); return; }
          activeTicketSessions.set(ticketCode, ws); ws.activeTicketCode = ticketCode;
          if (Number.isFinite(Number(data.remainingSeconds))) ws.remainingSeconds = Math.max(0, Math.floor(Number(data.remainingSeconds)));
          if (data.agentHandle) { ws.agentHandle = data.agentHandle; agentStatuses.set(data.agentHandle, 'in_call'); broadcast({ type: 'agent:status', agentHandle: data.agentHandle, status: 'in_call', ts: Date.now() }); }
          broadcast({ ...data, ts: Date.now() }, (peer) => peer !== ws);
        }).catch(() => ws.send(JSON.stringify({ type: 'call:blocked', ticketCode, message: 'Ticket impossible à vérifier', ts: Date.now() })));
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
    const handleSafe = safeText(handle, 80);
    const emailSafe = String(email || '').trim();
    if (!handleSafe || !password) return res.status(400).json({ error: 'handle et password requis' });
    if (handleSafe !== String(handle).trim() || /[<>]|\b(?:OR|UNION|SELECT|DROP|INSERT|DELETE)\b/i.test(String(handle))) return res.status(400).json({ error: 'Handle invalide' });
    if (emailSafe && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailSafe)) return res.status(400).json({ error: 'Email invalide' });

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
    const handleSafe = safeText(handle, 80);
    if (!handleSafe || !password) return res.status(400).json({ error: 'handle et password requis' });
    if (handleSafe !== String(handle).trim() || /[<>]|\b(?:OR|UNION|SELECT|DROP|INSERT|DELETE)\b/i.test(String(handle))) return res.status(400).json({ error: 'Handle invalide' });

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
app.get('/api/health', async (req, res) => {
  try {
    await platformDb.get('SELECT 1 AS ok');
    res.json({ status: 'ok', service: 'balart-production-v2', persistence: platformDb.isPostgres ? 'postgres' : 'local', port: PORT, ts: Date.now() });
  } catch (error) {
    res.status(503).json({ status: 'error', service: 'balart-production-v2', error: 'database unavailable' });
  }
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

// ===========================================================================
// API — V2 MARKETPLACE, PORTFOLIOS ET SESSIONS
// ===========================================================================
app.post('/api/platform/auth/register', platformHandler((req) => platform.register(req.body || {}), 201));
app.post('/api/platform/auth/login', platformHandler((req) => platform.login(req.body || {})));
app.get('/api/platform/auth/me', platformAuth,
  platformHandler((req) => platform.getCurrentUser(req.platformUser.id)));

app.get('/api/platform/agents', platformHandler((req) => platform.searchInterpreters(req.query || {})));
app.get('/api/platform/agents/:id', platformHandler((req) => platform.getAgentProfile(req.params.id)));

app.post('/api/platform/intents', platformAuth, requirePlatformRole('CLIENT', 'ENTERPRISE'),
  platformHandler((req) => platform.createIntent(req.platformUser.id, req.body || {}), 201));
app.get('/api/platform/intents/:id', platformAuth, requirePlatformRole('CLIENT', 'ENTERPRISE'),
  platformHandler((req) => platform.getIntent(req.platformUser.id, req.params.id)));
app.post('/api/platform/intents/:id/checkout', platformAuth, requirePlatformRole('CLIENT', 'ENTERPRISE'),
  platformHandler(async (req) => {
    const intent = await platform.getIntent(req.platformUser.id, req.params.id);
    const result = await platform.checkout(req.platformUser.id, req.params.id);
    if (intent.mode !== 'SCHEDULED') {
      broadcast({
        type: 'platform:session_incoming',
        sessionId: result.sessionId,
        resumePin: result.resumePin,
        interpreterId: intent.interpreterId,
        mode: intent.mode,
        ts: Date.now(),
      }, (peer) => peer.platformUserId === intent.interpreterId && peer.platformRole === 'INTERPRETER');
    }
    return result;
  }, 201));
app.get('/api/platform/wallet', platformAuth, requirePlatformRole('CLIENT', 'ENTERPRISE'),
  platformHandler((req) => platform.getWallet(req.platformUser.id)));
app.post('/api/platform/wallet/simulate-topup', platformAuth, requirePlatformRole('CLIENT', 'ENTERPRISE'),
  platformHandler((req) => platform.simulateTopup(req.platformUser.id, req.body || {}), 201));

app.post('/api/platform/sessions/:id/accept', platformAuth, requirePlatformRole('INTERPRETER'),
  platformHandler((req) => platform.transitionSession(req.params.id, req.platformUser.id, 'RINGING')));
app.post('/api/platform/sessions/:id/room-token', platformAuth,
  platformHandler((req) => platform.issueRoomToken(req.platformUser.id, req.params.id)));
app.get('/api/platform/sessions/:id/resume-pin', platformAuth,
  platformHandler((req) => platform.getSessionResumePin(req.platformUser.id, req.params.id)));
app.post('/api/platform/sessions/:id/resume', platformAuth,
  platformHandler((req) => platform.resumeRoom(req.platformUser.id, req.params.id, req.body && req.body.pin)));
app.get('/api/platform/sessions/:id/rtc-config', platformAuth,
  platformHandler((req) => platform.getRtcConfiguration(req.platformUser.id, req.params.id)));
app.post('/api/platform/sessions/:id/start', platformAuth, requirePlatformRole('CLIENT', 'INTERPRETER', 'ENTERPRISE'),
  platformHandler((req) => platform.transitionSession(req.params.id, req.platformUser.id, 'IN_PROGRESS')));
app.post('/api/platform/sessions/:id/extend-escrow', platformAuth, requirePlatformRole('CLIENT', 'ENTERPRISE'),
  platformHandler((req) => platform.extendEscrow(req.platformUser.id, req.params.id, req.body || {})));
app.post('/api/platform/sessions/:id/complete', platformAuth, requirePlatformRole('CLIENT', 'INTERPRETER', 'ENTERPRISE'),
  platformHandler((req) => platform.completeSession(req.platformUser.id, req.params.id)));
app.post('/api/platform/sessions/:id/cancel', platformAuth, requirePlatformRole('CLIENT', 'INTERPRETER', 'ENTERPRISE'),
  platformHandler((req) => platform.transitionSession(req.params.id, req.platformUser.id, 'CANCELLED')));
app.post('/api/platform/sessions/:id/dispute', platformAuth, requirePlatformRole('CLIENT', 'INTERPRETER', 'ENTERPRISE'),
  platformHandler((req) => platform.transitionSession(req.params.id, req.platformUser.id, 'DISPUTED')));
app.post('/api/platform/sessions/:id/reviews', platformAuth, requirePlatformRole('CLIENT'),
  platformHandler((req) => platform.submitReview(req.platformUser.id, req.params.id, req.body || {}), 201));
app.get('/api/platform/sessions/:id/recap', platformAuth,
  platformHandler((req) => platform.getRecap(req.platformUser.id, req.params.id)));
app.get('/api/platform/receipts/:sessionId/verify/:hash',
  platformHandler((req) => platform.verifyReceipt(req.params.sessionId, req.params.hash)));

app.get('/api/platform/room/:id', platformRoomAuth,
  platformHandler((req) => platform.getRoomState(req.platformUser.id, req.params.id)));
app.get('/api/platform/sessions/:id/messages', platformAuth,
  platformHandler((req) => platform.listMessages(req.platformUser.id, req.params.id)));
app.post('/api/platform/sessions/:id/messages', platformAuth,
  platformHandler((req) => platform.postMessage(req.platformUser.id, req.params.id, req.body && req.body.body), 201));
app.get('/api/platform/sessions/:id/notes', platformAuth,
  platformHandler((req) => platform.getNote(req.platformUser.id, req.params.id)));
app.put('/api/platform/sessions/:id/notes', platformAuth,
  platformHandler((req) => platform.saveNote(req.platformUser.id, req.params.id, req.body && req.body.body)));

app.put('/api/platform/interpreter/presence', platformAuth, requirePlatformRole('INTERPRETER'),
  platformHandler((req) => platform.setPresence(req.platformUser.id, req.body && req.body.status)));
app.put('/api/platform/interpreter/rate', platformAuth, requirePlatformRole('INTERPRETER'),
  platformHandler((req) => platform.updateInterpreterRate(req.platformUser.id, req.body || {})));
app.post('/api/platform/interpreter/availability', platformAuth, requirePlatformRole('INTERPRETER'),
  platformHandler((req) => platform.setAvailability(req.platformUser.id, req.body && req.body.slots), 201));
app.get('/api/platform/interpreter/availability', platformAuth, requirePlatformRole('INTERPRETER'),
  platformHandler((req) => platform.listAvailability(req.platformUser.id)));
app.get('/api/platform/dashboard', platformAuth,
  platformHandler((req) => platform.listDashboard(req.platformUser)));
app.post('/api/platform/enterprise/members', platformAuth, requirePlatformRole('ENTERPRISE'),
  platformHandler((req) => platform.addEnterpriseMember(req.platformUser.id, req.body || {}), 201));
app.put('/api/platform/admin/interpreters/:id/approval', platformAuth, requirePlatformRole('ADMIN'),
  platformHandler((req) => platform.approveInterpreter(req.platformUser.id, req.params.id, req.body && req.body.status)));
app.put('/api/platform/admin/commission', platformAuth, requirePlatformRole('ADMIN'),
  platformHandler((req) => platform.updateCommission(req.platformUser.id, req.body || {})));

// SPA fallback (routes front hors /api et /ws).
app.get(/^(?!\/api|\/ws).*/, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  console.error('[HTTP] Unhandled request error:', error);
  res.status(500).json({ error: 'Erreur interne du serveur' });
});

// ===========================================================================
// BOOTSTRAP
// ===========================================================================
async function start() {
  await initSchema();
  await platform.initialize();
  if (process.env.NODE_ENV !== 'production' || process.env.ENABLE_DEMO_ACCOUNTS === 'true') {
    await seedDefaultAccounts();
  }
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
    const normalizedPhone = String((req.body || {}).phone || '').replace(/\s+/g, '');
    const paymentOperator = String((req.body || {}).operator || '').toLowerCase();
    const requestedMinutes = Math.floor(Number((req.body || {}).minutes));
    const requestedAmount = Number((req.body || {}).amount_htg);
    const plans = { 10: 250, 20: 450, 30: 650 };
    if (!validHaitiPhone(normalizedPhone)) return res.status(400).json({ error: 'Téléphone Haïti invalide (+509...)' });
    if (!['moncash', 'natcash'].includes(paymentOperator)) {
      return res.status(400).json({ error: 'operator (moncash/natcash) requis' });
    }
    if (!Object.prototype.hasOwnProperty.call(plans, requestedMinutes)) {
      return res.status(400).json({ error: 'Forfait invalide' });
    }
    const amount = plans[requestedMinutes];
    if (requestedAmount !== amount) {
      return res.status(400).json({ error: 'Montant invalide pour le forfait sélectionné' });
    }

    const tranzakKey = process.env.TEST_PAYMENTS === 'sandbox' ? '' : process.env.TRANZAK_API_KEY;
    const paymentMode = process.env.PAYMENT_MODE || (process.env.NODE_ENV === 'production' ? 'disabled' : 'sandbox');
    const sandboxRequested = paymentMode === 'sandbox' || process.env.TEST_PAYMENTS === 'sandbox';
    const sandboxEnabled = sandboxRequested
      && (process.env.NODE_ENV !== 'production' || process.env.ENABLE_PAYMENT_SIMULATION === 'true');
    if (!tranzakKey && !sandboxEnabled) {
      return res.status(503).json({ error: 'Aucun fournisseur de paiement actif n’est configuré' });
    }

    const paidMinutes = requestedMinutes;
    const ticketCode = 'BA-' + crypto.randomBytes(12).toString('hex').toUpperCase();
    const ticket = await callTickets.createCallTicket({
      ticketCode,
      clientPhone: normalizedPhone,
      operator: paymentOperator,
      amountHtg: amount,
      totalSeconds: paidMinutes * 60,
    });

    const publicUrl = publicBaseUrl(req);
    const returnUrl = publicUrl + '/api/payment/return';
    if (tranzakKey) {
      const baseUrl = String(process.env.TRANZAK_BASE_URL || 'https://tranzak.co').replace(/\/$/, '');
      const referenceUrl = encodeURIComponent(ticketCode);
      try {
        const existing = await fetch(baseUrl + '/api/gateway/v1/payments/reference/' + referenceUrl, {
          headers: { 'X-Api-Key': tranzakKey, 'Accept': 'application/json' },
        });
        if (existing.ok) {
          const existingJson = await existing.json();
          const existingPayment = existingJson.data;
          if (existingPayment && existingPayment.status !== 'completed' && existingPayment.status !== 'failed') {
            await run('UPDATE call_tickets SET tranzak_transaction_id=?, payment_status=? WHERE ticket_code=?', [existingPayment.transaction_id, existingPayment.status, ticketCode]);
            return res.status(201).json({ ticket_code: ticket.ticket_code, status: 'pending', mode: 'tranzak', operator: paymentOperator, amount_htg: amount, minutes: paidMinutes, payment_url: existingJson.payment_url || null, return_url: returnUrl, sandbox_confirmation: null, tranzak_transaction_id: existingPayment.transaction_id });
          }
        }
      } catch (e) {}

      const createResponse = await fetch(baseUrl + '/api/gateway/v1/payments', {
        method: 'POST',
        headers: { 'X-Api-Key': tranzakKey, 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({
          amount,
          currency: 'HTG',
          payment_method: paymentOperator,
          customer_name: 'Client BAL\'ART',
          customer_phone: normalizedPhone,
          reference: ticketCode,
          description: 'Forfait BAL\'ART ' + paidMinutes + ' minutes',
          metadata: { ticket_code: ticketCode, phone: normalizedPhone, minutes: paidMinutes },
          return_url: returnUrl,
        }),
      });
      const createJson = await createResponse.json().catch(() => ({}));
      if (!createResponse.ok || !createJson.success || !createJson.transaction_id || !createJson.payment_url) {
        const message = createJson.message || createJson.error || 'Création Tranzak refusée';
        return res.status(createResponse.status === 429 ? 429 : 502).json({ error: message });
      }
      await run('UPDATE call_tickets SET tranzak_transaction_id=?, payment_status=? WHERE ticket_code=?', [createJson.transaction_id, createJson.status || 'processing', ticketCode]);
      return res.status(201).json({
        ticket_code: ticket.ticket_code,
        status: 'pending',
        mode: 'tranzak',
        operator: paymentOperator,
        amount_htg: amount,
        minutes: paidMinutes,
        payment_url: createJson.payment_url,
        return_url: returnUrl,
        tranzak_transaction_id: createJson.transaction_id,
        sandbox_confirmation: null,
      });
    }

    const confirmationUrl = (process.env.PUBLIC_BASE_URL || 'http://localhost:' + PORT) + '/api/payment/confirm';
    const paymentSecret = process.env.PAYMENT_WEBHOOK_SECRET || JWT_SECRET;
    const paymentSignature = crypto.createHmac('sha256', paymentSecret)
      .update(ticket.ticket_code + '|' + normalizedPhone + '|' + paymentOperator + '|' + amount + '|' + paidMinutes)
      .digest('hex');
    return res.status(201).json({
      ticket_code: ticket.ticket_code,
      status: 'pending',
      mode: 'sandbox',
      mode_label: '[SANDBOX / TEST MODE]',
      operator: paymentOperator,
      amount_htg: amount,
      minutes: paidMinutes,
      payment_url: confirmationUrl,
      return_url: returnUrl,
      payment_signature: paymentSignature,
      sandbox_confirmation: { ticket_code: ticket.ticket_code },
    });
  } catch (err) {
    res.status(500).json({ error: 'Initialisation de paiement impossible' });
  }
});

app.post('/api/payment/confirm', async (req, res) => {
  try {
    const ticketCode = String((req.body || {}).ticket_code || '').trim();
    if (!ticketCode) return res.status(400).json({ error: 'ticket_code requis' });

    const ticket = await callTickets.get('SELECT * FROM call_tickets WHERE ticket_code = ?', [ticketCode]);
    if (!ticket) return res.status(404).json({ error: 'Ticket introuvable' });
    if (ticket.status === 'cancelled') return res.status(409).json({ error: 'Ticket annulé' });

    let serverConfirmed = false;
    let sandboxMode = false;
    if (ticket.tranzak_transaction_id && process.env.TRANZAK_API_KEY) {
      const baseUrl = String(process.env.TRANZAK_BASE_URL || 'https://tranzak.co').replace(/\/$/, '');
      const verifyResponse = await fetch(baseUrl + '/api/gateway/v1/payments/' + encodeURIComponent(ticket.tranzak_transaction_id) + '/verify', {
        method: 'POST',
        headers: { 'X-Api-Key': process.env.TRANZAK_API_KEY, 'Accept': 'application/json' },
      });
      const verified = await verifyResponse.json().catch(() => ({}));
      serverConfirmed = verifyResponse.ok && verified.success && verified.data && verified.data.status === 'completed';
    } else {
      const paymentMode = process.env.PAYMENT_MODE || (process.env.NODE_ENV === 'production' ? 'disabled' : 'sandbox');
      sandboxMode = (paymentMode === 'sandbox' || process.env.TEST_PAYMENTS === 'sandbox')
        && (process.env.NODE_ENV !== 'production' || process.env.ENABLE_PAYMENT_SIMULATION === 'true');
      if (!sandboxMode) return res.status(503).json({ error: 'Le mode [SANDBOX / TEST MODE] est désactivé' });
      const providedSignature = String((req.body || {}).payment_signature || '').trim();
      if (!providedSignature) return res.status(401).json({ error: 'payment_signature requis' });
      const paymentSecret = process.env.PAYMENT_WEBHOOK_SECRET || JWT_SECRET;
      const expectedSignature = crypto.createHmac('sha256', paymentSecret)
        .update(ticket.ticket_code + '|' + ticket.client_phone + '|' + ticket.operator + '|' + ticket.amount_htg + '|' + Math.floor(ticket.total_seconds / 60))
        .digest('hex');
      serverConfirmed = /^[a-f0-9]{64}$/i.test(providedSignature)
        && crypto.timingSafeEqual(Buffer.from(providedSignature, 'hex'), Buffer.from(expectedSignature, 'hex'));
    }

    if (!serverConfirmed) return res.status(202).json({ confirmed: false, ticket });

    let callId = null;
    if (ticket.status !== 'paid' && ticket.status !== 'active' && ticket.status !== 'completed') {
      await callTickets.run(
        `UPDATE call_tickets SET status='paid', remaining_seconds=total_seconds, payment_status='completed', paid_at=datetime('now'), updated_at=datetime('now') WHERE ticket_code=?`,
        [ticketCode]
      );
      const callResult = await callTickets.run(
        `INSERT INTO language_calls (user_handle, target_language, level, status) VALUES (?, 'fr', ?, 'pending')`,
        ['guest_' + String(ticket.client_phone).slice(-8), `${ticket.operator} · ${Math.floor(ticket.total_seconds / 60)} min`]
      );
      callId = callResult.id;
      broadcast({ type: 'language:call_incoming', callId, ticketCode, userHandle: 'guest_' + String(ticket.client_phone).slice(-8), ts: Date.now() });
      broadcast({ type: 'agent:ring', ticketCode, ts: Date.now() });
    }

    const confirmed = await callTickets.get('SELECT * FROM call_tickets WHERE ticket_code = ?', [ticketCode]);
    res.json({
      confirmed: true,
      ticket: confirmed,
      call_id: callId,
      ...(sandboxMode ? { mode_label: '[SANDBOX / TEST MODE]' } : {}),
    });
  } catch (err) {
    res.status(500).json({ error: 'Confirmation impossible' });
  }
});

app.post('/api/payment/webhook', async (req, res) => {
  try {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
    const secret = process.env.TRANZAK_WEBHOOK_SECRET;
    const signature = String(req.headers['x-tranzak-signature'] || '').toLowerCase();
    if (!secret) return res.status(503).json({ error: 'Webhook Tranzak non configuré' });
    const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    if (!/^\/?[a-f0-9]{64}$/.test(signature) || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) {
      return res.status(403).json({ error: 'Signature Tranzak invalide' });
    }

    const body = JSON.parse(rawBody.toString('utf8'));
    const event = String(body.event || req.headers['x-tranzak-event'] || '').trim();
    const data = body.data || {};
    const transactionId = String(data.transaction_id || '').trim();
    const ticketCode = String(data.reference || '').trim();
    if (!transactionId || !ticketCode) return res.status(400).json({ error: 'Événement Tranzak incomplet' });

    const ticket = await callTickets.get('SELECT * FROM call_tickets WHERE ticket_code=?', [ticketCode]);
    if (!ticket) return res.status(404).json({ error: 'Ticket introuvable' });

    const eventKey = event || 'payment.event';
    let inserted;
    try {
      inserted = await run('INSERT INTO processed_payment_events (transaction_id, event) VALUES (?, ?)', [transactionId, eventKey]);
    } catch (error) {
      if (String(error.message).includes('UNIQUE')) return res.status(200).json({ received: true, duplicate: true });
      throw error;
    }

    if (event === 'payment.failed' || data.status === 'failed') {
      await run("UPDATE call_tickets SET status='cancelled', payment_status='failed', updated_at=datetime('now') WHERE ticket_code=?", [ticketCode]);
      return res.status(200).json({ received: true, status: 'failed' });
    }

    if (event !== 'payment.success' && data.status !== 'completed') {
      return res.status(200).json({ received: true, status: 'pending' });
    }

    if (String(data.reference || '') !== ticketCode) return res.status(403).json({ error: 'Référence Tranzak incompatible' });
    if (Number(data.amount) !== Number(ticket.amount_htg) || String(data.currency).toUpperCase() !== 'HTG') {
      return res.status(403).json({ error: 'Montant ou devise incompatible' });
    }

    if (ticket.status !== 'paid' && ticket.status !== 'active' && ticket.status !== 'completed') {
      await run(
        `UPDATE call_tickets SET status='paid', remaining_seconds=total_seconds, tranzak_transaction_id=?, payment_status='completed', paid_at=datetime('now'), updated_at=datetime('now') WHERE ticket_code=?`,
        [transactionId, ticketCode]
      );
      const callResult = await run(
        `INSERT INTO language_calls (user_handle, target_language, level, status) VALUES (?, 'fr', ?, 'pending')`,
        ['guest_' + String(ticket.client_phone).slice(-8), `${ticket.operator} · ${Math.floor(ticket.total_seconds / 60)} min`]
      );
      broadcast({ type: 'language:call_incoming', callId: callResult.id, ticketCode, ts: Date.now() });
      broadcast({ type: 'agent:ring', ticketCode, ts: Date.now() });
    }
    return res.status(200).json({ received: true, confirmed: true, ticket_code: ticketCode });
  } catch (error) {
    res.status(500).json({ error: 'Webhook Tranzak impossible' });
  }
});

app.post('/api/payment/init-return', async (req, res) => {
  try {
    const ticketCode = String((req.body || {}).ticket_code || '').trim();
    if (!ticketCode) return res.status(400).json({ error: 'ticket_code requis' });
    const ticket = await callTickets.get('SELECT * FROM call_tickets WHERE ticket_code=?', [ticketCode]);
    if (!ticket) return res.status(404).json({ error: 'Ticket introuvable' });
    if (!ticket.tranzak_transaction_id || !process.env.TRANZAK_API_KEY) {
      return res.status(202).json({ confirmed: false, ticket });
    }
    const baseUrl = String(process.env.TRANZAK_BASE_URL || 'https://tranzak.co').replace(/\/$/, '');
    const verifyResponse = await fetch(baseUrl + '/api/gateway/v1/payments/' + encodeURIComponent(ticket.tranzak_transaction_id) + '/verify', {
      method: 'POST',
      headers: { 'X-Api-Key': process.env.TRANZAK_API_KEY, 'Accept': 'application/json' },
    });
    const verified = await verifyResponse.json().catch(() => ({}));
    if (!verifyResponse.ok || !verified.success || !verified.data || verified.data.status !== 'completed') {
      return res.status(202).json({ confirmed: false, ticket });
    }
    if (ticket.status !== 'paid' && ticket.status !== 'active' && ticket.status !== 'completed') {
      await run("UPDATE call_tickets SET status='paid', remaining_seconds=total_seconds, payment_status='completed', paid_at=datetime('now'), updated_at=datetime('now') WHERE ticket_code=?", [ticketCode]);
      await run("INSERT INTO language_calls (user_handle, target_language, level, status) VALUES (?, 'fr', ?, 'pending')", ['guest_' + String(ticket.client_phone).slice(-8), `${ticket.operator} · ${Math.floor(ticket.total_seconds / 60)} min`]);
    }
    const confirmed = await callTickets.get('SELECT * FROM call_tickets WHERE ticket_code=?', [ticketCode]);
    return res.json({ confirmed: true, ticket: confirmed });
  } catch (error) {
    res.status(500).json({ error: 'Vérification du retour impossible' });
  }
});

// ===========================================================================
// API — TICKETS, RETOUR PAIEMENT & FINANCE
// ==========================================================================
app.get('/api/tickets/balance/:phone', async (req, res) => {
  try {
    const phone = String(req.params.phone || '').replace(/\s+/g, '');
    if (!phone) return res.status(400).json({ error: 'phone requis' });
    const ticket = await callTickets.getPhoneBalance(phone);
    if (!ticket) return res.json({ remaining_seconds: 0, remaining_minutes: 0, ticket_code: null });
    const remainingSeconds = Math.max(0, Number(ticket.remaining_seconds) || 0);
    res.json({
      ticket_code: ticket.ticket_code,
      remaining_seconds: remainingSeconds,
      remaining_minutes: Math.ceil(remainingSeconds / 60),
      status: ticket.status,
      amount_htg: ticket.amount_htg,
    });
  } catch (err) {
    res.status(500).json({ error: 'Solde indisponible' });
  }
});

app.get('/api/admin/finance-stats', requireRole('teacher'), async (req, res) => {
  try {
    const moncashRow = await get(
      "SELECT COALESCE(SUM(amount_htg), 0) AS total FROM call_tickets WHERE operator='moncash' AND status IN ('paid','active','completed')",
    );
    const natcashRow = await get(
      "SELECT COALESCE(SUM(amount_htg), 0) AS total FROM call_tickets WHERE operator='natcash' AND status IN ('paid','active','completed')",
    );
    const reserveRow = await get(
      "SELECT COALESCE(SUM(remaining_seconds), 0) AS seconds FROM call_tickets WHERE remaining_seconds > 0",
    );
    const replayRow = await get('SELECT COUNT(*) AS count FROM processed_payment_events');
    const recentTickets = await all(
      'SELECT ticket_code, operator, amount_htg, status, payment_status, updated_at FROM call_tickets ORDER BY updated_at DESC, id DESC LIMIT 20',
    );
    res.json({
      revenue: {
        moncash_htg: Number(moncashRow.total) || 0,
        natcash_htg: Number(natcashRow.total) || 0,
      },
      minutes: { reserve: Math.floor((Number(reserveRow.seconds) || 0) / 60) },
      replay_rate: Number(replayRow.count) || 0,
      recent_tickets: recentTickets,
      updated_at: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({ error: 'Statistiques financières indisponibles' });
  }
});

app.get('/api/webrtc/ice-config', (req, res) => {
  const iceServers = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];
  res.json({ iceServers, public_base_url: publicBaseUrl(req), wss: publicBaseUrl(req).replace(/^http/, 'ws') + '/ws' });
});

app.get('/api/rtc-config', (req, res) => res.redirect(307, '/api/webrtc/ice-config'));

app.post('/api/payment/return', async (req, res) => {
  try {
    const ticketCode = String((req.body || {}).ticket_code || '').trim();
    if (!ticketCode) return res.status(400).json({ error: 'ticket_code requis' });
    const ticket = await callTickets.get('SELECT * FROM call_tickets WHERE ticket_code=?', [ticketCode]);
    if (!ticket) return res.status(404).json({ error: 'Ticket introuvable' });
    if (ticket.status === 'paid' || ticket.status === 'active' || ticket.status === 'completed') {
      return res.json({ confirmed: true, ticket });
    }
    res.json({ confirmed: false, ticket });
  } catch (err) {
    res.status(500).json({ error: 'Retour de paiement impossible' });
  }
});
