# Environnement staging

Staging **distinct** de la production : base, secrets et boîte mail de capture (Mailpit) séparés ; aucun e-mail réel ; données de démonstration. Défini dans `infra/docker-compose.staging.yml` (projet Compose `av-staging`).

## Démarrer / arrêter
```bash
docker compose -p av-staging -f infra/docker-compose.staging.yml up -d --build   # postgres, mailpit, migrate (prisma migrate deploy), api, web, proxy Caddy (TLS)
docker compose -p av-staging -f infra/docker-compose.staging.yml exec -T api sh -c "cd /repo/apps/api && node dist/seed.js"   # données de démo (ALLOW_DEMO_SEED=true en staging uniquement)
docker compose -p av-staging -f infra/docker-compose.staging.yml down            # (ajouter -v pour supprimer la base)
```
| Service | URL (hôte) |
|---|---|
| Application (HTTPS, certificat Caddy **interne**) | `https://localhost:8443` |
| Boîte de capture des e-mails (OTP) | `http://127.0.0.1:8026` |
| PostgreSQL staging | `127.0.0.1:5462` (utilisateur `av`, base `av_staging`) |

Variables (fichier `infra/staging.env`, **non commité**) : `STAGING_DB_PASSWORD`, `STAGING_APP_SECRET` (≥ 32 car.), `STAGING_BASE_URL`. Les valeurs par défaut du compose sont **réservées au local** ; les changer pour tout staging exposé.

L'API y tourne avec `NODE_ENV=production` (cookies `Secure`, e-mail SMTP obligatoire, pas de `/docs`) : le staging se comporte comme la production.

## Tester sur un vrai téléphone (la caméra exige HTTPS valide)
Le certificat `tls internal` n'est pas reconnu par un téléphone. Trois options, **aucune n'a été exécutée à ce jour** :
1. **Tunnel HTTPS** (le plus rapide) : `cloudflared tunnel --url https://localhost:8443 --no-tls-verify` (ou ngrok). Renseigner `STAGING_BASE_URL=https://<url-du-tunnel>` puis `up -d` pour que l'origine CORS/CSRF corresponde. Les données sont de démonstration ; l'URL est publique tant que le tunnel tourne.
2. **mkcert** : créer une CA locale, l'installer sur le téléphone (iOS : profil + « activer la confiance totale »), servir un certificat pour l'IP/nom du PC.
3. **Vrai staging hébergé** avec domaine (décision Art Vision : hébergeur, domaine — voir `DECISIONS.md` D-17/D-19).

Les OTP s'affichent dans Mailpit (`:8026`) : sur téléphone, lire le code depuis le PC.

## E2E contre le staging
```bash
cd e2e
E2E_BASE_URL=https://localhost:8443 E2E_MAILPIT=http://127.0.0.1:8026 \
E2E_DATABASE_URL=postgresql://av:staging_pw_change@localhost:5462/av_staging npx playwright test
```
(`E2E_DATABASE_URL` sert uniquement à remettre à zéro les limites OTP et l'enrôlement MFA du compte de démo.)

## Ce que le staging ne couvre pas
Hébergeur, domaine, certificat public, SMTP réel, sauvegardes chiffrées planifiées, supervision. Voir `PROGRESS.md`.
