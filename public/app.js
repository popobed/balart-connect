'use strict';

/* ============================================================================
   BAL'ART PRODUCTION V2 — Frontend unifié (Zero-Blocked)
   ============================================================================ */

/* ---------------------------------------------------------------------------
   0. SESSION — authentification réelle (aucun utilisateur par défaut)
   --------------------------------------------------------------------------- */
window.currentUser = null;

const SESSION_KEY = 'balart_session_v2';

function saveSession(user, token) {
  window.currentUser = user;
  try { localStorage.setItem(SESSION_KEY, JSON.stringify({ user, token })); } catch (e) { /* stockage indisponible */ }
}

function clearSession() {
  window.currentUser = null;
  try { localStorage.removeItem(SESSION_KEY); } catch (e) { /* stockage indisponible */ }
}

function loadStoredSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function authToken() {
  const stored = loadStoredSession();
  return stored ? stored.token : null;
}

const state = {
  courses: [],
  foodProducts: [],
  deliveryRequests: [],
  languageCalls: [],
  sections: [],
  activeView: 'home',
  activeEduTab: 'free',
  activeChatCourseId: null,
  ws: null,
};

/* ---------------------------------------------------------------------------
   1. LOGO VECTORIEL SVG — BAL'ART Production
   ---------------------------------------------------------------------------
   Génère un SVG réutilisable : arc supérieur texte, crayon vertical bleu/jaune,
   tache d'aquarelle multicolore en fond.
   ------------------------------------------------------------------------- */
function renderLogo(size) {
  const s = size || 45;
  const uid = 'balartlogo' + Math.random().toString(36).slice(2, 9);
  return `
  <svg width="${s}" height="${s}" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Logo BAL'ART Production">
    <defs>
      <path id="arc-${uid}" d="M 10,55 A 40,40 0 0 1 90,55" fill="none" />
      <linearGradient id="pencil-${uid}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#ffc23c" />
        <stop offset="45%" stop-color="#ffc23c" />
        <stop offset="45%" stop-color="#1e5fbf" />
        <stop offset="100%" stop-color="#1e5fbf" />
      </linearGradient>
    </defs>

    <!-- Tache d'aquarelle multicolore -->
    <circle cx="35" cy="60" r="22" fill="#ff5b8f" opacity="0.35" />
    <circle cx="60" cy="68" r="20" fill="#17b3a3" opacity="0.35" />
    <circle cx="50" cy="50" r="24" fill="#8a5cf6" opacity="0.25" />
    <circle cx="42" cy="58" r="16" fill="#ffc23c" opacity="0.30" />

    <!-- Crayon vertical bleu/jaune -->
    <g transform="translate(50,58) rotate(15)">
      <rect x="-4" y="-28" width="8" height="40" rx="2" fill="url(#pencil-${uid})" stroke="#1a1d29" stroke-width="1" />
      <polygon points="-4,-28 4,-28 0,-40" fill="#f2c9a0" stroke="#1a1d29" stroke-width="1" />
      <polygon points="-1.5,-36 1.5,-36 0,-40" fill="#3a2b1f" />
    </g>

    <!-- Arc supérieur texte -->
    <text font-size="9.5" font-weight="700" fill="#1a1d29" letter-spacing="0.5">
      <textPath href="#arc-${uid}" startOffset="50%" text-anchor="middle">BAL'ART Production</textPath>
    </text>
  </svg>`;
}

/* ---------------------------------------------------------------------------
   2. UTILITAIRES
   ------------------------------------------------------------------------- */
