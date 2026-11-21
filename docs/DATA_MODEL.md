# Modèle de données

Source : `apps/api/prisma/schema.prisma` + `prisma/migrations/*` (la migration `…_constraints` ajoute CHECK et triggers, non exprimables en Prisma).
⚠️ Ne pas utiliser `prisma migrate dev` pour « réconcilier » : déployer avec `prisma migrate deploy`.

Tables : `users`, `otp_challenges`, `rate_limit_events`, `sessions`, `merchants`, `loyalty_programs`, `merchant_memberships`, `invitations`, `loyalty_cards`, `loyalty_operations`, `rewards`, `idempotency_requests`, `audit_logs`.

## Contraintes clés
| Garantie | Mécanisme |
|---|---|
| E-mail unique | `users.normalized_email UNIQUE` |
| Une carte par (client, commerce) | `UNIQUE(user_id, merchant_id)` |
| Cohérence carte/commerce/programme | FK composite `(program_id, merchant_id) → loyalty_programs(id, merchant_id)` |
| Cohérence opération/carte/commerce | FK composite `(card_id, merchant_id) → loyalty_cards(id, merchant_id)` |
| Cohérence récompense/carte/commerce/opération | FK composites + trigger `av_reward_card_match` |
| Un cadeau par opération source | `rewards.source_operation_id UNIQUE` |
| Idempotence | `UNIQUE(merchant_id, key, action_scope)` sur `idempotency_requests` ; `UNIQUE(merchant_id, idempotency_key, type)` sur opérations |
| Pas de solde négatif | `CHECK stamp_count >= 0`, soldes d'opération ≥ 0 |
| Journal immuable | triggers `UPDATE/DELETE` interdits sur `loyalty_operations`, `audit_logs`, `idempotency_requests` |
| Cadeau : transitions | trigger `av_reward_guard` : seul `AVAILABLE → REDEEMED/CANCELLED`, jamais de suppression |
| Carte : identité figée | trigger `av_card_guard` |
| Règles d'un programme actif | trigger `av_program_guard` (seuil/version/activation figés ; procédure `SET LOCAL av.allow_rules_migration='on'` réservée à une migration explicite) |
| Séquence d'opérations par carte | `UNIQUE(card_id, seq)`, `loyalty_cards.op_seq` |
| Correction | `chk_reversal_reason` : motif ≥ 3 car. + opération annulée référencée (`reverses_operation_id UNIQUE`) |

Dates en UTC (`timestamp`), affichées dans `merchants.timezone`. Jetons : `qr_token` 24 octets CSPRNG (base64url), code de secours 10 car. (≈ 50 bits).
