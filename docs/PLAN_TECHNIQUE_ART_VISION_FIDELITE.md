# ART VISION — Plan technique de réalisation

**Projet :** plateforme web SaaS multi-commerces de fidélité par QR code  
**Source de vérité :** *Art_Vision_Cahier_des_charges_Fidelite_QR.pdf* (12 pages, 11/11/2026) et *Art_Vision_Guide_Fonctionnement_Fidelite_QR.pdf* (5 pages, 11/11/2026).  
**Statut :** proposition d'architecture, à valider avant la mise en production. Ce document ne constitue ni un devis ni une promesse de délai.

## 1. Objectif métier et V1

Créer une seule plateforme au nom commercial définitif choisi par Art Vision, accueillant plusieurs établissements, chacun disposant d'un programme de fidélité indépendant. Un client possède **un seul compte par e-mail vérifié** et **une seule carte active par commerce**. L'inscription via le QR de l'affiche ne crédite aucun achat. Un salarié habilité et connecté scanne le QR personnel de la carte puis confirme l'achat réellement payé. **1 achat éligible = 1 tampon ; 10 tampons = 1 récompense distincte ; le compteur repart à 0 ; plusieurs récompenses peuvent coexister ; le cadeau n'ajoute aucun tampon à sa consommation.** Il n'y a pas d'expiration automatique en V1.

### Inclus
- Pages de commerce, inscription/connexion OTP par e-mail, mes cartes, détails, QR personnel, code de secours, historique et récompenses.
- Scan mobile, validation explicite des achats, utilisation unique des cadeaux, solution de saisie du code en l'absence de caméra.
- Espace gérant : salariés invités/révoqués, sessions, statistiques, historique, exports limités au commerce, correction stricte du dernier achat.
- Super administration Art Vision : commerces, gérants, branding, règles initiales, états (préparation/actif/suspendu/fermé), exports des QR d'inscription PNG/SVG, affiche A5, audit support.
- PWA installable facultativement et utilisable sans installation, interface française, mobile 360 px, HTTPS.
- Tests obligatoires T01–T16, sauvegardes/restauration, documentation, CI/CD, monitoring.

### Exclus de la V1 (ne pas implémenter)
Apple/Google Wallet, NFC, app native, points proportionnels au montant, intégration de caisse/paiement, facturation automatique des abonnements, marketing publicitaire, validation hors ligne, rotation automatique des QR, modification libre du seuil après activation.

## 2. Stack conseillée (choix du développeur, pas une exigence explicite des PDF)

| Couche | Technologie | Raison |
|---|---|---|
| Web | Next.js App Router, React, TypeScript | Pages publiques, espace client, salarié, gérant, admin ; PWA SEO-ready |
| Design | Tailwind CSS, shadcn/ui, composants accessibles | UI cohérente et mobile-first, branding par commerce |
| API | NestJS, TypeScript, REST + OpenAPI | Isoler les règles métier, autorisation et validation |
| BDD | PostgreSQL + Prisma migrations | Transactions, contraintes, historique, verrouillage par carte |
| Auth | OTP e-mail, sessions opaques côté serveur en cookies protégés, MFA admin | Comptes récupérables, accès révocables |
| E-mail | Fournisseur SMTP/API configurable + adaptateur de développement | OTP, invitations, messages de service |
| Stockage | S3 compatible/MinIO si nécessaire | Logos, QR générés à la demande et fichiers |
| Infrastructure | Docker Compose, reverse proxy HTTPS, staging distinct, sauvegardes chiffrées | Déploiement et exploitation documentés |
| Qualité | Jest/Vitest, Supertest, Playwright, CI | Recette automatisée et anti-régressions |
| Observabilité | Logs structurés + monitoring de santé et erreurs | Traces des actions, incidents et suivi SLO |

**Principe :** commencer avec une architecture modulaire monorepo simple, sans Kafka, microservices ou Redis obligatoires. Ajouter Redis uniquement si le dimensionnement/anti-abus le justifie. Ne pas utiliser Redis comme source de vérité pour le solde.

## 3. Architecture de référence

```text
apps/
  web/                  Next.js : site public + PWA + 4 espaces
  api/                  NestJS : REST + auth + métiers + exports
packages/
  contracts/            Schémas/types dérivés de l'API OpenAPI
  ui/                   Composants réutilisables, si cela simplifie réellement
infra/
  docker-compose.yml
  reverse-proxy/
  backups/
docs/
  00-requirements-matrix.md
  01-architecture.md
  02-data-model.md
  03-api.md
  04-security.md
  05-runbook.md
  06-test-plan.md
  07-decisions.md
```

**Flux :** navigateur HTTPS → API authentifiée → contrôle serveur de la session et du tenant → transaction PostgreSQL → résultat confirmé. Un QR personnel est un **identifiant opaque**, pas une preuve d'identité ni une permission ; scanner ne modifie jamais le solde.

