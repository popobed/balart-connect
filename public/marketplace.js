(function (global) {
  'use strict';

  var API = '/api/platform';
  var TOKEN_KEY = 'balart_platform_token';
  var DRAFT_KEY = 'balart_booking_draft';
  var view = document.getElementById('marketplace-view');
  var user = null;
  var routeVersion = 0;
  var presenceSocket = null;
  var presenceStatus = 'OFFLINE';
  var activePeer = null;
  var activeRoomSocket = null;
  var roomMedia = null;
  var toastTimer = 0;

  function token() {
    try { return global.localStorage.getItem(TOKEN_KEY) || ''; } catch (error) { return ''; }
  }

  function saveToken(value) {
    if (!value) throw new Error('Le serveur n’a pas fourni de jeton.');
    global.localStorage.setItem(TOKEN_KEY, value);
  }

  function clearToken() {
    global.localStorage.removeItem(TOKEN_KEY);
    user = null;
    if (presenceSocket) presenceSocket.close();
    presenceSocket = null;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char];
    });
  }

  function formatMinor(value, currency) {
    var amount = BigInt(String(value || '0'));
    var whole = amount / 100n;
    var cents = String(amount % 100n).padStart(2, '0');
    return whole.toLocaleString('fr-FR') + ',' + cents + ' ' + escapeHtml(currency || 'USD');
  }

  function formatDate(value, options) {
    if (!value) return 'À confirmer';
    var zone = localStorage.getItem('balart_timezone') || 'America/Port-au-Prince';
    return new Intl.DateTimeFormat('fr-FR', Object.assign({
      dateStyle: 'medium', timeStyle: 'short', timeZone: zone,
    }, options || {})).format(new Date(value));
  }

  function notify(message, isError) {
    var target = document.getElementById('market-toast');
    target.textContent = message;
    target.classList.toggle('is-error', Boolean(isError));
    target.classList.add('is-visible');
    global.clearTimeout(toastTimer);
    toastTimer = global.setTimeout(function () { target.classList.remove('is-visible'); }, 3600);
  }

  async function request(path, options) {
    var config = options || {};
    var headers = Object.assign({ Accept: 'application/json' }, config.headers || {});
    if (config.body != null) headers['Content-Type'] = 'application/json';
    if (!config.skipAuth && token()) headers.Authorization = 'Bearer ' + token();
    var response = await global.fetch(path, {
      method: config.method || 'GET',
      headers: headers,
      body: config.body == null ? undefined : JSON.stringify(config.body),
      credentials: 'same-origin',
    });
    var payload = await response.json().catch(function () { return {}; });
    if (!response.ok) throw new Error(payload.error || 'La requête a échoué.');
    return payload;
  }

  function navigate(path, replace) {
    if (replace) global.history.replaceState({}, '', path);
    else global.history.pushState({}, '', path);
    renderRoute();
  }

  function routeLink(path, label, className) {
    return '<a data-route="' + escapeHtml(path) + '" href="' + escapeHtml(path) + '"' +
      (className ? ' class="' + escapeHtml(className) + '"' : '') + '>' + label + '</a>';
  }

  function updateNavigation() {
    var nav = document.getElementById('market-nav');
    var links = [
      ['/', 'Accueil'],
      ['/explore', 'Trouver un interprète'],
    ];
    if (user) {
      links.push(['/dashboard/' + user.role.toLowerCase(), 'Mon espace']);
    }
    if (user && user.role === 'ENTERPRISE') links.push(['/enterprise', 'Entreprise']);
    if (!user || user.role === 'INTERPRETER') links.push(['/apply-interpreter', 'Rejoindre le réseau']);
    nav.innerHTML = links.map(function (item) { return routeLink(item[0], escapeHtml(item[1])); }).join('');
    var action = document.getElementById('market-auth-action');
    action.textContent = user ? 'Déconnexion · ' + user.handle : 'Connexion';
  }

  async function refreshIdentity() {
    if (!token()) {
      user = null;
      updateNavigation();
      return;
    }
    try {
      user = await request(API + '/auth/me');
    } catch (error) {
      clearToken();
      user = null;
    }
    updateNavigation();
  }

  async function checkHealth() {
    var pill = document.getElementById('market-health');
    var label = pill.querySelector('span');
    try {
      var response = await global.fetch('/api/health', { cache: 'no-store' });
      if (!response.ok) throw new Error('indisponible');
      label.textContent = 'Service opérationnel';
      pill.classList.add('is-online');
      pill.classList.remove('is-offline');
    } catch (error) {
      label.textContent = 'Service indisponible';
      pill.classList.add('is-offline');
      pill.classList.remove('is-online');
    }
  }

  function optionList(values, selected) {
    return values.map(function (item) {
      return '<option value="' + escapeHtml(item[0]) + '"' + (item[0] === selected ? ' selected' : '') + '>' +
        escapeHtml(item[1]) + '</option>';
    }).join('');
  }

  var languages = [['en', 'English'], ['fr', 'Français'], ['ht', 'Kreyòl'], ['es', 'Español']];
  var specialties = [['medical', 'Médical'], ['legal', 'Juridique'], ['business', 'Business'], ['support', 'Support technique']];

  function renderHome() {
    view.innerHTML = '<section class="market-hero">' +
      '<div class="market-eyebrow">BAL’ART CONNECT · OPI / VRI</div>' +
      '<h1>Les bons mots,<br><span>au bon moment.</span></h1>' +
      '<p class="market-lead">Trouvez un interprète qualifié pour un appel immédiat ou réservez un créneau qui vous convient.</p>' +
      '<form id="quick-search" class="quick-search-card">' +
      '<div class="mode-switch"><label><input type="radio" name="mode" value="INSTANT_OPI" checked> Appel instantané</label>' +
      '<label><input type="radio" name="mode" value="SCHEDULED"> Planifier une session</label></div>' +
      '<div class="form-grid">' +
      '<label>Langue source<select name="sourceLanguage">' + optionList(languages, 'en') + '</select></label>' +
      '<label>Langue cible<select name="language">' + optionList(languages, 'fr') + '</select></label>' +
      '<label>Domaine<select name="specialty">' + optionList(specialties, 'support') + '</select></label>' +
      '<label id="home-date-wrap" hidden>Créneau souhaité<input name="startsAt" type="datetime-local"></label>' +
      '</div><button class="button button-primary" type="submit">Explorer les interprètes <span>→</span></button>' +
      '<small>Tarifs transparents · Profils évalués · Paiement de démonstration clairement identifié</small>' +
      '</form></section>' +
      '<section class="market-section"><header class="section-title"><div><span class="market-eyebrow">SIMPLE ET SÉCURISÉ</span><h2>Comment ça marche</h2></div></header>' +
      '<div class="steps-grid"><article><span>01</span><h3>Choisissez</h3><p>Filtrez par langue, domaine et disponibilité.</p></article>' +
      '<article><span>02</span><h3>Réservez</h3><p>Consultez le profil, l’agenda et le coût estimé avant de confirmer.</p></article>' +
      '<article><span>03</span><h3>Échangez</h3><p>Rejoignez une salle audio/vidéo sécurisée avec chat et notes.</p></article></div></section>' +
      '<section class="market-promise"><div><span class="market-eyebrow">VOTRE CONFIANCE D’ABORD</span><h2>Confidentialité, clarté, contrôle.</h2><p>Les sessions suivent un cycle de réservation et de séquestre. Les coûts sont calculés en centimes entiers. Les paiements de démonstration portent toujours la mention [SANDBOX / TEST MODE].</p></div>' +
      '<div class="promise-mark">BC<span>+</span></div></section>' +
      '<section class="market-section"><div class="cta-grid"><article class="cta-card"><span class="market-eyebrow">ÉQUIPES ET ORGANISATIONS</span><h2>Une interprétation à l’échelle de votre entreprise.</h2><p>Gérez vos membres, vos codes de département et vos minutes consommées.</p>' +
      routeLink('/enterprise', 'Découvrir le portail entreprise', 'button button-secondary') +
      '</article><article class="cta-card cta-card-dark"><span class="market-eyebrow">REJOIGNEZ LE RÉSEAU</span><h2>Faites entendre votre expertise.</h2><p>Créez un profil interprète, gérez vos disponibilités et suivez vos revenus.</p>' +
      routeLink('/apply-interpreter', 'Devenir interprète', 'button button-primary') + '</article></div></section>';
    var modeRadios = view.querySelectorAll('input[name="mode"]');
    modeRadios.forEach(function (radio) {
      radio.addEventListener('change', function () {
        var dateWrap = document.getElementById('home-date-wrap');
        dateWrap.hidden = radio.value !== 'SCHEDULED' || !radio.checked;
      });
    });
    view.querySelector('#quick-search').addEventListener('submit', function (event) {
      event.preventDefault();
      var data = new FormData(event.currentTarget);
      var params = new URLSearchParams({
        mode: String(data.get('mode')),
        language: String(data.get('language')),
        sourceLanguage: String(data.get('sourceLanguage')),
        specialty: String(data.get('specialty')),
      });
      if (data.get('startsAt')) params.set('startsAt', new Date(String(data.get('startsAt'))).toISOString());
      navigate('/explore?' + params.toString());
    });
  }

  function agentCard(agent) {
    var languagesText = (agent.languages || []).map(function (item) {
      return String(typeof item === 'string' ? item : item.language_code).toUpperCase() +
        (typeof item === 'string' || !item.certified ? '' : ' ✓');
    }).join(' · ');
    var online = agent.status === 'ONLINE';
    return '<article class="agent-card">' +
      '<div class="agent-card-top"><div class="agent-avatar">' + escapeHtml(agent.handle.slice(0, 1).toUpperCase()) + '</div>' +
      '<div><h3>' + escapeHtml(agent.handle) + '</h3><div class="agent-rating">' +
      (agent.rating == null ? 'Nouveau profil' : '★ ' + Number(agent.rating).toFixed(1) + ' · ' + agent.ratingCount + ' avis') +
      '</div></div><span class="presence ' + (online ? 'presence-online' : '') + '"><i></i>' +
      (online ? 'EN LIGNE' : agent.status === 'BUSY' ? 'OCCUPÉ' : 'HORS LIGNE') + '</span></div>' +
      '<p>' + escapeHtml(agent.bio || 'Interprète vérifié Bal’art Connect.') + '</p>' +
      '<div class="agent-card-meta"><span>' + escapeHtml(languagesText || 'Langues à confirmer') + '</span>' +
      '<strong>' + formatMinor(agent.rateMinor, agent.currency) + '<small> / min</small></strong></div>' +
      '<div class="agent-card-next-slot"><strong>Prochain créneau</strong><span>' +
      escapeHtml(agent.nextSlot ? formatDate(agent.nextSlot.starts_at) : 'Disponibilité à confirmer') + '</span></div>' +
      '<div class="tag-list">' + (agent.specialties || []).map(function (value) {
        return '<span>' + escapeHtml(typeof value === 'string' ? value : value.name) + '</span>';
      }).join('') + '</div>' +
      '<div class="agent-card-actions"><button class="button button-primary" data-action="book" data-id="' + escapeHtml(agent.id) +
      '" data-mode="' + (new URLSearchParams(global.location.search).get('mode') === 'INSTANT_VRI' ? 'INSTANT_VRI' : 'INSTANT_OPI') +
      '"' + (!online ? ' disabled title="Cet interprète est hors ligne"' : '') + '>' +
      (online ? 'Appeler maintenant' : 'Indisponible en direct') + '</button>' +
      '<button class="button button-secondary" data-route="/agent/' + encodeURIComponent(agent.id) +
      global.location.search + '">Voir profil &amp; réserver</button></div></article>';
  }

  async function renderExplore(version) {
    var params = new URLSearchParams(global.location.search);
    view.innerHTML = '<section class="page-hero"><span class="market-eyebrow">CATALOGUE</span><h1>Trouvez votre interprète.</h1><p>Des profils transparents et une disponibilité vérifiée en temps réel.</p></section>' +
      '<section class="market-section"><form id="explore-filters" class="filter-bar">' +
      '<label>Langue source<select name="sourceLanguage"><option value="">Toutes</option>' + optionList(languages, params.get('sourceLanguage') || params.get('source') || '') + '</select></label>' +
      '<label>Langue cible<select name="language"><option value="">Toutes</option>' + optionList(languages, params.get('language') || '') + '</select></label>' +
      '<label>Spécialité<select name="specialty"><option value="">Toutes</option>' + optionList(specialties, params.get('specialty') || '') + '</select></label>' +
      '<label>Tarif maximal / minute (centimes)<input type="number" min="0" step="1" name="maxRateMinor" placeholder="Sans limite"></label>' +
      '<label>Note minimale<select name="minRating"><option value="">Toutes les notes</option><option value="4">4 étoiles et plus</option><option value="4.5">4,5 étoiles et plus</option></select></label>' +
      '<label class="filter-check"><input type="checkbox" name="online" value="true"> En ligne maintenant</label>' +
      '<button class="button button-secondary" type="submit">Filtrer</button></form><p id="explore-summary" class="muted-copy">Chargement des profils…</p>' +
      '<div id="agent-results" class="agent-grid"></div></section>';
    var form = view.querySelector('#explore-filters');
    form.elements.sourceLanguage.value = params.get('sourceLanguage') || params.get('source') || '';
    form.elements.language.value = params.get('language') || '';
    form.elements.specialty.value = params.get('specialty') || '';
    form.elements.maxRateMinor.value = params.get('maxRateMinor') || '';
    form.elements.minRating.value = params.get('minRating') || '';
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var data = new FormData(form);
      var query = new URLSearchParams();
      ['sourceLanguage', 'language', 'specialty', 'maxRateMinor', 'minRating'].forEach(function (key) {
        if (data.get(key)) query.set(key, String(data.get(key)));
      });
      if (data.get('online')) query.set('online', 'true');
      if (params.get('mode')) query.set('mode', params.get('mode'));
      if (params.get('startsAt')) query.set('startsAt', params.get('startsAt'));
      navigate('/explore?' + query.toString());
    });
    try {
      var filters = {};
      ['sourceLanguage', 'language', 'specialty', 'maxRateMinor', 'minRating', 'online'].forEach(function (key) {
        if (params.has(key)) filters[key] = params.get(key);
      });
      var agents = await request(API + '/agents?' + new URLSearchParams(filters).toString());
      if (version !== routeVersion) return;
      var maxText = params.get('maxRateMinor') || '';
      var max = /^\d+$/.test(maxText) ? BigInt(maxText) : null;
      if (max != null) agents = agents.filter(function (agent) { return BigInt(agent.rateMinor) <= max; });
      view.querySelector('#explore-summary').textContent = agents.length + ' profil(s) correspondant(s)';
      view.querySelector('#agent-results').innerHTML = agents.length
        ? agents.map(agentCard).join('')
        : '<div class="empty-card">Aucun profil disponible pour ces critères. Essayez un autre filtre ou revenez plus tard.</div>';
    } catch (error) {
      if (version === routeVersion) view.querySelector('#explore-summary').textContent = error.message;
    }
  }

  async function startBooking(interpreterId, mode, startsAt) {
    var draft = {
      intentId: global.crypto.randomUUID(),
      interpreterId: interpreterId,
      mode: mode || 'INSTANT_OPI',
      language: new URLSearchParams(global.location.search).get('language') || 'fr',
      sourceLanguage: new URLSearchParams(global.location.search).get('sourceLanguage') ||
        new URLSearchParams(global.location.search).get('source') || 'en',
      specialty: new URLSearchParams(global.location.search).get('specialty') || 'support',
      durationSeconds: 1800,
      startsAt: startsAt || new URLSearchParams(global.location.search).get('startsAt') || null,
    };
    if (!user) {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      navigate('/auth?redirect=' + encodeURIComponent('/checkout/' + draft.intentId));
      return;
    }
    await request(API + '/intents', { method: 'POST', body: draft });
    navigate('/checkout/' + draft.intentId);
  }

  async function renderAgentProfile(id, version) {
    view.innerHTML = '<section class="market-section"><p>Chargement du profil…</p></section>';
    try {
      var agent = await request(API + '/agents/' + encodeURIComponent(id));
      if (version !== routeVersion) return;
      var slots = (agent.availability || []).filter(function (slot) { return slot.status === 'AVAILABLE'; });
      var profileParams = new URLSearchParams(global.location.search);
      var requestedMode = String(profileParams.get('mode') || 'SCHEDULED').toUpperCase();
      var defaultMode = ['SCHEDULED', 'INSTANT_OPI', 'INSTANT_VRI'].includes(requestedMode) ? requestedMode : 'SCHEDULED';
      view.innerHTML = '<section class="profile-hero"><div class="agent-avatar avatar-large">' +
        escapeHtml(agent.handle.slice(0, 1).toUpperCase()) + '</div><div><span class="market-eyebrow">PROFIL INTERPRÈTE</span>' +
        '<h1>' + escapeHtml(agent.handle) + '</h1><p class="agent-rating">' +
        (agent.rating == null ? 'Nouveau profil' : '★ ' + Number(agent.rating).toFixed(1) + ' · ' + agent.ratingCount + ' avis vérifiés') +
        '</p><p>' + escapeHtml(agent.bio || 'Interprète vérifié Bal’art Connect.') + '</p>' +
        '<div class="tag-list">' + (agent.specialties || []).map(function (item) {
          return '<span>' + escapeHtml(typeof item === 'string' ? item : item.name) + '</span>';
        }).join('') + '</div>' +
        '<p class="profile-languages">Langues du profil : ' + escapeHtml((agent.languages || []).map(function (item) {
          return String(typeof item === 'string' ? item : item.language_code).toUpperCase() +
            (typeof item === 'string' || !item.certified ? '' : ' ✓');
        }).join(' · ')) + '</p></div></section>' +
        '<section class="profile-booking market-section"><div><span class="market-eyebrow">RÉSERVER</span><h2>Choisissez votre session</h2>' +
        '<label>Mode<select id="booking-mode"><option value="SCHEDULED"' + (defaultMode === 'SCHEDULED' ? ' selected' : '') + '>Session planifiée</option>' +
        '<option value="INSTANT_OPI"' + (defaultMode === 'INSTANT_OPI' ? ' selected' : '') + '>Appel audio OPI</option>' +
        '<option value="INSTANT_VRI"' + (defaultMode === 'INSTANT_VRI' ? ' selected' : '') + '>Appel vidéo VRI</option></select></label>' +
        '<label id="slot-label">Créneaux affichés dans votre fuseau horaire<select id="booking-slot">' +
        (slots.length ? slots.map(function (slot) {
          return '<option value="' + escapeHtml(slot.starts_at) + '"' +
            (profileParams.get('startsAt') === slot.starts_at ? ' selected' : '') + '>' + escapeHtml(formatDate(slot.starts_at)) +
            ' – ' + escapeHtml(formatDate(slot.ends_at, { timeStyle: 'short', dateStyle: undefined })) + '</option>';
        }).join('') : '<option value="">Aucun créneau publié</option>') + '</select></label>' +
        '<label>Durée<select id="booking-duration"><option value="900">15 minutes</option><option value="1800" selected>30 minutes</option><option value="3600">60 minutes</option></select></label>' +
        '<button id="booking-continue" class="button button-primary" type="button">Continuer</button></div>' +
        '<aside class="cost-card"><span>Estimation</span><strong id="booking-estimate">' +
        formatMinor(String((BigInt(agent.rateMinor) * 30n + 1n) / 2n), agent.currency) + '</strong>' +
        '<small>' + formatMinor(agent.rateMinor, agent.currency) + ' / minute · calcul au prorata en centimes</small></aside></section>' +
        '<section class="market-section"><h2>Avis vérifiés</h2><div class="review-list">' +
        ((agent.reviews || []).length ? agent.reviews.map(function (review) {
          return '<article><strong>★ ' + Number(review.rating) + ' · ' + escapeHtml(review.clientHandle) + '</strong><small>' +
            escapeHtml(formatDate(review.createdAt)) + ' · Session vérifiée</small><p>' + escapeHtml(review.comment || 'Aucun commentaire.') + '</p></article>';
        }).join('') : '<p class="muted-copy">Les premiers avis apparaîtront après des sessions terminées.</p>') + '</div></section>';
      var mode = view.querySelector('#booking-mode');
      var slotSelect = view.querySelector('#booking-slot');
      var duration = view.querySelector('#booking-duration');
      var updateCost = function () {
        var seconds = Number(duration.value);
        var total = (BigInt(agent.rateMinor) * BigInt(seconds) + 30n) / 60n;
        view.querySelector('#booking-estimate').textContent = formatMinor(String(total), agent.currency);
        view.querySelector('#slot-label').hidden = mode.value !== 'SCHEDULED';
      };
      mode.addEventListener('change', updateCost);
      duration.addEventListener('change', updateCost);
      updateCost();
      view.querySelector('#booking-continue').addEventListener('click', function () {
        var startsAt = mode.value === 'SCHEDULED' ? slotSelect.value : null;
        if (mode.value === 'SCHEDULED' && !startsAt) {
          notify('Aucun créneau disponible. Choisissez un appel instantané ou revenez plus tard.', true);
          return;
        }
        var draft = {
          intentId: global.crypto.randomUUID(), interpreterId: agent.id, mode: mode.value,
          language: new URLSearchParams(global.location.search).get('language') || 'fr',
          sourceLanguage: new URLSearchParams(global.location.search).get('sourceLanguage') ||
            new URLSearchParams(global.location.search).get('source') || 'en',
          specialty: new URLSearchParams(global.location.search).get('specialty') || 'support',
          durationSeconds: Number(duration.value), startsAt: startsAt,
        };
        if (!user) {
          localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
          navigate('/auth?redirect=' + encodeURIComponent('/checkout/' + draft.intentId));
          return;
        }
        request(API + '/intents', { method: 'POST', body: draft })
          .then(function () { navigate('/checkout/' + draft.intentId); })
          .catch(function (error) { notify(error.message, true); });
      });
    } catch (error) {
      if (version === routeVersion) view.innerHTML = '<section class="empty-card">' + escapeHtml(error.message) + '</section>';
    }
  }

  async function renderAuth(version) {
    var authParams = new URLSearchParams(global.location.search);
    var redirect = authParams.get('redirect') || '';
    var requestedRole = String(authParams.get('role') || 'CLIENT').toUpperCase();
    view.innerHTML = '<section class="auth-page"><div class="auth-card"><span class="market-eyebrow">VOTRE ESPACE BAL’ART</span>' +
      '<h1>Bienvenue.</h1><div class="auth-tabs"><button type="button" class="is-selected" data-auth-mode="login">Connexion</button>' +
      '<button type="button" data-auth-mode="register">Créer un compte</button></div><form id="market-auth-form">' +
      '<label><span id="login-label-text">E-mail ou identifiant</span><input name="login" autocomplete="username" required></label>' +
      '<label class="register-only" hidden>Adresse e-mail<input name="email" type="email" autocomplete="email"></label>' +
      '<label>Mot de passe<input name="password" type="password" minlength="12" autocomplete="current-password" required></label>' +
      '<div class="register-only" hidden><label>Rôle<select name="role"><option value="CLIENT">Client</option><option value="INTERPRETER">Interprète</option><option value="ENTERPRISE">Entreprise</option></select></label>' +
      '<label class="enterprise-only" hidden>Nom de l’entreprise<input name="companyName"></label>' +
      '<div class="interpreter-only" hidden><label>Présentation<textarea name="bio" maxlength="2000"></textarea></label>' +
      '<label>Tarif par minute (centimes)<input name="rateMinor" type="number" min="1" value="2500"></label>' +
      '<label>Devise<select name="currency"><option>USD</option><option>HTG</option><option>EUR</option></select></label>' +
      '<fieldset><legend>Langues</legend>' + languages.map(function (item) {
        return '<label class="check-option"><input type="checkbox" name="languages" value="' + item[0] + '">' + item[1] + '</label>';
      }).join('') + '</fieldset><fieldset><legend>Spécialités</legend>' + specialties.map(function (item) {
        return '<label class="check-option"><input type="checkbox" name="specialties" value="' + item[0] + '">' + item[1] + '</label>';
      }).join('') + '</fieldset></div></div><div id="auth-feedback" class="form-feedback" hidden></div>' +
      '<button class="button button-primary button-wide" type="submit">Continuer</button>' +
      '<p class="sandbox-note">Les recharges disponibles dans cette version sont [SANDBOX / TEST MODE].</p></form></div></section>';
    var form = view.querySelector('#market-auth-form');
    if (['CLIENT', 'INTERPRETER', 'ENTERPRISE'].includes(requestedRole)) form.elements.role.value = requestedRole;
    var mode = 'login';
    function updateAuthFields() {
      var isRegister = mode === 'register';
      view.querySelector('#login-label-text').textContent = isRegister ? 'Identifiant' : 'E-mail ou identifiant';
      view.querySelectorAll('.register-only').forEach(function (el) { el.hidden = !isRegister; });
      view.querySelectorAll('.auth-tabs button').forEach(function (button) {
        button.classList.toggle('is-selected', button.dataset.authMode === mode);
      });
      updateRoleFields();
    }
    function updateRoleFields() {
      var role = form.elements.role ? form.elements.role.value : 'CLIENT';
      view.querySelectorAll('.enterprise-only').forEach(function (el) { el.hidden = mode !== 'register' || role !== 'ENTERPRISE'; });
      view.querySelectorAll('.interpreter-only').forEach(function (el) { el.hidden = mode !== 'register' || role !== 'INTERPRETER'; });
      form.elements.email.required = mode === 'register';
      if (form.elements.companyName) form.elements.companyName.required = mode === 'register' && role === 'ENTERPRISE';
    }
    view.querySelectorAll('[data-auth-mode]').forEach(function (button) {
      button.addEventListener('click', function () { mode = button.dataset.authMode; updateAuthFields(); });
    });
    form.elements.role.addEventListener('change', updateRoleFields);
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      var feedback = view.querySelector('#auth-feedback');
      var data = new FormData(form);
      try {
        if (mode === 'register') {
          var role = String(data.get('role'));
          var registration = {
            handle: String(data.get('login')),
            email: String(data.get('email')),
            password: String(data.get('password')),
            role: role,
            currency: String(data.get('currency') || 'USD'),
          };
          if (role === 'ENTERPRISE') registration.companyName = String(data.get('companyName'));
          if (role === 'INTERPRETER') {
            registration.bio = String(data.get('bio') || '');
            registration.rateMinor = String(data.get('rateMinor'));
            registration.languages = data.getAll('languages');
            registration.specialties = data.getAll('specialties');
          }
          await request(API + '/auth/register', { method: 'POST', body: registration, skipAuth: true });
        }
        var result = await request(API + '/auth/login', {
          method: 'POST',
          body: { login: String(data.get('login')), password: String(data.get('password')) },
          skipAuth: true,
        });
        saveToken(result.token);
        user = result.user;
        updateNavigation();
        var draftText = localStorage.getItem(DRAFT_KEY);
        if (redirect.indexOf('/checkout/') === 0 && draftText) {
          var draft = JSON.parse(draftText);
          if (redirect === '/checkout/' + draft.intentId) {
            await request(API + '/intents', { method: 'POST', body: draft });
            localStorage.removeItem(DRAFT_KEY);
          }
        }
        if (version !== routeVersion) return;
        navigate(redirect || '/dashboard/' + user.role.toLowerCase(), true);
      } catch (error) {
        feedback.textContent = error.message;
        feedback.hidden = false;
      }
    });
    updateAuthFields();
  }

  async function renderCheckout(intentId, version) {
    if (!user) {
      navigate('/auth?redirect=' + encodeURIComponent(global.location.pathname + global.location.search), true);
      return;
    }
    view.innerHTML = '<section class="market-section"><p>Chargement de votre récapitulatif…</p></section>';
    try {
      var intent = await request(API + '/intents/' + encodeURIComponent(intentId));
      if (version !== routeVersion) return;
      var wallet = await request(API + '/wallet');
      var available = (wallet.accounts || []).find(function (account) {
        return account.accountType === 'AVAILABLE' && account.currency === intent.currency;
      });
      var availableMinor = BigInt(available ? available.balanceMinor : '0');
      var estimated = BigInt(intent.estimatedMinor);
      view.innerHTML = '<section class="checkout-layout"><div><span class="market-eyebrow">RÉCAPITULATIF</span><h1>Confirmez votre session.</h1>' +
        '<article class="summary-card"><div class="summary-row"><span>Interprète</span><strong>' + escapeHtml(intent.interpreterHandle) + '</strong></div>' +
        '<div class="summary-row"><span>Mode</span><strong>' + escapeHtml(intent.mode.replace('_', ' ')) + '</strong></div>' +
        '<div class="summary-row"><span>Langues source → cible</span><strong>' +
        escapeHtml(intent.sourceLanguage.toUpperCase() + ' → ' + intent.language.toUpperCase()) + '</strong></div>' +
        '<div class="summary-row"><span>Début</span><strong>' + escapeHtml(formatDate(intent.startsAt)) + '</strong></div>' +
        '<div class="summary-row"><span>Durée prévue</span><strong>' + Math.round(intent.durationSeconds / 60) + ' min</strong></div>' +
        '<div class="summary-total"><span>Montant estimé</span><strong>' + formatMinor(intent.estimatedMinor, intent.currency) + '</strong></div></article>' +
        '<p class="sandbox-note">[SANDBOX / TEST MODE] — aucune transaction réelle n’est traitée dans ce parcours.</p></div>' +
        '<aside class="wallet-card"><span class="market-eyebrow">PORTEFEUILLE</span><h2>Solde disponible</h2>' +
        '<strong class="wallet-amount">' + formatMinor(String(availableMinor), intent.currency) + '</strong>' +
        '<form id="topup-form"><fieldset class="checkout-payment-method"><legend>Moyen de paiement — [SANDBOX / TEST MODE]</legend>' +
        '<label class="check-option"><input type="radio" name="provider" value="MONCASH" checked required> MonCash <small>[SANDBOX / TEST MODE]</small></label>' +
        '<label class="check-option"><input type="radio" name="provider" value="NATCASH" required> NatCash <small>[SANDBOX / TEST MODE]</small></label></fieldset>' +
        '<label>Recharge de démonstration (unités mineures)<input name="amountMinor" type="number" min="1" value="' + escapeHtml(String(estimated > availableMinor ? estimated - availableMinor : estimated)) + '" required></label>' +
        '<button class="button button-secondary button-wide" type="submit">Recharger [SANDBOX / TEST MODE]</button></form>' +
        '<button id="confirm-checkout" class="button button-primary button-wide" type="button" ' + (availableMinor < estimated ? 'disabled' : '') + '>Bloquer les fonds et continuer</button>' +
        '<small>Les fonds sont réservés en séquestre jusqu’à la clôture.</small></aside></section>';
      view.querySelector('#topup-form').addEventListener('submit', async function (event) {
        event.preventDefault();
        try {
          var formData = new FormData(event.currentTarget);
          var amountMinor = String(formData.get('amountMinor'));
          var provider = String(formData.get('provider'));
          await request(API + '/wallet/simulate-topup', {
            method: 'POST',
            body: {
              amountMinor: amountMinor,
              currency: intent.currency,
              provider: provider,
              idempotencyKey: global.crypto.randomUUID(),
            },
          });
          notify('[SANDBOX / TEST MODE] Solde de démonstration rechargé.');
          renderCheckout(intentId, routeVersion);
        } catch (error) { notify(error.message, true); }
      });
      view.querySelector('#confirm-checkout').addEventListener('click', async function () {
        try {
          var result = await request(API + '/intents/' + encodeURIComponent(intentId) + '/checkout', { method: 'POST', body: {} });
          localStorage.setItem('balart_last_room_token', result.roomToken);
          localStorage.setItem('balart_resume_pin_' + result.sessionId, result.resumePin);
          navigate('/dashboard/' + user.role.toLowerCase() + '?session=' + encodeURIComponent(result.sessionId));
        } catch (error) { notify(error.message, true); }
      });
    } catch (error) {
      if (version === routeVersion) view.innerHTML = '<section class="empty-card">' + escapeHtml(error.message) + '</section>';
    }
  }

  function renderSessionRows(sessions, role) {
    if (!sessions.length) return '<div class="empty-card">Aucune session pour le moment.</div>';
    return '<div class="session-list">' + sessions.map(function (session) {
      var state = escapeHtml(session.state);
      var displayName = role === 'INTERPRETER' || role === 'ENTERPRISE' ? session.client_handle : session.interpreter_handle;
      var canJoin = ['ESCROW_FUNDED', 'RINGING', 'IN_PROGRESS'].includes(session.state);
      return '<article class="session-row"><div><span class="state-chip">' + state + '</span><strong>' +
        escapeHtml(displayName || 'Session') + '</strong><small>' + escapeHtml(formatDate(session.started_at || session.created_at)) +
        ' · ' + escapeHtml(session.currency || 'USD') + '</small></div><div class="session-actions">' +
        (role === 'INTERPRETER' && session.state === 'ESCROW_FUNDED' ? '<button class="button button-secondary" data-action="accept-session" data-id="' + escapeHtml(session.id) + '">Accepter l’appel</button>' : '') +
        (session.state === 'RINGING' ? '<button class="button button-secondary" data-action="start-session" data-id="' + escapeHtml(session.id) + '">Démarrer</button>' : '') +
        (canJoin ? '<button class="button button-primary" data-action="join-room" data-id="' + escapeHtml(session.id) + '">Rejoindre la salle</button>' : '') +
        (['COMPLETED', 'CANCELLED', 'DISPUTED'].includes(session.state) ? '<a class="button button-secondary" data-route="/recap/' + encodeURIComponent(session.id) + '" href="/recap/' + encodeURIComponent(session.id) + '">Reçu / récapitulatif</a>' : '') +
        (['ESCROW_FUNDED', 'RINGING'].includes(session.state) ? '<button class="button button-quiet" data-action="cancel-session" data-id="' + escapeHtml(session.id) + '">Annuler</button>' : '') +
        '</div></article>';
    }).join('') + '</div>';
  }

  async function renderDashboard(version) {
    if (!user) {
      navigate('/auth?redirect=' + encodeURIComponent(global.location.pathname + global.location.search), true);
      return;
    }
    var role = user.role;
    var dashboard;
    try {
      dashboard = await request(API + '/dashboard');
    } catch (error) {
      view.innerHTML = '<section class="empty-card">' + escapeHtml(error.message) + '</section>';
      return;
    }
    if (version !== routeVersion) return;
    if (role === 'CLIENT') {
      var walletRows = (dashboard.wallets || []).filter(function (wallet) { return wallet.account_type === 'AVAILABLE'; });
      view.innerHTML = '<section class="page-hero"><span class="market-eyebrow">ESPACE CLIENT</span><h1>Votre espace.</h1><p>Gérez vos réservations, vos sessions et vos reçus.</p></section>' +
        '<section class="market-section"><div class="wallet-strip">' + walletRows.map(function (wallet) {
          return '<article><span>Solde disponible</span><strong>' + formatMinor(wallet.balance_minor, wallet.currency) + '</strong></article>';
        }).join('') + '</div><h2>Sessions &amp; historique</h2>' + renderSessionRows(dashboard.sessions || [], role) + '</section>';
    } else if (role === 'INTERPRETER') {
      renderInterpreterDashboard(dashboard, version);
    } else if (role === 'ENTERPRISE') {
      renderEnterpriseDashboard(dashboard);
    } else if (role === 'ADMIN') {
      renderAdminDashboard(dashboard);
    } else {
      view.innerHTML = '<section class="empty-card">Ce rôle ne possède pas de portail disponible.</section>';
    }
  }

  function renderInterpreterDashboard(dashboard, version) {
    var profile = dashboard.profile || {};
    var status = dashboard.presence ? dashboard.presence.status : 'OFFLINE';
    var available = (dashboard.wallets || []).filter(function (wallet) { return wallet.account_type === 'AVAILABLE'; });
    view.innerHTML = '<section class="page-hero"><span class="market-eyebrow">ESPACE INTERPRÈTE</span><h1>Votre activité.</h1><p>Présence en temps réel, créneaux, tarifs et sessions.</p></section>' +
      '<section class="market-section"><div class="dashboard-grid"><article class="dashboard-card"><h2>Disponibilité</h2>' +
      '<label>Statut<select id="presence-select"><option value="ONLINE">EN LIGNE</option><option value="BUSY">OCCUPÉ</option><option value="OFFLINE">HORS LIGNE</option></select></label>' +
      '<p class="muted-copy">Un heartbeat actualise votre disponibilité automatiquement.</p><form id="rate-form"><label>Tarif (centimes par minute)<input name="rateMinor" type="number" min="1" value="' + escapeHtml(String(profile.rate_minor || '2500')) + '" required></label>' +
      '<label>Devise<input name="currency" value="' + escapeHtml(profile.currency || 'USD') + '" maxlength="3" required></label><button class="button button-secondary" type="submit">Enregistrer le tarif</button></form>' +
      '<form id="availability-form"><h3>Ajouter un créneau (heure locale → UTC)</h3><label>Début<input name="startsAt" type="datetime-local" required></label><label>Fin<input name="endsAt" type="datetime-local" required></label>' +
      '<button class="button button-secondary" type="submit">Publier le créneau</button></form></article>' +
      '<article class="dashboard-card"><h2>Gains nets</h2>' + available.map(function (wallet) {
        return '<p class="wallet-amount">' + formatMinor(wallet.balance_minor, wallet.currency) + '</p>';
      }).join('') + '<p class="muted-copy">Les sessions clôturées répartissent automatiquement le montant entre l’interprète et la plateforme.</p>' +
      '<h3>Sessions entrantes et récentes</h3>' + renderSessionRows(dashboard.sessions || [], 'INTERPRETER') + '</article></div></section>';
    var selector = view.querySelector('#presence-select');
    selector.value = status;
    presenceStatus = status;
    selector.addEventListener('change', async function () {
      presenceStatus = selector.value;
      try {
        var result = await request(API + '/interpreter/presence', { method: 'PUT', body: { status: presenceStatus } });
        presenceStatus = result.status;
        if (presenceSocket && presenceSocket.readyState === WebSocket.OPEN) {
          presenceSocket.send(JSON.stringify({ type: 'presence:heartbeat', status: presenceStatus }));
        }
        notify('Statut mis à jour : ' + result.status);
      } catch (error) { notify(error.message, true); }
    });
    view.querySelector('#rate-form').addEventListener('submit', async function (event) {
      event.preventDefault();
      var data = new FormData(event.currentTarget);
      try {
        await request(API + '/interpreter/rate', { method: 'PUT', body: {
          rateMinor: String(data.get('rateMinor')), currency: String(data.get('currency')).toUpperCase(),
        } });
        notify('Tarif enregistré.');
      } catch (error) { notify(error.message, true); }
    });
    view.querySelector('#availability-form').addEventListener('submit', async function (event) {
      event.preventDefault();
      var data = new FormData(event.currentTarget);
      try {
        await request(API + '/interpreter/availability', { method: 'POST', body: { slots: [{
          startsAt: new Date(String(data.get('startsAt'))).toISOString(),
          endsAt: new Date(String(data.get('endsAt'))).toISOString(),
        }] } });
        notify('Créneau UTC publié.');
        renderDashboard(routeVersion);
      } catch (error) { notify(error.message, true); }
    });
    connectPresence();
  }

  function renderEnterpriseDashboard(dashboard) {
    if (!dashboard.enterprise) {
      view.innerHTML = '<section class="empty-card">Aucun espace entreprise n’est associé à ce compte. Créez ou contactez un administrateur pour le configurer.</section>';
      return;
    }
    var usage = dashboard.departmentUsage || [];
    view.innerHTML = '<section class="page-hero"><span class="market-eyebrow">PORTAIL ENTREPRISE</span><h1>Une équipe, une vue claire.</h1><p>' +
      escapeHtml(dashboard.enterprise.name) + ' · suivi des minutes par département.</p></section>' +
      '<section class="market-section"><div class="dashboard-grid"><article class="dashboard-card"><h2>Ajouter un membre</h2>' +
      '<form id="member-form"><label>E-mail du compte client<input type="email" name="email" required></label><label>Code département<input name="departmentCode" value="GENERAL" pattern="[A-Za-z0-9_-]{2,40}" required></label>' +
      '<button class="button button-primary" type="submit">Ajouter au portail</button></form><h3>Équipe (' + dashboard.members.length + ')</h3>' +
      '<div class="member-list">' + dashboard.members.map(function (member) {
        return '<p><strong>' + escapeHtml(member.handle) + '</strong><span>' + escapeHtml(member.department_code) + '</span></p>';
      }).join('') + '</div></article><article class="dashboard-card"><h2>Consommation par département</h2>' +
      (usage.length ? usage.map(function (item) {
        return '<div class="usage-row"><strong>' + escapeHtml(item.department_code) + '</strong><span>' +
          Math.floor(Number(item.seconds_consumed) / 60) + ' min · ' + Number(item.session_count) + ' session(s)</span></div>';
      }).join('') : '<p class="muted-copy">Aucune consommation enregistrée.</p>') + '</article></div>' +
      '<h2>Sessions de l’équipe</h2>' + renderSessionRows(dashboard.sessions || [], 'ENTERPRISE') + '</section>';
    view.querySelector('#member-form').addEventListener('submit', async function (event) {
      event.preventDefault();
      var data = new FormData(event.currentTarget);
      try {
        await request(API + '/enterprise/members', { method: 'POST', body: {
          email: String(data.get('email')), departmentCode: String(data.get('departmentCode')),
        } });
        notify('Membre ajouté.');
        renderDashboard(routeVersion);
      } catch (error) { notify(error.message, true); }
    });
  }

  function renderAdminDashboard(dashboard) {
    view.innerHTML = '<section class="page-hero"><span class="market-eyebrow">ADMINISTRATION</span><h1>Cockpit de supervision.</h1><p>Profils, sessions actives, commission et journal d’audit.</p></section>' +
      '<section class="market-section"><article class="dashboard-card commission-card"><h2>Commission de la plateforme</h2>' +
      '<form id="commission-form"><label>Commission (%)<input type="number" name="percentage" min="0" max="100" step="0.01" value="' +
      (Number(dashboard.commissionBasisPoints) / 100).toFixed(2) + '" required></label><button class="button button-secondary" type="submit">Enregistrer</button></form></article>' +
      '<div class="dashboard-grid"><article class="dashboard-card"><h2>Profils à valider</h2>' +
      ((dashboard.pendingInterpreters || []).length ? dashboard.pendingInterpreters.map(function (agent) {
        return '<div class="admin-row"><div><strong>' + escapeHtml(agent.handle) + '</strong><small>' +
          escapeHtml(agent.bio || 'Sans biographie') + ' · ' + formatMinor(agent.rate_minor, agent.currency) + '/min</small></div>' +
          '<div><button class="button button-primary" data-action="approve-agent" data-id="' + escapeHtml(agent.id) + '">Approuver</button>' +
          '<button class="button button-quiet" data-action="reject-agent" data-id="' + escapeHtml(agent.id) + '">Refuser</button></div></div>';
      }).join('') : '<p class="muted-copy">Aucun profil en attente.</p>') + '</article>' +
      '<article class="dashboard-card"><h2>Sessions actives</h2>' +
      ((dashboard.activeSessions || []).length ? dashboard.activeSessions.map(function (session) {
        return '<p class="usage-row"><strong>' + escapeHtml(session.state) + '</strong><span>' + escapeHtml(session.id) + '</span></p>';
      }).join('') : '<p class="muted-copy">Aucune session active.</p>') + '</article></div>' +
      '<article class="dashboard-card"><h2>Journal d’audit</h2><div class="audit-list">' +
      (dashboard.audit || []).map(function (entry) {
        return '<p><strong>' + escapeHtml(entry.action) + '</strong><span>' + escapeHtml(entry.target_type + ':' + entry.target_id) +
          '</span><small>' + escapeHtml(entry.entry_hash) + ' · ' + escapeHtml(formatDate(entry.created_at)) + '</small></p>';
      }).join('') + '</div></article></section>';
    view.querySelector('#commission-form').addEventListener('submit', async function (event) {
      event.preventDefault();
      var percentage = Number(new FormData(event.currentTarget).get('percentage'));
      try {
        await request(API + '/admin/commission', { method: 'PUT', body: { basisPoints: Math.round(percentage * 100) } });
        notify('Commission enregistrée.');
        renderDashboard(routeVersion);
      } catch (error) { notify(error.message, true); }
    });
  }

  function roomClaims(roomToken) {
    var encoded = roomToken.split('.')[1];
    if (!encoded) throw new Error('Jeton de salle invalide.');
    var base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    base64 += '='.repeat((4 - base64.length % 4) % 4);
    var binary = global.atob(base64);
    var bytes = Uint8Array.from(binary, function (char) { return char.charCodeAt(0); });
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  async function reconnectRoom(sessionId) {
    var pin = localStorage.getItem('balart_resume_pin_' + sessionId);
    if (!pin) {
      var recovery = await request(API + '/sessions/' + encodeURIComponent(sessionId) + '/resume-pin');
      pin = recovery.resumePin;
    }
    var resumed = await request(API + '/sessions/' + encodeURIComponent(sessionId) + '/resume', {
      method: 'POST',
      body: { pin: pin },
    });
    localStorage.setItem('balart_resume_pin_' + sessionId, resumed.resumePin);
    localStorage.setItem('balart_last_room_token', resumed.roomToken);
    navigate('/room/' + encodeURIComponent(resumed.roomToken), true);
  }

  async function renderRoom(roomToken, version) {
    if (!user || !token()) {
      navigate('/auth?redirect=' + encodeURIComponent(global.location.pathname), true);
      return;
    }
    var claims;
    try { claims = roomClaims(roomToken); } catch (error) {
      view.innerHTML = '<section class="empty-card">Le lien de salle est invalide.</section>';
      return;
    }
    var sessionId = claims.sessionId;
    try {
      var state = await request(API + '/room/' + encodeURIComponent(sessionId), {
        headers: { Authorization: 'Bearer ' + roomToken },
        skipAuth: true,
      });
      if (version !== routeVersion) return;
      if (state.state === 'RINGING' && user.role !== 'INTERPRETER') {
        await request(API + '/sessions/' + encodeURIComponent(sessionId) + '/start', { method: 'POST', body: {} });
        state = await request(API + '/room/' + encodeURIComponent(sessionId), {
          headers: { Authorization: 'Bearer ' + roomToken },
          skipAuth: true,
        });
      }
      var pinResponse = await request(API + '/sessions/' + encodeURIComponent(sessionId) + '/resume-pin');
      var resumePin = pinResponse.resumePin;
      localStorage.setItem('balart_resume_pin_' + sessionId, resumePin);
      if (version !== routeVersion) return;
      view.innerHTML = '<section class="page-hero room-heading"><span class="market-eyebrow">SESSION SÉCURISÉE</span><h1>Votre salle.</h1>' +
        '<p>PIN de reprise : <strong>' + escapeHtml(resumePin) + '</strong> — gardez-le pour reconnecter cette session.</p>' +
        '<span id="room-network" class="state-chip">Connexion…</span> ' +
        '<span id="room-state" class="state-chip">' + escapeHtml(state.state) + '</span></section>' +
        '<section class="room-layout"><div><div class="room-video-grid"><div class="video-box"><video id="remote-video" autoplay playsinline></video><span>Interlocuteur</span></div>' +
        '<div class="video-box"><video id="local-video" autoplay playsinline muted></video><span>Vous</span></div></div>' +
        '<div class="room-controls"><strong id="room-timer">00:00</strong><button id="mic-toggle" class="button button-secondary" type="button">Couper le micro</button>' +
        '<button id="camera-toggle" class="button button-secondary" type="button">Couper la caméra</button>' +
        '<button id="resume-session" class="button button-secondary" type="button">Reconnexion sécurisée (PIN)</button>' +
        '<button id="finish-session" class="button button-danger" type="button" ' +
        (state.state !== 'IN_PROGRESS' ? 'disabled' : '') + '>Terminer la session</button></div>' +
        '<div class="network-info" id="network-quality">Qualité réseau : mesure en cours</div></div>' +
        '<aside class="room-side"><div><h2>Chat de session</h2><div id="room-messages" class="room-messages"></div>' +
        '<form id="room-chat-form"><input name="body" maxlength="4000" placeholder="Votre message…" required><button class="button button-primary">Envoyer</button></form></div>' +
        '<div><h2>Bloc-notes privé</h2><textarea id="room-note" maxlength="10000" placeholder="Vos notes personnelles"></textarea>' +
        '<button id="save-note" class="button button-secondary" type="button">Enregistrer mes notes</button></div></aside></section>';
      var startedAt = state.startedAt ? new Date(state.startedAt).getTime() : null;
      var timer = view.querySelector('#room-timer');
      var interval = global.setInterval(function () {
        var seconds = startedAt ? Math.max(0, Math.floor((Date.now() - startedAt) / 1000)) : 0;
        timer.textContent = String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
      }, 1000);
      view.dataset.roomTimer = String(interval);
      var roomPoll = global.setInterval(async function () {
        try {
          var current = await request(API + '/room/' + encodeURIComponent(sessionId), {
            headers: { Authorization: 'Bearer ' + roomToken },
            skipAuth: true,
          });
          var badge = view.querySelector('#room-state');
          var finishButton = view.querySelector('#finish-session');
          if (badge) badge.textContent = current.state;
          if (current.startedAt) startedAt = new Date(current.startedAt).getTime();
          if (finishButton) finishButton.disabled = current.state !== 'IN_PROGRESS';
        } catch (pollError) {
          try {
            var recap = await request(API + '/sessions/' + encodeURIComponent(sessionId) + '/recap');
            if (['COMPLETED', 'CANCELLED', 'DISPUTED'].includes(recap.state)) {
              global.clearInterval(Number(view.dataset.roomTimer));
              global.clearInterval(Number(view.dataset.roomPollTimer));
              stopRoomMedia();
              navigate('/recap/' + encodeURIComponent(sessionId));
              return;
            }
          } catch (recapError) {
            if (recapError.message.indexOf('introuvable') === -1) {
              var badge = view.querySelector('#room-state');
              if (badge) badge.textContent = 'Synchronisation momentanément indisponible';
            }
          }
          var badge = view.querySelector('#room-state');
          if (badge && pollError.message.indexOf('autorise') !== -1) badge.textContent = 'En attente de prise en charge';
        }
      }, 5000);
      view.dataset.roomPollTimer = String(roomPoll);
      await loadMessages(sessionId);
      var note = await request(API + '/sessions/' + encodeURIComponent(sessionId) + '/notes');
      view.querySelector('#room-note').value = note.body || '';
      view.querySelector('#room-chat-form').addEventListener('submit', async function (event) {
        event.preventDefault();
        try {
          var text = String(new FormData(event.currentTarget).get('body'));
          await request(API + '/sessions/' + encodeURIComponent(sessionId) + '/messages', { method: 'POST', body: { body: text } });
          event.currentTarget.reset();
          await loadMessages(sessionId);
        } catch (error) { notify(error.message, true); }
      });
      view.querySelector('#save-note').addEventListener('click', async function () {
        try {
          await request(API + '/sessions/' + encodeURIComponent(sessionId) + '/notes', {
            method: 'PUT', body: { body: view.querySelector('#room-note').value },
          });
          notify('Notes enregistrées.');
        } catch (error) { notify(error.message, true); }
      });
      view.querySelector('#resume-session').addEventListener('click', async function () {
        try {
          await reconnectRoom(sessionId);
        } catch (error) { notify(error.message, true); }
      });
      view.querySelector('#finish-session').addEventListener('click', async function () {
        if (!global.confirm('Terminer cette session maintenant ?')) return;
        try {
          await request(API + '/sessions/' + encodeURIComponent(sessionId) + '/complete', { method: 'POST', body: {} });
          global.clearInterval(Number(view.dataset.roomTimer));
          stopRoomMedia();
          navigate('/recap/' + encodeURIComponent(sessionId));
        } catch (error) { notify(error.message, true); }
      });
      initMediaRoom(roomToken, sessionId);
      view.querySelector('#mic-toggle').addEventListener('click', function () {
        if (roomMedia) roomMedia.getAudioTracks().forEach(function (track) { track.enabled = !track.enabled; });
        this.textContent = roomMedia && roomMedia.getAudioTracks().some(function (track) { return track.enabled; }) ? 'Couper le micro' : 'Activer le micro';
      });
      view.querySelector('#camera-toggle').addEventListener('click', function () {
        if (roomMedia) roomMedia.getVideoTracks().forEach(function (track) { track.enabled = !track.enabled; });
        this.textContent = roomMedia && roomMedia.getVideoTracks().some(function (track) { return track.enabled; }) ? 'Couper la caméra' : 'Activer la caméra';
      });
    } catch (error) {
      if (version === routeVersion) {
        if (/Jeton de salle invalide|expiré/.test(error.message)
          && localStorage.getItem('balart_resume_pin_' + sessionId)) {
          try {
            await reconnectRoom(sessionId);
            return;
          } catch (resumeError) { notify(resumeError.message, true); }
        }
        try {
          var recap = await request(API + '/sessions/' + encodeURIComponent(sessionId) + '/recap');
          if (['COMPLETED', 'CANCELLED', 'DISPUTED'].includes(recap.state)) {
            navigate('/recap/' + encodeURIComponent(sessionId));
            return;
          }
        } catch (recapError) {
          if (recapError.message !== 'Session introuvable') {
            view.innerHTML = '<section class="empty-card">' + escapeHtml(error.message) + '</section>';
            return;
          }
        }
        view.innerHTML = '<section class="empty-card">' + escapeHtml(error.message) + '</section>';
      }
    }
  }

  async function loadMessages(sessionId) {
    var messages = await request(API + '/sessions/' + encodeURIComponent(sessionId) + '/messages');
    var target = view.querySelector('#room-messages');
    if (!target) return;
    target.innerHTML = messages.map(function (message) {
      return '<p><strong>' + escapeHtml(message.handle) + '</strong><span>' + escapeHtml(formatDate(message.created_at)) +
        '</span><br>' + escapeHtml(message.body) + '</p>';
    }).join('') || '<p class="muted-copy">Aucun message.</p>';
    target.scrollTop = target.scrollHeight;
  }

  async function initMediaRoom(roomToken, sessionId) {
    var status = view.querySelector('#room-network');
    try {
      var rtcConfiguration = {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
        ],
      };
      try {
        var configuredRtc = await request(API + '/sessions/' + encodeURIComponent(sessionId) + '/rtc-config');
        if (!Array.isArray(configuredRtc.iceServers) || !configuredRtc.iceServers.length) {
          throw new Error('Configuration ICE vide.');
        }
        rtcConfiguration = configuredRtc;
      } catch (rtcError) {
        notify('TURN 4G indisponible; tentative avec STUN gratuit. ' + rtcError.message, true);
      }
      try {
        roomMedia = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      } catch (videoError) {
        roomMedia = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      }
      if (!view.querySelector('#local-video')) return stopRoomMedia();
      view.querySelector('#local-video').srcObject = roomMedia;
      activePeer = new RTCPeerConnection(rtcConfiguration);
      roomMedia.getTracks().forEach(function (track) { activePeer.addTrack(track, roomMedia); });
      activePeer.ontrack = function (event) {
        var remote = view.querySelector('#remote-video');
        if (remote) remote.srcObject = event.streams[0];
      };
      activePeer.onicecandidate = function (event) {
        if (event.candidate && activeRoomSocket && activeRoomSocket.readyState === WebSocket.OPEN) {
          activeRoomSocket.send(JSON.stringify({ type: 'webrtc:ice', candidate: event.candidate }));
        }
      };
      activePeer.onconnectionstatechange = function () {
        if (status) {
          status.textContent = activePeer.connectionState === 'connected' ? 'Connecté' : activePeer.connectionState;
          status.classList.toggle('state-online', activePeer.connectionState === 'connected');
        }
        var quality = view.querySelector('#network-quality');
        if (quality) quality.textContent = 'Qualité réseau : ' + activePeer.connectionState;
      };
      var offerStarted = false;
      async function sendRoomOffer() {
        if (offerStarted || !activePeer || !activeRoomSocket || activeRoomSocket.readyState !== WebSocket.OPEN) return;
        offerStarted = true;
        var offer = await activePeer.createOffer();
        await activePeer.setLocalDescription(offer);
        activeRoomSocket.send(JSON.stringify({ type: 'webrtc:offer', offer: offer }));
      }
      activeRoomSocket = new WebSocket((location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + '/ws');
      activeRoomSocket.addEventListener('open', function () {
        activeRoomSocket.send(JSON.stringify({
          type: 'room:auth', room_token: roomToken, access_token: token(),
        }));
      });
      activeRoomSocket.addEventListener('message', async function (event) {
        var message;
        try { message = JSON.parse(event.data); } catch (error) { return; }
        if (message.type === 'room:authenticated') {
          if (status) status.textContent = 'Salle authentifiée';
        } else if (message.type === 'room:peer_joined' && user.id === roomClaims(roomToken).interpreterId) {
          await sendRoomOffer();
        } else if (message.type === 'webrtc:offer' && message.sessionId === sessionId) {
          await activePeer.setRemoteDescription(new RTCSessionDescription(message.offer));
          var answer = await activePeer.createAnswer();
          await activePeer.setLocalDescription(answer);
          activeRoomSocket.send(JSON.stringify({ type: 'webrtc:answer', answer: answer }));
        } else if (message.type === 'webrtc:answer' && message.sessionId === sessionId && activePeer.signalingState !== 'stable') {
          await activePeer.setRemoteDescription(new RTCSessionDescription(message.answer));
        } else if (message.type === 'webrtc:ice' && message.sessionId === sessionId && message.candidate) {
          await activePeer.addIceCandidate(new RTCIceCandidate(message.candidate));
        } else if (message.type === 'error') {
          notify(message.message || 'Erreur de signalisation.', true);
        }
      });
      activeRoomSocket.addEventListener('error', function () { if (status) status.textContent = 'Signalisation indisponible'; });
      activeRoomSocket.addEventListener('close', function () {
        if (status && view.querySelector('#room-state')) status.textContent = 'Connexion interrompue — utilisez le PIN de reprise.';
      });
    } catch (error) {
      if (status) status.textContent = 'Audio/vidéo indisponible';
      var quality = view.querySelector('#network-quality');
      if (quality) quality.textContent = 'Audio/vidéo non autorisé par le navigateur : ' + error.message;
    }
  }

  function stopRoomMedia() {
    if (activeRoomSocket) activeRoomSocket.close();
    if (activePeer) activePeer.close();
    if (roomMedia) roomMedia.getTracks().forEach(function (track) { track.stop(); });
    activeRoomSocket = null;
    activePeer = null;
    roomMedia = null;
  }

  async function renderRecap(sessionId, version) {
    try {
      var recap = await request(API + '/sessions/' + encodeURIComponent(sessionId) + '/recap');
      if (version !== routeVersion) return;
      localStorage.removeItem('balart_resume_pin_' + sessionId);
      view.innerHTML = '<section class="recap-page"><span class="market-eyebrow">SESSION CLÔTURÉE</span><h1>Merci pour votre confiance.</h1>' +
        '<article class="receipt-card"><div class="receipt-head"><strong>Bal’art Connect</strong><span>Reçu de session</span></div>' +
        '<div class="summary-row"><span>Identifiant</span><strong>' + escapeHtml(recap.sessionId) + '</strong></div>' +
        '<div class="summary-row"><span>Durée facturée</span><strong>' + Number(recap.durationSeconds) + ' secondes</strong></div>' +
        '<div class="summary-row"><span>Montant total</span><strong>' + formatMinor(recap.grossMinor, recap.currency) + '</strong></div>' +
        '<div class="summary-row"><span>Commission plateforme</span><strong>' + formatMinor(recap.commissionMinor, recap.currency) + '</strong></div>' +
        '<div class="summary-row"><span>Revenu net interprète</span><strong>' + formatMinor(recap.interpreterMinor, recap.currency) + '</strong></div>' +
        (recap.receiptHash ? '<div class="summary-row"><span>Code de vérification</span><strong>' + escapeHtml(recap.receiptVerificationId) + '</strong></div>' +
          '<div class="summary-row"><span>HMAC-SHA-256 du reçu</span><strong>' + escapeHtml(recap.receiptHash) + '</strong></div>' +
          '<p id="receipt-verification" class="sandbox-note">Vérifiez l’intégrité du reçu en ligne.</p>' +
          '<button class="button button-secondary" type="button" id="verify-receipt">Vérifier l’authenticité du reçu</button>' :
          '<p class="sandbox-note">Aucun reçu vérifiable : la session a été annulée avant son démarrage.</p>') +
        '<p class="sandbox-note">' + escapeHtml(recap.paymentModeLabel) + '</p><button class="button button-secondary" type="button" id="print-receipt">Télécharger / imprimer le reçu</button></article>' +
        (user && user.role === 'CLIENT' && !recap.review ? '<form id="review-form" class="review-form"><h2>Évaluez cette session</h2><label>Note<select name="rating"><option value="5">5 — Excellent</option><option value="4">4 — Très bien</option><option value="3">3 — Bien</option><option value="2">2 — À améliorer</option><option value="1">1 — Insuffisant</option></select></label><label>Commentaire<textarea name="comment" maxlength="2000"></textarea></label><button class="button button-primary">Envoyer mon avis vérifié</button></form>' : '') +
        '<div class="recap-actions"><a class="button button-primary" href="/explore" data-route="/explore">Réserver à nouveau</a>' +
        '<a class="button button-secondary" href="/dashboard/' + user.role.toLowerCase() + '" data-route="/dashboard/' + user.role.toLowerCase() + '">Retour au tableau de bord</a></div></section>';
      view.querySelector('#print-receipt').addEventListener('click', function () { global.print(); });
      var verifyButton = view.querySelector('#verify-receipt');
      if (verifyButton) verifyButton.addEventListener('click', async function () {
        var resultNode = view.querySelector('#receipt-verification');
        verifyButton.disabled = true;
        try {
          var verification = await request(API + '/receipts/' + encodeURIComponent(sessionId) +
            '/verify/' + encodeURIComponent(recap.receiptHash));
          resultNode.textContent = verification.verified
            ? 'Reçu authentique · ' + verification.verificationId
            : 'Reçu non vérifié.';
          resultNode.classList.toggle('is-error', !verification.verified);
        } catch (error) {
          resultNode.textContent = 'Vérification indisponible : ' + error.message;
          resultNode.classList.add('is-error');
        } finally {
          verifyButton.disabled = false;
        }
      });
      var reviewForm = view.querySelector('#review-form');
      if (reviewForm) reviewForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        var data = new FormData(reviewForm);
        try {
          await request(API + '/sessions/' + encodeURIComponent(sessionId) + '/reviews', {
            method: 'POST', body: { rating: Number(data.get('rating')), comment: String(data.get('comment') || '') },
          });
          notify('Merci, votre avis vérifié a été publié.');
          renderRecap(sessionId, routeVersion);
        } catch (error) { notify(error.message, true); }
      });
    } catch (error) {
      if (version === routeVersion) view.innerHTML = '<section class="empty-card">' + escapeHtml(error.message) + '</section>';
    }
  }

  async function performAction(action, id, element) {
    try {
      if (action === 'book') {
        await startBooking(id, element.dataset.mode);
      } else if (action === 'join-room') {
        var room = await request(API + '/sessions/' + encodeURIComponent(id) + '/room-token', { method: 'POST', body: {} });
        navigate('/room/' + encodeURIComponent(room.roomToken));
      } else if (action === 'accept-session') {
        await request(API + '/sessions/' + encodeURIComponent(id) + '/accept', { method: 'POST', body: {} });
        var banner = document.getElementById('incoming-call-banner');
        if (banner) banner.hidden = true;
        notify('Appel accepté. Vous pouvez démarrer la session.');
        navigate('/dashboard/interpreter');
      } else if (action === 'start-session') {
        await request(API + '/sessions/' + encodeURIComponent(id) + '/start', { method: 'POST', body: {} });
        notify('Session démarrée.');
        renderDashboard(routeVersion);
      } else if (action === 'cancel-session') {
        await request(API + '/sessions/' + encodeURIComponent(id) + '/cancel', { method: 'POST', body: {} });
        notify('Session annulée et fonds remboursés selon son état.');
        renderDashboard(routeVersion);
      } else if (action === 'approve-agent' || action === 'reject-agent') {
        await request(API + '/admin/interpreters/' + encodeURIComponent(id) + '/approval', {
          method: 'PUT', body: { status: action === 'approve-agent' ? 'APPROVED' : 'REJECTED' },
        });
        notify(action === 'approve-agent' ? 'Profil approuvé.' : 'Profil refusé.');
        renderDashboard(routeVersion);
      }
    } catch (error) { notify(error.message, true); }
  }

  function connectPresence() {
    if (presenceSocket && [WebSocket.OPEN, WebSocket.CONNECTING].includes(presenceSocket.readyState)) return;
    if (!user || user.role !== 'INTERPRETER') return;
    var protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    presenceSocket = new WebSocket(protocol + '//' + location.host + '/ws');
    presenceSocket.addEventListener('open', function () {
      presenceSocket.send(JSON.stringify({ type: 'presence:auth', access_token: token() }));
    });
    presenceSocket.addEventListener('message', function (event) {
      var message;
      try { message = JSON.parse(event.data); } catch (error) { return; }
      if (message.type === 'presence:authenticated') {
        global.clearInterval(presenceSocket.heartbeatId);
        presenceSocket.heartbeatId = global.setInterval(function () {
          if (presenceSocket && presenceSocket.readyState === WebSocket.OPEN) {
            presenceSocket.send(JSON.stringify({ type: 'presence:heartbeat', status: presenceStatus }));
          }
        }, 15000);
      }
      if (message.type === 'platform:session_incoming') {
        if (message.resumePin && message.sessionId) {
          localStorage.setItem('balart_resume_pin_' + message.sessionId, message.resumePin);
        }
        notify('Nouvel appel instantané · ' + message.mode.replace('_', ' '));
        var banner = document.getElementById('incoming-call-banner');
        if (banner) {
          banner.querySelector('#incoming-call-label').textContent = 'Nouvel appel instantané · ' + message.mode.replace('_', ' ');
          banner.querySelector('[data-action="accept-session"]').dataset.id = message.sessionId;
          banner.hidden = false;
        }
        if (location.pathname === '/dashboard/interpreter') renderDashboard(routeVersion);
      }
      if (message.type === 'error') notify(message.message || 'Erreur de présence.', true);
    });
    presenceSocket.addEventListener('close', function () {
      if (presenceSocket && presenceSocket.heartbeatId) global.clearInterval(presenceSocket.heartbeatId);
      presenceSocket = null;
    });
  }

  async function renderRoute() {
    routeVersion += 1;
    var version = routeVersion;
    if (view.dataset.roomTimer) global.clearInterval(Number(view.dataset.roomTimer));
    if (view.dataset.roomPollTimer) global.clearInterval(Number(view.dataset.roomPollTimer));
    stopRoomMedia();
    await refreshIdentity();
    var path = global.location.pathname.replace(/\/+$/, '') || '/';
    if (path === '/') renderHome();
    else if (path === '/explore') await renderExplore(version);
    else if (path === '/auth') await renderAuth(version);
    else if (path === '/enterprise') {
      if (user && user.role === 'ENTERPRISE') await renderDashboard(version);
      else {
        view.innerHTML = '<section class="page-hero"><span class="market-eyebrow">BAL’ART POUR LES ORGANISATIONS</span><h1>Un service d’interprétation pensé pour vos équipes.</h1><p>Centralisez les membres et suivez la consommation par département.</p><a class="button button-primary" href="/auth?role=ENTERPRISE&amp;redirect=%2Fdashboard%2Fenterprise" data-route="/auth?role=ENTERPRISE&amp;redirect=%2Fdashboard%2Fenterprise">Accéder au portail entreprise</a></section>';
      }
    } else if (path === '/apply-interpreter') {
      view.innerHTML = '<section class="page-hero"><span class="market-eyebrow">RECRUTEMENT</span><h1>Votre expertise ouvre des portes.</h1><p>Créez votre profil, indiquez vos langues et spécialités. Après validation, vous pourrez gérer votre présence et vos disponibilités.</p>' +
        '<a class="button button-primary" href="/auth?role=INTERPRETER&amp;redirect=%2Fdashboard%2Finterpreter" data-route="/auth?role=INTERPRETER&amp;redirect=%2Fdashboard%2Finterpreter">Créer un profil interprète</a></section>';
    } else if (/^\/agent\/[^/]+$/.test(path)) {
      await renderAgentProfile(decodeURIComponent(path.split('/')[2]), version);
    } else if (/^\/checkout\/[^/]+$/.test(path)) {
      await renderCheckout(decodeURIComponent(path.split('/')[2]), version);
    } else if (/^\/room\/[^/]+$/.test(path)) {
      await renderRoom(decodeURIComponent(path.slice('/room/'.length)), version);
    } else if (/^\/recap\/[^/]+$/.test(path)) {
      if (!user) navigate('/auth?redirect=' + encodeURIComponent(path), true);
      else await renderRecap(decodeURIComponent(path.split('/')[2]), version);
    } else if (/^\/dashboard\/(client|interpreter|enterprise|admin)$/.test(path)) {
      await renderDashboard(version);
    } else {
      view.innerHTML = '<section class="empty-card"><h1>Cette page n’existe pas.</h1>' + routeLink('/', 'Retour à l’accueil', 'button button-primary') + '</section>';
    }
    updateNavigation();
  }

  document.addEventListener('click', function (event) {
    if (event.target.id === 'incoming-call-dismiss') {
      document.getElementById('incoming-call-banner').hidden = true;
      return;
    }
    var route = event.target.closest('[data-route]');
    if (route) {
      event.preventDefault();
      navigate(route.dataset.route);
      return;
    }
    var action = event.target.closest('[data-action]');
    if (action) {
      event.preventDefault();
      performAction(action.dataset.action, action.dataset.id, action);
      return;
    }
    if (event.target.id === 'market-auth-action') {
      if (user) {
        clearToken();
        navigate('/');
      } else navigate('/auth');
    }
  });
  global.addEventListener('popstate', renderRoute);
  document.getElementById('market-timezone').addEventListener('change', function (event) {
    localStorage.setItem('balart_timezone', event.target.value);
    renderRoute();
  });
  var savedZone = localStorage.getItem('balart_timezone');
  if (savedZone) document.getElementById('market-timezone').value = savedZone;
  checkHealth();
  global.setInterval(checkHealth, 30000);
  renderRoute();
}(window));