function qs(sel, root) { return (root || document).querySelector(sel); }
function qsa(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }
function esc(str) {
  return String(str == null ? '' : str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function toast(message, type) {
  const container = qs('#toastContainer');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast ${type || ''}`.trim();
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3800);
}

async function api(path, options) {
  const opts = Object.assign({}, options || {});
  opts.headers = Object.assign({ 'Content-Type': 'application/json' }, options && options.headers);
  const token = authToken();
  if (token) opts.headers['Authorization'] = `Bearer ${token}`;
  if (opts.body && typeof opts.body !== 'string') opts.body = JSON.stringify(opts.body);
  const res = await fetch(path, opts);
  let data = null;
  try { data = await res.json(); } catch (e) { /* no body */ }
  if (!res.ok) throw new Error((data && data.error) || `Erreur HTTP ${res.status}`);
  return data;
}

function requireAuth() {
  if (!window.currentUser) {
    toast('Veuillez vous connecter pour continuer', 'error');
    openAuthModal('login');
    return false;
  }
  return true;
}

/* ---------------------------------------------------------------------------
   3. TOPBAR (NavBar + Favicon dynamique + I18n + solde MonCash)
   ------------------------------------------------------------------------- */
const NAV_ITEMS = [
  { key: 'home', label: '🏠 Accueil' },
  { key: 'education', label: '🎓 Education' },
  { key: 'language', label: '🗣️ Language' },
  { key: 'food', label: '🍲 Food' },
  { key: 'delivery', label: '🚚 Livraison' },
  { key: 'fashion', label: '👗 Fashion' },
  { key: 'admin', label: '🛠️ Admin' },
];

function initTopBar() {
  qs('#navLogo').innerHTML = renderLogo(45);
  // Le logo du dock de contact (34px) est rendu par Balart3DEngine lui-même
  // (voir init3DEngine / contactOptions.logoRenderer) — plus de #widgetLogo ici.

  // Favicon dynamique généré depuis le SVG du logo.
  const svgMarkup = renderLogo(64);
  const faviconUrl = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgMarkup)));
  qs('#favicon').setAttribute('href', faviconUrl);

  const nav = qs('#mainNav');
  nav.innerHTML = NAV_ITEMS.map((item) =>
    `<button data-view="${item.key}" class="${item.key === state.activeView ? 'active' : ''}">${item.label}</button>`
  ).join('');
  nav.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-view]');
    if (!btn) return;
    switchView(btn.dataset.view);
  });

  const langSelect = qs('#langSelect');
  langSelect.addEventListener('change', () => {
    if (window.currentUser) window.currentUser.lang = langSelect.value;
    toast(`Langue changée : ${langSelect.value.toUpperCase()}`, 'success');
  });

  qs('#loginBtn').addEventListener('click', () => openAuthModal('login'));
  qs('#logoutBtn').addEventListener('click', doLogout);

  refreshTopBar();
}

/** Met à jour uniquement les éléments dépendant de l'état de session (appelé
 *  après login/logout/restauration), sans ré-attacher les écouteurs. */
function refreshTopBar() {
  const loggedIn = !!window.currentUser;
  qs('#loginBtn').hidden = loggedIn;
  qs('#userPill').hidden = !loggedIn;
  qs('#moncashPill').hidden = !loggedIn;

  if (loggedIn) {
    qs('#userHandle').textContent = window.currentUser.handle;
    qs('#userRoleBadge').textContent = window.currentUser.role;
    qs('#moncashBalance').textContent = Number(window.currentUser.moncash_balance || 0).toFixed(2);
    qs('#langSelect').value = window.currentUser.lang || 'fr';
  }

  const adminNavBtn = qs('#mainNav button[data-view="admin"]');
  if (adminNavBtn) adminNavBtn.hidden = !(window.currentUser && window.currentUser.role === 'superadmin');

  // Si la vue Admin est active mais l'utilisateur n'est plus superadmin, retour à l'accueil.
  if (state.activeView === 'admin' && !(window.currentUser && window.currentUser.role === 'superadmin')) {
    switchView('home');
  }
}

function doLogout() {
  clearSession();
  refreshTopBar();
  toast('Déconnexion réussie', 'success');
  switchView('home');
}

/* ---------------------------------------------------------------------------
   3bis. MODAL D'AUTHENTIFICATION (Connexion / Inscription)
   ------------------------------------------------------------------------- */
let authMode = 'login';

function initAuthModal() {
  qs('#authModalLogo').innerHTML = renderLogo(56);

  qs('#authModalClose').addEventListener('click', closeAuthModal);
  qs('#authModalBackdrop').addEventListener('click', closeAuthModal);

  qsa('.auth-toggle-btn').forEach((btn) => btn.addEventListener('click', () => {
    authMode = btn.dataset.mode;
    updateAuthModalMode();
  }));

  qs('#authForm').addEventListener('submit', handleAuthSubmit);
}

function openAuthModal(mode) {
  authMode = mode || 'login';
  updateAuthModalMode();
  qs('#authError').hidden = true;
  qs('#authModal').hidden = false;
  qs('#authHandle').focus();
}

function closeAuthModal() {
  qs('#authModal').hidden = true;
}

function updateAuthModalMode() {
  qsa('.auth-toggle-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === authMode));
  qs('#authModalTitle').textContent = authMode === 'login' ? 'Connexion' : 'Inscription';
  qs('#authSubmitBtn').textContent = authMode === 'login' ? 'Se connecter' : "S'inscrire";
  qs('#authEmailWrap').hidden = authMode === 'login';
  qs('#authPassword').setAttribute('autocomplete', authMode === 'login' ? 'current-password' : 'new-password');
}

async function handleAuthSubmit(e) {
  e.preventDefault();
  const handle = qs('#authHandle').value.trim();
  const password = qs('#authPassword').value;
  const email = qs('#authEmail').value.trim();
  const errorBox = qs('#authError');
  errorBox.hidden = true;

  try {
    const data = authMode === 'login'
      ? await api('/api/auth/login', { method: 'POST', body: { handle, password } })
      : await api('/api/auth/register', { method: 'POST', body: { handle, password, email: email || undefined } });

    saveSession({
      id: data.id,
      handle: data.handle,
      role: data.role || 'user',
      lang: data.lang || 'fr',
      moncash_balance: data.moncash_balance || 0,
    }, data.token);

    qs('#authForm').reset();
    closeAuthModal();
    refreshTopBar();
    renderActiveView();
    toast(`Bienvenue, ${window.currentUser.handle} !`, 'success');
  } catch (err) {
    errorBox.textContent = err.message;
    errorBox.hidden = false;
  }
}

async function restoreSession() {
  const stored = loadStoredSession();
  if (!stored || !stored.token) return;
  try {
    const me = await api('/api/auth/me');
    saveSession(me, stored.token);
  } catch (e) {
    clearSession();
  }
}

function switchView(viewKey) {
  state.activeView = viewKey;
  qsa('#mainNav button').forEach((b) => b.classList.toggle('active', b.dataset.view === viewKey));
  qsa('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${viewKey}`));
  renderActiveView();
}

