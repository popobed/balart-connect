/* ---------- Home View ---------- */
function renderHome() {
  renderLiveAgents();
  renderExpertiseCards();
  renderAcademySessions();
  renderPlans();
  checkSavedMinutes();
}
function renderLiveAgents() {
  var count = qs('#agentsOnlineCount');
  if (count) count.textContent = AGENTS.length + ' profils';
  var list = qs('#homeAgentsList');
  if (list) list.innerHTML = AGENTS.map(renderAgentCard).join('');
}
function renderPlans() {
  if (!qs('#plansGrid')) return;
}
function renderExpertiseCards() {
  var grid = qs('#expertiseGrid');
  if (!grid) return;
  grid.innerHTML = EXPERTISE_SERVICES.map(function(service){
    return '<button type="button" class="expertise-card" data-navigate="' + service.view + '">'
      + '<span class="expertise-photo"><img class="' + (service.imageClass || '') + '" src="/assets/' + service.image + '" alt="' + esc(service.alt) + '" loading="lazy" /></span>'
      + '<span class="expertise-card-body"><span class="expertise-category">' + esc(service.category) + '</span>'
      + '<strong>' + esc(service.title) + '</strong><span class="expertise-description">' + esc(service.description) + '</span>'
      + '<span class="expertise-arrow" aria-hidden="true">→</span></span></button>';
  }).join('');
}
function renderAcademySessions() {
  var preview = qs('#academySessionsPreview');
  if (!preview) return;
  fetch('/api/courses', {credentials:'same-origin'}).then(function(response){
    if (!response.ok) throw new Error('Calendrier indisponible.');
    return response.json();
  }).then(function(courses){
    var sessions = Array.isArray(courses) ? courses.slice(0, 2) : [];
    preview.innerHTML = sessions.length ? sessions.map(function(course){
      var isLive = Number(course.stream_live) === 1;
      return '<div class="academy-session-row"><span class="academy-session-status' + (isLive ? ' is-live' : '') + '">' + (isLive ? 'EN DIRECT' : 'À VENIR') + '</span><strong>' + esc(course.title) + '</strong></div>';
    }).join('') : '<p class="academy-session-empty">Aucune session planifiée pour le moment.</p>';
  }).catch(function(){
    preview.innerHTML = '<p class="academy-session-empty">Le calendrier est momentanément indisponible.</p>';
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
function renderAgentCard(agent, index) {
  var rating = '<span class="new-agent-badge">Nouvel Agent Vérifié</span>';
  return '<article class="agent-card">'
    + '<div class="agent-card-top"><span class="agent-avatar" aria-hidden="true">' + esc(agent.name.charAt(0)) + '</span>'
    + '<div class="agent-card-identity"><strong>' + esc(agent.name) + '</strong><small>' + esc(agent.role) + '</small></div>'
    + '<span class="agent-state pending"><i></i>À confirmer</span></div>'
    + '<p class="agent-card-description">' + esc((agent.specialties || []).join(' · ')) + '</p>'
    + '<div class="agent-card-meta"><span class="agent-languages">' + esc((agent.languages || []).join(' · ')) + '</span><span class="agent-price">' + esc(agent.price) + ' HTG/min</span></div>'
    + '<div class="agent-card-meta"><span>' + rating + '</span><span class="agent-languages">Disponibilité à confirmer</span></div>'
    + '<button type="button" class="btn-call-primary" data-action="call-agent" data-agent-index="' + index + '">Choisir un forfait</button></article>';
}
function renderAgentDirectory() {
  var directory = qs('#agentDirectory');
  var languageFilter = qs('#agentLanguageFilter');
  var specialtyFilter = qs('#agentSpecialtyFilter');
  if (!directory) return;
  var language = languageFilter ? languageFilter.value : 'all';
  var specialty = specialtyFilter ? specialtyFilter.value : 'all';
  var matches = AGENTS.filter(function(agent){
    return (language === 'all' || agent.languages.indexOf(language) !== -1)
      && (specialty === 'all' || agent.specialties.indexOf(specialty) !== -1);
  });
  var count = qs('#agentDirectoryCount');
  if (count) count.textContent = matches.length + ' profil(s) · disponibilité non connectée';
  directory.innerHTML = matches.length
    ? matches.map(function(agent){ return renderAgentCard(agent, AGENTS.indexOf(agent)); }).join('')
    : '<div class="empty-state">Aucun agent ne correspond à ces filtres.</div>';
}
function initAgentFilters() {
  var specialtyFilter = qs('#agentSpecialtyFilter');
  if (specialtyFilter) {
    var specialties = [];
    AGENTS.forEach(function(agent){ agent.specialties.forEach(function(specialty){ if (specialties.indexOf(specialty) === -1) specialties.push(specialty); }); });
    specialtyFilter.innerHTML = '<option value="all">Toutes les spécialités</option>' + specialties.map(function(specialty){
      return '<option value="' + esc(specialty) + '">' + esc(specialty) + '</option>';
    }).join('');
  }
  ['#agentLanguageFilter', '#agentSpecialtyFilter'].forEach(function(selector){
    var filter = qs(selector);
    if (filter) filter.addEventListener('change', renderAgentDirectory);
  });
}
function renderLanguage() { renderAgentDirectory(); }
function renderEducation() {
  var catalog = qs('#courseCatalog');
  if (!catalog) return;
  catalog.innerHTML = '<div class="empty-state">Chargement des formations…</div>';
  fetch('/api/courses', {credentials:'same-origin'}).then(function(response){
    if (!response.ok) throw new Error('Catalogue temporairement indisponible.');
    return response.json();
  }).then(function(courses){
    state.courses = Array.isArray(courses) ? courses : [];
    catalog.innerHTML = state.courses.length ? state.courses.map(function(course){
      var live = Number(course.stream_live) === 1;
      var price = Number(course.price) > 0 ? Number(course.price).toLocaleString('fr-HT') + ' HTG' : 'Gratuit';
      return '<article class="course-card"><div class="course-card-top"><span class="course-tier">' + esc(course.tier || 'formation') + '</span>'
        + (live ? '<span class="course-live">En direct</span>' : '') + '</div><h2>' + esc(course.title) + '</h2>'
        + '<p>' + esc(course.description || 'Détails de la formation à venir.') + '</p><div class="course-card-footer"><span class="course-price">' + esc(price) + '</span>'
        + '<button type="button" class="primary" data-action="enroll-course" data-course-id="' + esc(course.id) + '">S’inscrire</button></div></article>';
    }).join('') : '<div class="empty-state">Aucune formation publiée pour le moment.</div>';
  }).catch(function(error){ catalog.innerHTML = '<div class="empty-state">' + esc(error.message) + '</div>'; });
}
function enrollCourse(courseId) {
  if (!currentUser) { openAuthModal('login'); return; }
  api('/api/courses/' + encodeURIComponent(courseId) + '/enroll', {
    method:'POST', body:JSON.stringify({user_handle:currentUser.handle})
  }).then(function(){ toast('Inscription enregistrée.', 'success'); })
    .catch(function(error){ toast(error.message, 'danger'); });
}
function handleContactSubmit(event) {
  event.preventDefault();
  var data = new FormData(event.currentTarget);
  var destinations = {
    'Direction Générale': 'luckensansyb@gmail.com',
    'Téléconsultation & Support': 'luckensansyb@gmail.com',
    'Ingénierie & Sécurité': 'geniusalgorithm35@gmail.com',
    'Recrutement Agents & Académie': 'luckensansyb@gmail.com'
  };
  var department = data.get('department');
  var subject = '[' + department + '] Message Bal\'Art Connect';
  var body = 'Nom : ' + data.get('name') + '\nE-mail : ' + data.get('email') + '\nDépartement : ' + department + '\n\n' + data.get('message');
  var status = qs('#contactFormStatus');
  if (status) status.textContent = 'Ouverture de votre application de messagerie…';
  window.location.href = 'mailto:' + (destinations[department] || destinations['Direction Générale'])
    + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
}
// Bal'Art Connect — Frontend
'use strict';

var SESSION_KEY = 'balart_session_v2';
var state = {
  courses: [], foodProducts: [], deliveryRequests: [],
  languageCalls: [], sections: [],
  activeView: 'home', activeEduTab: 'catalog',
  activeChatCourseId: null, ws: null
};

var NAV_ITEMS = [
  { id: 'home', label: 'Accueil', view: 'home' },
  { id: 'language', label: 'Agents en Direct', view: 'language' },
  { id: 'education', label: 'Formations', view: 'education' },
  { id: 'team', label: 'Direction', view: 'team' },
  { id: 'contact', label: 'Contact', view: 'contact' }
];

var PLANS = [
  { id: 'decouverte', name: 'Découverte', minutes: 10, price: 250, desc: 'Pour une question rapide, un conseil express.', popular: false },
  { id: 'standard', name: 'Standard', minutes: 20, price: 450, desc: 'Le bon équilibre pour un échange approfondi.', popular: true },
  { id: 'pro', name: 'Pro', minutes: 30, price: 650, desc: 'Session longue pour les dossiers complexes.', popular: false }
];

var AGENTS = [
  { name: 'Alicia M.', role: 'Support & Conseil', price: 25, languages: ['FR', 'HT'], specialties: ['Support client'] },
  { name: 'Jean-David', role: 'Assistance Technique', price: 25, languages: ['FR', 'EN'], specialties: ['Assistance technique'] },
  { name: 'Clara B.', role: 'Service Client', price: 25, languages: ['HT', 'ES'], specialties: ['Service client'] }
];

var EXPERTISE_SERVICES = [
  { category:'SUPPORT CLIENT & BPO', title:'Une équipe à votre écoute.', description:'Gestion d’appels entrants et sortants 24/7', image:'agent-balart-hero.png', imageClass:'expertise-photo-agent', alt:'Agent de centre d’appels souriant, portant un casque avec micro dans un bureau', view:'language' },
  { category:'INTERPRÉTATION OPI / VRI', title:'La précision du dialogue.', description:'Interprétation médicale, juridique et commerciale FR/EN/HT', image:'service-interprete.jpg', alt:'Échange professionnel en visioconférence', view:'language' },
  { category:'TÉLÉCONSULTATION À LA MINUTE', title:'Un conseil, sans détour.', description:'Paiement instantané MonCash & NatCash sans engagement', image:'service-fintech.jpg', alt:'Client utilisant son téléphone et une carte pour un paiement mobile', view:'language' },
  { category:'ACADÉMIES & CERTIFICATIONS', title:'Les compétences de demain.', description:'Formations en direct aux métiers de la relation client', image:'academy-live.jpg', alt:'Formateur animant un cours devant un tableau', view:'education' }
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
  },
  es: {
    'Appeler un conseiller': 'Llamar a un asesor', 'Voir les forfaits': 'Ver planes',
    'Espace Agent': 'Área de agente', 'Forfaits d\'appel prépayés': 'Planes de llamadas prepagadas',
    'Choisissez votre volume de minutes. Paiement en HTG, sans engagement.': 'Elija sus minutos. Pago en HTG, sin compromiso.',
    'Garanties Fintech': 'Garantías Fintech', 'Zéro inscription requise': 'Sin registro',
    'Paiement instantané MonCash & NatCash': 'Pago instantáneo MonCash y NatCash',
    'Protection anti-coupure': 'Protección contra desconexiones', 'Disponible': 'Disponible', 'Appeler': 'Llamar',
    'Démarrer votre consultation': 'Iniciar consulta', 'Lancer l\'appel': 'Iniciar llamada'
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
  var el = document.createElement('div');
  el.className = 'toast' + (type ? ' ' + type : '');
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(function(){ el.classList.add('show'); }, 10);
  setTimeout(function(){ el.classList.remove('show'); setTimeout(function(){ container.removeChild(el); }, 300); }, 3500);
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
  return '<span class="brand-monogram" style="--monogram-size:'+s+'px" role="img" aria-label="Bal\'Art Connect">BA</span>';
}
function initTopBar() {
  var logo = qs('#navLogo');
  if (logo) logo.innerHTML = renderLogo(40);
  var footerLogo = qs('#footerLogo');
  var authLogo = qs('#authModalLogo');
  if (footerLogo) footerLogo.innerHTML = renderLogo(34);
  if (authLogo) authLogo.innerHTML = renderLogo(48);
  var nav = qs('#mainNav');
  if (nav) {
    nav.innerHTML = '';
    NAV_ITEMS.forEach(function(item){
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = item.label;
      btn.dataset.view = item.view;
      btn.addEventListener('click', function(){ switchView(item.view); });
      nav.appendChild(btn);
    });
  }
  qs('#authModalClose').addEventListener('click', closeAuthModal);
  qs('#authModalBackdrop').addEventListener('click', closeAuthModal);
  qsa('.auth-toggle-btn').forEach(function(b){ b.addEventListener('click', function(){ updateAuthModalMode(b.dataset.mode); }); });
  qs('#authForm').addEventListener('submit', handleAuthSubmit);
  qs('#loginBtn').addEventListener('click', function(){
    if (currentUser) switchView('agent');
    else openAuthModal('login');
  });
  qs('#logoutBtn').addEventListener('click', doLogout);
  qs('#agentLogoutBtn').addEventListener('click', doLogout);
  qs('#agentLoginForm').addEventListener('submit', handleAgentLoginSubmit);
  qs('#contactForm').addEventListener('submit', handleContactSubmit);
  initAgentFilters();
  qs('#quickPathSelect').addEventListener('change', function(event){
    if (event.target.value) switchView(event.target.value);
  });
  qs('#langSelect').addEventListener('change', function(e){
    applyLanguage(e.target.value);
  });
  qs('#payMonCash').addEventListener('click', function(){ selectProvider('moncash'); });
  qs('#payNatCash').addEventListener('click', function(){ selectProvider('natcash'); });
  qs('#payLaunchBtn').addEventListener('click', launchCall);
  qs('#paymentModalClose').addEventListener('click', closePaymentModal);
  qs('#paymentModalBackdrop').addEventListener('click', closePaymentModal);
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
    if (loginBtn) { loginBtn.textContent = 'Console Agent'; loginBtn.classList.add('btn-agent-access'); }
  } else {
    if (userPill) userPill.hidden = true;
    if (moncashPill) moncashPill.hidden = true;
    if (loginBtn) { loginBtn.textContent = 'Espace Agent / Connexion'; loginBtn.classList.add('btn-agent-access'); }
  }
  qsa('#mainNav button').forEach(function(b){
    b.classList.toggle('active', b.dataset.view === state.activeView);
  });
}
function switchView(name, updateHistory) {
  if (!qs('#view-' + name)) name = 'home';
  if (updateHistory !== false && location.hash !== '#view-' + name) history.pushState({view:name}, '', '#view-' + name);
  qs('#app').classList.toggle('home-active', name === 'home');
  qsa('#app > .view').forEach(function(v){
    var active = v.id === 'view-' + name;
    v.hidden = !active;
    v.classList.toggle('active', active);
  });
  state.activeView = name;
  refreshTopBar();
  renderActiveView(name);
  window.scrollTo({top:0, behavior:'smooth'});
}
function renderActiveView(name) {
  if (name === 'home') renderHome();
  else if (name === 'agent') renderAgentView();
  else if (name === 'language') renderLanguage();
  else if (name === 'education') renderEducation();
}
/* ---------- Agent View ---------- */
function applyLanguage(lang) {
  document.documentElement.lang = lang;
  var dictionary = TRANSLATIONS[lang] || null;
  if (!dictionary) {
    qsa('[data-original-text]').forEach(function(el){ el.textContent = el.getAttribute('data-original-text'); el.removeAttribute('data-original-text'); });
  } else {
    qsa('[data-i18n]').forEach(function(el){
      var key = el.getAttribute('data-i18n');
      if (!el.getAttribute('data-original-text')) el.setAttribute('data-original-text', el.textContent.trim());
      el.textContent = dictionary[key] || el.getAttribute('data-original-text');
    });
  }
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
  var path = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
  var body = authMode === 'register'
    ? {handle:handle, email:email, password:password, lang:document.documentElement.lang || 'fr'}
    : {handle:handle, password:password};
  api(path, {method:'POST', body:JSON.stringify(body)}).then(function(data){
    currentUser = data;
    if (data.token) saveSession(data);
    closeAuthModal();
    refreshTopBar();
    switchView('agent');
  }).catch(function(err){ error.textContent = err.message; error.hidden = false; });
}
function doLogout() {
  clearSession();
  currentUser = null;
  refreshTopBar();
  switchView('home');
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
  }).catch(function(){ clearSession(); currentUser = null; refreshTopBar(); });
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
  var authorized = currentUser && (currentUser.role === 'superadmin' || currentUser.role === 'teacher');
  var prompt = qs('#agentLoginPrompt');
  var consoleView = qs('#agentConsole');
  var welcome = qs('#agentWelcomeMsg');
  if (prompt) prompt.hidden = !!authorized;
  if (consoleView) consoleView.hidden = !authorized;
  if (welcome) {
    welcome.hidden = !authorized;
    if (authorized) qs('#agentNameDisplay').textContent = currentUser.handle;
  }
  if (authorized) loadAndRenderAgentCalls();
}
function handleAgentLoginSubmit(event) {
  event.preventDefault();
  var error = qs('#agentLoginError');
  var handle = qs('#agentLoginId').value.trim();
  var password = qs('#agentLoginPassword').value;
  if (!handle || !password) return;
  api('/api/auth/login', {method:'POST', body:JSON.stringify({handle:handle, password:password})})
    .then(function(user){
      if (user.role !== 'superadmin' && user.role !== 'teacher') throw new Error('Cet espace est réservé aux agents autorisés.');
      currentUser = user;
      saveSession(user);
      if (error) error.hidden = true;
      refreshTopBar();
      renderAgentView();
    }).catch(function(loginError){
      if (error) { error.textContent = loginError.message; error.hidden = false; }
    });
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
  var msg = 'Appel termine. ';
  if (reason === 'timeout') msg += 'Duree ecoulee. ';
  else if (reason === 'user') msg += 'Vous avez raccroche. ';
  msg += remainingMinutes + ' minute(s) restante(s) sauvegardee(s).';
  toast(msg, 'success');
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
  if (!/^(?:\+?509)?[2-4]\d{7}$/.test(normalizedPhone)) {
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
    closePaymentModal();
    openCallRoom(confirmation.ticket.ticket_code, confirmation.ticket.remaining_seconds, false);
    toast(providerName + ' Sandbox confirmé — ticket ' + confirmation.ticket.ticket_code, 'success');
  } catch (error) {
    errEl.className = 'auth-error';
    errEl.textContent = error.message || 'Paiement impossible.';
    errEl.hidden = false;
    btn.disabled = false;
    btn.textContent = 'Lancer l\'appel';
  }
}
function connectCallWebSocket() {
  if (state.ws && state.ws.readyState <= 1) return state.ws;
  var protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  var ws = new WebSocket(protocol + '//' + location.host + '/ws');
  state.ws = ws;
  ws.addEventListener('open', function(){
    var pill = qs('#wsStatusPill');
    var text = qs('#wsStatusText');
    if (pill) pill.className = 'ws-status-pill';
    if (text) text.textContent = '● Agents en ligne';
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
  }
}
function routeFromHash() {
  var route = location.hash.indexOf('#view-') === 0 ? location.hash.slice(6) : 'home';
  return qs('#view-' + route) ? route : 'home';
}
function bootstrap() {
  initTopBar();
  initGlobalClickDelegation();
  window.addEventListener('popstate', function(){ switchView(routeFromHash(), false); });
  var footerYear = qs('#footerYear');
  if (footerYear) footerYear.textContent = String(new Date().getFullYear());
  restoreSession();
  var savedLang = null;
  try { savedLang = localStorage.getItem('balart_language'); } catch (e) {}
  var langSelect = qs('#langSelect');
  if (savedLang && langSelect) langSelect.value = savedLang;
  if (savedLang) applyLanguage(savedLang);
  switchView(routeFromHash(), false);
  connectCallWebSocket();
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
  qs('#payError').hidden = false;
  qs('#payError').className = 'resume-balance-success';
  qs('#payError').textContent = 'Confirmation Sandbox — ticket ' + init.ticket_code;
  var confirm = await api('/api/payment/confirm', {
    method:'POST', body:JSON.stringify({ticket_code:init.ticket_code})
  });
  if (!confirm.confirmed) throw new Error('Confirmation de paiement échouée');
  return confirm;
}

function openCallRoom(ticketCode, seconds, agentMode) {
  activeTicketCode = ticketCode;
  activeCallSeconds = Number(seconds) || 0;
  callRoomOpen = true;
  var room = qs('#callRoom');
  room.hidden = false;
  room.classList.remove('audio-only');
  audioOnlyMode = false;
  qs('#callRoomTicket').textContent = 'Ticket ' + ticketCode;
  qs('#callRoomStatus').textContent = agentMode ? 'Appel agent prêt' : 'Connexion à votre conseiller…';
  qs('#callRoomTimer').textContent = formatCallSeconds(activeCallSeconds);
  closePaymentModal();
  startCallMedia(agentMode);
  startCallRoomTimer();
  connectCallWebSocket();
  wsCallSend({type:'call:accept', ticketCode:ticketCode, remainingSeconds:activeCallSeconds});
}

function formatCallSeconds(seconds) {
  var value = Math.max(0, Math.floor(seconds));
  var mm = String(Math.floor(value / 60)).padStart(2, '0');
  var ss = String(value % 60).padStart(2, '0');
  return mm + ':' + ss;
}

async function startCallMedia(agentMode) {
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      qs('#callRoomStatus').textContent = 'WebRTC disponible uniquement via HTTPS ou localhost';
      return;
    }
    localMediaStream = await navigator.mediaDevices.getUserMedia({audio:true, video:!audioOnlyMode});
    qs('#localVideo').srcObject = localMediaStream;
    peerConnection = new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
    localMediaStream.getTracks().forEach(function(track){ peerConnection.addTrack(track, localMediaStream); });
    peerConnection.onicecandidate = function(event){
      if (event.candidate) wsCallSend({type:'webrtc:ice', ticketCode:activeTicketCode, candidate:event.candidate});
    };
    peerConnection.ontrack = function(event){ qs('#remoteVideo').srcObject = event.streams[0]; };
    if (!agentMode) {
      var offer = await peerConnection.createOffer();
      await peerConnection.setLocalDescription(offer);
      wsCallSend({type:'webrtc:offer', ticketCode:activeTicketCode, offer:peerConnection.localDescription});
    }
  } catch (error) {
    qs('#callRoomStatus').textContent = error.message || 'Impossible d’activer caméra/micro';
  }
}

