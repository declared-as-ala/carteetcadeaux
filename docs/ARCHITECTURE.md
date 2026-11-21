# Architecture

```
Navigateur (iPhone/Android/desktop)
   │ HTTPS, même origine
   ▼
Reverse proxy TLS (Caddy, infra/)  ──►  Next.js 15 (apps/web)  ──/api/* réécrit──►  NestJS (apps/api)  ──►  PostgreSQL 16
                                                                                         │
                                                                                         └─► SMTP (prod) | capture locale (dev)
```

- **Serveur = source de vérité** : soldes, cadeaux et journal sont en PostgreSQL ; le navigateur ne stocke aucun solde.
- **Pas de microservices, Kafka ni Redis** (D-03). Limites de débit en base.
- **Contexte commerce** dérivé côté serveur : `AuthGuard` recharge la session **et** l'adhésion `merchant_memberships` à chaque requête (révocation immédiate).
- **Moteur** `apps/api/src/loyalty/engine.service.ts` : achat / cadeau / correction ; une transaction Prisma, verrou `FOR UPDATE` sur la carte, `FOR SHARE` sur le commerce, réponse idempotente persistée dans la même transaction.
- **Espaces** : public + client (`/`, `/c/[slug]`, `/connexion`, `/mes-cartes[/id]`, `/aide`, `/confidentialite`) ; salarié/gérant (`/pro/*`) ; super admin (`/admin/*`).
- **Extensibilité sans gonfler la V1** : `rules_version` + trigger de verrouillage (migration explicite), enum d'opérations extensible, adaptateur e-mail, séparation `actionScope` d'idempotence.

Routes web : voir `apps/web/src/app`. API : `docs/API.md`.
