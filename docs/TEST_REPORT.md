# Rapport de tests (exécutions réelles, 2026-11-21, Windows 11, Node 24, PostgreSQL 16 en Docker)

## Commandes exactes
```bash
docker compose up -d postgres
cd apps/api && npx vitest run                     # 71 tests, PostgreSQL réel (base av_test créée + migrée automatiquement)
pnpm typecheck                                    # api + web : 0 erreur
pnpm --filter @av/api build                       # tsc : OK
# E2E (API dev :4000 + web dev :3000 + seed chargé) :
cd e2e && npx playwright test                     # 8 tests, Chromium
infra/test-restore.sh                             # T15
```
Résultats : **API 71/71 ✅ (≈ 3 min)**, **E2E 8/8 ✅**, **T15 ✅** (empreintes identiques : cartes, opérations, cadeaux, droits).
`pnpm --filter @av/web build` (build de production) : **non exécuté** à ce jour (vérification par `tsc` + `next dev`).

## T01–T16
| Test | Résultat | Où |
|---|---|---|
| T01 inscription = 0 tampon | ✅ | `loyalty.test.ts`, E2E |
| T02 même client = même carte | ✅ | `loyalty.test.ts` |
| T03 progression 1→9, auteur, historique | ✅ | `loyalty.test.ts` |
| T04 10e achat = 0 + cadeau | ✅ | `loyalty.test.ts` |
| T05 24 achats = 4 + 2 | ✅ | `loyalty.test.ts` |
| T06 cadeau une seule fois (concurrent) | ✅ | `loyalty.test.ts` |
| T07 double clic / renvoi réseau | ✅ (6 requêtes simultanées même clé = +1) | `loyalty.test.ts`, E2E (dblclick UI) |
| T08 deux vrais achats simultanés = +2 | ✅ (aussi 25 simultanés) | `loyalty.test.ts` |
| T09 isolation lecture/écriture/export | ✅ | `security.test.ts` |
| T10 salarié révoqué | ✅ | `security.test.ts` |
| T11 OTP expiré/consommé | ✅ | `security.test.ts` |
| T12 nouveau téléphone | ✅ | `security.test.ts`, E2E |
| T13 caméra refusée / hors ligne | ✅ automatisé (caméra indisponible en Chromium headless ; offline simulé) · 📱 **caméra réelle iOS/Android à tester** | E2E |
| T14 correction + suspension | ✅ | `loyalty.test.ts` |
| T15 sauvegarde/restauration | ✅ en local (Docker) · ⬜ **à répéter sur l'infrastructure réelle** | `infra/test-restore.sh` |
| T16 OTP fréquence/essais | ✅ | `security.test.ts` |

## Charge indicative (`perf.test.ts`)
30 requêtes d'achat simultanées × 10 tours (300 achats, 30 cartes, 2 comptes), API+PostgreSQL sur la même machine, hors réseau mobile/e-mail : **p50 363 ms, p95 963 ms, max 1,09 s** (< 2 s). Mesure locale, **non représentative d'un hébergement réel**.

## Non couvert / à faire
- 📱 Tests physiques iPhone (Safari) et Android (Chrome) : scan QR réel (écran + affiche imprimée), ajout écran d'accueil.
- UI du cas « réponse incertaine » (statut de la même clé) : logique API testée ; parcours UI non automatisé.
- Audit WCAG outillé, Lighthouse, lecteur d'écran.
- E2E gérant et admin (UI) : couverts seulement côté API.
- CI GitHub Actions écrite, **jamais exécutée**. Images Docker : **jamais construites**.
