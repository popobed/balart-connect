# Architecture de l'ecosysteme Propio One / Bal'Art Connect

## 1. Objet et regles de construction

Ce document decrit la cible fonctionnelle Propio One et son assemblage autour de
Bal'Art Connect. Il distingue les capacites observees dans le depot des
composants a construire : un element de cette architecture n'est pas considere
comme livre simplement parce qu'il est decrit ici.

Principes non negociables :

- Conserver le serveur Bal'Art Connect sur le port 5000 et ses parcours
  existants.
- Ne pas modifier les repertoires Empire de Code et Empire d'Automatisation;
  ils restent des references en lecture seule.
- Garder MonCash, NatCash, Tranzak, les forfaits HTG (250/10 min, 450/20 min,
  650/30 min) et le mode de stockage Turso/SQLite fonctionnels.
- Le moteur C11 calcule et scelle des mouvements deja autorises. Il ne valide
  pas un paiement, ne contacte pas un fournisseur et ne remplace pas le journal
  persistant.
- Isoler les acces par portail, role et donnees metier. Les cinq portails
  partagent des services, pas une autorisation implicite.

## 2. Etat constate dans le depot

La photographie ci-dessous correspond au code examine pendant la reprise; elle
ne constitue pas une declaration de mise en production.

| Domaine | Deja present | Limites actuelles |
|---|---|---|
| Serveur | Express et WebSocket sur HTTP, port 5000; routes sante, authentification, cours, demandes de langue, paiement, tickets, finance et ICE/WebRTC. | Les portails metier ne sont pas encore des applications autonomes avec autorisations et parcours complets. |
| Stockage | Couche SQLite locale en WAL ou Turso LibSQL selon la configuration; tickets, paiements et evenements de paiement persistes. | Le schema existant emploie notamment des montants `REAL`; le passage au montant entier du coeur demande une migration/compatibilite explicite. |
| Paiement | Forfaits prepayes HTG, initiation MonCash/NatCash, integration Tranzak, confirmation, webhook signe et deduplication d'evenements. | Le coeur C ne doit etre appele qu'apres confirmation serveur du paiement. Garder les controles de montant, devise, reference et signature. |
| Temps reel | Hub WebSocket, signalisation WebRTC et etat de disponibilite en memoire. | Presence et sessions ne sont pas encore durablement coordonnees entre plusieurs instances. |
| Interface | Vitrine avec offres, agents, paiement et sections de presentation; composants de consultation et contenu Academy existent. | La separation stricte des cinq portails et leurs vues rolees restent a terminer. |
| Coeur C11 | `engine/balart_core.c` lit une requete JSON par ligne et renvoie une reponse NDJSON; calcul de sessions, FIFO ACD, SHA-256 et racine Merkle. | Etat en memoire, capacites fixes de 256, aucun acces DB et aucun adaptateur Node encore etabli. |
| Contrat du coeur | `bridge/protocol.json` decrit les operations et unites; le manifeste declare les chemins et le mode d'isolation. | Identifiants d'evenement bornes a 0..255 et non reutilisables dans la vie du processus; persistence/rejeu et evolutivite de protocole a traiter avant une exploitation durable. |

### Operations C11 actuellement exposees

- `engine.init` rapporte version, unite monetaire et capacites; ne remet pas
  l'etat a zero.
- `agent.dispatch_o1` ajoute un agent disponible ou assigne le premier agent
  d'une file langue/specialite. Les operations de tete/queue sont en O(1).
- `ledger.credit_package` ajoute au solde un montant HTG deja autorise et
  accepte `moncash`, `tranzak` ou `natcash` comme libelle fournisseur.
- `session.tick` facture un intervalle, transporte le reste fractionnaire de
  secondes, calcule la commission et applique le mouvement de facon atomique.
- `ledger.audit_root` expose le nombre d'evenements et la racine d'audit.

Unites definies par le contrat : micro-HTG (1 HTG = 1 000 000 unites),
commission en points de base, arrondi de commission vers le bas et conservation
du reste de calcul par session. Les montants ne doivent pas transiter par des
flottants JavaScript lors de l'adaptation.