## 4. Modèle de données proposé

- `users` : id, email normalisé unique, email_verified_at, prénom facultatif, état.
- `otp_challenges` : id, email, hash du code, expiry, attempts, consumed_at, request metadata ; jamais de code brut persistant.
- `sessions` : id/secret hash, user_id, expiration, révocation, appareils/last_seen ; cookie HttpOnly/Secure/SameSite, CSRF.
- `merchants` : id, slug unique, nom, logo, couleurs, timezone, offre, conditions, status `PREPARATION|ACTIVE|SUSPENDED|CLOSED`.
- `loyalty_programs` : merchant_id unique, threshold (=10 pour le pilote), reward_label, eligibility_text, rules_version, activated_at. Règles figées après activation sans migration explicite.
- `memberships` : user_id, merchant_id, rôle `STAFF|MANAGER`, invitation/status, revoked_at ; unique par couple ; super-admin séparé au niveau plateforme.
- `loyalty_cards` : id, user_id, merchant_id, program_id, token aléatoire opaque, code de secours non devinable, `stamp_count`, version ; unique `(user_id, merchant_id)` ; jamais de duplicata par rescannage.
- `loyalty_operations` : id, card_id, merchant_id, actor_user_id, type `PURCHASE|PURCHASE_REVERSAL|REWARD_REDEMPTION`, sequence, stamps_before/after, reward_id éventuel, `idempotency_key`, `reason`, `reverses_operation_id`, created_at.
- `rewards` : id, merchant_id, card_id, source_operation_id unique, status `AVAILABLE|REDEEMED|CANCELLED`, redeemed_by/at.
- `idempotency_requests` : tenant/action/key unique, actor, empreinte du payload, statut, réponse confirmée, created_at. Une même clé avec payload différent doit être refusée.
- `invitations`, `audit_logs`, `service_notifications` facultatif ; tous les objets tenant portent `merchant_id`.

Ajouter indexes, unique constraints, foreign keys composées lorsque utiles, contraintes de non-négativité, protection contre le rattachement de données à un mauvais établissement. Les horodatages sont stockés en UTC et affichés dans le fuseau du commerce. Préférer des écritures d'audit immuables ; ne pas effacer une opération pour la « corriger ».

## 5. Transactions critiques

### Ajouter un achat
1. Authentifier la session, vérifier le rôle salarié/gérant actif, le tenant déduit de la session et l'état `ACTIVE`.
2. Vérifier la clé d'idempotence et le hash de la requête ; renvoyer la réponse déjà committée si cette action a déjà abouti.
3. Dans une transaction SQL, verrouiller la ligne de la carte (`SELECT ... FOR UPDATE` ou mécanisme transactionnel rigoureusement équivalent), vérifier son tenant et son programme.
4. Incrémenter de 1 ; si le seuil est atteint, créer **dans la même transaction** la récompense `AVAILABLE`, remettre le compteur à zéro.
5. Enregistrer l'opération horodatée, son auteur, avant/après, la réponse idempotente ; committer atomiquement.
6. Sur perte réseau/timeout : afficher « Résultat à vérifier », interroger le statut de **la même clé**, ne pas créer une nouvelle clé pour retenter la même action.

### Utiliser une récompense
Verrouiller la récompense/ligne pertinente dans une transaction, vérifier la carte et le tenant, état `AVAILABLE`, effectuer une seule transition vers `REDEEMED`, tracer acteur/date/opération ; deux appels concurrentiels ne consomment qu'un cadeau. Ne pas changer les tampons.

### Corriger le dernier achat
Seul le gérant peut annuler le **dernier achat d'une carte s'il n'y a aucune opération ultérieure**, avec motif obligatoire, et si le cadeau éventuel est encore disponible. Effectuer une écriture `PURCHASE_REVERSAL` en transaction ; restaurer le compteur et annuler le cadeau non consommé s'il avait été créé au dixième achat. Une correction plus ancienne ou une récompense utilisée passe au support avec procédure explicite, jamais par mise à jour silencieuse.

## 6. Parcours et routes

### Public
`/` (présentation simple), `/c/[slug]` (page du programme), `/connexion`, `/aide`, `/confidentialite`, `/conditions`.

### Client
`/mes-cartes`, `/mes-cartes/[id]`, `/mes-cartes/[id]/historique`, `/compte`, `/installer`.

### Professionnels
`/pro/connexion`, `/pro/scanner`, `/pro/cartes/[id]`, `/pro/historique`; routes gérant : `/pro/equipe`, `/pro/statistiques`, `/pro/operations`, `/pro/exports`, `/pro/parametres`.

### Art Vision
`/admin/connexion`, `/admin/tableau-de-bord`, `/admin/commerces`, `/admin/commerces/nouveau`, `/admin/commerces/[id]`, `/admin/audit`, `/admin/support`.

