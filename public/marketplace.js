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
      ['/explore', 'Catalogue'],
      ['/enterprise', 'Entreprises'],
      ['/apply-interpreter', 'Interprètes'],
    ];
    if (user) {
      links.push(['/dashboard/' + user.role.toLowerCase(), 'Mon espace']);
    }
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

  var languages = [['en', 'EN · English'], ['fr', 'FR · Français'], ['ht', 'HT · Kreyòl'], ['es', 'ES · Español']];
  var specialties = [['medical', 'Médical'], ['legal', 'Juridique'], ['business', 'Business'], ['support', 'Support']];

  function heroIllustration() {
    return '<div class="hero-visual">' +
      '<svg class="hero-room-art" viewBox="0 0 700 560" role="img" aria-labelledby="room-art-title room-art-desc">' +
      '<title id="room-art-title">Salle vidéo d’interprétation Bal’Art Connect</title>' +
      '<desc id="room-art-desc">Deux interprètes en visioconférence, une onde audio et des contrôles de session.</desc>' +
      '<defs><linearGradient id="room-surface" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#f8faff"/><stop offset="1" stop-color="#dce6f6"/></linearGradient>' +
      '<linearGradient id="room-video" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#d7e6f4"/><stop offset="1" stop-color="#b9c9dc"/></linearGradient>' +
      '<linearGradient id="room-person" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#f4c9a6"/><stop offset="1" stop-color="#bd7652"/></linearGradient>' +
      '<filter id="room-shadow" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="24" stdDeviation="22" flood-color="#28384d" flood-opacity=".16"/></filter></defs>' +
      '<circle cx="602" cy="94" r="44" fill="#d8e6d9"/><circle cx="88" cy="450" r="58" fill="#e8e4f4"/>' +
      '<g filter="url(#room-shadow)"><rect x="43" y="46" width="614" height="452" rx="34" fill="#fff"/>' +
      '<rect x="64" y="67" width="406" height="350" rx="23" fill="url(#room-surface)"/>' +
      '<path d="M66 281c75-48 141-17 204-39 65-22 126-83 200-42v194H66z" fill="#c8d8e8"/>' +
      '<path d="M67 326c92-42 146 5 221-15 76-20 114-65 182-28v133H67z" fill="#a9bfd3"/>' +
      '<circle cx="270" cy="189" r="66" fill="#edc19f"/><path d="M204 183c2-60 39-89 82-86 43 2 65 34 61 78-15-17-30-28-53-33-23 23-48 32-90 41z" fill="#303744"/>' +
      '<path d="M151 378c10-77 57-122 119-122s112 45 122 122v39H151z" fill="#314c66"/>' +
      '<path d="M252 257l18 30 18-30 20 17-38 64-39-64z" fill="#fff"/>' +
      '<rect x="486" y="67" width="150" height="350" rx="22" fill="#1e2938"/>' +
      '<rect x="500" y="82" width="122" height="240" rx="15" fill="#314457"/>' +
      '<circle cx="561" cy="176" r="42" fill="#b8795b"/><path d="M519 171c1-40 24-61 51-59 30 2 43 24 40 56-13-8-24-18-36-20-17 14-32 19-55 23z" fill="#292a35"/>' +
      '<path d="M511 308c6-53 24-82 51-82s47 29 53 82z" fill="#8e779e"/>' +
      '<rect x="510" y="337" width="102" height="8" rx="4" fill="#637387"/><rect x="510" y="357" width="72" height="7" rx="3.5" fill="#536477"/>' +
      '<rect x="64" y="432" width="572" height="45" rx="16" fill="#f7f8fa"/>' +
      '<circle cx="92" cy="454" r="13" fill="#e8edf3"/><path d="M88 450v8m5-12v16m5-12v8" stroke="#64758a" stroke-width="2.5" stroke-linecap="round"/>' +
      '<rect x="119" y="450" width="91" height="7" rx="3.5" fill="#c4ccd6"/><rect x="119" y="463" width="58" height="5" rx="2.5" fill="#d8dde4"/>' +
      '<circle cx="548" cy="454" r="15" fill="#ea5b63"/><path d="M542 449l12 10m0-10-12 10" stroke="#fff" stroke-width="2" stroke-linecap="round"/>' +
      '<circle cx="590" cy="454" r="15" fill="#26384d"/><path d="M584 451h12m-9-4v8m6-8v8" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/></g></svg>' +
      '<div class="hero-online-badge"><span class="online-pulse"></span><strong>EN LIGNE</strong><span>· &lt; 15s</span></div>' +
      '<div class="hero-live-card"><span class="live-card-icon">⌁</span><div><small>Qualité audio</small><strong>Excellente</strong></div>' +
      '<div class="audio-bars" aria-label="Niveau audio actif"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div></div>' +
      '<div class="hero-metric-card"><span>HD</span><div><small>Session sécurisée</small><strong>Connexion en direct</strong></div><b>↗</b></div></div>';
  }

  function stepIllustration(step) {
    var art = {
      search: '<svg viewBox="0 0 160 110" aria-hidden="true"><rect x="18" y="18" width="124" height="76" rx="15" fill="#fff" stroke="#e6eaf0"/><circle cx="52" cy="49" r="14" fill="#e8edf7"/><path d="M44 49h16M52 41v16" stroke="#59709a" stroke-width="3" stroke-linecap="round"/><rect x="77" y="39" width="46" height="7" rx="3.5" fill="#c7d0de"/><rect x="77" y="53" width="32" height="6" rx="3" fill="#e0e5ec"/><rect x="35" y="73" width="89" height="9" rx="4.5" fill="#e9eef8"/><circle cx="111" cy="77.5" r="4.5" fill="#647fbd"/></svg>',
      schedule: '<svg viewBox="0 0 160 110" aria-hidden="true"><rect x="34" y="19" width="91" height="75" rx="13" fill="#fff" stroke="#e6eaf0"/><path d="M34 41h91" stroke="#e6eaf0" stroke-width="2"/><path d="M56 15v12m47-12v12" stroke="#71819c" stroke-width="4" stroke-linecap="round"/><g fill="#dce5f4"><rect x="48" y="51" width="12" height="10" rx="3"/><rect x="69" y="51" width="12" height="10" rx="3"/><rect x="90" y="51" width="12" height="10" rx="3"/><rect x="48" y="69" width="12" height="10" rx="3"/><rect x="69" y="69" width="12" height="10" rx="3"/></g><rect x="88" y="67" width="19" height="16" rx="5" fill="#5b75ad"/><path d="M93 75l3 3 6-7" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      connect: '<svg viewBox="0 0 160 110" aria-hidden="true"><rect x="22" y="18" width="116" height="70" rx="13" fill="#26354a"/><rect x="29" y="25" width="102" height="54" rx="9" fill="#d9e3ed"/><circle cx="80" cy="47" r="13" fill="#d59b78"/><path d="M59 74c2-15 10-22 21-22s19 7 21 22" fill="#647da4"/><path d="M67 46c1-12 7-18 15-18 9 0 14 7 14 17-8-7-17-8-29 1z" fill="#313847"/><path d="M61 96h38m-19-8v8" stroke="#b3bfce" stroke-width="5" stroke-linecap="round"/><circle cx="122" cy="79" r="13" fill="#66bd91"/><path d="M116 79l4 4 8-9" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    };
    return '<div class="step-illustration">' + art[step] + '</div>';
  }

  function solutionIllustration(type) {
    if (type === 'enterprise') {
      return '<svg viewBox="0 0 260 210" role="img" aria-label="Tableau de bord de suivi pour les équipes">' +
        '<rect x="18" y="17" width="224" height="176" rx="20" fill="#f7f8fb"/><rect x="38" y="36" width="184" height="137" rx="12" fill="#fff" stroke="#e5e9ef"/>' +
        '<rect x="54" y="52" width="74" height="48" rx="9" fill="#e9eff8"/><path d="M67 85V76m14 9V65m14 20V72m14 13V59" stroke="#657fae" stroke-width="7" stroke-linecap="round"/>' +
        '<rect x="141" y="52" width="63" height="48" rx="9" fill="#f4f1ed"/><circle cx="172" cy="76" r="15" fill="none" stroke="#d3a769" stroke-width="7"/><path d="M172 61a15 15 0 0 1 14 20" fill="none" stroke="#6b8c76" stroke-width="7" stroke-linecap="round"/>' +
        '<rect x="54" y="113" width="150" height="8" rx="4" fill="#e8ebf0"/><rect x="54" y="130" width="109" height="8" rx="4" fill="#e8ebf0"/><circle cx="194" cy="147" r="12" fill="#dce9df"/><path d="M189 147l4 4 7-8" fill="none" stroke="#578265" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    }
    return '<svg viewBox="0 0 260 210" role="img" aria-label="Interprète en session audio et vidéo">' +
      '<circle cx="130" cy="104" r="87" fill="#f0edf8"/><circle cx="130" cy="81" r="39" fill="#d9a07d"/>' +
      '<path d="M91 79c1-31 16-49 42-49 28 0 43 20 42 48-13-11-25-18-40-18-11 13-25 19-44 19z" fill="#333744"/>' +
      '<path d="M61 187c5-48 29-74 69-74s64 26 69 74" fill="#637aa0"/><path d="M106 119l24 33 24-33" fill="#fff"/>' +
      '<rect x="177" y="34" width="53" height="33" rx="11" fill="#fff"/><path d="M189 50h29m-22-7v14m15-14v14" stroke="#6781b4" stroke-width="2.5" stroke-linecap="round"/>' +
      '<circle cx="198" cy="165" r="21" fill="#fff"/><path d="M190 165h3l3-7 5 14 4-9 3 2h3" fill="none" stroke="#50a77d" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }

  function avatarIllustration(agent) {
    var palette = [
      ['#e9edf7', '#d7a07d', '#2f3542', '#4d658a'],
      ['#f4ece5', '#8e573f', '#252a35', '#617a70'],
      ['#e8f0ee', '#edc5a5', '#593c36', '#7b668e'],
      ['#eef0f7', '#bb7b5b', '#282c38', '#8b7157'],
    ];
    var seed = String(agent.handle || 'interpreter');
    var hash = 0;
    for (var index = 0; index < seed.length; index += 1) hash = (hash * 31 + seed.charCodeAt(index)) >>> 0;
    var colors = palette[hash % palette.length];
    return '<svg class="portrait-illustration" viewBox="0 0 96 96" role="img" aria-label="Portrait illustré de ' + escapeHtml(seed) + '">' +
      '<rect width="96" height="96" rx="28" fill="' + colors[0] + '"/><circle cx="76" cy="19" r="19" fill="#fff" opacity=".34"/>' +
      '<path d="M15 96c3-24 15-36 33-36s30 12 33 36" fill="' + colors[3] + '"/><path d="M37 54h22v13c-5 8-17 8-22 0z" fill="' + colors[1] + '"/>' +
      '<ellipse cx="48" cy="41" rx="21" ry="25" fill="' + colors[1] + '"/><path d="M27 41c-1-20 8-31 23-31 16 0 24 12 20 32-5-7-10-12-18-14-7 7-15 11-25 13z" fill="' + colors[2] + '"/>' +
      '<path d="M39 44h3m12 0h3" stroke="#392f30" stroke-width="2.4" stroke-linecap="round"/><path d="M43 54c3 2 7 2 10 0" fill="none" stroke="#8e4f48" stroke-width="2" stroke-linecap="round"/></svg>';
  }

  function liveInterpreterCard(agent) {
    var profileParams = new URLSearchParams({ mode: 'INSTANT_OPI', sourceLanguage: 'en', language: 'fr' });
    var path = '/agent/' + encodeURIComponent(agent.id) + '?' + profileParams.toString();
    var languageText = (agent.languages || []).map(function (item) {
      return String(typeof item === 'string' ? item : item.language_code).toUpperCase();
    }).join(' · ');
    var specialtiesText = (agent.specialties || []).slice(0, 2).map(function (item) {
      return typeof item === 'string' ? item : item.name;
    }).join(' · ');
    var rating = agent.rating == null ? 'Nouveau profil' : '★ ' + Number(agent.rating).toFixed(1) + ' · ' + Number(agent.ratingCount || 0) + ' avis';
    return '<a class="live-interpreter-card" data-route="' + escapeHtml(path) + '" href="' + escapeHtml(path) + '">' +
      '<div class="live-interpreter-top">' + avatarIllustration(agent) +
      '<span class="live-status"><i></i>EN LIGNE</span></div><div class="live-interpreter-copy">' +
      '<span class="live-interpreter-specialty">' + escapeHtml(specialtiesText || 'Interprète vérifié') + '</span>' +
      '<h3>' + escapeHtml(agent.handle) + '</h3><p class="live-interpreter-languages">' + escapeHtml(languageText || 'Langues du profil') + '</p>' +
      '<div class="live-interpreter-bottom"><span>' + escapeHtml(rating) + '</span><strong>' +
      formatMinor(agent.rateMinor, agent.currency) + '<small> / min</small></strong></div></div></a>';
  }

  async function renderLiveInterpreters(version) {
    var target = view.querySelector('#home-live-grid');
    try {
      var agents = await request(API + '/agents?online=true');
      if (version !== routeVersion) return;
      target.innerHTML = agents.length
        ? agents.slice(0, 3).map(liveInterpreterCard).join('')
        : '<div class="live-empty"><span class="live-empty-mark">⌁</span><div><strong>Les interprètes disponibles apparaîtront ici.</strong><p>Consultez le catalogue pour voir les profils et leurs prochains créneaux.</p></div>' +
          routeLink('/explore', 'Voir le catalogue', 'button button-secondary') + '</div>';
    } catch (error) {
      if (version !== routeVersion) return;
      target.innerHTML = '<div class="live-empty"><span class="live-empty-mark">↗</span><div><strong>Les disponibilités ne sont pas accessibles pour le moment.</strong><p>Vous pouvez tout de même consulter les profils et les créneaux publiés.</p></div>' +
        routeLink('/explore', 'Ouvrir le catalogue', 'button button-secondary') + '</div>';
    }
  }

  function renderHome(version) {
    view.innerHTML = '<div class="home-page">' +
      '<section class="home-hero"><div class="hero-copy"><div class="market-eyebrow"><span class="eyebrow-dot"></span>INTERPRÉTATION HUMAINE · OPI / VRI</div>' +
      '<h1>La bonne voix,<br><span>au bon moment.</span></h1>' +
      '<p class="market-lead">Une conversation importante mérite d’être parfaitement comprise. Trouvez un interprète qualifié, en direct ou sur rendez-vous.</p>' +
      '<div class="hero-proof"><span><i>✓</i> Créole, français, anglais, espagnol</span><span><i>✓</i> Audio et vidéo sécurisés</span></div>' +
      '<form id="quick-search" class="quick-search-card">' +
      '<div class="mode-switch" role="radiogroup" aria-label="Choisir le type de session">' +
      '<label class="mode-tab is-selected"><input type="radio" name="mode" value="INSTANT" checked><span><strong>Appel instantané</strong><small>OPI / VRI · &lt; 15s</small></span></label>' +
      '<label class="mode-tab"><input type="radio" name="mode" value="SCHEDULED"><span><strong>Planifier sur l’agenda</strong><small>Choisissez votre créneau</small></span></label></div>' +
      '<div id="home-channel-wrap" class="channel-switch" role="radiogroup" aria-label="Type d’appel">' +
      '<label><input type="radio" name="channel" value="OPI" checked><span>Audio · OPI</span></label>' +
      '<label><input type="radio" name="channel" value="VRI"><span>Vidéo · VRI</span></label></div>' +
      '<div class="form-grid">' +
      '<label>Langue source<select name="sourceLanguage">' + optionList(languages, 'en') + '</select></label>' +
      '<label>Langue cible<select name="language">' + optionList(languages, 'fr') + '</select></label>' +
      '<label>Spécialité<select name="specialty">' + optionList(specialties, 'medical') + '</select></label>' +
      '<label id="home-date-wrap" hidden>Créneau souhaité<input name="startsAt" type="datetime-local"></label>' +
      '</div><button class="button button-primary search-submit" type="submit">Trouver mon interprète <span aria-hidden="true">→</span></button>' +
      '<small class="search-note">Aucun engagement · Le coût estimé est affiché avant confirmation</small></form>' +
      '</div><div class="hero-art-wrap">' + heroIllustration() + '</div></section>' +
      '<section class="trust-strip" aria-label="Nos engagements">' +
      '<div><span class="trust-icon">15</span><span><strong>Réponse rapide</strong><small>Objectif : moins de 15 secondes</small></span></div>' +
      '<div><span class="trust-icon trust-lock">✓</span><span><strong>Échanges protégés</strong><small>Médias chiffrés via WebRTC</small></span></div>' +
      '<div><span class="trust-icon">01</span><span><strong>Facturation précise</strong><small>Calcul au prorata, à la seconde</small></span></div>' +
      '<div><span class="trust-icon">24/7</span><span><strong>À votre écoute</strong><small>Disponible jour et nuit</small></span></div></section>' +
      '<section class="home-section live-section"><div class="section-heading"><div><span class="market-eyebrow">DISPONIBILITÉ EN DIRECT</span><h2>Des voix prêtes à vous aider.</h2><p>Les profils ci-dessous sont connectés à la plateforme en ce moment.</p></div>' +
      routeLink('/explore', 'Voir tous les profils', 'text-link') + '</div><div id="home-live-grid" class="live-interpreter-grid"><div class="live-loading"><span class="loading-ring"></span>Chargement des disponibilités…</div></div></section>' +
      '<section class="home-section steps-section"><div class="section-heading"><div><span class="market-eyebrow">UN PARCOURS SIMPLE</span><h2>De la demande à l’échange, en quelques étapes.</h2></div></div>' +
      '<div class="steps-grid visual-steps"><article>' + stepIllustration('search') + '<span class="step-index">01</span><h3>Choisissez</h3><p>Indiquez les langues, le domaine et le format souhaité.</p></article>' +
      '<article>' + stepIllustration('schedule') + '<span class="step-index">02</span><h3>Réservez</h3><p>Consultez le profil, l’agenda et le coût estimé avant de confirmer.</p></article>' +
      '<article>' + stepIllustration('connect') + '<span class="step-index">03</span><h3>Échangez</h3><p>Rejoignez une salle audio ou vidéo et échangez en toute simplicité.</p></article></div></section>' +
      '<section class="home-section solution-section"><article class="solution-card enterprise-card"><div class="solution-copy"><span class="market-eyebrow">POUR LES ORGANISATIONS</span><h2>L’interprétation, à l’échelle de vos équipes.</h2><p>Centralisez les membres et suivez les sessions et la consommation par département.</p>' +
      routeLink('/enterprise', 'Découvrir les solutions B2B', 'button button-primary') + '</div><div class="solution-art">' + solutionIllustration('enterprise') + '</div></article>' +
      '<article class="solution-card interpreter-card"><div class="solution-copy"><span class="market-eyebrow">POUR LES INTERPRÈTES</span><h2>Faites entendre votre expertise.</h2><p>Créez votre profil, gérez vos disponibilités et développez votre activité avec le réseau Bal’Art.</p>' +
      routeLink('/apply-interpreter', 'Rejoindre le réseau', 'button button-secondary') + '</div><div class="solution-art">' + solutionIllustration('interpreter') + '</div></article></section>' +
      '<section class="home-cta"><div><span class="market-eyebrow">PRÊT À COMMENCER ?</span><h2>Chaque conversation compte.</h2><p>Un interprète qualifié est à portée de clic.</p></div>' +
      routeLink('/explore', 'Parcourir le catalogue', 'button button-primary') + '</section></div>';
    var modeRadios = view.querySelectorAll('input[name="mode"]');
    modeRadios.forEach(function (radio) {
      radio.addEventListener('change', function () {
        var dateWrap = document.getElementById('home-date-wrap');
        var channelWrap = document.getElementById('home-channel-wrap');
        if (!radio.checked) return;
        dateWrap.hidden = radio.value !== 'SCHEDULED';
        channelWrap.hidden = radio.value === 'SCHEDULED';
        view.querySelectorAll('.mode-tab').forEach(function (tab) {
          tab.classList.toggle('is-selected', tab.contains(radio));
        });
      });
    });
    view.querySelector('#quick-search').addEventListener('submit', function (event) {
      event.preventDefault();
      var data = new FormData(event.currentTarget);
      var mode = data.get('mode') === 'SCHEDULED'
        ? 'SCHEDULED'
        : data.get('channel') === 'VRI' ? 'INSTANT_VRI' : 'INSTANT_OPI';
      var params = new URLSearchParams({
        mode: mode,
        language: String(data.get('language')),
        sourceLanguage: String(data.get('sourceLanguage')),
        specialty: String(data.get('specialty')),
      });
      if (data.get('startsAt')) params.set('startsAt', new Date(String(data.get('startsAt'))).toISOString());
      navigate('/explore?' + params.toString());
    });
    document.getElementById('footer-year').textContent = String(new Date().getFullYear());
    renderLiveInterpreters(version);
  }

  function agentCard(agent) {
    var languagesText = (agent.languages || []).map(function (item) {
      return String(typeof item === 'string' ? item : item.language_code).toUpperCase() +
        (typeof item === 'string' || !item.certified ? '' : ' ✓');
    }).join(' · ');
    var online = agent.status === 'ONLINE';
    return '<article class="agent-card">' +
      '<div class="agent-card-top"><div class="agent-avatar">' + avatarIllustration(agent) + '</div>' +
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
        avatarIllustration(agent) + '</div><div><span class="market-eyebrow">PROFIL INTERPRÈTE</span>' +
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
    if (path === '/') renderHome(version);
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