## 3. Les cinq portails etanches

Les portails sont des surfaces distinctes, avec navigation, permissions et
donnees bornees au role. Ils peuvent reutiliser le meme backend et le meme
design system.

### 3.1 Vitrine B2B / B2C

- **B2C** : decouverte des services, choix d'un agent ou d'une demande,
  selection d'un forfait, paiement en HTG, suivi/reprise de ticket.
- **B2B** : demande de devis, configuration de langues, specialites, horaires
  et volumes; gestion des equipes clientes et rapports de consommation.
- **Sorties** : demande qualifiee, commande/forfait, identifiant de ticket,
  statut de paiement confirme.
- **Garde-fou** : l'interface ne credite jamais un solde sur la seule base d'un
  retour navigateur.

La vitrine actuelle contient les forfaits, les entrees d'appel et les moyens
MonCash/NatCash; le libre-service B2B avec contrats et equipes reste a
construire.

### 3.2 Console Client Bal'Art ONE — OPI / VRI

- **OPI** : interpretation telephonique a la demande.
- **VRI** : interpretation video, avec permission camera/micro et signalisation
  WebRTC.
- **Parcours** : langue source/cible, specialite, priorite, estimation et
  confirmation du tarif, demande ACD, mise en relation, session, compteur,
  reprise et historique.
- **Frontiere** : seuls les tickets payes/autorises ouvrent une session
  facturable; un appel de support non facture doit utiliser un type de session
  distinct.

La signalisation WebRTC et la salle d'appel sont des fondations presentes; le
parcours OPI/VRI produit et son raccordement au moteur restent a assembler.

### 3.3 Espace Interprete et Agent BPO

- Profil verifie, langues, niveaux, specialites, plages de disponibilite et
  statut explicite (hors ligne, disponible, reserve, en appel, pause).
- File d'offres, acceptation atomique, refus/expiration, transfert supervise,
  notes de session et cloture.
- Tableau personnel : appels, temps de traitement, disponibilite, revenus dus
  et historique des ajustements.
- Regles d'acces : un agent consulte uniquement ses propres sessions et les
  informations necessaires au service; pas d'acces au portefeuille d'un autre
  agent.

Le coeur gere une file FIFO par langue et specialite, mais l'enregistrement
durable de profils, l'etat multi-instance et les ecrans agent doivent etre
finalises.

### 3.4 Bal'Art Academy

- Catalogue de cours, inscription, progression et sessions en direct.
- Espaces distincts apprenant/formateur; publication, presence, evaluations et
  attestations a ajouter selon les droits.
- Passerelle de competences : a la fin d'une formation, un profil peut demander
  verification et rejoindre le vivier d'agents; une validation humaine reste
  necessaire.
- La facturation de cours reste un domaine distinct des minutes d'appel, meme
  si elle partage le grand livre et les fournisseurs de paiement.

Le depot contient deja cours, inscriptions et indicateur de diffusion; le
workflow complet d'apprentissage et la passerelle de certification sont des
briques suivantes.

### 3.5 Cockpit Superviseur

- Vue temps reel des files, SLA, appels en attente/en cours, incidents, agents
  disponibles et saturation par langue/specialite.
- Recherche et intervention sur une session avec motif trace; supervision
  limitee aux donnees necessaires et journalisee.
- Vue financiere en lecture : ventes confirmees par fournisseur, minutes
  restantes, commissions, ecarts de rapprochement et evenements rejoues.
- Administration rolee (agents, langues, tarifs, files et configuration) avec
  confirmation et journal d'audit pour les actions sensibles.

Un endpoint de statistiques financieres et des fonctions SuperAdmin existent;
le cockpit superviseur complet, ses permissions fines et ses indicateurs ACD
restent a construire.

## 4. Services partages et flux de reference

### 4.1 Paiement HTG et grand livre deterministe

1. Le client choisit un forfait ou une prestation; le serveur valide le
   catalogue, la devise et le montant attendu.