function renderActiveView() {
  switch (state.activeView) {
    case 'home': return renderHome();
    case 'education': return renderEducation();
    case 'language': return renderLanguage();
    case 'food': return renderFood();
    case 'delivery': return renderDelivery();
    case 'fashion': return renderFashion();
    case 'admin': return renderAdmin();
  }
}

/* ---------------------------------------------------------------------------
   4. VUE ACCUEIL
   ------------------------------------------------------------------------- */
function renderHome() {
  const el = qs('#view-home');
  el.innerHTML = `
    <div class="hero">
      <h1>Bienvenue sur BAL'ART Production</h1>
      <p>La plateforme unifiée : éducation créative, apprentissage des langues, marketplace culinaire,
      livraison confidentielle et vitrine fashion — le tout connecté en temps réel.</p>
    </div>
    <div class="module-grid">
      ${NAV_ITEMS.filter((i) => i.key !== 'home' && i.key !== 'admin').map((item) => `
        <div class="module-card" data-view="${item.key}">
          <span class="icon">${item.label.split(' ')[0]}</span>
          <h3>${item.label.split(' ').slice(1).join(' ')}</h3>
          <p>Explorez le module ${item.label.split(' ').slice(1).join(' ')} de BAL'ART Production.</p>
        </div>
      `).join('')}
    </div>
    <div id="homeDynamicAnchor"></div>
  `;
  qsa('.module-card', el).forEach((card) => card.addEventListener('click', () => switchView(card.dataset.view)));
}

/* ---------------------------------------------------------------------------
   5. BALART EDUCATION
   ------------------------------------------------------------------------- */
async function loadCourses() {
  try {
    state.courses = await api('/api/courses');
  } catch (e) {
    state.courses = [];
  }
}

function renderEducation() {
  const el = qs('#view-education');
  el.innerHTML = `
    <div class="section-header">
      <h2>🎓 BAL'ART Education</h2>
      <button class="primary" id="newCourseBtn">+ Nouveau cours</button>
    </div>
    <div class="tabs">
      <button class="tab-btn ${state.activeEduTab === 'free' ? 'active' : ''}" data-tab="free">Free</button>
      <button class="tab-btn ${state.activeEduTab === 'premium' ? 'active' : ''}" data-tab="premium">Premium</button>
      <button class="tab-btn ${state.activeEduTab === 'stream' ? 'active' : ''}" data-tab="stream">Espace Stream Prof</button>
    </div>
    <div id="eduTabContent"></div>
  `;

  qsa('.tab-btn', el).forEach((btn) => btn.addEventListener('click', () => {
    state.activeEduTab = btn.dataset.tab;
    renderEducation();
  }));

  qs('#newCourseBtn').addEventListener('click', () => createCourseFlow());

  const content = qs('#eduTabContent');
  if (state.activeEduTab === 'stream') {
    renderStreamSpace(content);
  } else {
    renderCourseList(content, state.activeEduTab);
  }
}

