# Déploiement VPS (démonstration) — état réel

**URL :** https://cartefidelite.187-53-136-225.sslip.io (nom `sslip.io` pointant sur l'IP du VPS ; un vrai domaine remplace simplement `PUBLIC_BASE_URL` + le `server_name` nginx + `certbot`).

## Architecture
```
Internet ─▶ nginx de l'hôte (TLS Let's Encrypt, bloc dédié à ce seul nom)
              ├─ /api/socket.io/ ─▶ 127.0.0.1:4510  API NestJS (WebSocket / Upgrade)
              └─ /               ─▶ 127.0.0.1:3510  Web Next.js ──(réseau Docker)──▶ API (/api/*)
Projet Docker « cartefidelite » : postgres (PAS de port publié) + migrate (one-shot) + api + web
```
- Le serveur héberge d'**autres applications de production** : rien n'a été modifié chez elles (nginx : un fichier ajouté `sites-available/cartefidelite.conf`, `nginx -t` avant rechargement).
- Fichiers sur le serveur (`/opt/cartefidelite`) : `src/` (code), `.env.production` (secrets, 600), `CREDENTIALS.txt` (comptes initiaux, 600), `secrets/backup.key`, `backups/`, `deploy.sh`, `backup.sh`, `restore.sh`.

## Opérations
| Action | Commande (sur le serveur) |
|---|---|
| Mise à jour | envoyer l'archive du code dans `/opt/cartefidelite/src.tgz`, relancer `setup.sh` (ré-extrait sans toucher aux secrets) puis `./deploy.sh` (sauvegarde → build → migrations → santé ; retour automatique aux images précédentes si KO) |
| Sauvegarde | `./backup.sh` — chiffrée AES-256, 14 jours, **cron 03:15** (`/etc/cron.d/cartefidelite-backup`) |
| Restauration | `./restore.sh /opt/cartefidelite/backups/<fichier>.enc` (confirmation `RESTAURER`) |
| Rollback applicatif | `docker tag cartefidelite-api:previous cartefidelite-api:latest` (idem web) puis `docker compose -p cartefidelite -f src/infra/docker-compose.vps.yml --env-file .env.production up -d --no-build` |
| Logs | `docker logs cartefidelite-api-1 --tail 100` |
| Vérification complète | `BASE_URL=… DEMO_PASSWORD=… ADMIN_PASSWORD=… node apps/api/scripts/live-check.js` |
| Retirer la démo | `docker exec -e ALLOW_DEMO_SEED=false …` n'est pas nécessaire : supprimer les commerces/comptes `is_demo = true` via un script d'administration (jamais de suppression de journal : les opérations sont immuables par triggers) |

## Éléments manquants / à décider (non inventés)
1. **SMTP** : non fourni. `ALLOW_DEV_MAIL=true` : les e-mails (liens « mot de passe oublié », invitations) ne sont **pas livrés**. À configurer : `MAIL_TRANSPORT=smtp`, `SMTP_HOST/PORT/USER/PASS`, `MAIL_FROM`, `ALLOW_DEV_MAIL=false`. Sans cela, créer/réinitialiser un mot de passe se fait via `seed.js admin` / intervention de l'opérateur.
2. **Domaine** : `sslip.io` est un nom technique, pas une marque. Fournir un domaine pour la mise en production.
3. **Pare-feu** : `ufw` était **inactif** sur ce serveur partagé (plusieurs applications publient des ports sur 0.0.0.0, p. ex. 3001, 3015, 3020, 3025, 3410, 8083). Je n'ai **pas** activé de pare-feu (risque de couper des applications existantes). À faire avec leur propriétaire : n'autoriser que 22/80/443, ou lier ces ports à 127.0.0.1.
4. **Accès SSH** : connexion root par mot de passe. Recommandé : clé SSH, désactiver le mot de passe, **changer le mot de passe root** (il a été transmis en clair dans une conversation).
5. **En-tête HSTS** non ajouté (à ajouter une fois le domaine définitif connu).
6. **Super Admin sans MFA** (décision du propriétaire) : voir `docs/SECURITY_AUTH.md` ; restreindre `/admin` par IP est fortement conseillé.
7. Adaptateur Redis Socket.IO : requis seulement avec plusieurs instances d'API (`docs/REALTIME.md`).
