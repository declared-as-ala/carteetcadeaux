# Progression

## État au 2026-11-21 (session 1)
- [x] **P0** Audit : PDF + plan lus ; matrice (`REQUIREMENTS_MATRIX.md`), décisions, architecture, modèle, API
- [x] **P1** Monorepo, PostgreSQL (Docker :5461), migrations + contraintes, seed 2 commerces, `.env.example`, CI (écrite)
- [x] **P2** Client : OTP, sessions, page commerce, inscription, Mes cartes, carte + QR, PWA, aide iOS/Android — T01, T02, T11, T12, T16 ✅
- [x] **P3** Moteur : achats idempotents/verrouillés, cadeaux, corrections, suspension — T03–T08, T13, T14 ✅ (+ UI scanner)
- [x] **P4** Gérant : invitations, révocation, sessions, stats, export, correction (API ✅ + UI) — T09, T10 ✅
- [x] **P5** Admin : CRUD, états, MFA, QR PNG/SVG, affiche A5, audit (API ✅ + UI) — UI admin non testée en E2E
- [~] **P6** Fiabilisation : E2E client/salarié ✅, T15 local ✅, charge locale ✅ ; **reste** : build prod web, images Docker, CI exécutée, staging, monitoring, audit a11y/perf, E2E gérant/admin
- [ ] **P7** Pilote : check-list terrain ci-dessous, à faire avec vrais appareils et un vrai commerce

Commits : voir `git log` (dépôt local initialisé dans ce dossier ; aucun remote, rien poussé).

## Prochaines étapes (ordre)
1. `pnpm --filter @av/web build` + corriger ; construire les images Docker ; exécuter la CI.
2. E2E Playwright gérant (équipe, révocation, correction, export) et admin (création, MFA, QR).
3. Upload de logo sécurisé (D-18) ; annotations OpenAPI complètes.
4. Réponses d'Art Vision : D-07, D-10, D-11, D-12, D-17, D-19.
5. Pilote terrain.

## Check-list pilote terrain (📱 non faite)
- [ ] iPhone/Safari : créer carte, QR lisible (écran), ajout écran d'accueil, caméra du salarié
- [ ] Android/Chrome : idem
- [ ] QR d'affiche imprimé A5 : lisible à 30 cm ; QR personnel scanné depuis l'écran
- [ ] 10 achats de test → cadeau → 2 tentatives d'utilisation (une seule acceptée)
- [ ] Double appui, caméra refusée, coupure réseau pendant l'envoi
- [ ] Deux commerces : aucun croisement ; salarié révoqué bloqué
- [ ] Restauration de sauvegarde sur l'hébergement réel
- [ ] Formation du personnel (limite : deux salariés / même achat réel)

## Blocages réels
Aucun technique. Décisions Art Vision en attente (`DECISIONS.md`). Skills `web-design-guidelines` et `vercel-react-best-practices` non installés. Extension navigateur Claude non connectée (captures faites via Playwright).

## Session 2 (2026-11-21) — état vérifié
- [x] Builds de production web + API OK ; images Docker API/web construites ; **staging conteneurisé** (`docs/STAGING.md`) fonctionnel en HTTPS (Caddy `tls internal`) avec Mailpit.
- [x] Upload de logo sécurisé (PNG/JPEG/WebP ≤ 512 Ko, signature vérifiée, SVG refusé) + aperçu UI ; testé API et E2E.
- [x] OpenAPI complète (`docs/openapi.json`, `/docs`) avec test de couverture des routes réelles.
- [x] E2E : 28 tests (client, salarié, gérant, super admin, réponse incertaine, axe-core WCAG 2.2 AA à 360/768/1280) exécutés contre le staging ; API : 75/75.
- [x] CI émulée localement (lockfile gelé, typecheck, tests, builds) ; **workflow GitHub jamais exécuté** (pas de `act`).
- [ ] Reste : fin de la passe E2E complète après le dernier correctif de test (manager.spec), `docs/UI_AUDIT.md`, TEST_REPORT à mettre à jour, tests iPhone/Android (`docs/PILOT_CHECKLIST.md`), audit Lighthouse/perf, Dockerfiles non « frozen-lockfile ».

