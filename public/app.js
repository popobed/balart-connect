/* ---------- Home View ---------- */
function renderHome() {
  renderLiveAgents();
  renderPlans();
  checkSavedMinutes();
  renderHomeAgentsAndSolutions();
}
function renderLiveAgents() {
  var count = qs('#agentsOnlineCount');
  if (count) count.textContent = 'Accès console';
}
function renderPlans() {
  if (!qs('#plansGrid')) return;
}
function loadCourses() {
  return api('/api/courses').then(function(courses) {
    state.courses = Array.isArray(courses) ? courses : [];
    var catalog = qs('#courseCatalog');
    if (catalog) {
      catalog.innerHTML = state.courses.length
        ? state.courses.map(function(course) {
            return '<article class="course-card"><span class="section-kicker">' + (course.stream_live ? 'EN DIRECT' : 'FORMATION') + '</span><h2>' + esc(course.title) + '</h2><p>' + esc(course.description || 'Détails de la session à venir.') + '</p><small>' + esc(course.instructor_handle || 'Équipe Bal’Art Academy') + '</small></article>';
          }).join('')
        : '<div class="empty-state">Aucune session n’est publiée pour le moment.</div>';
    }
    var preview = qs('#academySessionsPreview');
    if (preview) {
      preview.innerHTML = state.courses.length
        ? state.courses.slice(0, 3).map(function(course) {
            return '<article class="academy-session-item"><strong>' + esc(course.title) + '</strong><small>' + (course.stream_live ? 'En direct' : 'Session publiée') + '</small></article>';
          }).join('')
        : '<p class="academy-session-empty">Aucune session annoncée pour le moment.</p>';
    }
    return state.courses;
  }).catch(function(error) {
    var catalog = qs('#courseCatalog');
    var preview = qs('#academySessionsPreview');
    if (catalog) catalog.innerHTML = '<div class="empty-state">Impossible de charger les formations. Réessayez plus tard.</div>';
    if (preview) preview.innerHTML = '<p class="academy-session-empty">Calendrier indisponible.</p>';
    console.error('[ACADEMY] Échec du chargement des sessions:', error);
    throw error;
  });
}
function checkSavedMinutes() {
  try {
    var saved = localStorage.getItem('balart_remaining_minutes');
    if (saved) {
      var mins = parseInt(saved, 10);
      if (mins > 0) {
        toast('Vous avez ' + mins + ' minute(s) restante(s) de votre dernière session.', 'success');
      }
    }
  } catch (e) {}
}
function renderHomeAgentsAndSolutions() {
  var agentsList = qs('#homeAgentsList');
  if (agentsList) {
    agentsList.innerHTML = '<article class="agent-card"><div class="agent-card-top"><div class="agent-avatar">BA</div><div class="agent-card-identity"><strong>Console des agents</strong><small>Accès réservé à l’équipe authentifiée</small></div></div><p class="agent-card-description">Connectez-vous pour consulter les appels disponibles et rejoindre une session.</p><button type="button" class="btn-call-primary" data-navigate="workspace">Ouvrir l’espace agent</button></article>';
  }
  var expertise = qs('#expertiseGrid');
  if (expertise) {
    expertise.innerHTML = [
      ['01 / RELATION CLIENT','Support Client','Accompagnement, résolution et fidélisation.'],
      ['02 / INTERPRÉTATION','OPI / VRI','Interprétation professionnelle à la demande.'],
      ['03 / FINTECH','Conseil & Paiement','MonCash, NatCash et suivi sécurisé.'],
      ['04 / FORMATION','Bal\'Art Academy','Formation continue aux métiers BPO.']
    ].map(function(item){ return '<article class="expertise-card"><span class="expertise-category">' + item[0] + '</span><strong>' + item[1] + '</strong><p>' + item[2] + '</p><span class="expertise-arrow">→</span></article>'; }).join('');
  }
}
// BAL'ART TeleConsult — Frontend Unifié
'use strict';

var SESSION_KEY = 'balart_session_v2';
var state = {
  courses: [], foodProducts: [], deliveryRequests: [],
  languageCalls: [], sections: [],
  activeView: 'home', activeRoute: '/balart-one', activeEduTab: 'catalog',
  activeChatCourseId: null, ws: null
};

var NAV_ITEMS = [
  { route: 'balart-one', label: "Bal'Art One" },
  { route: 'billing', label: 'Facturation' },
  { route: 'analytics', label: 'Analytique' },
  { route: 'workspace', label: 'Espace agent' },
  { route: 'academy', label: 'Academy' },
  { route: 'leadership', label: 'Direction' },
  { route: 'contact', label: 'Contact' },
  { route: 'legal', label: 'Mentions légales' }
];

var ROUTES = [
  { name: 'balart-one', path: '/balart-one', view: 'home' },
  { name: 'billing', path: '/billing', view: 'billing' },
  { name: 'analytics', path: '/analytics', view: 'analytics' },
  { name: 'workspace', path: '/workspace', view: 'agent' },
  { name: 'academy', path: '/academy', view: 'education' },
  { name: 'leadership', path: '/leadership', view: 'team' },
  { name: 'contact', path: '/contact', view: 'contact' },
  { name: 'legal', path: '/legal', view: 'legal' },
  { name: 'agents', path: '/agents', view: 'language' }
];

var ROUTE_ALIASES = {
  home: 'balart-one',
  agent: 'workspace',
  education: 'academy',
  team: 'leadership',
  language: 'agents'
};

var PLANS = [
  { id: 'decouverte', name: 'Découverte', minutes: 10, price: 250, desc: 'Pour une question rapide, un conseil express.', popular: false },
  { id: 'standard', name: 'Standard', minutes: 20, price: 450, desc: 'Le bon équilibre pour un échange approfondi.', popular: true },
  { id: 'pro', name: 'Pro', minutes: 30, price: 650, desc: 'Session longue pour les dossiers complexes.', popular: false }
];

var currentUser = null;

var TRANSLATIONS = {
  fr: null,
  ht: {
    'Appeler un conseiller': 'Rele yon konseye', 'Voir les forfaits': 'Wè pakè yo',
    'Espace Agent': 'Espas Ajan', 'Forfaits d\'appel prépayés': 'Pakè apèl prepeye',
    'Choisissez votre volume de minutes. Paiement en HTG, sans engagement.': 'Chwazi kantite minit ou vle. Peman an HTG, san angajman.',
    'Garanties Fintech': 'Garanti Fintech', 'Zéro inscription requise': 'Okenn enskripsyon obligatwa',
    'Paiement instantané MonCash & NatCash': 'Peman rapid MonCash ak NatCash',
    'Protection anti-coupure': 'Pwoteksyon kont koupe', 'Disponible': 'Disponib', 'Appeler': 'Rele',
    'Démarrer votre consultation': 'Kòmanse konsiltasyon ou', 'Lancer l\'appel': 'Kòmanse apèl la'
  },
  en: {
    'Appeler un conseiller': 'Call an advisor', 'Voir les forfaits': 'View plans',
    'Espace Agent': 'Agent Area', 'Forfaits d\'appel prépayés': 'Prepaid call plans',
    'Choisissez votre volume de minutes. Paiement en HTG, sans engagement.': 'Choose your minutes. Pay in HTG, with no commitment.',
    'Garanties Fintech': 'Fintech Guarantees', 'Zéro inscription requise': 'No registration required',
    'Paiement instantané MonCash & NatCash': 'Instant MonCash & NatCash payment',
    'Protection anti-coupure': 'Anti-disconnection protection', 'Disponible': 'Available', 'Appeler': 'Call',
    'Démarrer votre consultation': 'Start your consultation', 'Lancer l\'appel': 'Start call'
  }
};