2. Le backend cree un ticket `pending` et initie MonCash/NatCash ou Tranzak.
3. Le webhook signe ou la verification serveur du fournisseur confirme le
   paiement; la reference, le montant HTG, l'etat et l'id de transaction sont
   controles. Les doublons sont idempotents.
4. Apres confirmation seulement, l'adaptateur transforme le montant en
   micro-HTG entier et appelle `ledger.credit_package`. Le journal DB garde
   l'evenement d'origine, le fournisseur et la reference; l'operation C retourne
   les hash et la racine.
5. Pour chaque intervalle de session, `session.tick` calcule le debit client,
   la commission et le net agent; le backend persiste l'evenement et met a jour
   le ticket dans une transaction/reconciliation durable.
6. Des controles asynchrones rapprochent ticket fournisseur, journal persistant
   et racine d'audit. Un ecart est signale, jamais corrige silencieusement.

**Regle de coexistence** : les parcours actuels de tickets 250/450/650 HTG,
MonCash/NatCash, Tranzak et Turso/SQLite demeurent la reference tant que
l'adaptateur et les tests de parite ne sont pas livres. Aucun double debit,
double credit ni conversion arrondie n'est acceptable. Le moteur ne remplace
pas l'autorisation fournisseur, la persistance ni l'idempotence durable.

Avant production, faire evoluer le contrat pour un flux d'evenements durable :
les IDs 0..255 du prototype ne suffisent pas pour un journal sans limite et un
rejeu apres redemarrage. Definir un identifiant externe idempotent, la
restauration/reconstruction d'etat, la version de schema, les limites de
retention et le traitement d'un evenement rejoue avant d'augmenter les volumes.

### 4.2 ACD et objectif de mise en relation

Chemin cible : demande validee -> ticket/droits controles -> routage par langue
et specialite -> offre au prochain agent eligible -> acceptation -> session
WebRTC/OPI -> ticks de facturation -> cloture et bilan.

- L'objectif produit est une mise en relation en **moins de 10 secondes**.
  Mesurer du moment ou la demande est eligible au moment de l'acceptation
  effective; afficher attente et resultat plutot qu'un temps marketing non
  mesure.
- Instrumenter temps d'attente et d'acceptation par langue, specialite, heure,
  type d'appel et resultat; definir ensuite les percentiles/SLOs et les regles
  de fallback avec les operations.
- Priorite, capacite d'attente, expiration d'offre et escalade ne doivent pas
  contourner l'ordre FIFO sans politique explicite et tracee.
- Le prototype C est mono-processus, avec files en memoire et 256 agents. Pour
  plusieurs instances, il faut une autorite durable/coordination atomique ou un
  service de files partage; la FIFO locale seule n'est pas suffisante.

### 4.3 Donnees, identite et isolation

- SQLite local sert au developpement; Turso LibSQL est choisi par configuration
  pour le stockage distant. La couche d'acces existante est centralisee dans
  `db.js`.
- Les identites et roles actuels ne suffisent pas a distinguer client B2B,
  apprenant, interprete, agent BPO et superviseur. Etendre les roles et les
  controles serveur sans exposer de donnees par simple masquage UI.
- Definir les proprietaires et politiques de conservation des donnees d'appel,
  de paiement, de formation et de presence; ne pas journaliser secrets, jetons
  ou contenus confidentiels.
- Garder le service sur le port 5000 et documenter les variables de
  configuration sans inscrire de secrets dans le depot.

### 4.4 Analytique et observabilite

Evenements metier minimaux a corréler : demande creee, eligibilite ACD, offre
emise/acceptee/expiree, session demarree/terminee, paiement initie/confirme/
echoue, credit/debit scelle, webhook deduplique et reconciliation.

Indicateurs :

- **Service** : demandes, taux de mise en relation, attente, duree, abandon et
  SLA < 10 s, ventiles par langue/specialite/canal.
- **Operations** : occupation, disponibilite, charge par agent, erreurs WebRTC,
  appels interrompus et minutes restant a servir.