### API REST indicative
- `POST /v1/auth/otp/request` ; `POST /v1/auth/otp/verify` ; `POST /v1/auth/logout` ; `GET /v1/me`.
- `GET /v1/public/merchants/:slug` ; `POST /v1/me/cards/join` ; `GET /v1/me/cards` ; `GET /v1/me/cards/:id`.
- `POST /v1/pro/cards/resolve` (QR/code) ; `POST /v1/pro/cards/:id/purchases` ; `GET /v1/pro/actions/:idempotencyKey` ; `POST /v1/pro/rewards/:id/redeem`.
- `POST /v1/manager/purchases/:id/reverse` ; `GET /v1/manager/stats` ; `GET /v1/manager/operations` ; `GET /v1/manager/export` ; endpoints équipe/invitations.
- `/v1/admin/merchants`, `/v1/admin/merchants/:id/status`, `/v1/admin/merchants/:id/poster`, `/v1/admin/audit`.

La spécification OpenAPI détermine précisément méthodes, entrées, sorties, codes d'erreur et politique d'autorisation ; les noms ci-dessus sont des propositions.

## 7. UX / identité

- Interface **française** au lancement ; noms et visuels globaux provisoires tant qu'Art Vision n'a pas choisi marque/domaine.
- Client : grande carte numérique, dix ronds visibles + libellé textuel, QR à contraste élevé et marge blanche, code de secours, cadeaux distincts et historique.
- Salarié : scanner pleine largeur, retour caméra, bouton « Ajouter un achat » déclenché seulement après vérification, confirmation forte pour un cadeau, erreurs explicites et saisie de secours.
- Gérant/admin : tableaux de bord lisibles, KPI séparés (inscriptions, achats, récompenses créées, utilisées), filtres, audit, tableaux exportables.
- Responsive 360/390/768/1280 px ; aucun défilement horizontal ; WCAG contrastes et états clavier/screen reader ; scanner via HTTPS avec fallback.
- PWA facultative : manifest + icônes fournies, explications iOS Safari/Android Chrome. Aucun solde non confirmé hors ligne ; ne jamais cacher la fausse réussite d'une opération.
- Démonstration « Café Jasmin » vert profond/crème/cuivre, inspirée du visuel du guide, sans réutiliser son QR fictif en production.

## 8. Sécurité et protection des données

- Isolation tenant vérifiée côté serveur et en base : ne jamais accepter `merchant_id` du navigateur comme unique preuve d'autorisation ; forcer la correspondance entre cartes, membres, récompenses et opérations.
- OTP : 10 min, 5 essais, renvoi après 60 s, limites par adresse et origine, nouveau code invalide anciens codes, réponse neutre quant à l'existence d'un compte.
- Sessions révoquées effectivement dès révocation d'un salarié, cookies sécurisés, protection CSRF, changements d'état audités, MFA pour Art Vision.
- QR personnel : jeton opaque non prévisible, sans e-mail/solde ; lecture publique n'expose pas la carte. Le QR d'affiche pointe uniquement vers la page d'inscription stable du commerce.
- Défense XSS, injection SQL, IDOR, brute-force, CSRF, formulaire export CSV injection, CORS restreint, sécurité des uploads/logos, secrets hors dépôt et logs.
- Minimisation des données personnelles ; notice avant inscription ; séparation des e-mails de service et du marketing (marketing non inclus) ; demandes d'accès/suppression/anonymisation via procédure vérifiée.
- Avant la production : clarifier qui est responsable de traitement, pays d'hébergement, conservation des données/sauvegardes, traitements des cadeaux en fermeture, conditions du programme.

## 9. États des établissements

| État | Lecture | Nouvelle inscription | Achats/cadeaux | Gestion |
|---|---|---|---|---|
| Préparation | Vitrine de test, pas d'inscription réelle | Non | Tests seulement sur environnement distinct | Paramétrage |
| Actif | Oui | Oui | Oui | Exploitation |
| Suspendu | Oui | Non | Non | Support et consultation sans effacement |
| Fermé | Page d'explication et sortie | Non | Non | Conservation/effacement selon politique |

## 10. Plan de livraison proposé (jalons, pas délais contractuels)

| Phase | Livrable vérifiable | Gate de validation |
|---|---|---|
| P0. Analyse | Matrice d'exigences PDF, questions bloquantes, ADR, wireframes | Pas de divergence du cahier |
| P1. Fondations | Monorepo, Docker, PostgreSQL, migrations, schéma, CI, design system | `dev`, `build`, migrations fonctionnent |
| P2. Client | OTP, sessions, page commerce, inscription unique, mes cartes, PWA | T01, T02, T11, T12, T16 |
| P3. Fidélité | Scan, QR/code, tampon/récompense, idempotence, corrections | T03–T08, T13, T14 |
| P4. Professionnel | Accès nominatif, équipe, stats, exports, multi-tenant | T09, T10, isolation des exports |
| P5. Art Vision | Commerces, état service, branding, QR PNG/SVG, affiche A5, audit | Démonstration 2 commerces isolés |
| P6. Production | E2E, restauration, staging, monitoring, guide d'exploitation | T01–T16 + T15 + tests physiques iOS/Android |
| P7. Pilote | Café réel avec staff formé, recette et observations | Validation du pilote avant ouverture commerciale |

