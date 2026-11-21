# API REST (v1)

OpenAPI interactif (hors production) : `GET http://localhost:4000/docs`. Les routes ci-dessous font foi ; **les schémas détaillés d'entrée/sortie OpenAPI ne sont pas encore annotés** (⬜ — la page `/docs` ne liste que les routes).

Conventions : cookie `av_session` (HttpOnly) ; toute écriture authentifiée exige `X-CSRF-Token` (valeur obtenue via `GET /v1/me` ou la réponse de `otp/verify`). Erreurs : `{ code, message, … }` (codes stables, messages français). Les écritures de solde exigent `Idempotency-Key` (8–128 car.).

| Méthode & route | Accès | Rôle |
|---|---|---|
| `POST /v1/auth/otp/request` | public | Demande OTP (réponse neutre, 202 ; 429 si < 60 s / plafonds) |
| `POST /v1/auth/otp/verify` `{email,code,space,firstName?}` | public | Ouvre une session `client` / `pro` / `admin` |
| `POST /v1/auth/logout` · `GET /v1/me` | session | Déconnexion · identité + contexte |
| `GET /v1/public/merchants/:slug` | public | Page commerce (aucune donnée client) |
| `POST /v1/me/cards/join` `{slug}` | client | Crée la carte (0 tampon) ou renvoie l'existante |
| `GET /v1/me/cards` · `GET /v1/me/cards/:id` | client | Ses cartes uniquement |
| `POST /v1/me/data-requests` `{kind}` | client | Demande accès/fermeture (tracée) |
| `POST /v1/pro/cards/resolve` `{qr|code}` | salarié+ | Résout QR/code **dans son commerce** (aucune écriture) |
| `GET /v1/pro/cards/:id` | salarié+ | Vue limitée |
| `POST /v1/pro/cards/:id/purchases` | salarié+ | Ajoute un achat (idempotent) |
| `POST /v1/pro/rewards/:id/redeem` | salarié+ | Utilise un cadeau (usage unique) |
| `GET /v1/pro/actions/:key` | salarié+ | Statut confirmé d'une clé (`CONFIRMED`/`UNKNOWN`) |
| `GET /v1/pro/history` · `POST /v1/pro/switch-merchant` | salarié+ | Historique récent · contexte |
| `GET/POST/DELETE /v1/manager/team, invitations, members/:id, members/:id/sessions/revoke` | gérant | Équipe, révocation immédiate |
| `GET /v1/manager/stats?from&to` · `GET /v1/manager/operations` · `GET /v1/manager/export.csv` | gérant | KPI, historique, export |
| `POST /v1/manager/operations/:id/reverse` `{reason}` | gérant | Annule le dernier achat (compensation) |
| `POST /v1/admin/mfa/enroll|verify` | admin (pré-MFA) | TOTP |
| `GET/POST/PATCH /v1/admin/merchants[/:id]`, `POST …/status`, `POST …/invitations` | admin+MFA | Commerces, états, gérant |
| `GET /v1/admin/merchants/:id/qr.png|qr.svg|poster.svg` | admin+MFA | QR public et affiche A5 |
| `GET /v1/admin/audit` | admin+MFA | Journal d'audit |

Codes d'erreur métier principaux : `SESSION_EXPIREE` 401, `ACCES_REFUSE` 403, `CSRF_INVALIDE` 403, `CARTE_INCONNUE` 404, `AUTRE_COMMERCE` 409, `CADEAU_DEJA_UTILISE` 409, `COMMERCE_NON_ACTIF` 403, `CLE_IDEMPOTENCE_CONFLIT` 409, `CORRECTION_NON_DERNIERE` / `CORRECTION_CADEAU_UTILISE` 409, `TROP_DE_DEMANDES` 429, `CODE_INVALIDE` 400.