var selectedPlanId = null;
var selectedProvider = null;
var callInterval = null;
var callElapsed = 0;
var callRemainingSeconds = 0;
var authMode = 'login';
var activeTicketCode = null;
var activeCallSeconds = 0;
var localMediaStream = null;
var peerConnection = null;
var callRoomOpen = false;
var audioOnlyMode = false;
var sandboxPendingPayment = null;

function saveSession(data) { try { localStorage.setItem(SESSION_KEY, JSON.stringify(data)); } catch (e) {} }
function clearSession() { try { localStorage.removeItem(SESSION_KEY); } catch (e) {} }
function loadStoredSession() { try { var raw = localStorage.getItem(SESSION_KEY); return raw ? JSON.parse(raw) : null; } catch (e) { return null; } }
function authToken() { var s = loadStoredSession(); return s && s.token ? s.token : null; }
function requireAuth() { return !!currentUser; }

function qs(sel, root) { return (root || document).querySelector(sel); }
function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
function esc(s) { return String(s).replace(/[&<>"']/g, function(c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function toast(msg, type) {
  var container = qs('#toastContainer');
  if (!container) return;
  while (container.children.length >= 3) container.removeChild(container.firstElementChild);
  var el = document.createElement('div');
  el.className = 'toast' + (type ? ' ' + type : '');
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(function(){ el.classList.add('show'); }, 10);
  setTimeout(function(){ el.classList.remove('show'); setTimeout(function(){ if (el.parentNode) container.removeChild(el); }, 300); }, 3500);
}
function api(path, options) {
  options = options || {};
  var headers = { 'Content-Type': 'application/json' };
  var token = authToken();
  if (token) headers['Authorization'] = 'Bearer ' + token;
  options.headers = Object.assign({}, options.headers, headers);
  options.credentials = 'same-origin';
  return fetch(path, options).then(function(res){
    if (!res.ok) return res.json().then(function(e){ throw new Error(e.error || 'Erreur ' + res.status); });
    return res.json();
  });
}
function renderLogo(size) {
  var s = size || 40;
  return '<svg width="'+s+'" height="'+s+'" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg"><rect width="40" height="40" rx="10" fill="#10B981"/><path d="M10 20 L18 28 L30 12" stroke="white" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}
function initTopBar() {
  var logo = qs('#navLogo');
  if (logo) logo.innerHTML = renderLogo(40);
  var nav = qs('#mainNav');
  if (nav) {
    nav.innerHTML = '';
    NAV_ITEMS.forEach(function(item){
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = item.label;
      btn.dataset.navigate = item.route;
      nav.appendChild(btn);
    });
  }
  qs('#authModalClose').addEventListener('click', closeAuthModal);
  qs('#authModalBackdrop').addEventListener('click', closeAuthModal);
  qsa('.auth-toggle-btn').forEach(function(b){ b.addEventListener('click', function(){ updateAuthModalMode(b.dataset.mode); }); });
  qs('#authForm').addEventListener('submit', handleAuthSubmit);
  qs('#loginBtn').addEventListener('click', function(){
    openAuthModal('login');
  });
  qs('#logoutBtn').addEventListener('click', doLogout);
  qs('#agentLogoutBtn').addEventListener('click', doLogout);
  qs('#analyticsLoginBtn').addEventListener('click', function(){ openAuthModal('login'); });
  qs('#refreshFinanceBtn').addEventListener('click', loadFinanceStats);
  qs('#langSelect').addEventListener('change', function(e){
    applyLanguage(e.target.value);
    if (currentUser) api('/api/auth/me', {method:'PUT', body:JSON.stringify({lang:e.target.value})}).catch(function(){ });
  });
  qs('#payMonCash').addEventListener('click', function(){ selectProvider('moncash'); });
  qs('#payNatCash').addEventListener('click', function(){ selectProvider('natcash'); });
  qs('#payLaunchBtn').addEventListener('click', launchCall);
  qs('#paymentModalClose').addEventListener('click', closePaymentModal);
  qs('#paymentModalBackdrop').addEventListener('click', closePaymentModal);
  qs('#sandboxPaymentClose').addEventListener('click', closeSandboxPaymentModal);
  qs('#sandboxPaymentBackdrop').addEventListener('click', closeSandboxPaymentModal);
  qs('#sandboxValidateBtn').addEventListener('click', validateSandboxPayment);
  preventPaymentFormReload();
  var oldCallBtn = qs('#btnCallAdvisor');
  if (oldCallBtn) oldCallBtn.addEventListener('click', function(){ openPaymentModal('standard'); });
  var oldPlansBtn = qs('#btnViewPlans');
  if (oldPlansBtn) oldPlansBtn.addEventListener('click', function(){ var plans = qs('#plansSection'); if (plans) plans.scrollIntoView({behavior:'smooth'}); });
  var endCallBtn = qs('#btnEndCall');
  if (endCallBtn) endCallBtn.addEventListener('click', function(){ endCall('user'); });
  var oldAgentLoginBtn = qs('#btnAgentLogin');
  if (oldAgentLoginBtn) oldAgentLoginBtn.addEventListener('click', function(){ openAuthModal(); });
  var oldAgentBackBtn = qs('#btnAgentBack');
  if (oldAgentBackBtn) oldAgentBackBtn.addEventListener('click', function(){ switchView('home'); });
  qs('#resumeBalanceBtn').addEventListener('click', function(){
    var phone = qs('#payPhone').value.trim();
    checkTicketBalance(phone).then(function(balance){
      if (balance.remaining_seconds > 0) {
        closePaymentModal();
        openCallRoom(balance.ticket_code, balance.remaining_seconds, false);
      }
    }).catch(function(error){
      var result = qs('#resumeBalanceResult');
      if (result) { result.className = 'auth-error'; result.textContent = error.message; result.hidden = false; }
    });
  });
  qs('#toggleMicBtn').addEventListener('click', function(){
    if (!localMediaStream) return;
    var enabled = false;
    localMediaStream.getAudioTracks().forEach(function(track){ track.enabled = !track.enabled; enabled = track.enabled; });
    qs('#toggleMicBtn').textContent = enabled ? 'Couper le micro' : 'Activer le micro';
  });
  qs('#toggleAudioOnlyBtn').addEventListener('click', function(){
    audioOnlyMode = !audioOnlyMode;
    qs('#callRoom').classList.toggle('audio-only', audioOnlyMode);
    if (localMediaStream) localMediaStream.getVideoTracks().forEach(function(track){ track.enabled = !audioOnlyMode; });
    qs('#toggleAudioOnlyBtn').textContent = audioOnlyMode ? 'Quitter le mode Audio Pur' : 'Mode Audio Pur';
  });
  qs('#hangupBtn').addEventListener('click', function(){ endCallRoom('user'); });
  qs('#callChatForm').addEventListener('submit', function(event){
    event.preventDefault();
    var input = qs('#callChatInput');
    var text = input.value.trim();
    if (!text) return;
    appendCallChatMessage(currentUser ? currentUser.handle : 'Vous', text, true);
    wsCallSend({type:'chat:message', ticketCode:activeTicketCode, handle:currentUser ? currentUser.handle : 'Client', text:text});
    input.value = '';
  });
  var quickPath = qs('#quickPathSelect');
  if (quickPath) quickPath.addEventListener('change', function(event){
    var value = event.target.value;
    if (value === 'language') { openPaymentModal('standard'); }
    else if (value) switchView(value);
  });
}
function refreshTopBar() {
  var userPill = qs('#userPill');
  var moncashPill = qs('#moncashPill');
  var loginBtn = qs('#loginBtn');
  var moncashBalance = qs('#moncashBalance');
  var userHandle = qs('#userHandle');
  var userRoleBadge = qs('#userRoleBadge');
  if (currentUser) {
    if (moncashBalance) moncashBalance.textContent = (currentUser.moncash_balance || 0).toFixed(2);
    if (userHandle) userHandle.textContent = currentUser.handle;
    if (userRoleBadge) userRoleBadge.textContent = currentUser.role;
    if (userPill) userPill.hidden = false;
    if (moncashPill) moncashPill.hidden = false;
    if (loginBtn) loginBtn.textContent = 'Espace Agent';
  } else {
    if (userPill) userPill.hidden = true;
    if (moncashPill) moncashPill.hidden = true;
    if (loginBtn) loginBtn.textContent = 'Espace Agent / Connexion';
  }
  qsa('#mainNav button').forEach(function(b){ b.classList.toggle('active', b.dataset.navigate === state.activeRoute.slice(1)); });
}
function findRoute(name) {
  var routeName = ROUTE_ALIASES[name] || name;
  return ROUTES.find(function(route) { return route.name === routeName || route.path === routeName; });
}
function switchView(name, fromHistory) {
  var route = findRoute(name);
  if (!route) {
    console.error('[NAVIGATION] Route inconnue:', name);
    return;
  }
  if (!fromHistory) history.pushState({ route: route.name }, '', route.path);
  state.activeRoute = route.path;
  name = route.view;
  qsa('#app > .view').forEach(function(v){
    var active = v.id === 'view-' + name;
    v.hidden = !active;
    v.classList.toggle('active', active);
  });
  state.activeView = name;
  refreshTopBar();
  renderActiveView(name);
}
function renderActiveView(name) {
  if (name === 'home') renderHome();
  else if (name === 'agent') { refreshPrivateViews(); renderAgentView(); }
  else if (name === 'education') { loadCourses().catch(function(){}); }
  else if (name === 'analytics') { refreshPrivateViews(); loadFinanceStats(); }
  else if (name === 'contact') { /* Vue déjà rendue dans le DOM */ }
  else if (name === 'language') { /* Annuaire déjà rendu */ }
  else if (name === 'team') { /* Vue équipe déjà rendue */ }
}
function renderRouteFromLocation() {
  var route = ROUTES.find(function(item) { return item.path === window.location.pathname; });
  if (!route) {
    route = ROUTES[0];
    history.replaceState({ route: route.name }, '', route.path);
  }
  switchView(route.name, true);
}
/* ---------- Agent View ---------- */
function applyLanguage(lang) {
  document.documentElement.lang = lang;
  var dictionaries = {
    en: {
      'Parler à un agent libre':'Talk to an available agent',
      'Découvrir nos solutions':'Discover our solutions',
      'Agents disponibles':'Available agents',
      'Voir l\'annuaire':'View directory',
      'Forfaits d\'appel prépayés':'Prepaid call plans',
      'Choisir ce forfait':'Choose this plan',
      'Découverte':'Discovery','Standard':'Standard','Pro':'Pro',
      'Espace Agent / Connexion':'Agent / Login','Espace Agent':'Agent Area',
      'Démarrer votre consultation':'Start your consultation','Lancer l\'appel':'Start call'
    },
    ht: {
      'Parler à un agent libre':'Pale ak yon ajan lib',
      'Découvrir nos solutions':'Dekouvri solisyon nou yo',
      'Agents disponibles':'Ajan ki disponib',
      'Voir l\'annuaire':'Wè anyè a',
      'Forfaits d\'appel prépayés':'Pakè apèl prepeye',
      'Choisir ce forfait':'Chwazi pakè sa a',
      'Découverte':'Dekouvèt','Standard':'Estanda','Pro':'Pwo',
      'Espace Agent / Connexion':'Espas Ajan / Koneksyon','Espace Agent':'Espas Ajan',
      'Démarrer votre consultation':'Kòmanse konsiltasyon ou','Lancer l\'appel':'Kòmanse apèl la'
    }
  };
  var dictionary = dictionaries[lang];
  qsa('[data-original-text]').forEach(function(el){ if (el.dataset.originalText) el.textContent = el.dataset.originalText; });
  if (!dictionary) return;
  var nodes = qsa('h1,h2,h3,.hero-copy p,#btnCallNow,.hero-sub-btn,.plan-name,.plan-desc,.plan-minutes,.plan-card button,.text-link,#loginBtn,#paymentModalTitle,#payLaunchBtn');
  nodes.forEach(function(el){
    var text = el.textContent.trim();
    if (!el.dataset.originalText) el.dataset.originalText = text;
    Object.keys(dictionary).forEach(function(key){ if (text.indexOf(key) !== -1) el.textContent = text.replace(key, dictionary[key]); });
  });
  try { localStorage.setItem('balart_language', lang); } catch (e) {}
}

function openAuthModal(mode) {
  var modal = qs('#authModal');
  if (!modal) return;
  updateAuthModalMode(mode || 'login');
  modal.hidden = false;
  qs('#authHandle').focus();
}
function closeAuthModal() {
  var modal = qs('#authModal');
  if (modal) modal.hidden = true;
  var error = qs('#authError');
  if (error) error.hidden = true;
}
function updateAuthModalMode(mode) {
  authMode = mode;
  qsa('.auth-toggle-btn').forEach(function(button){ button.classList.toggle('active', button.dataset.mode === mode); });
  qs('#authEmailWrap').hidden = mode !== 'register';
  qs('#authModalTitle').textContent = mode === 'register' ? 'Inscription' : 'Connexion';
  qs('#authSubmitBtn').textContent = mode === 'register' ? 'Créer mon compte' : 'Se connecter';
}
function handleAuthSubmit(event) {
  event.preventDefault();
  var handle = qs('#authHandle').value.trim();
  var password = qs('#authPassword').value;
  var email = qs('#authEmail').value.trim();
  var error = qs('#authError');
  if (!handle || !password) { error.textContent = 'Handle et mot de passe requis.'; error.hidden = false; return; }
  if (/[<>]|(?:\\bOR\\b|UNION|SELECT|DROP|INSERT|DELETE)/i.test(handle + ' ' + email)) { error.textContent = 'Caractères non autorisés.'; error.hidden=false; return; }
  if (authMode === 'register' && email && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) { error.textContent='Adresse email invalide.'; error.hidden=false; return; }
  var path = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
  var body = authMode === 'register'
    ? {handle:handle, email:email, password:password, lang:document.documentElement.lang || 'fr'}
    : {handle:handle, password:password};
  api(path, {method:'POST', body:JSON.stringify(body)}).then(function(data){
    currentUser = data;
    if (data.token) saveSession(data);
    closeAuthModal();
    refreshTopBar();
    switchView(state.activeRoute === '/analytics' && data.role === 'superadmin' ? 'analytics' : 'workspace');
  }).catch(function(err){ error.textContent = err.message; error.hidden = false; });
}
function doLogout() {
  clearSession();
  currentUser = null;
  refreshTopBar();
  switchView('balart-one');
  toast('Déconnexion effectuée.', 'success');
}
function restoreSession() {
  var stored = loadStoredSession();
  if (!stored || !stored.token) return;
  currentUser = stored;
  api('/api/auth/me').then(function(user){
    currentUser = Object.assign({}, stored, user);
    saveSession(currentUser);
    refreshTopBar();
    refreshPrivateViews();
    if (state.activeRoute === '/analytics') loadFinanceStats();
    else if (state.activeRoute === '/workspace') renderAgentView();
  }).catch(function(error){
    console.error('[AUTH] Échec de restauration de session:', error);
    clearSession();
    currentUser = null;
    refreshTopBar();
    refreshPrivateViews();
  });
}

function loadAndRenderAgentCalls() {
  fetch('/api/language/calls', {credentials:'same-origin'}).then(function(res){
    if (!res.ok) throw new Error('Chargement des appels impossible');
    return res.json();
  }).then(function(calls){
    state.languageCalls = calls;
    var list = qs('#agentCallsList');
    if (!list) return;
    list.innerHTML = calls.length
      ? '<div class="agent-calls-list">' + calls.map(function(call){
          return '<div class="agent-call-row"><div><strong>' + esc(call.user_handle) + '</strong><br><small>' + esc(call.target_language) + ' · ' + esc(call.level) + '</small></div><div><span class="user-role-badge">' + esc(call.status) + '</span> <button type="button" class="primary small agent-answer-btn" data-call-id="' + call.id + '" data-user="' + esc(call.user_handle) + '">Décrocher</button></div></div>';
        }).join('') + '</div>'
      : '<div class="empty-state">Aucun appel en attente.</div>';
  }).catch(function(error){ toast(error.message, 'danger'); });
}

function renderAgentView() {
  var status = qs('#agentStatus');
  var welcome = qs('#agentWelcome');
  if (currentUser && (currentUser.role === 'superadmin' || currentUser.role === 'teacher')) {
    if (status) { status.textContent = 'EN LIGNE'; status.style.background = 'var(--emerald-soft)'; status.style.color = 'var(--emerald-dark)'; }
    if (welcome) welcome.textContent = 'Bienvenue ' + esc(currentUser.handle) + ', vous êtes connecté en tant que conseiller.';
  } else {
    if (status) { status.textContent = 'HORS LIGNE'; status.style.background = ''; status.style.color = ''; }
    if (welcome) welcome.textContent = 'Connectez-vous pour accéder à votre console d’agent.';
  }
  loadAndRenderAgentCalls();
  loadFinanceStats();
}
/* ---------- Call Console ---------- */
function startCall(plan) {
  var consoleEl = qs('#callConsole');
  var meta = qs('#callMeta');
  callElapsed = 0;
  callRemainingSeconds = plan.minutes * 60;
  meta.textContent = 'Forfait ' + plan.name + ' · ' + plan.minutes + ' min restantes';
  consoleEl.hidden = false;
  consoleEl.scrollIntoView({behavior:'smooth'});
  updateCallDisplay();
  callInterval = setInterval(function(){
    callElapsed++;
    callRemainingSeconds--;
    updateCallDisplay();
    if (callRemainingSeconds <= 0) endCall('timeout');
  }, 1000);
}
function updateCallDisplay() {
  var timer = qs('#callTimer');
  var meta = qs('#callMeta');
  var plan = PLANS.find(function(p){ return p.id === selectedPlanId; });
  var mm = String(Math.floor(callElapsed / 60)).padStart(2, '0');
  var ss = String(callElapsed % 60).padStart(2, '0');
  timer.textContent = mm + ':' + ss;
  var remM = Math.max(0, Math.ceil(callRemainingSeconds / 60));
  if (plan) meta.textContent = 'Forfait ' + plan.name + ' · ' + remM + ' min restante(s)';
}
function endCall(reason) {
  if (callInterval) { clearInterval(callInterval); callInterval = null; }
  qs('#callConsole').hidden = true;
  var remainingMinutes = Math.max(0, Math.ceil(callRemainingSeconds / 60));
  try { localStorage.setItem('balart_remaining_minutes', String(remainingMinutes)); } catch (e) {}
  var message = (reason === 'timeout' ? 'Temps écoulé.' : 'Appel terminé.') + ' ' + remainingMinutes + ' minute(s) conservée(s).';
  announceCallEnded(message);
  selectedPlanId = null;
  selectedProvider = null;
}
/* ---------- Payment Modal ---------- */
function openPaymentModal(planId) {
  var plan = PLANS.find(function(p){ return p.id === planId; });
  if (!plan) return;
  selectedPlanId = planId;
  selectedProvider = null;
  var selector = qs('#paymentPlanSelector');
  selector.innerHTML = PLANS.map(function(p){
    return '<button type="button" class="plan-card' + (p.popular ? ' popular' : '') + ' ' + (p.id === planId ? 'selected' : '') + '" data-plan="' + p.id + '" style="margin:0;cursor:pointer;">'
      + (p.popular ? '<div class="plan-badge">Le plus choisi</div>' : '')
      + '<h3 class="plan-name">' + esc(p.name) + '</h3>'
      + '<div class="plan-price">' + p.price + ' <small>HTG</small></div>'
      + '<div class="plan-minutes">' + p.minutes + ' min</div>'
      + '</button>';
  }).join('');
  qsa('#paymentPlanSelector button').forEach(function(b){
    b.addEventListener('click', function(){ selectPlan(b.dataset.plan); });
  });
  qs('#payPhone').value = '';
  qs('#payError').hidden = true;
  updateProviderButtons();
  qs('#payLaunchBtn').disabled = false;
  qs('#payLaunchBtn').textContent = 'Lancer l\u0027appel';
  qs('#paymentModal').hidden = false;
}
function closePaymentModal() {
  qs('#paymentModal').hidden = true;
  selectedProvider = null;
}
function selectPlan(planId) {
  selectedPlanId = planId;
  qsa('#paymentPlanSelector button').forEach(function(b){
    b.classList.toggle('selected', b.dataset.plan === planId);
  });
}
function selectProvider(p) {
  selectedProvider = p;
  updateProviderButtons();
}
function updateProviderButtons() {
  qs('#payMonCash').classList.toggle('selected', selectedProvider === 'moncash');
  qs('#payNatCash').classList.toggle('selected', selectedProvider === 'natcash');
}
async function launchCall() {
  var phone = qs('#payPhone').value.trim();
  var errEl = qs('#payError');
  var normalizedPhone = phone.replace(/\s+/g, '');
  if (!/^\+509[2-4]\d{7}$/.test(normalizedPhone)) {
    errEl.textContent = 'Numéro invalide (format Haïti : +509XXXXXXXX).';
    errEl.hidden = false;
    return;
  }
  if (!selectedProvider) {
    errEl.textContent = 'Choisissez MonCash ou NatCash.';
    errEl.hidden = false;
    return;
  }
  var plan = PLANS.find(function(p){ return p.id === selectedPlanId; });
  if (!plan) return;
  var providerName = selectedProvider === 'moncash' ? 'MonCash' : 'NatCash';
  var btn = qs('#payLaunchBtn');
  btn.disabled = true;
  btn.textContent = 'Paiement ' + providerName + ' en cours…';
  try {
    var confirmation = await initAndConfirmSandboxPayment(normalizedPhone, selectedProvider, plan);
    if (!confirmation.sandbox) throw new Error('Mode paiement inattendu');
    qs('#paymentModal').hidden = true;
    qs('#sandboxPaymentModal').hidden = false;
    qs('#sandboxProviderBadge').textContent = selectedProvider === 'moncash' ? '🟣 MonCash · Checkout Sandbox' : '🔵 NatCash · Checkout Sandbox';
    qs('#sandboxAmount').textContent = plan.price + ' HTG';
    qs('#sandboxPhone').textContent = normalizedPhone;
    qs('#sandboxTicket').textContent = confirmation.ticket.ticket_code;
  } catch (error) {
    errEl.className = 'auth-error';
    errEl.textContent = error.message || 'Paiement impossible.';
    errEl.hidden = false;
    btn.disabled = false;
    btn.textContent = 'Lancer l\'appel';
  }
}
var wsReconnectDelay = 2000;
var wsReconnectTimer = null;

function connectCallWebSocket() {
  if (state.ws && state.ws.readyState <= 1) return state.ws;
  var protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  var ws = new WebSocket(protocol + '//' + location.host + '/ws');
  state.ws = ws;
  ws.addEventListener('open', function(){
    wsReconnectDelay = 2000;
    if (wsReconnectTimer) clearTimeout(wsReconnectTimer);
    var pill = qs('#wsStatusPill');
    var text = qs('#wsStatusText');
    if (pill) pill.className = 'ws-status-pill';
    if (text) text.textContent = '● Agents en ligne';
    if (activeTicketCode) {
      ws.send(JSON.stringify({ type: 'call:resync', ticketCode: activeTicketCode, remainingSeconds: activeCallSeconds, ts: Date.now() }));
    }
  });
  ws.addEventListener('message', function(event){
    var data = {};
    try { data = JSON.parse(event.data); } catch (e) { return; }
    handleCallWebSocketMessage(data);
  });
  ws.addEventListener('close', function(){
    var pill = qs('#wsStatusPill');
    var text = qs('#wsStatusText');
    if (pill) pill.className = 'ws-status-pill connecting';
    if (text) text.textContent = 'Connexion réelle…';
    wsReconnectDelay = Math.min(30000, wsReconnectDelay * 2);
    wsReconnectTimer = setTimeout(function(){ connectCallWebSocket(); }, wsReconnectDelay);
  });
  return ws;
}

function wsCallSend(payload) {
  var ws = connectCallWebSocket();
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
  else ws.addEventListener('open', function(){ ws.send(JSON.stringify(payload)); }, { once:true });
}

function handleCallWebSocketMessage(data) {
  if (data.ticketCode && activeTicketCode && data.ticketCode !== activeTicketCode) return;
  if (data.type === 'webrtc:offer' && peerConnection) {
    peerConnection.setRemoteDescription(new RTCSessionDescription(data.offer)).then(function(){
      return peerConnection.createAnswer();
    }).then(function(answer){
      return peerConnection.setLocalDescription(answer);
    }).then(function(){
      wsCallSend({type:'webrtc:answer', ticketCode:activeTicketCode, answer:peerConnection.localDescription});
    }).catch(function(error){ toast(error.message || 'Erreur WebRTC.', 'danger'); });
  } else if (data.type === 'webrtc:answer' && peerConnection) {
    peerConnection.setRemoteDescription(new RTCSessionDescription(data.answer)).catch(function(error){ toast(error.message, 'danger'); });
  } else if (data.type === 'webrtc:ice' && peerConnection && data.candidate) {
    peerConnection.addIceCandidate(new RTCIceCandidate(data.candidate)).catch(function(){ });
  } else if (data.type === 'call:accept') {
    qs('#callRoomStatus').textContent = 'Conseiller connecté';
  } else if (data.type === 'call:hangup') {
    endCallRoom('remote');
  } else if (data.type === 'call:seconds') {
    activeCallSeconds = Math.max(0, Number(data.remainingSeconds) || 0);
  } else if (data.type === 'chat:message' && callRoomOpen) {
    if (data.ticketCode && activeTicketCode && data.ticketCode !== activeTicketCode) return;
    appendCallChatMessage(data.handle || 'Conseiller', data.text, false);
  } else if (data.type === 'agent:status') {
    var statusElements = qsa('.live-agent-status');
    statusElements.forEach(function(el){
      var inCall = data.status === 'in_call';
      el.textContent = inCall ? 'En appel' : 'Disponible';
      el.classList.toggle('in-call', inCall);
    });
  } else if (data.type === 'agent:ring') {
    ringNewAgentCall();
  }
}
function bootstrap() {
  initTopBar();
  initAgentLoginForm();
  initGlobalClickDelegation();
  renderHomeAgentsAndSolutions();
  restoreSession();
  refreshPrivateViews();
  window.addEventListener('popstate', renderRouteFromLocation);
  renderRouteFromLocation();
  if (state.activeView !== 'education') loadCourses().catch(function(){});
  var savedLang = null;
  try { savedLang = localStorage.getItem('balart_language'); } catch (e) {}
  if (savedLang) { var langSelect=qs('#langSelect'); if(langSelect) langSelect.value=savedLang; applyLanguage(savedLang); }
}

/* ---------- Resume Balance ---------- */
function checkTicketBalance(phone) {
  var normalized = String(phone || '').replace(/\s+/g, '');
  var result = qs('#resumeBalanceResult');
  if (!normalized) {
    if (result) { result.className = 'auth-error'; result.textContent = 'Saisissez votre numéro pour reprendre un appel.'; result.hidden = false; }
    return Promise.reject(new Error('Numéro requis'));
  }
  return fetch('/api/tickets/balance/' + encodeURIComponent(normalized), {credentials:'same-origin'}).then(function(res){
    if (!res.ok) throw new Error('Solde indisponible');
    return res.json();
  }).then(function(balance){
    if (result) {
      result.hidden = false;
      if (balance.remaining_seconds > 0) {
        result.className = 'resume-balance-success';
        result.textContent = 'Solde trouvé : ' + balance.remaining_minutes + ' minute(s) — ticket ' + balance.ticket_code;
        activeTicketCode = balance.ticket_code;
        activeCallSeconds = balance.remaining_seconds;
      } else {
        result.className = 'auth-error';
        result.textContent = 'Aucune minute disponible pour ce numéro.';
      }
    }
    return balance;
  });
}

async function initAndConfirmSandboxPayment(phone, operator, plan) {
  var init = await api('/api/payment/init', {
    method:'POST', body:JSON.stringify({phone:phone, operator:operator, minutes:plan.minutes, amount_htg:plan.price})
  });
  activeTicketCode = init.ticket_code;
  activeCallSeconds = plan.minutes * 60;

  if (init.mode === 'tranzak' && init.payment_url) {
    try { sessionStorage.setItem('balart_tranzak_pending', JSON.stringify({ ticket_code:init.ticket_code, phone:phone, seconds:activeCallSeconds })); } catch (e) {}
    window.location.assign(init.payment_url);
    return new Promise(function(){ });
  }

  sandboxPendingPayment = { init:init, phone:phone, operator:operator, plan:plan, resolve:null, reject:null };
  qs('#sandboxProviderBadge').textContent = operator === 'moncash' ? '🟣 MonCash · Checkout Sandbox' : '🔵 NatCash · Checkout Sandbox';
  qs('#sandboxAmount').textContent = plan.price + ' HTG';
  qs('#sandboxPhone').textContent = phone;
  qs('#sandboxTicket').textContent = init.ticket_code;
  qs('#sandboxPaymentError').hidden = true;
  qs('#sandboxValidateBtn').disabled = false;
  qs('#sandboxValidateBtn').textContent = 'Valider le paiement';
  qs('#paymentModal').hidden = true;
  qs('#sandboxPaymentModal').hidden = false;
  return { sandbox:true, ticket:{ticket_code:init.ticket_code,remaining_seconds:activeCallSeconds} };
}
function closeSandboxPaymentModal() {
  qs('#sandboxPaymentModal').hidden = true;
  if (sandboxPendingPayment) {
    sandboxPendingPayment.reject(new Error('Paiement Sandbox annulé'));
    sandboxPendingPayment = null;
  }
}

async function validateSandboxPayment() {
  if (!sandboxPendingPayment) return;
  var pending = sandboxPendingPayment;
  var btn = qs('#sandboxValidateBtn');
  var error = qs('#sandboxPaymentError');
  btn.disabled = true;
  btn.textContent = 'Validation en cours…';
  error.hidden = true;
  try {
    var confirm = await api('/api/payment/confirm', {
      method:'POST', body:JSON.stringify({ticket_code:pending.init.ticket_code, payment_signature:pending.init.payment_signature})
    });
    if (!confirm.confirmed) throw new Error('Confirmation de paiement échouée');
    sandboxPendingPayment = null;
    qs('#sandboxPaymentModal').hidden = true;
    qs('#callRoom').hidden = false;
    qs('#callRoomTimer').textContent = formatCallSeconds(confirm.ticket.remaining_seconds);
    openCallRoom(confirm.ticket.ticket_code, confirm.ticket.remaining_seconds, false);
    if (typeof pending.resolve === 'function') pending.resolve(confirm);
  } catch (err) {
    error.textContent = err.message || 'Paiement impossible';
    error.hidden = false;
    btn.disabled = false;
    btn.textContent = 'Valider le paiement';
  }
}
document.addEventListener('submit', function(event){
  var form = event.target;
  if (form && (form.id === 'authForm' || form.id === 'agentLoginForm' || form.id === 'callChatForm' || form.id === 'contactForm')) event.preventDefault();
}, true);

function formatCallSeconds(seconds) {
  var value = Math.max(0, Math.floor(Number(seconds) || 0));
  return String(Math.floor(value / 60)).padStart(2,'0') + ':' + String(value % 60).padStart(2,'0');
}

function openCallRoom(ticketCode, seconds, agentMode) {
  activeTicketCode = ticketCode;
  activeCallSeconds = Number(seconds) || 0;
  callRoomOpen = true;
  qs('#callRoom').hidden = false;
  qs('#callRoomTicket').textContent = 'Ticket ' + ticketCode;
  qs('#callRoomStatus').textContent = agentMode ? 'Appel agent prêt' : 'Connexion à votre conseiller…';
  qs('#callRoomTimer').textContent = formatCallSeconds(activeCallSeconds);
  if (callInterval) clearInterval(callInterval);
  callInterval = setInterval(function(){
    activeCallSeconds = Math.max(0, activeCallSeconds - 1);
    qs('#callRoomTimer').textContent = formatCallSeconds(activeCallSeconds);
    if (typeof wsCallSend === 'function') wsCallSend({type:'call:seconds',ticketCode:ticketCode,remainingSeconds:activeCallSeconds});
  }, 1000);
  if (typeof connectCallWebSocket === 'function') connectCallWebSocket();
  if (typeof wsCallSend === 'function') wsCallSend({type:'call:accept',ticketCode:ticketCode,remainingSeconds:activeCallSeconds});
}

/* Compatibilité complète des contrôles publics et privés */
function initGlobalClickDelegation() {
  document.addEventListener('click', function(event) {
    var target = event.target.closest('button,a,[data-action],[data-scroll-to],[data-navigate]');
    if (!target) return;

    var action = target.dataset.action;
    if (action === 'call-agent') {
      event.preventDefault();
      openPaymentModal('standard');
    } else if (action === 'choose-plan') {
      event.preventDefault();
      openPaymentModal(target.dataset.plan || 'standard');
    } else if (action === 'open-payment') {
      event.preventDefault();
      openPaymentModal('standard');
    }

    var scrollTo = target.dataset.scrollTo;
    if (scrollTo) {
      event.preventDefault();
      var section = qs(scrollTo);
      if (section) section.scrollIntoView({behavior:'smooth',block:'start'});
    }

    var navigate = target.dataset.navigate;
    if (navigate) {
      event.preventDefault();
      switchView(navigate);
      window.scrollTo({top:0,behavior:'smooth'});
    }

    if (target.id === 'btnCallNow') openPaymentModal('standard');
  }, true);
}

function preventPaymentFormReload() {
  var paymentForm = qs('#paymentModal form');
  if (paymentForm) paymentForm.addEventListener('submit', function(event){ event.preventDefault(); });
}

function initAgentLoginForm() {
  var form = qs('#agentLoginForm');
  if (!form) return;
  form.addEventListener('submit', function(event) {
    event.preventDefault();
    var handle = qs('#agentLoginId').value.trim();
    var password = qs('#agentLoginPassword').value;
    qs('#authHandle').value = handle;
    qs('#authPassword').value = password;
    authMode = 'login';
    handleAuthSubmit(event);
  });
}

function appendCallChatMessage(handle, text, mine) {
  var box = qs('#callChatMessages');
  if (!box) return;
  var message = document.createElement('div');
  message.className = 'call-chat-message' + (mine ? ' mine' : '');
  message.textContent = handle + ' : ' + text;
  box.appendChild(message);
  box.scrollTop = box.scrollHeight;
}

function endCallRoom(reason) {
  if (callInterval) { clearInterval(callInterval); callInterval = null; }
  callRoomOpen = false;
  var room = qs('#callRoom');
  if (room) room.hidden = true;
  if (activeTicketCode) wsCallSend({type:'call:hangup',ticketCode:activeTicketCode,remainingSeconds:activeCallSeconds});
  if (peerConnection) { peerConnection.close(); peerConnection = null; }
  if (localMediaStream) localMediaStream.getTracks().forEach(function(track){ track.stop(); });
  localMediaStream = null;
  activeTicketCode = null;
  toast(reason === 'remote' ? 'Le conseiller a terminé l’appel.' : 'Appel terminé.', reason === 'remote' ? 'danger' : 'success');
}

function announceCallEnded(message) { toast(message, 'success'); }
function ringNewAgentCall() { var badge=qs('#agentRingBadge'); if(badge) badge.hidden=false; }

function loadFinanceStats() {
  if (!currentUser || currentUser.role !== 'superadmin') return;
  api('/api/admin/finance-stats').then(function(stats){
    var dashboard=qs('#financeDashboard');
    if(dashboard) dashboard.hidden=false;
    if(qs('#analyticsAccessPrompt')) qs('#analyticsAccessPrompt').hidden=true;
    if(qs('#kpiMonCash')) qs('#kpiMonCash').textContent=(stats.revenue && stats.revenue.moncash_htg || 0).toFixed(2)+' HTG';
    if(qs('#kpiNatCash')) qs('#kpiNatCash').textContent=(stats.revenue && stats.revenue.natcash_htg || 0).toFixed(2)+' HTG';
    if(qs('#kpiActiveMinutes')) qs('#kpiActiveMinutes').textContent=(stats.minutes && stats.minutes.reserve || 0)+' min';
    if(qs('#kpiReplayRate')) qs('#kpiReplayRate').textContent=(stats.replay_rate || 0);
    if(qs('#financeUpdatedAt')) qs('#financeUpdatedAt').textContent='Mis à jour ' + new Date(stats.updated_at).toLocaleString();
    if(qs('#financeRecentTickets')) qs('#financeRecentTickets').innerHTML=(stats.recent_tickets || []).map(function(ticket){
      return '<div class="finance-ticket-row"><strong>' + esc(ticket.ticket_code) + '</strong><span>' + esc(ticket.operator) + ' · ' + Number(ticket.amount_htg).toFixed(0) + ' HTG</span><small>' + esc(ticket.status) + '</small></div>';
    }).join('') || '<p class="empty-state">Aucun ticket récent.</p>';
  }).catch(function(error){
    console.error('[ANALYTICS] Échec du chargement des statistiques:', error);
    toast('Statistiques financières indisponibles.', 'danger');
  });
}

function refreshPrivateViews() {
  var topbar = qs('#topBar');
  if (topbar) topbar.classList.toggle('is-authenticated', !!currentUser);
  var pills = qsa('.moncash-pill,.user-pill,#logoutBtn');
  pills.forEach(function(el){ el.hidden = !currentUser; el.classList.toggle('is-authenticated', !!currentUser); });
  var adminView=qs('#view-admin');
  var agentPrompt=qs('#agentLoginPrompt');
  var agentConsole=qs('#agentConsole');
  var agentLogout=qs('#agentLogoutBtn');
  var financeDashboard=qs('#financeDashboard');
  var analyticsPrompt=qs('#analyticsAccessPrompt');
  var staff=!!(currentUser && (currentUser.role==='superadmin'||currentUser.role==='teacher'));
  if(agentPrompt) agentPrompt.hidden = staff;
  if(agentConsole) agentConsole.hidden = !staff;
  if(agentLogout) agentLogout.hidden = !staff;
  if(financeDashboard) financeDashboard.hidden = !(currentUser && currentUser.role==='superadmin');
  if(analyticsPrompt) analyticsPrompt.hidden = !!(currentUser && currentUser.role==='superadmin');
  if(adminView) adminView.hidden = !(currentUser && currentUser.role==='superadmin');
}

/* ---------- Resume Balance ---------- */
function checkTicketBalance(phone) {
  var normalized = String(phone || '').replace(/\s+/g, '');
  var result = qs('#resumeBalanceResult');
  if (!normalized) {
    if (result) { result.className = 'auth-error'; result.textContent = 'Saisissez votre numéro pour reprendre un appel.'; result.hidden = false; }
    return Promise.reject(new Error('Numéro requis'));
  }
  return fetch('/api/tickets/balance/' + encodeURIComponent(normalized), {credentials:'same-origin'}).then(function(res){
    if (!res.ok) throw new Error('Solde indisponible');
    return res.json();
  }).then(function(balance){
    if (result) {
      result.hidden = false;
      if (balance.remaining_seconds > 0) {
        result.className = 'resume-balance-success';
        result.textContent = 'Solde trouvé : ' + balance.remaining_minutes + ' minute(s) — ticket ' + balance.ticket_code;
        activeTicketCode = balance.ticket_code;
        activeCallSeconds = balance.remaining_seconds;
      } else {
        result.className = 'auth-error';
        result.textContent = 'Aucune minute disponible pour ce numéro.';
      }
    }
    return balance;
  });
}

async function initAndConfirmSandboxPayment(phone, operator, plan) {
  var init = await api('/api/payment/init', {
    method:'POST', body:JSON.stringify({phone:phone, operator:operator, minutes:plan.minutes, amount_htg:plan.price})
  });
  activeTicketCode = init.ticket_code;
  activeCallSeconds = plan.minutes * 60;

  if (init.mode === 'tranzak' && init.payment_url) {
    try { sessionStorage.setItem('balart_tranzak_pending', JSON.stringify({ ticket_code:init.ticket_code, phone:phone, seconds:activeCallSeconds })); } catch (e) {}
    window.location.assign(init.payment_url);
    return new Promise(function(){ });
  }

  sandboxPendingPayment = { init:init, phone:phone, operator:operator, plan:plan, resolve:null, reject:null };
  qs('#sandboxProviderBadge').textContent = operator === 'moncash' ? '🟣 MonCash · Checkout Sandbox' : '🔵 NatCash · Checkout Sandbox';
  qs('#sandboxAmount').textContent = plan.price + ' HTG';
  qs('#sandboxPhone').textContent = phone;
  qs('#sandboxTicket').textContent = init.ticket_code;
  qs('#sandboxPaymentError').hidden = true;
  qs('#sandboxValidateBtn').disabled = false;
  qs('#sandboxValidateBtn').textContent = 'Valider le paiement';
  qs('#paymentModal').hidden = true;
  qs('#sandboxPaymentModal').hidden = false;
  return { sandbox:true, ticket:{ticket_code:init.ticket_code,remaining_seconds:activeCallSeconds} };
}
function closeSandboxPaymentModal() {
  qs('#sandboxPaymentModal').hidden = true;
  if (sandboxPendingPayment) {
    sandboxPendingPayment.reject(new Error('Paiement Sandbox annulé'));
    sandboxPendingPayment = null;
  }
}

async function validateSandboxPayment() {
  if (!sandboxPendingPayment) return;
  var pending = sandboxPendingPayment;
  var btn = qs('#sandboxValidateBtn');
  var error = qs('#sandboxPaymentError');
  btn.disabled = true;
  btn.textContent = 'Validation en cours…';
  error.hidden = true;
  try {
    var confirm = await api('/api/payment/confirm', {
      method:'POST', body:JSON.stringify({ticket_code:pending.init.ticket_code, payment_signature:pending.init.payment_signature})
    });
    if (!confirm.confirmed) throw new Error('Confirmation de paiement échouée');
    sandboxPendingPayment = null;
    qs('#sandboxPaymentModal').hidden = true;
    qs('#callRoom').hidden = false;
    qs('#callRoomTimer').textContent = formatCallSeconds(confirm.ticket.remaining_seconds);
    openCallRoom(confirm.ticket.ticket_code, confirm.ticket.remaining_seconds, false);
    if (typeof pending.resolve === 'function') pending.resolve(confirm);
  } catch (err) {
    error.textContent = err.message || 'Paiement impossible';
    error.hidden = false;
    btn.disabled = false;
    btn.textContent = 'Valider le paiement';
  }
}
document.addEventListener('submit', function(event){
  var form = event.target;
  if (form && (form.id === 'authForm' || form.id === 'agentLoginForm' || form.id === 'callChatForm' || form.id === 'contactForm')) event.preventDefault();
}, true);

function formatCallSeconds(seconds) {
  var value = Math.max(0, Math.floor(Number(seconds) || 0));
  return String(Math.floor(value / 60)).padStart(2,'0') + ':' + String(value % 60).padStart(2,'0');
}

function openCallRoom(ticketCode, seconds, agentMode) {
  activeTicketCode = ticketCode;
  activeCallSeconds = Number(seconds) || 0;
  callRoomOpen = true;
  qs('#callRoom').hidden = false;
  qs('#callRoomTicket').textContent = 'Ticket ' + ticketCode;
  qs('#callRoomStatus').textContent = agentMode ? 'Appel agent prêt' : 'Connexion à votre conseiller…';
  qs('#callRoomTimer').textContent = formatCallSeconds(activeCallSeconds);
  if (callInterval) clearInterval(callInterval);
  callInterval = setInterval(function(){
    activeCallSeconds = Math.max(0, activeCallSeconds - 1);
    qs('#callRoomTimer').textContent = formatCallSeconds(activeCallSeconds);
    if (typeof wsCallSend === 'function') wsCallSend({type:'call:seconds',ticketCode:ticketCode,remainingSeconds:activeCallSeconds});
  }, 1000);
  if (typeof connectCallWebSocket === 'function') connectCallWebSocket();
  if (typeof wsCallSend === 'function') wsCallSend({type:'call:accept',ticketCode:ticketCode,remainingSeconds:activeCallSeconds});
}

/* Compatibilité complète des contrôles publics et privés */
function initGlobalClickDelegation() {
  document.addEventListener('click', function(event) {
    var target = event.target.closest('button,a,[data-action],[data-scroll-to],[data-navigate]');
    if (!target) return;

    var action = target.dataset.action;
    if (action === 'call-agent') {
      event.preventDefault();
      openPaymentModal('standard');
    } else if (action === 'choose-plan') {
      event.preventDefault();
      openPaymentModal(target.dataset.plan || 'standard');
    } else if (action === 'open-payment') {
      event.preventDefault();
      openPaymentModal('standard');
    }

    var scrollTo = target.dataset.scrollTo;
    if (scrollTo) {
      event.preventDefault();
      var section = qs(scrollTo);
      if (section) section.scrollIntoView({behavior:'smooth',block:'start'});
    }

    var navigate = target.dataset.navigate;
    if (navigate) {
      event.preventDefault();
      switchView(navigate);
      window.scrollTo({top:0,behavior:'smooth'});
    }

    if (target.id === 'btnCallNow') openPaymentModal('standard');
  }, true);
}

function preventPaymentFormReload() {
  var paymentForm = qs('#paymentModal form');
  if (paymentForm) paymentForm.addEventListener('submit', function(event){ event.preventDefault(); });
}

function initAgentLoginForm() {
  var form = qs('#agentLoginForm');
  if (!form) return;
  form.addEventListener('submit', function(event) {
    event.preventDefault();
    var handle = qs('#agentLoginId').value.trim();
    var password = qs('#agentLoginPassword').value;
    qs('#authHandle').value = handle;
    qs('#authPassword').value = password;
    authMode = 'login';
    handleAuthSubmit(event);
  });
}

function appendCallChatMessage(handle, text, mine) {
  var box = qs('#callChatMessages');
  if (!box) return;
  var message = document.createElement('div');
  message.className = 'call-chat-message' + (mine ? ' mine' : '');
  message.textContent = handle + ' : ' + text;
  box.appendChild(message);
  box.scrollTop = box.scrollHeight;
}

function endCallRoom(reason) {
  if (callInterval) { clearInterval(callInterval); callInterval = null; }
  callRoomOpen = false;
  var room = qs('#callRoom');
  if (room) room.hidden = true;
  if (activeTicketCode) wsCallSend({type:'call:hangup',ticketCode:activeTicketCode,remainingSeconds:activeCallSeconds});
  if (peerConnection) { peerConnection.close(); peerConnection = null; }
  if (localMediaStream) localMediaStream.getTracks().forEach(function(track){ track.stop(); });
  localMediaStream = null;
  activeTicketCode = null;
  toast(reason === 'remote' ? 'Le conseiller a terminé l’appel.' : 'Appel terminé.', reason === 'remote' ? 'danger' : 'success');
}

function announceCallEnded(message) { toast(message, 'success'); }
function ringNewAgentCall() { var badge=qs('#agentRingBadge'); if(badge) badge.hidden=false; }

function loadFinanceStats() {
  if (!currentUser || currentUser.role !== 'superadmin') return;
  api('/api/admin/finance-stats').then(function(stats){
    var dashboard=qs('#financeDashboard');
    if(dashboard) dashboard.hidden=false;
    if(qs('#analyticsAccessPrompt')) qs('#analyticsAccessPrompt').hidden=true;
    if(qs('#kpiMonCash')) qs('#kpiMonCash').textContent=(stats.revenue && stats.revenue.moncash_htg || 0).toFixed(2)+' HTG';
    if(qs('#kpiNatCash')) qs('#kpiNatCash').textContent=(stats.revenue && stats.revenue.natcash_htg || 0).toFixed(2)+' HTG';
    if(qs('#kpiActiveMinutes')) qs('#kpiActiveMinutes').textContent=(stats.minutes && stats.minutes.reserve || 0)+' min';
    if(qs('#kpiReplayRate')) qs('#kpiReplayRate').textContent=(stats.replay_rate || 0);
    if(qs('#financeUpdatedAt')) qs('#financeUpdatedAt').textContent='Mis à jour ' + new Date(stats.updated_at).toLocaleString();
    if(qs('#financeRecentTickets')) qs('#financeRecentTickets').innerHTML=(stats.recent_tickets || []).map(function(ticket){
      return '<div class="finance-ticket-row"><strong>' + esc(ticket.ticket_code) + '</strong><span>' + esc(ticket.operator) + ' · ' + Number(ticket.amount_htg).toFixed(0) + ' HTG</span><small>' + esc(ticket.status) + '</small></div>';
    }).join('') || '<p class="empty-state">Aucun ticket récent.</p>';
  }).catch(function(error){
    console.error('[ANALYTICS] Échec du chargement des statistiques:', error);
    toast('Statistiques financières indisponibles.', 'danger');
  });
}

function refreshPrivateViews() {
  var topbar = qs('#topBar');
  if (topbar) topbar.classList.toggle('is-authenticated', !!currentUser);
  var pills = qsa('.moncash-pill,.user-pill,#logoutBtn');
  pills.forEach(function(el){ el.hidden = !currentUser; el.classList.toggle('is-authenticated', !!currentUser); });
  var adminView=qs('#view-admin');
  var agentPrompt=qs('#agentLoginPrompt');
  var agentConsole=qs('#agentConsole');
  var agentLogout=qs('#agentLogoutBtn');
  var financeDashboard=qs('#financeDashboard');
  var analyticsPrompt=qs('#analyticsAccessPrompt');
  var staff=!!(currentUser && (currentUser.role==='superadmin'||currentUser.role==='teacher'));
  if(agentPrompt) agentPrompt.hidden = staff;
  if(agentConsole) agentConsole.hidden = !staff;
  if(agentLogout) agentLogout.hidden = !staff;
  if(financeDashboard) financeDashboard.hidden = !(currentUser && currentUser.role==='superadmin');
  if(analyticsPrompt) analyticsPrompt.hidden = !!(currentUser && currentUser.role==='superadmin');
  if(adminView) adminView.hidden = !(currentUser && currentUser.role==='superadmin');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
} else {
  bootstrap();
}