function startCallRoomTimer() {
  if (callInterval) clearInterval(callInterval);
  callInterval = setInterval(function(){
    if (!callRoomOpen) return;
    activeCallSeconds = Math.max(0, activeCallSeconds - 1);
    qs('#callRoomTimer').textContent = formatCallSeconds(activeCallSeconds);
    wsCallSend({type:'call:seconds', ticketCode:activeTicketCode, remainingSeconds:activeCallSeconds});
    try { localStorage.setItem('balart_remaining_minutes', String(Math.ceil(activeCallSeconds / 60))); } catch (e) {}
    if (activeCallSeconds <= 0) endCallRoom('timeout');
  }, 1000);
}

function appendCallChatMessage(handle, text, mine) {
  var messages = qs('#callChatMessages');
  if (!messages) return;
  var el = document.createElement('div');
  el.className = 'call-chat-message' + (mine ? ' mine' : '');
  el.textContent = handle + ' : ' + text;
  messages.appendChild(el);
  messages.scrollTop = messages.scrollHeight;
}

function endCallRoom(reason) {
  if (callInterval) clearInterval(callInterval);
  if (peerConnection) { peerConnection.close(); peerConnection = null; }
  if (localMediaStream) { localMediaStream.getTracks().forEach(function(track){ track.stop(); }); localMediaStream = null; }
  wsCallSend({type:'call:hangup', ticketCode:activeTicketCode, remainingSeconds:activeCallSeconds});
  qs('#callRoom').hidden = true;
  callRoomOpen = false;
  var remainingMinutes = Math.ceil(activeCallSeconds / 60);
  toast((reason === 'timeout' ? 'Temps écoulé.' : 'Appel terminé.') + ' ' + remainingMinutes + ' minute(s) conservée(s).', 'success');
}

