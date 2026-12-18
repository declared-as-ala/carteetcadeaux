# Production : carteetcadeaux.com

Serveur partagé `server-artvision` (89.234.183.236, Ubuntu 26.04). Il héberge aussi art-visions.fr et art-visions.tn :
**rien n'est modifié chez eux** hors l'ajout d'un bloc dans le Caddyfile.

## Architecture
```
Visiteur ─▶ Cloudflare ─▶ Caddy existant (conteneur « proxy », 80/443, certificats Let's Encrypt)
                              ├─ /api/socket.io/*  ─▶ carteetcadeaux-api:4000   (WebSocket temps réel)
                              └─ le reste          ─▶ carteetcadeaux-web:3000   (Next.js ─▶ API via /api/*)
Projet compose « carteetcadeaux » (/srv/carteetcadeaux) :
  cc-postgres (réseau interne uniquement) · cc-migrate (one-shot) · cc-api + cc-web (réseau interne + réseau externe « web »)
  Aucun port publié sur l'hôte. Limites : api/web 768 Mo / 1,5 CPU, postgres 512 Mo. Logs json-file 10 Mo × 5.
```
- Secrets : `/srv/carteetcadeaux/.env` (600). Comptes initiaux : `/srv/carteetcadeaux/CREDENTIALS.txt` (600) — à transmettre puis supprimer.
- IP réelle du visiteur (limitation de débit) : le bloc Caddy pose `X-Client-Ip` (CF-Connecting-IP seulement si la requête vient d'une plage Cloudflare officielle, sinon l'adresse TCP ; toute valeur envoyée par le client est écrasée). L'API la lit via `CLIENT_IP_HEADER=x-client-ip`. Testé : valeurs falsifiées ignorées.
- Fichiers dans le dépôt : `infra/carteetcadeaux/compose.yml`, `Caddyfile.snippet`, `backup.sh`.

## Opérations
| Action | Commande (sur le serveur) |
|---|---|
| Mettre à jour | envoyer `git archive` dans `/srv/carteetcadeaux/src.tgz`, puis `bash setup.sh && docker compose up -d --build` (les migrations s'appliquent via `cc-migrate`) |
| État | `cd /srv/carteetcadeaux && docker compose ps` |
| Logs | `docker logs carteetcadeaux-api --tail 100` |
| Sauvegarde | automatique 03:40 (`/etc/cron.d/carteetcadeaux`) → `/srv/backups/carteetcadeaux`, 7 jours ; manuelle : `./backup.sh` |
| Restaurer | `gunzip -c <fichier.sql.gz> \| docker exec -i carteetcadeaux-postgres psql -U cc -d carteetcadeaux` |
| Comptes démo | `docker exec -e DEMO_PASSWORD=... carteetcadeaux-api node apps/api/dist/seed.js demo` (idempotent, `is_demo = true`) |

## Retour arrière (n'affecte que Carte et Cadeaux)
1. Caddyfile : restaurer la copie d'avant l'ajout, **en place** (même inode) puis recharger :
   `cat /srv/art-visions/proxy/Caddyfile.bak-20261218-114606 > /srv/art-visions/proxy/Caddyfile`
   `docker exec proxy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile && docker exec proxy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile`
2. `cd /srv/carteetcadeaux && docker compose down` (garde le volume `carteetcadeaux_cc_pgdata` ; ajouter `-v` seulement pour tout effacer).
3. `rm /etc/cron.d/carteetcadeaux`.

## Reste à faire
- **SMTP** : non configuré (`MAIL_TRANSPORT=dev`) ⇒ « mot de passe oublié » et invitations n'envoient pas d'e-mail. Renseigner `MAIL_TRANSPORT=smtp`, `SMTP_*`, `MAIL_FROM`, `ALLOW_DEV_MAIL=false` dans `.env`, puis `docker compose up -d`.
- **DNS e-mail** : l'enregistrement MX pointe vers `carteetcadeaux.com`, qui est proxifié par Cloudflare (le courrier ne traverse pas le proxy) ; `mail.` et `ftp.` sont aussi proxifiés. À revoir avec le fournisseur de messagerie.
- Super Admin sans second facteur (voir `docs/SECURITY_AUTH.md`).