function renderCourseList(container, tier) {
  const courses = state.courses.filter((c) => c.tier === tier);
  container.innerHTML = `
    <div class="course-list">
      ${courses.length ? courses.map((c) => `
        <div class="course-item" data-3d="auto">
          <span class="tag ${c.tier}">${c.tier}</span>
          ${c.stream_live ? '<div><span class="live-dot"></span><b>EN DIRECT</b></div>' : ''}
          <h3>${esc(c.title)}</h3>
          <p>${esc(c.description || 'Aucune description.')}</p>
          <p><small>Instructeur : ${esc(c.instructor_handle || 'N/A')} — ${c.price > 0 ? c.price.toFixed(2) + ' HTG' : 'Gratuit'}</small></p>
          <button class="ghost" data-enroll="${c.id}">S'inscrire</button>
        </div>
      `).join('') : '<div class="empty-state">Aucun cours dans cette catégorie pour le moment.</div>'}
    </div>
  `;
  qsa('[data-enroll]', container).forEach((btn) => btn.addEventListener('click', () => enrollCourse(btn.dataset.enroll)));
}

async function createCourseFlow() {
  if (!requireAuth()) return;
  const title = prompt("Titre du cours :");
  if (!title) return;
  const tier = confirm('OK = Premium, Annuler = Free') ? 'premium' : 'free';
  const price = tier === 'premium' ? Number(prompt('Prix (HTG) :', '25') || 0) : 0;
  try {
    const course = await api('/api/courses', { method: 'POST', body: { title, tier, price, instructor_handle: window.currentUser.handle } });
    state.courses.unshift(course);
    toast('Cours créé avec succès', 'success');
    renderEducation();
  } catch (e) {
    toast(e.message, 'error');
  }
}

async function enrollCourse(courseId) {
  if (!requireAuth()) return;
  try {
    await api(`/api/courses/${courseId}/enroll`, { method: 'POST', body: { user_handle: window.currentUser.handle } });
    toast('Inscription réussie !', 'success');
  } catch (e) {
    toast(e.message, 'error');
  }
}

