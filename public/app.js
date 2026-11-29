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
    var services = [
      {
        category:'01 · INTERPRÉTATION MÉDICALE',
        title:'Interprétation Médicale',
        description:'Des échanges de santé à distance, pris en charge avec discrétion et précision.',
        route:'contact',
        action:'Parler au département',
        points:['OPI / VRI audio et vidéo','Routage confidentiel','Disponibilité 24/7'],
        art:'<svg viewBox="0 0 240 150" role="img" aria-label="Illustration médicale"><path d="M75 41h90a14 14 0 0 1 14 14v73H61V55a14 14 0 0 1 14-14Z" fill="none" stroke="currentColor" stroke-width="3"/><path d="M104 41v-9a16 16 0 0 1 32 0v9m-16 31v42m-21-21h42" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><circle cx="120" cy="93" r="31" fill="none" stroke="currentColor" stroke-opacity=".22" stroke-width="2"/></svg>'
      },
      {
        category:'02 · INTERPRÉTATION JURIDIQUE',
        title:'Interprétation Juridique',
        description:'Une assistance linguistique claire pour les échanges et démarches juridiques.',
        route:'contact',
        action:'Contacter le département',
        points:['Vocabulaire spécialisé','Sessions audio / vidéo','Confidentialité des échanges'],
        art:'<svg viewBox="0 0 240 150" role="img" aria-label="Illustration juridique"><path d="M120 32v83m-43 0h86m-65 19h44m-22-102 48 19-48 18-48-18 48-19Z" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/><path d="m72 57-22 34h44L72 57Zm96 0-22 34h44l-22-34Z" fill="currentColor" fill-opacity=".12" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/><path d="M50 91c4 11 40 11 44 0m52 0c4 11 40 11 44 0" fill="none" stroke="currentColor" stroke-width="2"/></svg>'
      },
      {
        category:'03 · SUPPORT CLIENT & BPO',
        title:'Support Client & BPO',
        description:'Une équipe dédiée pour accompagner vos clients avec attention et constance.',
        route:'balart-one',
        action:'Découvrir Bal’Art ONE',
        points:['Prise en charge rapide','Processus adaptés à vos opérations','Couverture 24/7'],
        art:'<svg viewBox="0 0 240 150" role="img" aria-label="Illustration support client"><path d="M65 83a55 55 0 0 1 110 0" fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round"/><rect x="52" y="77" width="25" height="43" rx="10" fill="currentColor" fill-opacity=".16" stroke="currentColor" stroke-width="3"/><rect x="163" y="77" width="25" height="43" rx="10" fill="currentColor" fill-opacity=".16" stroke="currentColor" stroke-width="3"/><path d="M175 117c0 16-14 23-39 23h-9" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><circle cx="119" cy="140" r="5" fill="currentColor"/></svg>'
      },
      {
        category:'04 · TÉLÉCOMMUNICATION & FINTECH',
        title:'Télécommunication & Pont FinTech',
        description:'Des parcours de communication et de règlement simples, traçables et fiables.',
        route:'billing',
        action:'Voir les forfaits',
        points:['MonCash, NatCash & Tranzak','Forfaits transparents en HTG','Preuves SHA-256 vérifiables'],
        art:'<svg viewBox="0 0 240 150" role="img" aria-label="Illustration télécommunication"><path d="M73 105h94a22 22 0 0 0 1-44 39 39 0 0 0-74-8 27 27 0 0 0-21 52Z" fill="currentColor" fill-opacity=".08" stroke="currentColor" stroke-width="3"/><path d="M120 86v42m-16-16 16 16 16-16" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="120" cy="34" r="5" fill="currentColor"/><path d="M103 44a24 24 0 0 1 34 0m-47 10a43 43 0 0 1 60 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
      }
    ];
    expertise.innerHTML = services.map(function(service){
      return '<article class="expertise-card"><div class="expertise-visual">' + service.art + '</div><span class="expertise-category">' + service.category + '</span><h3>' + service.title + '</h3><p>' + service.description + '</p><ul class="expertise-points">' + service.points.map(function(point){ return '<li>' + esc(point) + '</li>'; }).join('') + '</ul><button class="expertise-action" type="button" data-navigate="' + service.route + '">' + service.action + '<span aria-hidden="true">→</span></button></article>';
    }).join('');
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
  { route: 'balart-one', label: 'Accueil' },
  { route: 'balart-one', label: 'Services', scrollTo: '#solutions' },
  { route: 'balart-one', label: "Bal'Art ONE", path: '/one' },
  { route: 'billing', label: 'Forfaits', path: '/forfaits' },
  { route: 'status', label: 'Statut SLA' },
  { route: 'team', label: 'Direction', path: '/leadership' },
  { route: 'contact', label: 'Contact' }
];