## Version SaaS « Carte & Cadeaux » (18-19/12/2026)
Réalisée selon `prompt.txt` (8 phases). Points clés :
- **Bugs** : focus du formulaire « Nouveau commerce » (le `Dialog` reprenait le focus à chaque frappe) ; slug généré + vérifié, anciens slugs conservés (`merchant_slug_aliases`) ; accès gérant créé directement (mot de passe temporaire, changement imposé côté serveur) ; client connecté qui scanne un nouveau commerce : ajout direct sans doublon ; scanner (BarcodeDetector + repli jsQR réduit, QR d'affiche détecté, coupons) ; séries statistiques mal converties de fuseau (`AT TIME ZONE 'UTC' AT TIME ZONE tz`).
- **Sécurité** : 2FA retirée à la demande (e-mail + mot de passe uniquement) ; verrouillage + alertes e-mail ; sessions listables/révocables ; liens de vérification e-mail jamais utilisables pour changer un mot de passe ; alertes de volume anormal (`alert.*`) ; quota d'envoi Brevo (300/j, marketing plafonné à 200/j).
- **Super Admin** : tableau de bord (données réelles, devises séparées, encaissé vs MRR estimé), commerces (recherche/filtres/tri/pagination, notes, duplication, archivage), abonnements (offres, statuts, paiements manuels, factures, CSV, rappels, impayés), support (tickets + pièces jointes), demandes (contact, RGPD), audit filtrable + CSV, paramètres techniques.
- **Gérant** : éditeur visuel de carte (brouillon/publication, 5 états d'aperçu), supports A4/A5/A6/comptoir/carré/story (SVG/PNG/PDF), statistiques avancées (définitions publiées), clients, salariés, marketing (campagnes, automatisations, coupons, consentement), abonnement, support, démarrage guidé.
- **Site** : accueil, tarifs (offres admin, aucun prix inventé), démo isolée, 11 pages secteurs, FAQ, contact, documents juridiques paramétrables, inscription autonome ; FR/EN/AR (RTL) ; SEO (sitemap, robots, canonical, OG, JSON-LD, noindex des espaces privés).
- **Tests** : API 114 tests (dont `test/saas.test.ts`, 20 nouveaux), E2E `e2e/tests/saas.spec.ts` + captures `e2e/screenshots/v2`.
- **Déploiement** : `infra/carteetcadeaux/deploy-release.sh` (sauvegarde complète, comptages avant/après, retour automatique).

## Version SaaS V3

- Tarifs et inscription lisent le catalogue public à la requête. L’image web transmet API_URL à l’exécution et le serveur vérifie l’offre, la devise et le tarif affiché.
- Le menu mobile présente l’essai dans le panneau et l’administration signale les devises historiques qui diffèrent du pays de facturation.
- WhatsApp commercial utilise contact.whatsapp et des messages localisés FR, EN et AR.
- Le catalogue et la validation des devis Art Vision imposent les options exclusives.
- Vérifications locales initiales : compilation Next réussie, 120 tests API réussis et 4 scénarios Playwright V3 réussis. Les contrôles physiques et la réception Brevo sont à effectuer.

## V4 (2026-12-23) — corrections d'audit, relances, codes promo, textes juridiques

- **Inscription** : le choix explicite (offre cliquée) l'emporte sur le brouillon ; pays, offre, devise, prix, URL et brouillon changent ensemble ; récapitulatif « dû pendant l'essai / puis » ; changement de prix = nouveau total + confirmation. Serveur : devise, pays, offre et prix revalidés avant toute création.
- **Mise en place** : une seule règle serveur (`setupState`) ; un commerce ACTIF n'est jamais « en préparation ».
- **Carte client / scanner** : un seul message de progression (singulier à 9/10), « Agrandir mon QR code » (plein écran, repli intégré), animation « cadeau gagné » une seule fois, scanner : lecture unique, son/vibration désactivables après confirmation serveur.
- **Statistiques** : taux de retour = clients revenus un autre jour ÷ clients actifs ; jours de visite ; inactifs = dernier achat valide ≥ 30 j (jours du fuseau du commerce) ; « jamais d'achat » ; audit lisible.
- **E-mails** : modèles éditables (plateforme et relance du commerce), 3 langues, aperçu mobile/ordinateur, brouillon/publication/restauration, test vers boîtes autorisées. Relance des clients inactifs (désactivée par défaut, une relance par période, reverification avant envoi, pause, historique).
- **Codes promo d'abonnement** (créés inactifs ; consommation atomique à la création de l'abonnement) ; **impression sur mesure** (dimensions + unité, 15 cm = 150 mm) ; **renvoi explicite de la notification de devis**.
- **Textes juridiques** : brouillons générés sans rien inventer (« [À COMPLÉTER] »), liste des informations manquantes, publication explicite et versionnée.
- **Correctif important** : l'enregistrement des paramètres du Super Admin échouait dès qu'un champ était vide (zod 4 : `record` exhaustif) → `partialRecord`.
- Migration additive `20261223000100_v4_templates_promo_legal` (5 tables, 3 colonnes). Retour arrière : voir l'en-tête du fichier SQL.

## V6 (2026-12-24) — service depuis la liste, messages, formules 3/12 mois, paiements, affiche, parrainage, revenus

- **Service depuis la liste** : recherche (prénom / fin de référence) limitée au commerce, homonymes signalés, fiche professionnelle sans QR ni coordonnées ; achat confirmé avec contrôle du solde affiché (`SOLDE_MODIFIE`), même service atomique et idempotent que le scanner ; salarié habilité explicitement (`can_serve_from_list`) ; remise d'un cadeau depuis la liste = QR ou code de secours exigé ; source (liste / caméra / secours) journalisée.
- **Messages** : message à une ou plusieurs cartes (segment `CARDS`, consentement et plafonds inchangés), canaux Messagerie / E-mail / E-mail + messagerie, six modèles personnalisables × 3 langues, variables réelles (jamais d'échéance inventée), aperçu, test, programmation dans le fuseau du commerce, relance d'inactivité unifiée (15/30/45/60 j ou personnalisé, un seul traitement).
- **Formules** : 3 mois (60 DT / 60 €) et 12 mois (200 DT / 200 €), 7 jours d'essai, mois calendaires (fins de mois, bissextiles, fuseau, heure d'été), règlement avant ouverture, renouvellement à la fin des droits, aucun second essai ; codes promo par mensualité (trimestre : 50 DT) et refusés sur l'annuel sauf autorisation explicite. Offres mensuelles historiques masquées de la vitrine, contrats inchangés.
- **Paiements** : moyens par pays (D17, virement, versement, mandat ; virement Europe), visibles seulement activés + approuvés + complets ; référence unique ; déclaration + justificatif PDF/JPG/PNG privé ; rapprochement par le Super Admin ; une validation par échéance (index unique partiel + verrou) ; partiel refusé, excédent signalé ; reçu. **PayPal : non livré** (intégration officielle à faire, jamais proposé).
- **Affiche Ticket fidélité** unique, palette propre au commerce (fond + accent), contraste contrôlé, QR noir sur blanc, aperçu entier (object-contain), SVG gelé dans les demandes de devis.
- **Parrainage** (un mois au premier règlement validé du filleul, unicité en base), **revenus** (DT et € séparés, export concordant), **rappels d'expiration** configurables et dédupliqués.
- Migrations additives : `20261224000100_v6_payments_referral`, `…0200_promo_allow_annual`, `…0300_serve_from_list`, `…0400_messaging`. Seed : `node dist/seed.js plans-v6 --apply` (crée les 4 formules, retire les mensuelles de la vitrine).
