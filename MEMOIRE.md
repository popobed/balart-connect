# MEMOIRE.md — Cerveau Partagé & Loi Fondamentale (BAL'ART Production V2)

Document de référence permanent partagé entre **JHAM**, **Mulet** et toutes les sessions IA (y compris lors d'un changement de compte API).  
**Règle absolue** : Ce fichier doit être lu intégralement avant toute intervention sur le code et mis à jour après chaque modification.

---

### 1. CARTOGRAPHIE INTÉGRALE DE L'EXISTANT (SOCLE INVARIANT)

#### `package.json`
- **Métadonnées** : `balart-production-v2` (`v2.0.0`), point d'entrée `server.js`.
- **Scripts NPM** : `start` (`node server.js`), `test` (`node test/master_test.js`).
- **Dépendances** : `express` (`^4.19.2`), `ws` (`^8.18.0`), `sqlite3` (`^5.1.7`), `bcryptjs` (`^2.4.3`), `jsonwebtoken` (`^9.0.2`), `cors` (`^2.8.5`), `compression` (`^1.7.4`).

#### `.gitignore`
- Exclusions : `node_modules/`, `npm-debug.log*`, `*.db`, `*.db-wal`, `*.db-shm`, `*.db-journal`, `.env`.

#### `db.js` (Moteur SQLite3 en mode WAL)
- **Configuration** : `DB_PATH` (`balart.db`), `PRAGMA journal_mode = WAL`, `PRAGMA synchronous = NORMAL`, `PRAGMA foreign_keys = ON`.
- **Tables SQLite (`SCHEMA`, 8 tables)** :
  1. `users` : `id` (PK), `handle` (UNIQUE NOT NULL), `email` (UNIQUE), `password_hash`, `role` (`'user'`), `lang` (`'fr'`), `moncash_balance` (`0`), `created_at`.
  2. `courses` : `id` (PK), `title` (NOT NULL), `description`, `tier` (`'free' | 'premium'`), `instructor_handle`, `price` (`0`), `stream_live` (`0`), `created_at`.
  3. `course_enrollments` : `id` (PK), `course_id` (FK -> `courses(id)`), `user_handle`, `progress` (`0`), `enrolled_at`.
  4. `language_calls` : `id` (PK), `user_handle`, `target_language`, `level`, `status` (`'pending' | 'active' | 'completed' | 'cancelled'`), `agent_handle`, `created_at`.
  5. `food_products` : `id` (PK), `seller_handle`, `name`, `description`, `price`, `commission_rate` (`0.20`), `stock` (`0`), `image_emoji` (`'🍽️'`), `created_at`.
  6. `delivery_requests` : `id` (PK), `sender_handle`, `origin`, `destination`, `package_desc`, `confidential` (`1`), `status` (`'requested'`), `created_at`.
  7. `system_sections` : `id` (PK), `key` (UNIQUE NOT NULL), `title` (NOT NULL), `icon` (`'✨'`), `content`, `created_by`, `created_at`.
  8. `call_tickets` : `id` (PK), `ticket_code` (UNIQUE NOT NULL), `client_phone`, `operator`, `amount_htg`, `total_seconds`, `remaining_seconds`, `status`, `created_at`, `updated_at`.
- **Comptes seedés (`DEFAULT_ACCOUNTS`)** : `superadmin` (`EmpireEngine2026!`, `500.00` HTG), `prof_jean` (`teacher`, `PassProf2026!`), `etudiant_mika` (`student`, `PassUser2026!`), `chef_bonnet` (`vendor`, `PassFood2026!`).
- **Fonctions exportées** : `initSchema()`, `run(sql, params)`, `get(sql, params)`, `all(sql, params)`, `seedDefaultAccounts()` (UPSERT `ON CONFLICT(handle)` préservant `moncash_balance`).

#### `server.js` (Serveur Express + WebSocket unifié, port `5000`)
- **Constantes & Instances** : `PORT` (`5000`), `JWT_SECRET`, `COMMISSION_RATE` (`0.20`), `ASSIGNABLE_ROLES` (`['superadmin', 'teacher', 'student', 'vendor', 'user']`), `app`, `server`, `wss` (path `/ws`), `clients` (`Set`).
- **Middlewares** : `cors()`, `compression()`, `express.json()`, anti-cache strict (`no-store, no-cache, must-revalidate, proxy-revalidate`, `Pragma: no-cache`, `Expires: 0`, `Surrogate-Control: no-store`), `express.static('public')`, `authMiddleware`, `requireRole(role)`.
- **Fonctions serveur** : `broadcast(payload, predicate)`, `handleWsMessage(ws, data)`, `heartbeat` (`30s` ping/pong), `start()`, `stop()`.
- **Routes HTTP / API** :
  - **Auth** : `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`.
  - **Admin (`requireRole('superadmin')`)** : `GET /api/users`, `PUT /api/users/:handle/role`, `DELETE /api/users/:handle`.
  - **Santé** : `GET /api/health`.
  - **Education** : `GET /api/courses` (`?tier=`), `POST /api/courses`, `POST /api/courses/:id/stream`, `POST /api/courses/:id/enroll`.
  - **Language** : `POST /api/language/calls`, `GET /api/language/calls`.
  - **Food** : `GET /api/food/products`, `POST /api/food/products`, `POST /api/food/products/:id/purchase` (20% commission, 80% crédité sur `moncash_balance` du vendeur).
  - **Livraison** : `POST /api/delivery/requests`, `GET /api/delivery/requests`.
  - **Sections dynamiques** : `GET /api/sections`, `POST /api/sections`.
  - **SPA Fallback** : `GET /^(?!\/api|\/ws).*/` -> `public/index.html`.
- **Événements WebSocket (`/ws`)** :
  - **Entrants** : `chat:message`, `language:call_request`, `section:added`, `ping`.
  - **Sortants / diffusés** : `welcome`, `error`, `pong`, `chat:message`, `language:call_incoming`, `language:call_ack`, `section:added`, `user:role_updated`, `user:deleted`, `course:stream_status`, `food:product_added`, `food:purchase`.

#### `public/index.html` (Shell SPA & Composants DOM)
- **Fond 3D** : `<canvas id="bg-3d-canvas">`.
- **Modal d'authentification (`#authModal`)** : `#authModalBackdrop`, `#authModalClose`, `#authModalLogo`, `#authModalTitle`, `.auth-toggle-btn[data-mode="login|register"]`, `#authForm` (`#authHandle`, `#authEmailWrap`/`#authEmail`, `#authPassword`, `#authError`, `#authSubmitBtn`), `.auth-demo-hint`.
- **TopBar (`#topBar`)** : `#navLogo`, `.brand-title`, `#mainNav`, `#langSelect` (`fr`, `en`, `ht`, `es`), `#moncashPill` (`#moncashBalance`), `#userPill` (`#userRoleBadge`, `#userHandle`, `#logoutBtn`), `#loginBtn`.
- **Vues (`#app.app-shell`)** : `#view-home`, `#view-education`, `#view-language`, `#view-food`, `#view-delivery`, `#view-fashion`, `#view-admin`, `#dynamicSections`.
- **Notifications & Ressources** : `#toastContainer`, `#favicon`, `styles.css?v=2`, `balart_3d_engine.js?v=1`, `app.js?v=3`.

#### `public/styles.css` (Feuille de style unifiée)
- **Variables `:root`** : `--blue`, `--yellow`, `--pink`, `--teal`, `--purple`, `--ink`, `--paper`, `--card`, `--border`, `--muted`, `--radius`, `--shadow`, `--shadow-lg`.
- **Composants stylés** : TopBar (`.topbar`, `.main-nav`/`.nav-links`, `.lang-select`, `.moncash-pill`, `.user-pill`, `.user-role-badge`), Modal Auth (`.auth-modal*`), Shell/Vues (`.app-shell`, `.view`, `.hero`, `.module-grid`, `.module-card`, `.section-header`, `.tabs`, `.tab-btn`, `.card`, `.grid-2`), Listes & Badges (`.course-list`, `.product-list`, `.delivery-list`, `.course-item`, `.product-item`, `.live-dot`), Formulaires/Boutons (`form.stack`, `button.primary|ghost|danger`), Stream/Chat (`.stream-layout`, `.stream-player`, `.chat-box`, `.chat-messages`, `.chat-input-row`), Admin (`.dynamic-section`, `.admin-panel-actions`, `.table-scroll`, `.users-table`), Toasts (`.toast-container`, `.toast`, `.empty-state`).

#### `public/app.js` (Logique Frontend unifiée)
- **État & Constantes** : `window.currentUser`, `SESSION_KEY` (`'balart_session_v2'`), `state` (`courses`, `foodProducts`, `deliveryRequests`, `languageCalls`, `sections`, `activeView`, `activeEduTab`, `activeChatCourseId`, `ws`), `NAV_ITEMS`, `authMode`, `FASHION_SHOWCASE`, `ROLE_OPTIONS`.
- **Session & Auth** : `saveSession()`, `clearSession()`, `loadStoredSession()`, `authToken()`, `requireAuth()`, `initAuthModal()`, `openAuthModal()`, `closeAuthModal()`, `updateAuthModalMode()`, `handleAuthSubmit()`, `restoreSession()`, `doLogout()`.
- **Logo & Utilitaires** : `renderLogo(size)`, `qs()`, `qsa()`, `esc()`, `toast()`, `api(path, options)`.
- **TopBar & Navigation** : `initTopBar()`, `refreshTopBar()`, `switchView()`, `renderActiveView()`.
- **Vues & Modules métier** :
  - Accueil : `renderHome()`
  - Education : `loadCourses()`, `renderEducation()`, `renderCourseList()`, `createCourseFlow()`, `enrollCourse()`, `renderStreamSpace()` (`#toggleStreamBtn`, `#chatMessages`, `#chatInput`, `#chatSendBtn`), `sendChatMessage()`, `appendChatMessage()`
  - Language : `renderLanguage()` (`#langExamForm`), `renderLanguageCallsList()` (`#languageCallsList`)
  - Food : `loadFoodProducts()`, `renderFood()`, `renderFoodProductList()`, `sellProductFlow()`, `buyProduct()`
  - Livraison & Fashion : `loadDeliveryRequests()`, `renderDelivery()` (`#deliveryForm`, `#deliveryList`), `renderDeliveryList()`, `renderFashion()`
  - Admin & Sections dynamiques : `loadSections()`, `renderAdmin()`, `loadAndRenderUsers()`, `updateUserRole()`, `deleteUser()`, `addSectionFlow()`, `renderDynamicSectionsEverywhere()`
- **WebSocket, 3D & Bootstrap** : `connectWebSocket()`, `wsSend()`, `handleWsMessage()`, `init3DEngine()`, `safeCall()`, `bootstrap()` (`DOMContentLoaded`).

#### `public/balart_3d_engine.js` (Framework graphique 3D sans dépendance)
- **Namespace global** : `window.Balart3DEngine` (`init`, `destroy`, `initAvatarScrollSync`, `initAutoCards`, `initContactSphere`, `PALETTE`).
- **Helpers internes** : `lerp`, `clamp`, `dot`, `normalize`, `hexToRgb`, `rgbToHex`, `mixColor`, `shadeColor`, `showFallbackBackground`, `injectStyles` (`#balart3d-engine-styles`), `buildMascotGeometry`, `rotatePoint`.
- **Composants UI/3D** :
  - `initAvatarScrollSync(options)` : canvas `#bg-3d-canvas`, mascotte crayon 3D synchronisée au scroll + taches aquarelle en parallax (fallback `#balart3d-fallback-bg`).
  - `initAutoCards(options)` : `requestAnimationFrame` + `MutationObserver` oscillant `.card-3d, [data-3d="auto"]`.
  - `initContactSphere(options)` : dock flottant `#contact-3d-sphere` (`.balart3d-sphere`, `.balart3d-panel`, `.balart3d-panel-input`, `.balart3d-panel-send`, `.balart3d-panel-status`).
  - *Note technique* : `init360Showcases` est cité dans l'en-tête du fichier mais n'est pas encore implémenté ni exporté.

#### `test/master_test.js` (Suite d'auto-tests)
- **Fonctions** : `record()`, `httpGet()`, `isServerUp()`, `ensureServerRunning()`, `stopServerIfOwned()`, `testServerIntegrity()`, `testDatabaseIntegrity()`, `testWebSocketBroadcast()`, `testFrontendSyntax()`, `testEngine3DIntegration()`, `main()`.
- **Validations** : HTTP 200 `/api/health` + anti-cache, SQLite WAL + CRUD `users`, broadcast WS `chat:message`, `node --check` sur `public/app.js` et `public/balart_3d_engine.js`, référence dans `public/index.html`.

---

### 2. LOIS CHIRURGICALES ABSOLUES (ZÉRO CASSE, ZÉRO PERTE, ZÉRO FORCE LAISSÉE DERRIÈRE)

- **LOI 1 — Préservation stricte de l'existant** : Il est strictement interdit de supprimer, altérer ou casser une fonction, une route API, une requête SQLite ou un comportement déjà opérationnel.
- **LOI 2 — Amélioration sans régression** : Toute refonte ou optimisation d'une fonction existante doit conserver 100 % de ses entrées/sorties fonctionnelles (rétrocompatibilité totale) et améliorer sa robustesse sans rien perdre de la logique initiale.
- **LOI 3 — Zéro force laissée derrière (Code propre & complet)** : Interdiction absolue de laisser du code mort, des fonctions incomplètes (`// TODO`), des boutons non branchés ou des failles ouvertes. Chaque fonctionnalité ajoutée doit être entièrement connectée de bout en bout (Frontend <-> Backend <-> SQLite).
- **LOI 4 — Lecture avant écriture** : Avant toute modification, l'IA doit obligatoirement lire `MEMOIRE.md` et l'intégralité du fichier cible pour s'aligner avec le travail de l'autre développeur.

---

### 3. ARCHITECTURE CIBLE & VISION PRODUIT (CALL CENTER FINTECH)

- **Design** : Esthétique Fintech / Console de Téléconsultation haute précision (moderne, épuré, contrasté, zéro style IA générique).
- **Monétisation** : Paiement prépayé par forfait de minutes via **MonCash** et **NatCash** (sans inscription lourde pour le client).
- **Communication** : Appels Audio/Vidéo temps réel (WebRTC + WebSocket) avec chronomètre intelligent qui sauvegarde automatiquement les minutes restantes dans SQLite en cas de coupure réseau.

---

### 4. JOURNAL DE SYNCHRONISATION EN DIRECT

| Date/Heure | Développeur | Fichier(s) modifié(s) | Fonction(s) ajoutée(s) ou améliorée(s) | Statut & Dépendances |
| :--- | :--- | :--- | :--- | :--- |
| 2026-11-27 | Session IA (Init) | `MEMOIRE.md` (création) | Initialisation de la cartographie intégrale, des 4 lois chirurgicales, de l'architecture cible et du journal | Actif — audit lecture seule, aucun fichier code modifié |
| 2026-11-27 | Session IA (Init) | `.clinerules` (création), `MEMOIRE.md` (journal) | Mise en place du Protocole de Gouvernance Chirurgicale permanent | Actif — prêt pour les développements |
| 2026-11-27 | Session IA (JHAM/Cline) | `.clinerules`, `MEMOIRE.md` | Ajout de la section permanente `PILOTAGE DU COMMAND CENTER (http://192.168.1.60:8765)` (sans modification de `db.js` ni `server.js`) | Actif — `npm test` validé ; Command Center externe `192.168.1.60:8765` hors ligne lors de la vérification |
| 2026-11-27 | Session IA (Mulet) | `public/index.html`, `public/styles.css`, `public/app.js`, `MEMOIRE.md` | Refonte Fintech/Call Center de la page d’accueil : thème sombre, TopBar Apple, hero en direct, métriques, pôles, étapes, bannières recrutement/B2B et footer institutionnel ; préservation intégrale des vues métiers et des IDs existants | Actif — validation console et suite `npm test` à confirmer lors de l’exécution finale |
| 2026-11-27 | Session IA (JHAM) | `fix_esc.py` (supprimé si présent), `public/index.html`, `public/app.js`, `MEMOIRE.md` | Vérification de la carte temps réel des agents avec tarifs HTG/min, des forfaits 250/450/650 HTG sous « Forfaits d'appel prépayés », remplacement des emojis des Garanties Fintech par SVG, validation `npm test` 12/12 ; tentative de synchronisation JHAM sur le Command Center bloquée par une session JHAM déjà active (« Pseudo déjà pris ») | Actif — 12/12 tests réussis ; Command Center accessible, mise à jour en attente de libération de la session JHAM |
| 2026-11-27 | Session IA (JHAM) | `.clinerules`, `MEMOIRE.md` | Adoption définitive du pseudo de session `JHAM_IA` avec suffixe séquentiel `JHAM_IA_n` si nécessaire ; vérification de la métrique « Configuration du DESIGN » | Règle active — token obtenu avec `JHAM_IA_1` ; la mise à jour à 90 % reste refusée par le Command Center avec « Cette tâche appartient à quelqu'un d'autre » ; valeur constatée : 80 %, auteur Lord Pop |
| 2026-11-27 | Session IA (JHAM) | `public/index.html`, `public/styles.css`, `public/app.js`, `MEMOIRE.md` | Correction du débordement du Hero, remplissage de la console avec Alicia M., Jean-David et Clara B. à 25 HTG/min, branchement des boutons, modale paiement, traduction FR/HT/EN et liste des appels agent ; validation finale `npm test` 12/12 | Actif — interface validée dans le navigateur local ; synchronisation Command Center publiée avec `JHAM_IA_3` |
| 2026-11-27 | Session IA (JHAM) | `db.js`, `server.js`, `MEMOIRE.md` | Ajout de `call_tickets`, fonctions SQLite de création/solde/décrémentation/sauvegarde, routes Sandbox MonCash/NatCash init/confirm/balance, relais WebRTC offer/answer/ice/accept/hangup/seconds et sauvegarde à la déconnexion | Actif — flux Sandbox physique validé : ticket payé 600 secondes, balance récupérée 600 secondes ; `npm test` 12/12 |
| 2026-11-27 | Session IA (JHAM) | `public/index.html`, `public/styles.css`, `public/app.js`, `server.js`, `MEMOIRE.md` | Branchement Frontend du tunnel MonCash/NatCash Sandbox init+confirm, bouton reprise de solde, salle `#callRoom`, caméra/micro `getUserMedia`, signalisation WebRTC, chronomètre sauvegardé, chat direct, micro/coupure audio et décroché agent | Actif — reprise API vérifiée 600 secondes, salle d'appel présente dans le DOM, `npm test` 12/12 ; synchronisation Command Center à publier avec `JHAM_IA` |
| 2026-11-27 | Session IA (JHAM) | `public/index.html`, `public/styles.css`, `public/app.js`, `MEMOIRE.md` | Correction définitive du frontend : HTML complet en dur dans `#view-home`, Hero avec compensation 110 px, console avec Alicia M., Jean-David et Clara B., grille 250/450/650 HTG, garanties SVG, styles verrouillés blancs/bordure/ombre, délégation globale des clics et tests navigateur ; `server.js` et `db.js` restent intacts | Actif — `node --check public/app.js` valide ; `npm test` 12/12 ; clic navigateur vérifié pour la modale paiement et l'Espace Agent |
| 2026-11-28 | Session IA (JHAM) | `public/index.html`, `public/styles.css`, `public/app.js`, `server.js`, `.env.example`, `test/e2e_callcenter_test.js`, `MEMOIRE.md` | Chantier 1 : console élargie 420 px, espacements, statut En appel/Disponible, sonnerie Web Audio. Chantier 2 : /api/rtc-config Google STUN/TURN et reconnexion WebSocket exponentielle. Chantier 3 : signature HMAC-SHA256 paiement. Chantier 4 : test E2E A-D complet avec 600 secondes puis réserve 555 secondes | Actif — commits locaux `9d3fff5`, `1edcd2b`, `bec73f6` ; test E2E 4/4 ; `npm test` 12/12 final |
| 2026-11-28 | Session IA (JHAM) | `public/styles.css`, `public/app.js`, `MEMOIRE.md` | Finition console : bouton Appeler verrouillé à 100 % avec box-sizing, gap 8 px, police 0.85 rem et padding 6 px 12 px | Actif — test navigateur client validé avec ticket BA-7B7C11574AEC243DE2B4BFC8, salle d'appel/chronomètre ; test superadmin validé avec Décrocher et revenus MonCash actualisés à 2550 HTG puis 2800 HTG après E2E |
| 2026-11-28 | Session IA (JHAM) | `public/styles.css`, `public/app.js`, `MEMOIRE.md` | Audit CSS 360 : journal agent limité à trois événements, tickets récents structurés avec opérateur MonCash/NatCash et statuts, overflow-x mobile verrouillé, modale, reprise, CallRoom et vues 1280/390 vérifiées | Actif — `npm test` 12/12 ; E2E 4/4 ; desktop 1280 et mobile 390 sans scroll horizontal ; compte superadmin/kpis/tickets validés dans le navigateur |
| 2026-11-28 | Session IA (GitHub Copilot) | `server.js`, `test/tranzak_full_audit.js`, `MEMOIRE.md` | Intégration définitive des API Tranzak locales : solde ticket, retour paiement, configuration RTC, statistiques financières Agent/SuperAdmin ; audit physique signé HMAC, replay idempotent, `#callRoom`, réserve SQLite 555s et non-régression | Validé en conditions locales — 6/6 épreuves PASS ; `npm test` 12/12 ; E2E Call Center 4/4 |
| 2026-11-28 | Session IA (GitHub Copilot) | `db.js`, `server.js`, `public/app.js`, `render.yaml`, `.env.example`, `test/multiverse_chaos_test.js`, `test/e2e_callcenter_test.js`, `test/tranzak_full_audit.js`, `MEMOIRE.md` | Persistance hybride SQLite/Turso avec `@libsql/client`, ICE/STUN/TURN 4G, proxy Render, URL publique dynamique, validation stricte des paiements et auth, protection double-session, déconnexion agent, expiration et matrice 12 timelines | Validé — 12/12 timelines PASS ; `npm test` 12/12, E2E 4/4, audit Tranzak 6/6 ; Turso Cloud opérationnel en écriture/lecture/nettoyage |
| 2026-11-28 | Session IA (GitHub Copilot) | `server.js`, `MEMOIRE.md` | Déploiement Render live `https://balart-connect.onrender.com`, UptimeRobot anti-veille 300 s, injection `PUBLIC_BASE_URL` HTTPS, ajout de `return_url` Tranzak et validation production : 6 épreuves, nettoyage Turso du ticket de test | Production live — Render, UptimeRobot et GitHub synchronisés |
| 2026-11-28 | Session IA (GitHub Copilot) | `public/index.html`, `public/styles.css`, `public/assets/*`, `public/balart_3d_engine.js`, `MEMOIRE.md` | Application de l’enveloppe réelle extraite de `origin/frontend-obed`, raccordement des hooks Tranzak/solde/CallRoom/Agent/SuperAdmin/ICE TURN, audit DOM sans référence réelle manquante, rendu Desktop 1280×800 et Mobile 375×812 sans débordement horizontal constaté ; `server.js`, `db.js`, `render.yaml`, `package.json` et `test/*` restent strictement inchangés | Conclu visuellement — Master 12/12 PASS, E2E Call Center 4/4 PASS, matrice chaos 10/12 avec deux épreuves externes rouges (agent déconnecté/épreuve non-régression imbriquée), audit Tranzak 5/6 au dernier passage ; branche `backup-avant-vrai-pop` créée et `_sandbox_pop/` supprimé |
| 2026-11-28 | Session IA (GitHub Copilot) | `public/index.html`, `public/styles.css`, `public/app.js`, `db.js`, `server.js`, `test/tranzak_full_audit.js`, `test/multiverse_chaos_test.js`, `MEMOIRE.md` | Correction de la grille `.agent-card`, masquage par défaut de la pillule session, délégation globale des boutons, traduction FR/HT/EN, reprise Turso transitoire et timeline agent déterministe ; mode test Sandbox via `TEST_PAYMENTS=sandbox` | Validé — Master 12/12, E2E 4/4, Tranzak 6/6, Chaos 12/12 ; navigateur 1280×800 et 375×812 sans débordement horizontal, pillule utilisateur masquée hors session, modale paiement ouverte par `Parler à un agent libre` |
| 2026-11-28 | Session IA (GitHub Copilot) | `public/app.js`, `MEMOIRE.md`, `_audit_visuel/*` | Audit visuel historique multi-couches, vérification branches/commits, confirmation de la photo principale active, raccordement des fonctions Agent/SuperAdmin manquantes, audit Playwright desktop/mobile et captures par section | Validé — 0 image cassée, 0 texte tronqué, 0 débordement horizontal aux formats 1280×800 et 375×812, 0 erreur console, photo héros chargée 1672×941, canvas sans interception des clics, parcours navigateur couverts ; Master 12/12, E2E 4/4, Tranzak 6/6, Chaos 12/12 ; Render live 200 OK |
| 2026-11-28 | Session IA (GitHub Copilot) | `public/index.html`, `public/styles.css`, `MEMOIRE.md`, `_audit_visuel/*` | Restauration confirmée depuis `backup-avant-vrai-pop` : suppression du bandeau/vidéo plein écran des deux femmes, restauration de `public/assets/agent-balart-hero.png` (blob Git `a27d397615f54f013200cb3d473d932b7505d05c`, 1672×941) au premier plan du Hero, fond pur `#050507`, masquage strict des pillules session hors connexion, grilles Desktop/Mobile pleine largeur. | Conclu — capture `_audit_visuel/hero_homme_restaure.png`, 0 image cassée, 0 débordement horizontal, 0 texte tronqué final, 0 erreur console ; Master 12/12, E2E 4/4, Tranzak 6/6, Chaos 12/12 = 34/34 PASS ; `server.js`, `db.js` et `test/*` strictement inchangés |
| 2026-11-29 | Session IA (GitHub Copilot) | `site.config.js`, `db.js`, `server.js`, `public/index.html`, `public/styles.css`, `public/app.js`, `.env.example`, `public/sitemap.xml`, `public/robots.txt`, `IMAGES_A_FOURNIR.md`, `package.json`, `MEMOIRE.md` | Centralisation partielle de la configuration, retrait des coordonnées personnelles publiques, Direction et Contact alimentées depuis la configuration, formulaire Contact avec validation, honeypot, limitation de débit, persistance SQLite et SMTP optionnel, cartes de parcours finales, statut navbar en « Opérationnel », conteneurs centraux et livrables SEO/images. | Validé — `npm test` 17/17 ; routes `/`, `/one`, `/forfaits`, `/status`, `/leadership`, `/contact`, `/academy`, `/architecture` et `/legal` HTTP 200 ; formulaire de contact enregistré et ancienne donnée personnelle absente du HTML servi |
| 2026-11-29 | Session IA (GitHub Copilot) | `public/index.html`, `public/styles.css`, `public/app.js`, `MEMOIRE.md` | Activation de la vidéo locale en fond du hero sur desktop, différée et suspendue hors écran, désactivée sur mobile / réduction des animations / économie de données ; galerie de 3 photos locales identifiées comme illustrations, chargées à la demande. | Validé au navigateur — vidéo décodée et lecture/pause/reprise vérifiées sur desktop ; mobile 375 px sans débordement horizontal et vidéo non téléchargée ; photos présentes. `bridge/empires_manifest.json` absent ; délégation explore indisponible (erreur runtime 400), ressources Empire consultées en lecture seule. |

---

### 5. PILOTAGE DU COMMAND CENTER (http://192.168.1.60:8765)

Le Command Center externe tourne sur `http://192.168.1.60:8765` (`shared_center.py`). **Ne créer aucune table ni route de métriques dans `db.js` ou `server.js`.**

Mode d'emploi exact pour nos deux IA (Cline pour JHAM, et le Chat VS Code pour Mulet) afin de le modifier en temps réel quand on leur parle :
1. Lire les tâches et métriques actuelles : `GET http://192.168.1.60:8765/api/state` (retourne `users`, `tasks` et les `metrics` avec leurs `id`).
2. Obtenir son jeton (token) : `POST http://192.168.1.60:8765/api/join`.
   - Toute session IA pilotée par JHAM/Cline utilise toujours `JHAM_IA` en premier pseudo.
   - Si `JHAM_IA` est déjà pris, utiliser un suffixe disponible : `JHAM_IA_1`, `JHAM_IA_2`, etc.
   - Ne pas utiliser `JHAM` pour contourner « Pseudo déjà pris » ; `JHAM` et `MULET` restent réservés aux sessions humaines.
   - Exemple : `{"pseudo": "JHAM_IA"}` ou `{"pseudo": "JHAM_IA_1"}`.
3. Modifier le Command Center : `POST http://192.168.1.60:8765/api/act` avec le JSON :
   - Avancer une métrique : `{"token": "...", "op": "metric", "id": ID_METRIQUE, "cur": NOUVELLE_VALEUR}`
   - Créer une tâche globale : `{"token": "...", "op": "add_task", "scope": "global", "title": "Titre", "metrics": [{"label": "Avancement", "target": 100, "unit": "%"}]}`
   - Ajouter une métrique : `{"token": "...", "op": "add_metric", "task": ID_TACHE, "metric": {"label": "Label", "target": 100, "unit": "%"}}`
   - Cocher une tâche terminée : `{"token": "...", "op": "toggle", "id": ID_TACHE, "done": true}`
   - Envoyer un message chat : `{"token": "...", "op": "msg", "text": "Message"}`

**RÈGLE OBLIGATOIRE** : À la fin de chaque tâche importante ou sur demande de l'utilisateur, interroge `GET http://192.168.1.60:8765/api/state` et exécute `POST http://192.168.1.60:8765/api/act` (via Node.js ou PowerShell) pour mettre à jour l'avancement. Mets à jour le Journal dans `MEMOIRE.md` à la fin.

### 6. DÉPÔT GITHUB & COLLABORATION

- **Compte propriétaire** : `robotmindlabs`
- **Dépôt cible** : [`robotmindlabs/balart-connect`](https://github.com/robotmindlabs/balart-connect)
- **Création rapide privée** : https://github.com/new?name=balart-connect&visibility=private
- **Remote local configuré** : `https://github.com/robotmindlabs/balart-connect.git`
- **Commit à publier** : `11f0a16` sur `main`
- **État actuel** : GitHub CLI indisponible ; origin HTTPS configuré ; création du dépôt privé GitHub requise avant le premier push.

Bloc à envoyer à Obed (Mulet) après création du dépôt et ajout de ses accès :

```powershell
git clone https://github.com/robotmindlabs/balart-connect.git
cd balart-connect
git switch -c frontend-obed
git push -u origin frontend-obed
```



