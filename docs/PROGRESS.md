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