function initGlobalClickDelegation() {
  document.addEventListener('click', function(event) {
    var button = event.target.closest('button');
    if (!button) return;

    if (button.dataset.navigate) { switchView(button.dataset.navigate); return; }
    if (button.id === 'btnCallNow') { switchView('language'); return; }
    if (button.id === 'btnCallAdvisor' || button.dataset.action === 'call-agent') {
      openPaymentModal('standard');
      return;
    }
    if (button.dataset.action === 'open-payment') { openPaymentModal('standard'); return; }
    if (button.dataset.action === 'enroll-course') { enrollCourse(button.dataset.courseId); return; }
    if (button.id === 'btnSeeTraining') { switchView('education'); return; }
    if (button.id === 'btnSeePlans' || button.id === 'btnViewPlans') {
      var plans = qs('#plansSection');
      if (plans) plans.scrollIntoView({behavior:'smooth', block:'start'});
      return;
    }
    if (button.id === 'btnAgentLogin' || button.dataset.view === 'agent') {
      if (currentUser) switchView('agent');
      else openAuthModal('login');
      return;
    }
    if (button.dataset.action === 'choose-plan' || button.dataset.planAmount || button.dataset.planMinutes || (button.dataset.plan && button.classList.contains('plan-card'))) {
      var planId = button.dataset.plan || (Number(button.dataset.planAmount) === 250 ? 'decouverte' : Number(button.dataset.planAmount) === 450 ? 'standard' : 'pro');
      openPaymentModal(planId);
      return;
    }
    if (button.id === 'payMonCash') { selectProvider('moncash'); return; }
    if (button.id === 'payNatCash') { selectProvider('natcash'); return; }
    if (button.id === 'resumeBalanceBtn' || button.id === 'checkBalanceBtn') {
      var phone = qs('#payPhone') ? qs('#payPhone').value.trim() : '';
      if (!phone) {
        openPaymentModal(selectedPlanId || 'standard');
        toast('Saisissez votre numéro puis vérifiez le solde.', 'danger');
        return;
      }
      checkTicketBalance(phone).then(function(balance){
        if (balance.remaining_seconds > 0) { closePaymentModal(); openCallRoom(balance.ticket_code, balance.remaining_seconds, false); }
      }).catch(function(error){ toast(error.message, 'danger'); });
      return;
    }
    if (button.classList.contains('agent-answer-btn')) {
      openCallRoom('AGENT-' + button.dataset.callId, activeCallSeconds || 1200, true);
      return;
    }
    if (button.dataset.paymentTab) {
      qsa('[data-payment-tab]').forEach(function(tab){
        var active = tab.dataset.paymentTab === button.dataset.paymentTab;
        tab.classList.toggle('active', active);
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      if (button.dataset.paymentTab === 'resume') {
        qs('#payLaunchBtn').hidden = true;
        qs('#resumeBalanceBtn').hidden = false;
      } else {
        qs('#payLaunchBtn').hidden = false;
        qs('#resumeBalanceBtn').hidden = false;
      }
      return;
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}