## 11. Critères de succès et exploitation

- Tests obligatoires **T01 à T16** prouvés par rapports ; stress test concurrence, isolation de deux commerces, OTP abus et vol de session.
- Dimensionnement initial proposé par le client : **10 commerces, 5 000 cartes, 30 sessions professionnelles simultanées**.
- Cible indicative du client : validation serveur **P95 < 2 s** (hors réseau mobile et e-mail).
- Cibles de continuité **à chiffrer** : perte de données maximale 1 h (RPO) ; remise en service en 4 h (RTO). Ne pas les promettre sans infrastructure et test de restauration.
- Environnements production et test séparés ; migrations versionnées et réversibilité documentée ; sauvegardes chiffrées ; essai de restauration avant pilote.
- Art Vision garde le contrôle du dépôt, domaine, hébergement et compte e-mail. Pas de secrets commités dans Git.

## 12. Arbitrages à obtenir d'Art Vision avant le lancement

1. Nom définitif, domaine, logo et icône de la plateforme.
2. Premier commerce pilote, offre et règles d'éligibilité exactes, conditions affichées au client.
3. Conditions contractuelles pour statut suspendu/fermé, politique des récompenses en fermeture.
4. Pays d'hébergement, prestataire e-mail, responsable de traitement, règles de confidentialité et durée de conservation.
5. Politique de changement d'e-mail et récupération, durée des sessions, modalités MFA admin.
6. Frais de mise en place, abonnement et modalités de suivi manuel (hors plateforme V1).
7. Hébergeur, sauvegardes et capacité réelle pour contractualiser RPO/RTO et maintenance.

**À ne pas présenter comme validé :** budget, délai, fournisseur, règles légales finales, niveau de service garanti. Ces points ne sont pas fixés dans les PDF.

## 13. Politique d’utilisation des skills Claude Code (ajout au plan)

Le propriétaire souhaite pouvoir combiner trois skills d’interface. **Ils peuvent coexister dans une session** et le terminal interactif Claude Code sait invoquer plusieurs skills ; toutefois, utiliser simultanément trois guides de direction artistique souvent redondants peut créer une UI incohérente.

1. **Design principal :** lire le `SKILL.md` du premier skill effectivement sélectionné ; s’en servir pour établir une seule direction visuelle documentée et un design system.
2. **Design / UX complémentaire :** charger le deuxième aux étapes de construction des écrans sensibles (carte QR, scanner, mobile, formulaires) si sa spécialité est distincte ; suivre la direction principale en cas de conflit esthétique.
3. **Audit ciblé :** charger le troisième lors de la revue responsive/accessibilité ou de l’optimisation React selon son contenu réel, sans le laisser changer les règles métier.

Skills reconnus publiquement comme utiles pour une application Next.js : `frontend-design` (Anthropic, direction visuelle originale), `ui-ux-pro-max` (design system/UX), `web-design-guidelines` (audit UX/accessibilité) et `vercel-react-best-practices` (performance React). **Ce sont des candidats à vérifier dans les captures et l’installation effective ; ne pas prétendre qu’ils sont tous fournis ou installés.** Lire les fichiers SKILL.md réels et documenter les choix dans `docs/SKILLS_USAGE.md`. Dans la hiérarchie des priorités, les exigences PDF, l’isolation multi-tenant, l’accessibilité et la sécurité priment toujours sur les préférences esthétiques.

Références :
- [Claude Code — Skills, plusieurs skills](https://code.claude.com/docs/en/skills)
- [Anthropic frontend-design](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md)
- [UI/UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/main/.claude/skills/ui-ux-pro-max/SKILL.md)
- [Vercel web-design-guidelines](https://github.com/vercel-labs/agent-skills/blob/main/skills/web-design-guidelines/SKILL.md)
- [Vercel react-best-practices](https://github.com/vercel-labs/agent-skills/blob/main/skills/react-best-practices/SKILL.md)

## 14. Références techniques externes utilisées pour le choix d'architecture

- OWASP Multi-Tenant Security Cheat Sheet : https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html
- PostgreSQL — row-level locking : https://www.postgresql.org/docs/18/explicit-locking.html
- MDN getUserMedia : https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia
- Next.js PWA guide : https://nextjs.org/docs/app/guides/progressive-web-apps
