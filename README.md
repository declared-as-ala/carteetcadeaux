# Art Vision — Fidélité par QR code

Plateforme web multi-commerces (carte à tampons dans le navigateur). Sources de vérité : `docs/source/*.pdf` ; synthèse des exigences : `docs/REQUIREMENTS_MATRIX.md`.

**État :** V1 fonctionnelle en local, testée (API 71/71, E2E 8/8, restauration T15, charge locale). **Pas prête pour la production** : voir `docs/PROGRESS.md` et `docs/TEST_REPORT.md` (tests physiques iOS/Android, staging, décisions légales/commerciales en attente).

## Lancer en local
```bash
docker compose up -d postgres            # PostgreSQL :5461
cp .env.example apps/api/.env
pnpm install
pnpm --filter @av/api exec prisma generate
pnpm db:migrate && pnpm db:seed
pnpm dev:api &    # http://localhost:4000  (OpenAPI : /docs)
pnpm dev:web      # http://localhost:3000
```
Démo : `http://localhost:3000/c/cafe-jasmin` (client), `/pro/connexion` (`salarie.jasmin@demo.test`, `gerant.jasmin@demo.test`), `/admin/connexion` (`admin@demo.test`, MFA à enrôler). Les codes OTP sont écrits dans `apps/api/.dev-mails/` (aucun e-mail réel en dev). Pour tester sur téléphone, la caméra exige **HTTPS**.

## Tests
```bash
cd apps/api && npx vitest run     # PostgreSQL réel
cd e2e && npx playwright test     # API + web démarrés, seed chargé
infra/test-restore.sh             # T15
```
## Documentation
`docs/` : ARCHITECTURE, DATA_MODEL, API, SECURITY, DEPLOY_RUNBOOK, DECISIONS, SKILLS_USAGE, TEST_REPORT, PROGRESS.