function renderStreamSpace(container) {
  const liveCourse = state.courses.find((c) => c.stream_live) || state.courses[0];
  state.activeChatCourseId = liveCourse ? liveCourse.id : 'global';

  container.innerHTML = `
    <div class="stream-layout">
      <div>
        <div class="stream-player">
          ${liveCourse && liveCourse.stream_live ? '<span class="live-dot"></span><b>EN DIRECT</b>' : '<b>Aucun stream actif</b>'}
          <div>${esc(liveCourse ? liveCourse.title : 'Espace Stream Prof')}</div>
        </div>
        <div class="admin-panel-actions" style="margin-top:12px;">
          ${liveCourse ? `<button class="primary" id="toggleStreamBtn">${liveCourse.stream_live ? 'Arrêter le direct' : 'Démarrer le direct'}</button>` : ''}
        </div>
      </div>
      <div class="chat-box">
        <div class="chat-messages" id="chatMessages"></div>
        <div class="chat-input-row">
          <input type="text" id="chatInput" placeholder="Écrire dans le chat..." />
          <button class="primary" id="chatSendBtn">Envoyer</button>
        </div>
      </div>
    </div>
  `;

  const streamBtn = qs('#toggleStreamBtn');
  if (streamBtn) {
    streamBtn.addEventListener('click', async () => {
      try {
        const updated = await api(`/api/courses/${liveCourse.id}/stream`, { method: 'POST', body: { live: !liveCourse.stream_live } });
        const idx = state.courses.findIndex((c) => c.id === updated.id);
        if (idx >= 0) state.courses[idx] = updated;
        renderEducation();
      } catch (e) { toast(e.message, 'error'); }
    });
  }

  qs('#chatSendBtn').addEventListener('click', sendChatMessage);
  qs('#chatInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendChatMessage(); });
}

function sendChatMessage() {
  if (!requireAuth()) return;
  const input = qs('#chatInput');
  const text = input.value.trim();
  if (!text) return;
  wsSend({ type: 'chat:message', courseId: state.activeChatCourseId, handle: window.currentUser.handle, text });
  input.value = '';
}

function appendChatMessage(msg) {
  const box = qs('#chatMessages');
  if (!box) return;
  const line = document.createElement('div');
  line.className = 'chat-msg';
  line.innerHTML = `<b>${esc(msg.handle)}:</b> ${esc(msg.text)}`;
  box.appendChild(line);
  box.scrollTop = box.scrollHeight;
}

/* ---------------------------------------------------------------------------
   6. BALART LANGUAGE
   ------------------------------------------------------------------------- */
function renderLanguage() {
  const el = qs('#view-language');
  el.innerHTML = `
    <div class="section-header"><h2>🗣️ BAL'ART Language</h2></div>
    <div class="grid-2">
      <div class="card">
        <h3>Formulaire d'examen de niveau</h3>
        <form class="stack" id="langExamForm">
          <label>Langue cible
            <select name="target_language">
              <option value="en">Anglais</option>
              <option value="fr">Français</option>
              <option value="es">Espagnol</option>
              <option value="ht">Créole Haïtien</option>
            </select>
          </label>
          <label>Niveau estimé
            <select name="level">
              <option value="débutant">Débutant</option>
              <option value="intermédiaire">Intermédiaire</option>
              <option value="avancé">Avancé</option>
            </select>
          </label>
          <button class="primary" type="submit">📞 Appeler un agent maintenant</button>
        </form>
      </div>
      <div class="card">
        <h3>Appels récents</h3>
        <div id="languageCallsList"></div>
      </div>
    </div>
  `;

  qs('#langExamForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!requireAuth()) return;
    const form = new FormData(e.target);
    try {
      const call = await api('/api/language/calls', {
        method: 'POST',
        body: {
          user_handle: window.currentUser.handle,
          target_language: form.get('target_language'),
          level: form.get('level'),
        },
      });
      state.languageCalls.unshift(call);
      toast('Appel déclenché — un agent va vous contacter', 'success');
      renderLanguageCallsList();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  renderLanguageCallsList();
}

function renderLanguageCallsList() {
  const container = qs('#languageCallsList');
  if (!container) return;
  container.innerHTML = state.languageCalls.length
    ? state.languageCalls.slice(0, 8).map((c) => `
        <div class="course-item">
          <span class="tag">${esc(c.status || 'pending')}</span>
          <p><b>${esc(c.user_handle)}</b> → ${esc(c.target_language)} (${esc(c.level)})</p>
        </div>
      `).join('')
    : '<div class="empty-state">Aucun appel pour le moment.</div>';
}

/* ---------------------------------------------------------------------------
   7. BALART FOOD (marketplace + commission 20%)
   ------------------------------------------------------------------------- */
async function loadFoodProducts() {
  try { state.foodProducts = await api('/api/food/products'); } catch (e) { state.foodProducts = []; }
}

function renderFood() {
  const el = qs('#view-food');
  el.innerHTML = `
    <div class="section-header">
      <h2>🍲 BAL'ART Food</h2>
      <button class="primary" id="sellProductBtn">+ Vendre mon produit</button>
    </div>
    <p><small>Commission plateforme : 20% (créditée automatiquement au vendeur sur MonCash après commission)</small></p>
    <div class="product-list" id="foodProductList"></div>
  `;
  qs('#sellProductBtn').addEventListener('click', sellProductFlow);
  renderFoodProductList();
}

function renderFoodProductList() {
  const container = qs('#foodProductList');
  if (!container) return;
  container.innerHTML = state.foodProducts.length
    ? state.foodProducts.map((p) => `
        <div class="product-item" data-3d="auto">
          <span class="tag">${p.image_emoji || '🍽️'} ${esc(p.seller_handle)}</span>
          <h3>${esc(p.name)}</h3>
          <p>${esc(p.description || '')}</p>
          <p><b>${p.price.toFixed(2)} HTG</b> — Stock : ${p.stock}</p>
          <button class="ghost" data-buy="${p.id}" ${p.stock <= 0 ? 'disabled' : ''}>Acheter</button>
        </div>
      `).join('')
    : '<div class="empty-state">Aucun produit publié pour le moment.</div>';

  qsa('[data-buy]', container).forEach((btn) => btn.addEventListener('click', () => buyProduct(btn.dataset.buy)));
}

async function sellProductFlow() {
  if (!requireAuth()) return;
  const name = prompt('Nom du produit :');
  if (!name) return;
  const price = Number(prompt('Prix (HTG) :', '10') || 0);
  const stock = Number(prompt('Stock disponible :', '5') || 0);
  try {
    const product = await api('/api/food/products', {
      method: 'POST',
      body: { seller_handle: window.currentUser.handle, name, price, stock, image_emoji: '🍛' },
    });
    state.foodProducts.unshift(product);
    toast('Produit publié sur le marketplace', 'success');
    renderFoodProductList();
  } catch (e) {
    toast(e.message, 'error');
  }
}

async function buyProduct(id) {
  if (!requireAuth()) return;
  try {
    const result = await api(`/api/food/products/${id}/purchase`, { method: 'POST', body: { buyer_handle: window.currentUser.handle, quantity: 1 } });
    toast(`Achat effectué — commission plateforme : ${result.commission.toFixed(2)} HTG`, 'success');
    await loadFoodProducts();
    renderFoodProductList();
  } catch (e) {
    toast(e.message, 'error');
  }
}

/* ---------------------------------------------------------------------------
   8. BALART LIVRAISON & FASHION
   ------------------------------------------------------------------------- */
async function loadDeliveryRequests() {
  try { state.deliveryRequests = await api('/api/delivery/requests'); } catch (e) { state.deliveryRequests = []; }
}

function renderDelivery() {
  const el = qs('#view-delivery');
  el.innerHTML = `
    <div class="section-header"><h2>🚚 BAL'ART Livraison</h2></div>
    <div class="grid-2">
      <div class="card">
        <h3>Formulaire d'expédition confidentiel</h3>
        <form class="stack" id="deliveryForm">
          <input type="text" name="origin" placeholder="Adresse d'origine" required />
          <input type="text" name="destination" placeholder="Adresse de destination" required />
          <textarea name="package_desc" placeholder="Description du colis (confidentiel)"></textarea>
          <button class="primary" type="submit">🔒 Envoyer la demande</button>
        </form>
      </div>
      <div class="card">
        <h3>Demandes récentes</h3>
        <div class="delivery-list" id="deliveryList"></div>
      </div>
    </div>
  `;

  qs('#deliveryForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!requireAuth()) return;
    const form = new FormData(e.target);
    try {
      const reqRow = await api('/api/delivery/requests', {
        method: 'POST',
        body: {
          sender_handle: window.currentUser.handle,
          origin: form.get('origin'),
          destination: form.get('destination'),
          package_desc: form.get('package_desc'),
          confidential: true,
        },
      });
      state.deliveryRequests.unshift(reqRow);
      toast('Demande de livraison envoyée (confidentielle)', 'success');
      e.target.reset();
      renderDeliveryList();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  renderDeliveryList();
}

function renderDeliveryList() {
  const container = qs('#deliveryList');
  if (!container) return;
  container.innerHTML = state.deliveryRequests.length
    ? state.deliveryRequests.slice(0, 8).map((d) => `
        <div class="course-item">
          <span class="tag">${esc(d.status)}</span>
          <p>${esc(d.origin)} → ${esc(d.destination)}</p>
          <p><small>🔒 Confidentiel — par ${esc(d.sender_handle)}</small></p>
        </div>
      `).join('')
    : '<div class="empty-state">Aucune demande pour le moment.</div>';
}

const FASHION_SHOWCASE = [
  { emoji: '👗', name: 'Robe Aquarelle', price: 45 },
  { emoji: '👕', name: 'T-shirt BAL\'ART', price: 18 },
  { emoji: '🧥', name: 'Veste Artisanale', price: 60 },
  { emoji: '👜', name: 'Sac Brodé', price: 32 },
  { emoji: '🧢', name: 'Casquette Signature', price: 15 },
  { emoji: '👠', name: 'Chaussures Édition Limitée', price: 55 },
];

function renderFashion() {
  const el = qs('#view-fashion');
  el.innerHTML = `
    <div class="section-header"><h2>👗 BAL'ART Fashion — Showcase</h2></div>
    <div class="product-list">
      ${FASHION_SHOWCASE.map((f) => `
        <div class="product-item" data-3d="auto">
          <span class="icon" style="font-size:2rem;">${f.emoji}</span>
          <h3>${esc(f.name)}</h3>
          <p><b>${f.price.toFixed(2)} HTG</b></p>
        </div>
      `).join('')}
    </div>
  `;
}

/* ---------------------------------------------------------------------------
   9. DYNAMIC SECTION ENGINE (Admin)
   ------------------------------------------------------------------------- */
async function loadSections() {
  try { state.sections = await api('/api/sections'); } catch (e) { state.sections = []; }
}

const ROLE_OPTIONS = ['superadmin', 'teacher', 'student', 'vendor', 'user'];

async function renderAdmin() {
  const el = qs('#view-admin');

  if (!window.currentUser || window.currentUser.role !== 'superadmin') {
    el.innerHTML = '<div class="empty-state">🔒 Accès réservé au SuperAdmin. Connectez-vous avec un compte autorisé.</div>';
    return;
  }

  el.innerHTML = `
    <div class="section-header">
      <h2>🛠️ Panneau Admin</h2>
      <button class="primary" id="addSectionBtn">+ Ajouter une section</button>
    </div>
    <p><small>SuperAdmin : ${esc(window.currentUser.handle)} — étendez l'interface dynamiquement sans redéploiement.</small></p>

    <div class="card">
      <h3>👥 Utilisateurs enregistrés</h3>
      <div id="usersTableWrap" class="table-scroll"><div class="empty-state">Chargement...</div></div>
    </div>

    <div id="dynamicSectionsAdminList"></div>
  `;
  qs('#addSectionBtn').addEventListener('click', addSectionFlow);
  renderDynamicSectionsEverywhere();
  await loadAndRenderUsers();
}

async function loadAndRenderUsers() {
  const wrap = qs('#usersTableWrap');
  if (!wrap) return;
  try {
    const users = await api('/api/users');
    wrap.innerHTML = `
      <table class="users-table">
        <thead>
          <tr><th>Handle</th><th>Email</th><th>Rôle</th><th>Solde MonCash</th><th>Actions</th></tr>
        </thead>
        <tbody>
          ${users.map((u) => `
            <tr>
              <td>${esc(u.handle)}</td>
              <td>${esc(u.email || '—')}</td>
              <td>
                <select class="role-select" data-handle="${esc(u.handle)}">
                  ${ROLE_OPTIONS.map((r) => `<option value="${r}" ${r === u.role ? 'selected' : ''}>${r}</option>`).join('')}
                </select>
              </td>
              <td>${Number(u.moncash_balance).toFixed(2)} HTG</td>
              <td>
                <button class="ghost small" data-save-role="${esc(u.handle)}">Enregistrer</button>
                <button class="danger" data-delete-user="${esc(u.handle)}" ${u.handle === 'superadmin' ? 'disabled title="Compte protégé"' : ''}>Supprimer</button>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
    qsa('[data-save-role]', wrap).forEach((btn) => btn.addEventListener('click', () => updateUserRole(btn.dataset.saveRole)));
    qsa('[data-delete-user]', wrap).forEach((btn) => btn.addEventListener('click', () => deleteUser(btn.dataset.deleteUser)));
  } catch (e) {
    wrap.innerHTML = `<div class="empty-state">Erreur de chargement : ${esc(e.message)}</div>`;
  }
}

async function updateUserRole(handle) {
  const wrap = qs('#usersTableWrap');
  const select = wrap && wrap.querySelector(`.role-select[data-handle="${CSS.escape(handle)}"]`);
  if (!select) return;
  const role = select.value;
  try {
    await api(`/api/users/${encodeURIComponent(handle)}/role`, { method: 'PUT', body: { role } });
    toast(`Rôle de ${handle} mis à jour : ${role}`, 'success');
    if (window.currentUser.handle === handle) {
      window.currentUser.role = role;
      refreshTopBar();
    }
  } catch (e) {
    toast(e.message, 'error');
  }
}

async function deleteUser(handle) {
  if (!confirm(`Supprimer le compte "${handle}" ?`)) return;
  try {
    await api(`/api/users/${encodeURIComponent(handle)}`, { method: 'DELETE' });
    toast(`Utilisateur ${handle} supprimé`, 'success');
    await loadAndRenderUsers();
  } catch (e) {
    toast(e.message, 'error');
  }
}

async function addSectionFlow() {
  if (!requireAuth()) return;
  const title = prompt('Titre de la nouvelle section :');
  if (!title) return;
  const key = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || `section-${Date.now()}`;
  const icon = prompt('Icône (emoji) :', '✨') || '✨';
  const content = prompt('Contenu / description :', '') || '';
  try {
    const section = await api('/api/sections', { method: 'POST', body: { key, title, icon, content, created_by: window.currentUser.handle } });
    if (!state.sections.find((s) => s.id === section.id)) state.sections.push(section);
    toast('Section ajoutée dynamiquement', 'success');
    renderDynamicSectionsEverywhere();
  } catch (e) {
    toast(e.message, 'error');
  }
}

function renderDynamicSectionsEverywhere() {
  const html = state.sections.map((s) => `
    <div class="dynamic-section" data-section-key="${esc(s.key)}">
      <h3>${esc(s.icon)} ${esc(s.title)}</h3>
      <p>${esc(s.content || '')}</p>
      <small>Ajoutée par ${esc(s.created_by)}</small>
    </div>
  `).join('');

  const mainAnchor = qs('#dynamicSections');
  if (mainAnchor) mainAnchor.innerHTML = html;

  const adminList = qs('#dynamicSectionsAdminList');
  if (adminList) adminList.innerHTML = html || '<div class="empty-state">Aucune section personnalisée pour le moment.</div>';
}

/* ---------------------------------------------------------------------------
   10. WEBSOCKET (hub temps réel unifié)
   ------------------------------------------------------------------------- */
function connectWebSocket() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const url = `${proto}//${location.host}/ws`;
  const ws = new WebSocket(url);
  state.ws = ws;

  ws.addEventListener('open', () => {
    console.log('[WS] Connecté au hub BAL\'ART Production');
  });

  ws.addEventListener('message', (event) => {
    let data;
    try { data = JSON.parse(event.data); } catch (e) { return; }
    handleWsMessage(data);
  });

  ws.addEventListener('close', () => {
    setTimeout(connectWebSocket, 2000);
  });

  ws.addEventListener('error', () => ws.close());
}

function wsSend(payload) {
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify(payload));
  } else {
    toast('Connexion temps réel indisponible — nouvelle tentative...', 'error');
  }
}

function handleWsMessage(data) {
  switch (data.type) {
    case 'welcome':
      break;
    case 'chat:message':
      appendChatMessage(data);
      break;
    case 'language:call_incoming':
      if (window.currentUser && window.currentUser.role === 'superadmin') {
        toast(`📞 Appel entrant : ${data.userHandle || data.user_handle} → ${data.targetLanguage || data.target_language}`, 'success');
      }
      break;
    case 'user:role_updated':
      if (window.currentUser && window.currentUser.handle === data.handle) {
        window.currentUser.role = data.role;
        refreshTopBar();
        toast(`Votre rôle a été mis à jour : ${data.role}`, 'success');
      }
      if (state.activeView === 'admin') loadAndRenderUsers();
      break;
    case 'user:deleted':
      if (window.currentUser && window.currentUser.handle === data.handle) {
        clearSession();
        refreshTopBar();
        switchView('home');
        toast('Votre compte a été supprimé par un administrateur', 'error');
      } else if (state.activeView === 'admin') {
        loadAndRenderUsers();
      }
      break;
    case 'language:call_ack':
      toast(data.message, 'success');
      break;
    case 'food:purchase':
      if (state.activeView === 'food') { loadFoodProducts().then(renderFoodProductList); }
      break;
    case 'food:product_added':
      if (!state.foodProducts.find((p) => p.id === data.product.id)) {
        state.foodProducts.unshift(data.product);
        if (state.activeView === 'food') renderFoodProductList();
      }
      break;
    case 'course:stream_status':
      loadCourses().then(() => { if (state.activeView === 'education') renderEducation(); });
      break;
    case 'section:added':
      if (!state.sections.find((s) => s.id === data.section.id)) {
        state.sections.push(data.section);
        renderDynamicSectionsEverywhere();
      }
      break;
    default:
      break;
  }
}

/* ---------------------------------------------------------------------------
   11. MOTEUR 3D RÉUTILISABLE (Balart3DEngine)
   ---------------------------------------------------------------------------
   Le dock de contact flottant, la mascotte de fond synchronisée au scroll et
   l'oscillation continue des cartes [data-3d="auto"] sont fournis par
   public/balart_3d_engine.js. L'application ne fait que brancher son propre
   comportement métier (auth + envoi WebSocket) via le callback onSubmit.
   ------------------------------------------------------------------------- */
function init3DEngine() {
  if (typeof window.Balart3DEngine === 'undefined') return;
  window.Balart3DEngine.init({
    contactOptions: {
      logoRenderer: renderLogo,
      logoSize: 34,
      onSubmit(text) {
        if (!requireAuth()) return false;
        wsSend({ type: 'chat:message', courseId: 'contact', handle: window.currentUser.handle, text: `[Contact] ${text}` });
        return true;
      },
    },
  });
}

/* ---------------------------------------------------------------------------
   12. BOOTSTRAP
   ------------------------------------------------------------------------- */
function safeCall(fn, label) {
  try {
    fn();
  } catch (err) {
    // Une étape d'initialisation ne doit jamais bloquer les suivantes (ex. la
    // NavBar doit rester utilisable même si un composant annexe échoue).
    console.error(`[Bootstrap] Échec de l'étape "${label}" :`, err);
  }
}

async function bootstrap() {
  safeCall(initTopBar, 'initTopBar');
  safeCall(initAuthModal, 'initAuthModal');
  safeCall(init3DEngine, 'init3DEngine');
  safeCall(connectWebSocket, 'connectWebSocket');

  try {
    await restoreSession();
  } catch (err) {
    console.error('[Bootstrap] Échec de restoreSession :', err);
  }
  safeCall(refreshTopBar, 'refreshTopBar');

  try {
    await Promise.all([loadCourses(), loadFoodProducts(), loadDeliveryRequests(), loadSections()]);
  } catch (err) {
    console.error('[Bootstrap] Échec du chargement initial des données :', err);
  }

  safeCall(renderActiveView, 'renderActiveView');
  safeCall(renderDynamicSectionsEverywhere, 'renderDynamicSectionsEverywhere');
}

document.addEventListener('DOMContentLoaded', bootstrap);