- **Finance** : HTG confirme par fournisseur, minutes vendues/consommees,
  commission/net, remboursements/annulations, doublons et ecarts de
  rapprochement.
- **Academy / commerce** : inscriptions, progression et conversion formation
  vers vivier; transactions B2B/B2C separees.

Les rapports financiers doivent venir du journal persistant confirme et etre
reproductibles; l'etat volatile du moteur C est une source de calcul, pas un
entrepot analytique.

## 5. Contrats d'integration

- Processus C lance et surveille par un adaptateur Node explicite; transport
  NDJSON UTF-8, une requete/reponse par ligne. `stdout` reserve aux reponses,
  diagnostics vers `stderr`, timeout, file de requetes serialisee et arret
  controle.
- Valider strictement la forme de chaque message et version de protocole;
  rejeter toute reponse invalide sans succes de substitution.
- Traiter atomicite metier au niveau du journal durable : evenement enregistre,
  resultat moteur et mise a jour de projection doivent etre recuperables apres
  panne. Une racine Merkle est un controle d'integrite, pas une preuve du
  paiement externe.
- Les limites, identifiants, reprise apres redemarrage, ordre des evenements et
  strategie de relecture constituent des decisions de contrat avant
  l'integration serveur.
- Garder un chemin de repli explicite tant que la migration n'a pas passe les
  tests de parite; ne jamais activer le moteur en production par simple
  presence de l'executable.

## 6. Plan d'assemblage et criteres de sortie

1. **Figer les invariants et le protocole** — specifier les roles, catalogue,
   tarifs, conversion HTG/micro-HTG, identite durable des evenements, reprise
   apres crash et limites de capacite. Sortie : contrats versionnes et jeux de
   cas d'erreur/rejeu.
2. **Creer les schemas et le journal** — migrations compatibles SQLite/Turso,
   journal immuable des paiements/consommations, contraintes d'idempotence et
   transactions. Sortie : tests d'aller-retour et de concurrence sans changer
   les tickets existants.
3. **Brancher l'adaptateur Node-C en mode observe** — protocole NDJSON,
   supervision du processus, validation/timeout, comparaison shadow avec les
   calculs actuels. Sortie : aucune divergence sur les cas de forfaits,
   commissions, reste de session et erreurs.
4. **Livrer l'ACD durable** — profils d'agents, presence partagee, files et
   acceptation atomique, politiques d'escalade. Sortie : tests FIFO, double
   acceptation, panne/reprise et mesure reelle de l'objectif < 10 s.
5. **Assembler les portails un par un** — vitrine B2B/B2C, console OPI/VRI,
   espace agents, Academy, cockpit superviseur; permissions API et tests de
   parcours pour chaque role.
6. **Etendre l'analytique et la reconciliation** — evenements corrélés, tableaux
   de bord, rapprochement fournisseurs/journal/racine et alertes exploitables.
7. **Deployer progressivement** — feature flag, canari, controles de parite,
   rollback sans perte de ticket et validation de Turso, MonCash/NatCash et
   Tranzak avant generalisation.

## 7. Barriere de non-regression

Chaque livraison doit verifier au minimum :

- forfaits 250/10, 450/20 et 650/30, validation HTG et reprise du solde;
- parcours MonCash/NatCash et Tranzak (signature, reference, montant, devise,
  doublon, echec et confirmation serveur);
- acces SQLite WAL et Turso, persistance des tickets et idempotence webhook;
- appels/WebSocket/WebRTC, compte a rebours, coupure/reconnexion et refus de
  double consommation du ticket;
- calcul C entier, overflow, fonds insuffisants, atomicite, reste fractionnaire,
  FIFO et validation de racine;
- isolation des cinq portails, autorisations cote serveur et donnees par role;
- tests de service sur le port 5000 et mesures reelles du SLA ACD.

Les tests existants restent obligatoires pendant l'assemblage. Une etape est
terminee uniquement lorsque ses criteres sont verifies et que le chemin de
paiement historique reste intact.
