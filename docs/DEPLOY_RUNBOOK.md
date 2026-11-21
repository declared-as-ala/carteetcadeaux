# Runbook : installation, déploiement, sauvegarde, support

## 1. Local
```bash
docker compose up -d postgres                    # PostgreSQL sur :5461
cp .env.example apps/api/.env                    # adapter DATABASE_URL
pnpm install
pnpm --filter @av/api exec prisma generate
pnpm db:migrate && pnpm db:seed                  # 2 commerces de démo + admin@demo.test (MFA à enrôler)
pnpm dev:api    # :4000  (e-mails capturés dans apps/api/.dev-mails)
pnpm dev:web    # :3000
```
Comptes de démo (dev uniquement) : `salarie.jasmin@demo.test`, `gerant.jasmin@demo.test`, `salarie.ble@demo.test`, `gerant.ble@demo.test`, `admin@demo.test`, `client@demo.test` — le code OTP se lit dans `.dev-mails/`.

## 2. Staging / production (modèle : `infra/docker-compose.prod.yml`)
⚠️ **Non testé** (aucun hébergeur/domaine fourni). Ne pas publier en production sans accès et décision explicite d'Art Vision.
1. Variables d'environnement **sur le serveur** (jamais dans Git) : `APP_SECRET` (≥ 32 car.), `POSTGRES_*`, `PUBLIC_BASE_URL`, `SMTP_*`, `SITE_DOMAIN`.
2. `docker compose -f infra/docker-compose.prod.yml up -d --build`
3. Migrations : `docker compose exec api npx prisma migrate deploy` (avant de basculer le trafic).
4. Créer le super admin (une fois) : `UPDATE users SET is_platform_admin = true WHERE normalized_email = '…'` puis première connexion `/admin/connexion` (enrôlement MFA).
5. Staging **distinct** de la production (base, secrets, domaine).

## 3. Rollback
Application : redéployer l'image précédente. Base : les migrations sont **additives** ; avant toute migration, sauvegarder (§4). Un retour de schéma = restauration de la sauvegarde pré-migration (perte des écritures postérieures) — décision humaine.

## 4. Sauvegarde / restauration (T15 vérifié en local)
```bash
infra/backup.sh sauvegarde.dump              # pg_dump -Fc
# chiffrer avant stockage hors serveur, ex. : age -r <clé publique> sauvegarde.dump > sauvegarde.dump.age   (outil/clé : choix d'Art Vision)
infra/restore.sh sauvegarde.dump base_cible  # restaure dans une base CIBLE
infra/test-restore.sh                        # compare cartes/opérations/cadeaux/droits (T15)
```
RPO 1 h / RTO 4 h : **objectifs non garantis** ; exigent sauvegardes horaires + hébergement vérifié (⬜ D-19). Une restauration doit être répétée sur l'infrastructure réelle avant le pilote.

## 5. Révocation d'accès
Gérant : `/pro/equipe` → « Révoquer l'accès » (immédiat) ou « Fermer ses sessions ». Admin : invitation/révocation via `/admin/commerces/[id]`. Urgence SQL (tracer ensuite dans `audit_logs`) : `UPDATE merchant_memberships SET status='REVOKED', revoked_at=now() WHERE …; UPDATE sessions SET revoked_at=now() WHERE user_id=…;`

## 6. Corrections hors périmètre gérant (support documenté)
Cas : achat ancien, cadeau déjà utilisé. Jamais d'`UPDATE` direct. Procédure : (1) demande écrite du gérant, (2) vérification par Art Vision, (3) **opération de compensation** insérée par un script validé (nouvelle ligne `loyalty_operations` de type `PURCHASE_REVERSAL`, motif, auteur = compte support nominatif) dans une transaction avec verrou de la carte, (4) entrée `audit_logs`. Les triggers d'immuabilité empêchent toute modification de l'historique.

## 7. Demandes RGPD
Accès : export des cartes/opérations du compte après vérification par e-mail (OTP). Fermeture : informer des effets (perte des cartes/cadeaux), vérifier l'identité, puis `users.status='CLOSED'` + anonymisation de l'e-mail/prénom (politique et durées **à valider**, D-10).

## 8. Supervision (minimum)
Santé : `GET /v1/public/merchants/<slug>` (200) ; logs applicatifs sans PII ; alerter sur 5xx et sur `rate_limit_events` anormaux. ⬜ outil de monitoring à choisir.