var ROUTES = [
  { name: 'root', path: '/', view: 'home' },
  { name: 'balart-one', path: '/balart-one', view: 'home' },
  { name: 'one', path: '/one', view: 'home' },
  { name: 'billing', path: '/billing', view: 'billing' },
  { name: 'forfaits', path: '/forfaits', view: 'billing' },
  { name: 'architecture', path: '/architecture', view: 'architecture' },
  { name: 'analytics', path: '/analytics', view: 'analytics' },
  { name: 'trust', path: '/trust', view: 'trust' },
  { name: 'status', path: '/status', view: 'trust' },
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
  language: 'agents',
  one: 'one',
  forfaits: 'forfaits',
  architecture: 'architecture',
  root: 'root'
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
var activeCallMetadata = { sourceLanguage: 'ht', targetLanguage: 'fr', channel: 'audio', departmentCode: 'OPS', costCenter: 'BPO', phone: null };
var localMediaStream = null;
var peerConnection = null;
var callRoomOpen = false;
var audioOnlyMode = false;
var callRole = 'client';
var callTimerStarted = false;
var telemetryTimer = null;
var slaHeaderTimer = null;
var previousNetworkStats = null;
var pendingIceCandidates = [];
var offerStarted = false;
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
  return '<svg width="'+s+'" height="'+s+'" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><rect width="40" height="40" rx="12" fill="#6D28D9"/><text x="20" y="25" text-anchor="middle" fill="#F9FAFB" font-family="Inter, sans-serif" font-size="15" font-weight="800">BA</text><circle cx="34" cy="33" r="3" fill="#10B981"/></svg>';
}
function initTopBar() {
  var logo = qs('#navLogo');
  if (logo) logo.innerHTML = renderLogo(40);
  var footerLogo = qs('#footerLogo');
  if (footerLogo) footerLogo.innerHTML = renderLogo(34);
  var nav = qs('#mainNav');
  if (nav) {
    nav.innerHTML = '';
    NAV_ITEMS.forEach(function(item){
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = item.label;
      btn.dataset.navigate = item.route;
      if (item.scrollTo) btn.dataset.scrollTo = item.scrollTo;
      if (item.path) btn.dataset.path = item.path;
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
  qs('#slaRefreshBtn').addEventListener('click', loadPublicSla);
  qs('#slaVerifyBtn').addEventListener('click', verifyPublicSla);
  qs('#langSelect').addEventListener('change', function(e){
    applyLanguage(e.target.value);
    if (currentUser) api('/api/auth/me', {method:'PUT', body:JSON.stringify({lang:e.target.value})}).catch(function(){ });
  });
  qs('#payMonCash').addEventListener('click', function(){ selectProvider('moncash'); });
  qs('#payNatCash').addEventListener('click', function(){ selectProvider('natcash'); });
  qs('#payLaunchBtn').addEventListener('click', launchCall);
  qs('#billingBalanceBtn').addEventListener('click', loadBillingBalance);
  qs('#withdrawalForm').addEventListener('submit', submitWithdrawalRequest);
  document.addEventListener('click', function(event){
    var button = event.target.closest('.agent-answer-btn');
    if (!button) return;
    event.preventDefault();
    acceptAgentCall(Number(button.dataset.callId), button);
  });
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
        activeCallMetadata = {
          sourceLanguage:balance.source_language || 'ht',
          targetLanguage:balance.target_language || 'fr',
          channel:balance.channel || 'audio',
          departmentCode:balance.department_code || 'OPS',
          costCenter:balance.cost_center || 'BPO',
          phone:phone.replace(/\s+/g, '')
        };
        callRole = 'client';
        setReceiptDownloadLink(balance.ticket_code, activeCallMetadata.phone);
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
    qs('#localVideo').hidden = audioOnlyMode;
    qs('#remoteVideo').hidden = audioOnlyMode;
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
  var utilityLogin = qs('#utilityLoginBtn');
  if (utilityLogin) utilityLogin.addEventListener('click', function(){ openAuthModal('login'); });
  qsa('[data-lang]').forEach(function(button){
    button.addEventListener('click', function(){
      var langSelect = qs('#langSelect');
      if (langSelect) { langSelect.value = button.dataset.lang; langSelect.dispatchEvent(new Event('change')); }
    });
  });
  var contactForm = qs('#contactForm');
  if (contactForm) contactForm.addEventListener('submit', submitContactForm);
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
    if (loginBtn) loginBtn.textContent = 'Espace agent';
  } else {
    if (userPill) userPill.hidden = true;
    if (moncashPill) moncashPill.hidden = true;
    if (loginBtn) loginBtn.textContent = "Bal'Art ONE";
  }
  var activeRoute = ROUTES.find(function(route){ return route.path === state.activeRoute; });
  qsa('#mainNav button').forEach(function(button){
    button.classList.toggle('active', !!activeRoute && !button.dataset.scrollTo
      && button.dataset.navigate === activeRoute.name);
  });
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
  var pageTitles = {
    'balart-one': "Accueil | Bal'Art Connect",
    'one': "Bal'Art ONE | Bal'Art Connect",
    'billing': "Forfaits | Bal'Art Connect",
    'forfaits': "Forfaits | Bal'Art Connect",
    'status': "Statut SLA | Bal'Art Connect",
    'leadership': "Direction | Bal'Art Connect",
    'contact': "Contact | Bal'Art Connect",
    'academy': "Académie | Bal'Art Connect",
    'architecture': "Architecture | Bal'Art Connect",
    'legal': "Mentions légales | Bal'Art Connect"
  };
  document.title = pageTitles[route.name] || "Bal'Art Connect";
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
  else if (name === 'trust') loadPublicSla();
  else if (name === 'contact') { applyContactDepartmentQuery(); }
  else if (name === 'language') { /* Annuaire déjà rendu */ }
  else if (name === 'team') { /* Vue équipe déjà rendue */ }
}
function loadPublicSla() {
  return fetch('/api/public/sla', { credentials:'same-origin', cache:'no-store' })
    .then(function(response){ return response.json(); })
    .then(function(data){
      var percentage = Number(data.uptime_percentage);
      var percentageText = Number.isFinite(percentage)
        ? percentage.toLocaleString('fr-FR', {minimumFractionDigits:2, maximumFractionDigits:2}) + '%'
        : '—';
      var compactPercentage = Number.isFinite(percentage) ? Math.round(percentage) + '%' : '—';
      var header = qs('#wsStatusPill');
      var headerText = qs('#wsStatusText');
      if (header) header.className = 'ws-status-pill ' + (data.status === 'OPERATIONAL' ? 'operational' : 'degraded');
      if (headerText) {
        headerText.textContent = data.status === 'OPERATIONAL'
          ? 'Opérationnel'
          : 'Service dégradé';
      }
      var heroMetric = qs('#heroSlaMetric');
      if (heroMetric) heroMetric.textContent = percentageText;
      var status = qs('#slaStatus');
      if (status) {
        status.textContent = data.status || 'DEGRADED';
        status.className = 'sla-status ' + (data.status === 'OPERATIONAL' ? 'operational' : 'degraded');
      }
      var values = {
        slaUptime: Number(data.uptime_percentage || 0).toFixed(4) + '%',
        slaProbes: String(data.total_verified_probes || 0),
        slaP50: data.c11_p50_us == null ? '—' : Number(data.c11_p50_us).toFixed(0) + ' µs',
        slaP99: data.c11_p99_us == null ? '—' : Number(data.c11_p99_us).toFixed(0) + ' µs',
        slaFailovers: String(data.failover_recoveries || 0),
        slaStartedAt: data.started_at ? new Date(data.started_at).toLocaleString() : '—',
        slaProbeHash: data.latest_probe_hash || 'Aucune sonde persistée'
      };
      Object.keys(values).forEach(function(id){
        var element = qs('#' + id);
        if (element) element.textContent = values[id];
      });
      var period = qs('#slaPeriod');
      if (period) {
        var started = data.started_at ? new Date(data.started_at) : null;
        var days = started && !isNaN(started.getTime()) ? Math.max(1, Math.ceil((Date.now() - started.getTime()) / 86400000)) : 0;
        period.textContent = days ? 'Sur les ' + days + ' derniers jour' + (days > 1 ? 's' : '') : 'Période en cours de mesure';
      }
      var chain = qs('#slaChainStatus');
      if (chain) chain.textContent = data.hash_chain_valid ? 'Chaîne intègre au dernier contrôle' : 'Chaîne à vérifier';
      return data;
    })
    .catch(function(error){
      var status = qs('#slaStatus');
      if (status) {
        status.textContent = 'INDISPONIBLE';
        status.className = 'sla-status degraded';
      }
      console.error('[SLA] Chargement des métriques impossible:', error);
    });
}
function verifyPublicSla() {
  var result = qs('#slaVerificationResult');
  if (result) result.textContent = 'Vérification de la chaîne…';
  return fetch('/api/public/sla/verify', { credentials:'same-origin', cache:'no-store' })
    .then(function(response){
      return response.json().then(function(data){ return { ok:response.ok, data:data }; });
    })
    .then(function(response){
      if (result) {
        result.textContent = response.data.valid
          ? 'Chaîne SHA-256 valide · ' + response.data.verified_probes + ' sondes vérifiées.'
          : 'Échec de vérification de la chaîne SHA-256.';
      }
      return loadPublicSla();
    })
    .catch(function(error){
      if (result) result.textContent = 'Vérification impossible.';
      console.error('[SLA] Vérification de la chaîne impossible:', error);
    });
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

function resumeTranzakReturn() {
  var pending;
  try {
    pending = JSON.parse(sessionStorage.getItem('balart_tranzak_pending') || 'null');
  } catch (error) {
    console.error('[PAYMENT] Retour Tranzak local invalide:', error);
    sessionStorage.removeItem('balart_tranzak_pending');
    return;
  }
  if (!pending || !pending.ticket_code) return;
  api('/api/payment/init-return', {
    method:'POST',
    body:JSON.stringify({ticket_code:pending.ticket_code})
  }).then(function(result){
    if (!result.confirmed) {
      toast('Paiement Tranzak en attente de confirmation.', 'danger');
      return;
    }
    sessionStorage.removeItem('balart_tranzak_pending');
    var ticket = result.ticket;
    activeCallMetadata = {
      sourceLanguage:ticket.source_language || 'ht',
      targetLanguage:ticket.target_language || 'fr',
      channel:ticket.channel || 'audio',
      departmentCode:ticket.department_code || 'OPS',
      costCenter:ticket.cost_center || 'BPO',
      phone:pending.phone || ticket.client_phone
    };
    callRole = 'client';
    setReceiptDownloadLink(ticket.ticket_code, activeCallMetadata.phone);
    if (Number(ticket.remaining_seconds) > 0) {
      openCallRoom(ticket.ticket_code, ticket.remaining_seconds, false);
    } else {
      toast('Paiement confirmé; aucun temps d’appel ne reste sur ce ticket.', 'success');
    }
  }).catch(function(error){
    console.error('[PAYMENT] Échec du retour Tranzak:', error);
    toast(error.message || 'Impossible de vérifier le paiement Tranzak.', 'danger');
  });
}

function loadAndRenderAgentCalls() {
  var list = qs('#agentCallsList');
  var count = qs('#agentQueueCount');
  if (!currentUser || !['teacher', 'superadmin'].includes(currentUser.role)) {
    if (list) list.innerHTML = '<div class="empty-state">Connectez-vous pour charger la file opérationnelle.</div>';
    if (count) count.textContent = 'Accès agent requis';
    return;
  }
  api('/api/language/calls').then(function(calls){
    if (!Array.isArray(calls)) throw new Error('Réponse de file invalide');
    state.languageCalls = calls;
    if (!list) return;
    var pendingCount = calls.filter(function(call){ return call.status === 'pending'; }).length;
    if (count) count.textContent = pendingCount + ' en attente';
    if (qs('#activeCallCount')) {
      qs('#activeCallCount').textContent = String(calls.filter(function(call){
        return call.status === 'in_call' && call.agent_handle === currentUser.handle;
      }).length);
    }
    list.innerHTML = calls.length
      ? '<div class="agent-calls-list">' + calls.map(function(call){
          var action = call.status === 'pending'
            ? '<button type="button" class="primary small agent-answer-btn" data-call-id="' + Number(call.id) + '">Décrocher</button>'
            : '<span class="agent-assigned-label">' + esc(call.agent_handle || 'Pris par un agent') + '</span>';
          return '<div class="agent-call-row"><div><strong>' + esc(call.user_handle) + '</strong><br><small>' + esc(String(call.target_language || '').toUpperCase()) + ' · ' + esc(call.level) + '</small></div><div><span class="user-role-badge">' + esc(call.status) + '</span> ' + action + '</div></div>';
        }).join('') + '</div>'
      : '<div class="empty-state">Aucun appel en attente.</div>';
  }).catch(function(error){
    if (list) list.innerHTML = '<div class="empty-state">File indisponible : ' + esc(error.message) + '</div>';
    if (count) count.textContent = 'Indisponible';
    console.error('[AGENT] Échec du chargement de la file:', error);
  });
}

function renderAgentView() {
  var status = qs('#agentStatus');
  var welcome = qs('#agentWelcome');
  if (currentUser && (currentUser.role === 'superadmin' || currentUser.role === 'teacher')) {
    if (status) { status.textContent = 'EN LIGNE'; status.style.background = 'var(--emerald-soft)'; status.style.color = 'var(--emerald-dark)'; }
    if (welcome) welcome.textContent = 'Session agent authentifiée · ' + currentUser.handle;
  } else {
    if (status) { status.textContent = 'HORS LIGNE'; status.style.background = ''; status.style.color = ''; }
    if (welcome) welcome.textContent = 'Connectez-vous pour accéder à votre console d’agent.';
  }
  loadAndRenderAgentCalls();
  loadFinanceStats();
}

function acceptAgentCall(callId, button) {
  if (!Number.isInteger(callId) || callId < 1 || !currentUser || !['teacher', 'superadmin'].includes(currentUser.role)) {
    toast('Connexion agent requise pour prendre cet appel.', 'danger');
    return;
  }
  if (button) button.disabled = true;
  api('/api/language/calls/' + encodeURIComponent(callId) + '/accept', { method:'POST' }).then(function(data){
    activeCallMetadata = {
      sourceLanguage: data.source_language || 'ht',
      targetLanguage: data.target_language || 'fr',
      channel: data.channel || 'audio',
      departmentCode: data.department_code || 'OPS',
      costCenter: data.cost_center || 'BPO',
      phone: null
    };
    callRole = 'agent';
    openCallRoom(data.ticket_code, data.remaining_seconds, true);
  }).catch(function(error){
    if (button) button.disabled = false;
    toast(error.message || 'Impossible de prendre cet appel.', 'danger');
    loadAndRenderAgentCalls();
  });
}

function formatMicroHtg(value) {
  var amount;
  try { amount = BigInt(String(value || 0)); } catch (error) { return '— HTG'; }
  var sign = amount < 0 ? '-' : '';
  if (amount < 0) amount = -amount;
  var whole = String(amount / 1000000n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  var fraction = String(amount % 1000000n).padStart(6, '0').replace(/0+$/, '');
  return sign + whole + (fraction ? ',' + fraction : '') + ' HTG';
}

function setReceiptDownloadLink(ticketCode, phone) {
  var link = qs('#billingReceiptLink');
  if (!link || !ticketCode || !phone) return;
  link.href = '/api/tickets/' + encodeURIComponent(ticketCode) + '/receipt?phone=' + encodeURIComponent(phone);
  link.hidden = false;
}

function loadBillingBalance() {
  var phone = qs('#billingPhone').value.trim().replace(/\s+/g, '');
  var result = qs('#billingBalanceResult');
  if (!phone) {
    result.textContent = 'Saisissez le numéro associé à vos minutes.';
    result.className = 'form-status error';
    return;
  }
  result.textContent = 'Recherche du solde…';
  result.className = 'form-status';
  api('/api/tickets/balance/' + encodeURIComponent(phone)).then(function(balance){
    if (balance.remaining_seconds > 0) {
      result.textContent = balance.remaining_minutes + ' minute(s) · ' + balance.remaining_seconds + ' seconde(s) restantes.';
      result.className = 'form-status success';
      setReceiptDownloadLink(balance.ticket_code, phone);
    } else {
      result.textContent = 'Aucune minute disponible pour ce numéro.';
      result.className = 'form-status';
    }
  }).catch(function(error){
    result.textContent = error.message;
    result.className = 'form-status error';
  });
}

function submitWithdrawalRequest(event) {
  event.preventDefault();
  if (!currentUser || !['teacher', 'superadmin'].includes(currentUser.role)) {
    toast('Connectez-vous avec un compte agent pour soumettre une demande.', 'danger');
    return;
  }
  var status = qs('#withdrawalStatus');
  var button = qs('#withdrawalForm button[type="submit"]');
  button.disabled = true;
  status.textContent = 'Enregistrement de la demande…';
  status.className = 'form-status';
  api('/api/agents/withdrawals', {
    method:'POST',
    body:JSON.stringify({
      phone:qs('#withdrawalPhone').value.trim(),
      amount_htg:qs('#withdrawalAmount').value.trim(),
      provider:qs('#withdrawalProvider').value
    })
  }).then(function(data){
    status.textContent = 'Demande #' + data.id + ' enregistrée pour examen manuel. Aucun paiement n’a été envoyé.';
    status.className = 'form-status success';
    qs('#withdrawalForm').reset();
  }).catch(function(error){
    status.textContent = error.message || 'Impossible d’enregistrer la demande.';
    status.className = 'form-status error';
  }).finally(function(){ button.disabled = false; });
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
  var sourceLanguage = qs('#callSourceLanguage').value;
  var targetLanguage = qs('#callTargetLanguage').value;
  if (sourceLanguage === targetLanguage) {
    errEl.textContent = 'Choisissez deux langues différentes.';
    errEl.hidden = false;
    return;
  }
  activeCallMetadata = {
    sourceLanguage:sourceLanguage,
    targetLanguage:targetLanguage,
    channel:qs('#callChannel').value,
    departmentCode:qs('#callDepartmentCode').value.trim().toUpperCase(),
    costCenter:qs('#callCostCenter').value.trim().toUpperCase(),
    phone:normalizedPhone
  };
  callRole = 'client';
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
    errEl.textContent = error.ticketCode
      ? 'Paiement conservé en file de réconciliation. Référence : ' + error.ticketCode
      : (error.message || 'Paiement impossible.');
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
    if (activeTicketCode && callRoomOpen) {
      ws.send(JSON.stringify({
        type:'call:accept',
        ticketCode:activeTicketCode,
        remainingSeconds:activeCallSeconds,
        agentHandle:callRole === 'agent' && currentUser ? currentUser.handle : '',
        authToken:callRole === 'agent' ? authToken() : ''
      }));
    }
  });
  ws.addEventListener('message', function(event){
    var data = {};
    try { data = JSON.parse(event.data); } catch (e) { return; }
    handleCallWebSocketMessage(data);
  });
  ws.addEventListener('close', function(){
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
    peerConnection.setRemoteDescription(data.offer).then(function(){
      return applyPendingIceCandidates();
    }).then(function(){
      return peerConnection.createAnswer();
    }).then(function(answer){
      return peerConnection.setLocalDescription(answer);
    }).then(function(){
      wsCallSend({type:'webrtc:answer', ticketCode:activeTicketCode, answer:peerConnection.localDescription});
    }).catch(function(error){ callRoomError(error, 'Impossible de répondre à l’appel WebRTC.'); });
  } else if (data.type === 'webrtc:answer' && peerConnection) {
    peerConnection.setRemoteDescription(data.answer).then(applyPendingIceCandidates).catch(function(error){
      callRoomError(error, 'Impossible d’établir la connexion WebRTC.');
    });
  } else if (data.type === 'webrtc:ice' && peerConnection && data.candidate) {
    if (!peerConnection.remoteDescription) pendingIceCandidates.push(data.candidate);
    else peerConnection.addIceCandidate(data.candidate).catch(function(error){
      callRoomError(error, 'Candidat ICE invalide.');
    });
  } else if (data.type === 'call:joined') {
    activeCallSeconds = Math.max(0, Number(data.remainingSeconds) || 0);
    qs('#callRoomTimer').textContent = formatCallSeconds(activeCallSeconds);
    if (callRole === 'agent' && data.peerCount > 0) createCallOffer();
    qs('#callRoomStatus').textContent = data.role === 'agent' ? 'Agent connecté · attente du média' : 'Salle connectée · attente de l’agent';
  } else if (data.type === 'call:peer_joined') {
    if (callRole === 'agent') createCallOffer();
    qs('#callRoomStatus').textContent = 'Interlocuteur connecté · établissement du média…';
  } else if (data.type === 'call:accept') {
    qs('#callRoomStatus').textContent = 'Conseiller connecté · établissement du média…';
  } else if (data.type === 'call:hangup') {
    endCallRoom('remote');
  } else if (data.type === 'call:blocked' || data.type === 'call:expired') {
    stopBillableTimer();
    qs('#callRoomStatus').textContent = data.message || 'Connexion à l’appel refusée.';
    toast(data.message || 'Connexion à l’appel impossible.', 'danger');
  } else if (data.type === 'call:seconds') {
    activeCallSeconds = Math.max(0, Number(data.remainingSeconds) || 0);
    qs('#callRoomTimer').textContent = formatCallSeconds(activeCallSeconds);
    if (activeCallSeconds === 0) endCallRoom('timeout');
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
  } else if (data.type === 'agent:call_assigned') {
    loadAndRenderAgentCalls();
  }
}

function callRoomError(error, message) {
  var detail = error && error.message ? error.message : message;
  var status = qs('#callRoomStatus');
  if (status) status.textContent = message + ' ' + detail;
  console.error('[CALL] ' + message, error);
}

function applyPendingIceCandidates() {
  if (!peerConnection || !peerConnection.remoteDescription) return Promise.resolve();
  var pending = pendingIceCandidates.splice(0);
  return pending.reduce(function(chain, candidate){
    return chain.then(function(){ return peerConnection.addIceCandidate(candidate); });
  }, Promise.resolve());
}

function createCallOffer() {
  if (!peerConnection || offerStarted) return;
  offerStarted = true;
  peerConnection.createOffer().then(function(offer){
    return peerConnection.setLocalDescription(offer);
  }).then(function(){
    wsCallSend({type:'webrtc:offer', ticketCode:activeTicketCode, offer:peerConnection.localDescription});
  }).catch(function(error){
    offerStarted = false;
    callRoomError(error, 'Impossible de démarrer l’appel WebRTC.');
  });
}

function stopBillableTimer() {
  if (callInterval) { clearInterval(callInterval); callInterval = null; }
  callTimerStarted = false;
}

function startBillableTimer() {
  if (callRole !== 'client' || callTimerStarted || activeCallSeconds <= 0) return;
  callTimerStarted = true;
  callInterval = setInterval(function(){
    if (!callRoomOpen || !activeTicketCode) return stopBillableTimer();
    activeCallSeconds = Math.max(0, activeCallSeconds - 1);
    qs('#callRoomTimer').textContent = formatCallSeconds(activeCallSeconds);
    wsCallSend({type:'call:seconds', ticketCode:activeTicketCode, remainingSeconds:activeCallSeconds});
    if (activeCallSeconds === 0) endCallRoom('timeout');
  }, 1000);
}

async function updateCallTelemetry() {
  if (!peerConnection || typeof peerConnection.getStats !== 'function') return;
  try {
    var report = await peerConnection.getStats();
    var roundTripTime = null;
    var bytesSent = 0;
    report.forEach(function(stat){
      if (stat.type === 'candidate-pair' && stat.state === 'succeeded' && stat.nominated && Number.isFinite(stat.currentRoundTripTime)) {
        roundTripTime = stat.currentRoundTripTime * 1000;
      }
      if (stat.type === 'outbound-rtp' && !stat.isRemote) bytesSent += Number(stat.bytesSent) || 0;
    });
    var now = Date.now();
    var bandwidth = null;
    if (previousNetworkStats && now > previousNetworkStats.time) {
      bandwidth = Math.max(0, (bytesSent - previousNetworkStats.bytes) * 8 / (now - previousNetworkStats.time));
    }
    previousNetworkStats = { time:now, bytes:bytesSent };
    qs('#callLatency').textContent = roundTripTime === null ? 'Latence —' : 'Latence ' + Math.round(roundTripTime) + ' ms';
    qs('#callBandwidth').textContent = bandwidth === null ? 'Débit —' : 'Débit ' + (bandwidth >= 1000 ? (bandwidth / 1000).toFixed(1) + ' Mb/s' : Math.round(bandwidth) + ' kb/s');
  } catch (error) {
    console.error('[CALL] Échec de lecture de la télémétrie WebRTC:', error);
  }
}

async function initializeCallMedia() {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function' || typeof window.RTCPeerConnection !== 'function') {
    throw new Error('Ce navigateur ne prend pas en charge les appels audio/vidéo.');
  }
  var config = await api('/api/webrtc/ice-config');
  var videoEnabled = activeCallMetadata.channel === 'video' && !audioOnlyMode;
  localMediaStream = await navigator.mediaDevices.getUserMedia({ audio:true, video:videoEnabled });
  var localVideo = qs('#localVideo');
  localVideo.srcObject = localMediaStream;
  localVideo.hidden = !videoEnabled;
  peerConnection = new RTCPeerConnection({ iceServers:config.iceServers });
  pendingIceCandidates = [];
  offerStarted = false;
  localMediaStream.getTracks().forEach(function(track){ peerConnection.addTrack(track, localMediaStream); });
  peerConnection.onicecandidate = function(event){
    if (event.candidate && activeTicketCode) {
      wsCallSend({type:'webrtc:ice', ticketCode:activeTicketCode, candidate:event.candidate});
    }
  };
  peerConnection.ontrack = function(event){
    var remoteVideo = qs('#remoteVideo');
    if (remoteVideo.srcObject !== event.streams[0]) remoteVideo.srcObject = event.streams[0];
    remoteVideo.hidden = activeCallMetadata.channel !== 'video' || audioOnlyMode;
  };
  peerConnection.onconnectionstatechange = function(){
    var connected = peerConnection && peerConnection.connectionState === 'connected';
    qs('#callRoomConnection').textContent = connected ? 'Média connecté' : 'Média ' + (peerConnection ? peerConnection.connectionState : 'fermé');
    if (connected) {
      qs('#callRoomStatus').textContent = 'Appel sécurisé connecté';
      startBillableTimer();
      if (telemetryTimer) clearInterval(telemetryTimer);
      updateCallTelemetry();
      telemetryTimer = setInterval(updateCallTelemetry, 1500);
    } else {
      stopBillableTimer();
      if (telemetryTimer) { clearInterval(telemetryTimer); telemetryTimer = null; }
    }
  };
}
function applyContactDepartmentQuery() {
  var dept = new URLSearchParams(window.location.search).get('dept');
  var select = qs('#departement');
  if (dept && select) {
    var allowed = ['direction','support','ingenierie','recrutement'];
    if (allowed.indexOf(dept) !== -1) select.value = dept;
  }
}

function submitContactForm(event) {
  event.preventDefault();
  var form = qs('#contactForm');
  if (!form) return;
  var fields = {
    name: qs('#contactName'),
    email: qs('#contactEmail'),
    phone: qs('#contactPhone'),
    department: qs('#departement'),
    message: qs('#contactMessage')
  };
  ['name','email','phone','department','message'].forEach(function(name){
    var error = qs('#contact' + name.charAt(0).toUpperCase() + name.slice(1) + 'Error');
    if (error) error.textContent = '';
  });
  var valid = true;
  if (!fields.name.value.trim() || fields.name.value.trim().length < 2) { qs('#contactNameError').textContent = 'Indiquez votre nom.'; valid = false; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email.value.trim())) { qs('#contactEmailError').textContent = 'Adresse e-mail invalide.'; valid = false; }
  if (!fields.department.value) { qs('#contactDepartmentError').textContent = 'Choisissez un département.'; valid = false; }
  if (fields.message.value.trim().length < 10) { qs('#contactMessageError').textContent = 'Votre message doit contenir au moins 10 caractères.'; valid = false; }
  if (!valid) return;

  var submit = qs('#contactSubmit');
  var status = qs('#contactFormStatus');
  submit.disabled = true;
  submit.textContent = 'Envoi en cours…';
  status.textContent = '';
  var data = {
    name: fields.name.value.trim(),
    email: fields.email.value.trim(),
    phone: fields.phone.value.trim(),
    department: fields.department.value,
    message: fields.message.value.trim(),
    website: form.elements.website.value
  };
  fetch('/api/contact', { method:'POST', headers:{'Content-Type':'application/json'}, credentials:'same-origin', body:JSON.stringify(data) })
    .then(function(response){ return response.json().then(function(payload){ return { ok:response.ok, payload:payload }; }); })
    .then(function(result){
      if (!result.ok) throw new Error(result.payload.error || 'Impossible d’envoyer le message.');
      status.className = 'form-status success';
      status.textContent = result.payload.message;
      form.reset();
    })
    .catch(function(error){
      status.className = 'form-status error';
      status.textContent = error.message;
    })
    .finally(function(){
      submit.disabled = false;
      submit.textContent = 'Envoyer le message';
    });
}

var siteConfigData = null;

function loadSiteConfig() {
  return fetch('/api/public/config', { credentials:'same-origin', cache:'no-store' })
    .then(function(response){ return response.json(); })
    .then(function(config){
      siteConfigData = config;
      var company = config.company || {};
      var address = qs('#footerAddress');
      if (address) address.innerHTML = esc(company.address || '').replace(/, /g, '<br />') + '<br /><strong>' + esc(company.hours || '') + '</strong><br /><a href="tel:+50935321755">' + esc(company.publicPhone || '') + '</a>';
      var phone = qs('#footerPhone');
      if (phone) { phone.href = 'tel:+50935321755'; phone.textContent = company.publicPhone || ''; }
      var whatsapp = qs('#footerWhatsApp');
      var floating = qs('#floatingWhatsApp');
      if (whatsapp) whatsapp.href = company.whatsappUrl || '#';
      if (floating) floating.href = company.whatsappUrl || '#';
      var contactWhatsapp = qs('#contactWhatsApp');
      if (contactWhatsapp) contactWhatsapp.href = company.whatsappUrl || '#';
      var contactAddressTitle = qs('#contactAddressTitle');
      var contactAddress = qs('#contactAddress');
      var contactHours = qs('#contactHours');
      if (contactAddressTitle) contactAddressTitle.textContent = 'Siège social';
      if (contactAddress) contactAddress.textContent = company.address || '';
      if (contactHours) contactHours.textContent = company.hours || '';

      var teamGrid = qs('#teamGrid');
      if (teamGrid) {
        teamGrid.innerHTML = (config.team || []).map(function(person, index){
          var initials = person.name.split(/\s+/).map(function(part){ return part.charAt(0); }).slice(0,2).join('');
          return '<article class="team-member"><div class="team-avatar" aria-hidden="true">' + esc(initials) + '</div><span class="team-index">0' + (index + 1) + ' / ' + esc(person.department === 'direction' ? 'DIRECTION' : 'ÉQUIPE') + '</span><h2>' + esc(person.name) + '</h2><p class="team-title">' + esc(person.title) + '</p><p>' + esc(person.impact) + '</p><a class="team-linkedin" href="' + esc(person.linkedin) + '" target="_blank" rel="noopener noreferrer">LinkedIn ↗</a><a class="team-contact" href="/contact?dept=' + encodeURIComponent(person.department) + '" data-navigate="contact" data-dept="' + esc(person.department) + '">Contacter</a></article>';
        }).join('');
      }

      var departments = qs('#contactDepartments');
      if (departments) {
        departments.innerHTML = Object.keys(config.departments || {}).map(function(key, index){
          var department = config.departments[key];
          return '<a href="mailto:' + esc(department.email) + '" class="contact-department"><span>0' + (index + 1) + '</span><strong>' + esc(department.name) + '</strong><small>' + esc(department.description) + '</small><b>' + esc(department.email) + '</b></a>';
        }).join('');
      }
      return config;
    })
    .catch(function(error){ console.error('[CONFIG] Chargement impossible:', error); });
}

function bootstrap() {
  loadSiteConfig();
  initTopBar();
  initHeroBackgroundVideo();
  initAgentLoginForm();
  initGlobalClickDelegation();
  connectCallWebSocket();
  renderHomeAgentsAndSolutions();
  restoreSession();
  resumeTranzakReturn();
  refreshPrivateViews();
  window.addEventListener('popstate', renderRouteFromLocation);
  loadPublicSla();
  if (slaHeaderTimer) clearInterval(slaHeaderTimer);
  slaHeaderTimer = setInterval(loadPublicSla, 15000);
  renderRouteFromLocation();
  if (state.activeView !== 'education') loadCourses().catch(function(){});
  var savedLang = null;
  try { savedLang = localStorage.getItem('balart_language'); } catch (e) {}
  if (savedLang) { var langSelect=qs('#langSelect'); if(langSelect) langSelect.value=savedLang; applyLanguage(savedLang); }
}

function initHeroBackgroundVideo() {
  var video = qs('#heroBackgroundVideo');
  if (!video) return;
  var source = qs('source[data-src]', video);
  if (!source) return;

  var desktopMotionAllowed = window.matchMedia('(min-width: 769px) and (prefers-reduced-motion: no-preference)');
  var connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (!desktopMotionAllowed.matches || (connection && connection.saveData)) return;

  var startVideo = function() {
    if (!source.src) {
      source.src = source.dataset.src;
      video.load();
    }
    if (video.paused) {
      video.play().catch(function(error) {
        console.warn('[MEDIA] Lecture de la vidéo de fond indisponible; le poster reste affiché:', error.message);
      });
    }
  };
  var observer = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver(function(entries) {
        entries.forEach(function(entry) {
          if (entry.isIntersecting) startVideo();
          else video.pause();
        });
      }, { threshold:0.1 })
    : null;
  if (observer) observer.observe(video);
  else startVideo();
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
        activeCallMetadata = {
          sourceLanguage:balance.source_language || 'ht',
          targetLanguage:balance.target_language || 'fr',
          channel:balance.channel || 'audio',
          departmentCode:balance.department_code || 'OPS',
          costCenter:balance.cost_center || 'BPO',
          phone:normalized
        };
        callRole = 'client';
        setReceiptDownloadLink(balance.ticket_code, normalized);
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
    method:'POST', body:JSON.stringify({
      phone:phone, operator:operator, minutes:plan.minutes, amount_htg:plan.price,
      source_language:activeCallMetadata.sourceLanguage, target_language:activeCallMetadata.targetLanguage,
      channel:activeCallMetadata.channel, department_code:activeCallMetadata.departmentCode,
      cost_center:activeCallMetadata.costCenter
    })
  });
  activeTicketCode = init.ticket_code;
  activeCallSeconds = plan.minutes * 60;

  if (init.mode === 'tranzak' && init.payment_url) {
    try { sessionStorage.setItem('balart_tranzak_pending', JSON.stringify({ ticket_code:init.ticket_code, phone:phone, seconds:activeCallSeconds })); } catch (e) {}
    window.location.assign(init.payment_url);
    return new Promise(function(){ });
  }
  if (init.status === 'reconciliation_queued') {
    var queuedError = new Error('La passerelle est temporairement indisponible.');
    queuedError.ticketCode = init.ticket_code;
    throw queuedError;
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
    setReceiptDownloadLink(confirm.ticket.ticket_code, pending.phone);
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
  callRole = agentMode ? 'agent' : 'client';
  callRoomOpen = true;
  callTimerStarted = false;
  audioOnlyMode = activeCallMetadata.channel !== 'video';
  pendingIceCandidates = [];
  offerStarted = false;
  previousNetworkStats = null;
  var room = qs('#callRoom');
  room.hidden = false;
  room.classList.toggle('audio-only', audioOnlyMode);
  qs('#callRoomTicket').textContent = 'Ticket ' + ticketCode;
  qs('#callRoomLanguages').textContent = activeCallMetadata.sourceLanguage.toUpperCase() + ' → ' + activeCallMetadata.targetLanguage.toUpperCase();
  qs('#callRoomChannel').textContent = activeCallMetadata.channel === 'video' ? 'Vidéo VRI' : 'Audio OPI';
  qs('#callRoomCostCenter').textContent = activeCallMetadata.departmentCode + ' · ' + activeCallMetadata.costCenter;
  qs('#callRoomStatus').textContent = agentMode ? 'Agent connecté · attente du client' : 'Connexion à votre conseiller…';
  qs('#callRoomConnection').textContent = 'Média en attente';
  qs('#callRoomTimer').textContent = formatCallSeconds(activeCallSeconds);
  qs('#callLatency').textContent = 'Latence —';
  qs('#callBandwidth').textContent = 'Débit —';
  qs('#toggleAudioOnlyBtn').hidden = activeCallMetadata.channel !== 'video';
  qs('#toggleAudioOnlyBtn').textContent = 'Mode Audio Pur';
  qs('#localVideo').hidden = audioOnlyMode;
  qs('#remoteVideo').hidden = audioOnlyMode;
  if (callInterval) clearInterval(callInterval);
  if (telemetryTimer) { clearInterval(telemetryTimer); telemetryTimer = null; }
  initializeCallMedia().then(function(){
    wsCallSend({
      type:'call:accept', ticketCode:ticketCode, remainingSeconds:activeCallSeconds,
      agentHandle:agentMode && currentUser ? currentUser.handle : '',
      authToken:agentMode ? authToken() : ''
    });
  }).catch(function(error){
    callRoomError(error, 'Accès au média impossible.');
    wsCallSend({
      type:'call:accept', ticketCode:ticketCode, remainingSeconds:activeCallSeconds,
      agentHandle:agentMode && currentUser ? currentUser.handle : '',
      authToken:agentMode ? authToken() : ''
    });
  });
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
    if (scrollTo && !target.dataset.navigate) {
      event.preventDefault();
      var section = qs(scrollTo);
      if (section) section.scrollIntoView({behavior:'smooth',block:'start'});
    }

    var navigate = target.dataset.navigate;
    if (navigate) {
      event.preventDefault();
      switchView(navigate);
      window.scrollTo({top:0,behavior:'smooth'});
      if (scrollTo) {
        setTimeout(function(){
          var section = qs(scrollTo);
          if (section) section.scrollIntoView({behavior:'smooth',block:'start'});
        }, 80);
      }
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
  stopBillableTimer();
  if (telemetryTimer) { clearInterval(telemetryTimer); telemetryTimer = null; }
  callRoomOpen = false;
  var room = qs('#callRoom');
  if (room) room.hidden = true;
  if (activeTicketCode && reason !== 'remote') {
    wsCallSend({type:'call:hangup',ticketCode:activeTicketCode,remainingSeconds:activeCallSeconds});
  }
  if (peerConnection) { peerConnection.close(); peerConnection = null; }
  if (localMediaStream) localMediaStream.getTracks().forEach(function(track){ track.stop(); });
  localMediaStream = null;
  qs('#localVideo').srcObject = null;
  qs('#remoteVideo').srcObject = null;
  activeTicketCode = null;
  if (reason !== 'remote' && reason !== 'timeout') {
    toast('Appel terminé.', 'success');
  } else if (reason === 'remote') {
    toast('L’autre partie a terminé l’appel.', 'danger');
  }
}

function announceCallEnded(message) { toast(message, 'success'); }
function ringNewAgentCall() {
  var badge = qs('#agentRingBadge');
  if (badge) badge.hidden = false;
  loadAndRenderAgentCalls();
}

function loadFinanceStats() {
  if (!currentUser || currentUser.role !== 'superadmin') return;
  Promise.all([api('/api/admin/finance-stats'), api('/api/audit/merkle-root')]).then(function(results){
    var stats = results[0];
    var audit = results[1];
    var dashboard = qs('#financeDashboard');
    if (dashboard) dashboard.hidden = false;
    if (qs('#analyticsAccessPrompt')) qs('#analyticsAccessPrompt').hidden = true;
    qs('#kpiLiveSessions').textContent = String(stats.live.sessions);
    qs('#kpiAverageDuration').textContent = Math.floor(stats.live.average_duration_seconds / 60) + ' min';
    qs('#kpiLiveRevenue').textContent = formatMicroHtg(stats.live.revenue_micro_htg);
    qs('#kpiActiveMinutes').textContent = String(stats.minutes.reserve) + ' min';
    qs('#sandboxTicketSummary').textContent = stats.sandbox.sessions + ' sessions sandbox · ' + formatMicroHtg(stats.sandbox.revenue_micro_htg) + ' · exclues du live';
    qs('#financeLanguages').innerHTML = stats.live.spend_by_language.map(function(item){
      return '<div class="finance-ticket-row"><strong>' + esc(String(item.target_language).toUpperCase()) + '</strong><span>' + formatMicroHtg(item.spend_micro_htg) + '</span><small>' + item.sessions + ' session(s)</small></div>';
    }).join('') || '<p class="empty-state">Aucune session live enregistrée.</p>';
    qs('#financeRecentTickets').innerHTML = stats.recent_tickets.map(function(ticket){
      var mode = ticket.payment_mode === 'tranzak_live' ? 'TRanzak · LIVE' : 'SANDBOX';
      return '<div class="finance-ticket-row"><strong>' + esc(ticket.ticket_code) + '</strong><span>' + esc(ticket.operator) + ' · ' + formatMicroHtg(ticket.amount_micro_htg) + '</span><small>' + esc(mode + ' · ' + ticket.status) + '</small></div>';
    }).join('') || '<p class="empty-state">Aucun ticket récent.</p>';
    qs('#merkleEventCount').textContent = String(audit.count);
    qs('#merkleRootValue').textContent = audit.root || '—';
    var matches = audit.root === stats.audit.root && Number(audit.count) === Number(stats.audit.count);
    qs('#merkleAuditStatus').textContent = matches ? 'Racine cohérente · vérification réussie' : 'Écart détecté entre les lectures';
    qs('#merkleAuditStatus').className = 'audit-status ' + (matches ? 'verified' : 'failed');
    qs('#financeUpdatedAt').textContent = 'Mis à jour ' + new Date(stats.updated_at).toLocaleString();
  }).catch(function(error){
    console.error('[ANALYTICS] Échec du chargement des statistiques:', error);
    qs('#merkleAuditStatus').textContent = 'Vérification indisponible';
    qs('#merkleAuditStatus').className = 'audit-status failed';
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
    method:'POST', body:JSON.stringify({
      phone:phone, operator:operator, minutes:plan.minutes, amount_htg:plan.price,
      source_language:activeCallMetadata.sourceLanguage, target_language:activeCallMetadata.targetLanguage,
      channel:activeCallMetadata.channel, department_code:activeCallMetadata.departmentCode,
      cost_center:activeCallMetadata.costCenter
    })
  });
  activeTicketCode = init.ticket_code;
  activeCallSeconds = plan.minutes * 60;

  if (init.mode === 'tranzak' && init.payment_url) {
    try { sessionStorage.setItem('balart_tranzak_pending', JSON.stringify({ ticket_code:init.ticket_code, phone:phone, seconds:activeCallSeconds })); } catch (e) {}
    window.location.assign(init.payment_url);
    return new Promise(function(){ });
  }
  if (init.status === 'reconciliation_queued') {
    var queuedError = new Error('La passerelle est temporairement indisponible.');
    queuedError.ticketCode = init.ticket_code;
    throw queuedError;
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
    setReceiptDownloadLink(confirm.ticket.ticket_code, pending.phone);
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
  callRole = agentMode ? 'agent' : 'client';
  callRoomOpen = true;
  callTimerStarted = false;
  audioOnlyMode = activeCallMetadata.channel !== 'video';
  pendingIceCandidates = [];
  offerStarted = false;
  previousNetworkStats = null;
  var room = qs('#callRoom');
  room.hidden = false;
  room.classList.toggle('audio-only', audioOnlyMode);
  qs('#callRoomTicket').textContent = 'Ticket ' + ticketCode;
  qs('#callRoomLanguages').textContent = activeCallMetadata.sourceLanguage.toUpperCase() + ' → ' + activeCallMetadata.targetLanguage.toUpperCase();
  qs('#callRoomChannel').textContent = activeCallMetadata.channel === 'video' ? 'Vidéo VRI' : 'Audio OPI';
  qs('#callRoomCostCenter').textContent = activeCallMetadata.departmentCode + ' · ' + activeCallMetadata.costCenter;
  qs('#callRoomStatus').textContent = agentMode ? 'Agent connecté · attente du client' : 'Connexion à votre conseiller…';
  qs('#callRoomConnection').textContent = 'Média en attente';
  qs('#callRoomTimer').textContent = formatCallSeconds(activeCallSeconds);
  qs('#callLatency').textContent = 'Latence —';
  qs('#callBandwidth').textContent = 'Débit —';
  qs('#toggleAudioOnlyBtn').hidden = activeCallMetadata.channel !== 'video';
  qs('#toggleAudioOnlyBtn').textContent = 'Mode Audio Pur';
  qs('#localVideo').hidden = audioOnlyMode;
  qs('#remoteVideo').hidden = audioOnlyMode;
  if (callInterval) clearInterval(callInterval);
  if (telemetryTimer) { clearInterval(telemetryTimer); telemetryTimer = null; }
  initializeCallMedia().then(function(){
    wsCallSend({
      type:'call:accept', ticketCode:ticketCode, remainingSeconds:activeCallSeconds,
      agentHandle:agentMode && currentUser ? currentUser.handle : '',
      authToken:agentMode ? authToken() : ''
    });
  }).catch(function(error){
    callRoomError(error, 'Accès au média impossible.');
    wsCallSend({
      type:'call:accept', ticketCode:ticketCode, remainingSeconds:activeCallSeconds,
      agentHandle:agentMode && currentUser ? currentUser.handle : '',
      authToken:agentMode ? authToken() : ''
    });
  });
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
    if (scrollTo && !target.dataset.navigate) {
      event.preventDefault();
      var section = qs(scrollTo);
      if (section) section.scrollIntoView({behavior:'smooth',block:'start'});
    }

    var navigate = target.dataset.navigate;
    if (navigate) {
      event.preventDefault();
      switchView(navigate);
      window.scrollTo({top:0,behavior:'smooth'});
      if (scrollTo) {
        setTimeout(function(){
          var section = qs(scrollTo);
          if (section) section.scrollIntoView({behavior:'smooth',block:'start'});
        }, 80);
      }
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
  stopBillableTimer();
  if (telemetryTimer) { clearInterval(telemetryTimer); telemetryTimer = null; }
  callRoomOpen = false;
  var room = qs('#callRoom');
  if (room) room.hidden = true;
  if (activeTicketCode && reason !== 'remote') {
    wsCallSend({type:'call:hangup',ticketCode:activeTicketCode,remainingSeconds:activeCallSeconds});
  }
  if (peerConnection) { peerConnection.close(); peerConnection = null; }
  if (localMediaStream) localMediaStream.getTracks().forEach(function(track){ track.stop(); });
  localMediaStream = null;
  qs('#localVideo').srcObject = null;
  qs('#remoteVideo').srcObject = null;
  activeTicketCode = null;
  if (reason !== 'remote' && reason !== 'timeout') {
    toast('Appel terminé.', 'success');
  } else if (reason === 'remote') {
    toast('L’autre partie a terminé l’appel.', 'danger');
  }
}

function announceCallEnded(message) { toast(message, 'success'); }
function ringNewAgentCall() {
  var badge = qs('#agentRingBadge');
  if (badge) badge.hidden = false;
  loadAndRenderAgentCalls();
}

function loadFinanceStats() {
  if (!currentUser || currentUser.role !== 'superadmin') return;
  Promise.all([api('/api/admin/finance-stats'), api('/api/audit/merkle-root')]).then(function(results){
    var stats = results[0];
    var audit = results[1];
    var dashboard = qs('#financeDashboard');
    if (dashboard) dashboard.hidden = false;
    if (qs('#analyticsAccessPrompt')) qs('#analyticsAccessPrompt').hidden = true;
    qs('#kpiLiveSessions').textContent = String(stats.live.sessions);
    qs('#kpiAverageDuration').textContent = Math.floor(stats.live.average_duration_seconds / 60) + ' min';
    qs('#kpiLiveRevenue').textContent = formatMicroHtg(stats.live.revenue_micro_htg);
    qs('#kpiActiveMinutes').textContent = String(stats.minutes.reserve) + ' min';
    qs('#sandboxTicketSummary').textContent = stats.sandbox.sessions + ' sessions sandbox · ' + formatMicroHtg(stats.sandbox.revenue_micro_htg) + ' · exclues du live';
    qs('#financeLanguages').innerHTML = stats.live.spend_by_language.map(function(item){
      return '<div class="finance-ticket-row"><strong>' + esc(String(item.target_language).toUpperCase()) + '</strong><span>' + formatMicroHtg(item.spend_micro_htg) + '</span><small>' + item.sessions + ' session(s)</small></div>';
    }).join('') || '<p class="empty-state">Aucune session live enregistrée.</p>';
    qs('#financeRecentTickets').innerHTML = stats.recent_tickets.map(function(ticket){
      var mode = ticket.payment_mode === 'tranzak_live' ? 'Tranzak · LIVE' : 'SANDBOX';
      return '<div class="finance-ticket-row"><strong>' + esc(ticket.ticket_code) + '</strong><span>' + esc(ticket.operator) + ' · ' + formatMicroHtg(ticket.amount_micro_htg) + '</span><small>' + esc(mode + ' · ' + ticket.status) + '</small></div>';
    }).join('') || '<p class="empty-state">Aucun ticket récent.</p>';
    qs('#merkleEventCount').textContent = String(audit.count);
    qs('#merkleRootValue').textContent = audit.root || '—';
    var matches = audit.root === stats.audit.root && Number(audit.count) === Number(stats.audit.count);
    qs('#merkleAuditStatus').textContent = matches ? 'Racine cohérente · vérification réussie' : 'Écart détecté entre les lectures';
    qs('#merkleAuditStatus').className = 'audit-status ' + (matches ? 'verified' : 'failed');
    qs('#financeUpdatedAt').textContent = 'Mis à jour ' + new Date(stats.updated_at).toLocaleString();
  }).catch(function(error){
    console.error('[ANALYTICS] Échec du chargement des statistiques:', error);
    qs('#merkleAuditStatus').textContent = 'Vérification indisponible';
    qs('#merkleAuditStatus').className = 'audit-status failed';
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