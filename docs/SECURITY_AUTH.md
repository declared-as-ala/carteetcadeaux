# Authentification : e-mail + mot de passe (sans OTP, sans MFA)

Décision du propriétaire : **connexion par e-mail et mot de passe uniquement**, pour les quatre profils (Super Admin, gérant, salarié, client). L'OTP de connexion et l'authentification TOTP (Google Authenticator) ont été **supprimés** (code, endpoints, table `otp_challenges`, colonnes `totp_*`, dépendances de test).

## Ce qui est en place
| Mesure | Détail |
|---|---|
| Hachage | **Argon2id** (`@node-rs/argon2`, 19 MiB, 2 passes, 1 voie — paramètres OWASP), sel intégré. Aucun mot de passe en clair, jamais renvoyé ni journalisé. |
| Politique | ≥ 10 caractères (≥ 12 pour le Super Admin), ≤ 128 ; refus des mots de passe courants, répétitifs ou contenant l'identifiant e-mail. |
| Anti force brute | Limite par origine (40 essais / 10 min) **et** par e-mail (12 / 15 min, valable pour les comptes inconnus), **verrouillage du compte 15 min après 5 échecs**, vérification à temps constant (hash factice pour les comptes inconnus), messages d'erreur identiques. |
| Réinitialisation | Lien **à usage unique**, 30 min (72 h pour une première définition/invitation), jeton aléatoire 256 bits dont seul le **SHA-256** est stocké ; un seul lien valide à la fois ; usage atomique (un seul gagnant en concurrence) ; ferme **toutes** les sessions ; réponse « mot de passe oublié » toujours neutre. |
| Nouveaux comptes | Invitation gérant/salarié = lien de définition du mot de passe ; **le rôle n'est accordé que par ce lien** (preuve de possession de l'e-mail) ou à un compte dont l'e-mail est déjà vérifié. S'inscrire avec l'e-mail d'un invité ne donne aucun rôle (testé). |
| Comptes existants | Migration sans perte : utilisateurs, cartes, achats, cadeaux conservés ; les comptes sans mot de passe en reçoivent un lien (à la première tentative de connexion ou via « mot de passe oublié »). |
| Sessions | Cookie `av_session` HttpOnly, SameSite=Lax, Secure en production, jeton haché en base ; TTL client 30 j, pro 12 h, admin 2 h ; CSRF sur toute écriture ; droits recalculés à chaque requête ; révocation immédiate. |
| Audit | `auth.registered`, `auth.login_failed`, `auth.account_locked`, `auth.admin_login`, `auth.pro_login`, `auth.password_reset_requested`, `auth.password_reset`, `auth.password_set`, `auth.password_changed`, `auth.admin_denied`. Aucune donnée secrète (testé : ni hash ni mot de passe dans le journal). |
| Admin initial | `node dist/seed.js admin` : mot de passe fourni par l'environnement (`ADMIN_INITIAL_PASSWORD`, changement exigé) **ou** lien à usage unique affiché une seule fois à l'opérateur. Rien n'est écrit dans Git. |

## Risques résiduels (à connaître)
1. **Le Super Admin n'a plus de second facteur.** Un mot de passe volé ou deviné (hameçonnage, réutilisation, fuite ailleurs) donne un accès total à la plateforme (tous les commerces). Compensations en place : 12 caractères minimum, Argon2id, verrouillage, limitation de débit, session de 2 h, journal d'audit. **Recommandations fortes :** mot de passe long, unique, géré par un gestionnaire ; restreindre l'accès à `/admin` par adresse IP au niveau du reverse proxy (nginx `allow`/`deny`) ; surveiller `auth.login_failed` / `auth.admin_login` ; réintroduire un second facteur (clés de sécurité WebAuthn) avant une exploitation à grande échelle.
2. **Inscription client sans vérification d'e-mail.** Un client peut créer un compte avec l'adresse d'un tiers. Impact limité (aucune donnée sensible, pas de rôle), mais cet e-mail « occupé » empêche le vrai propriétaire de s'inscrire : il passe alors par « mot de passe oublié » (le lien prouve la possession). Une vérification par lien à l'inscription est envisageable.
3. **E-mail sortant.** Les liens de définition/réinitialisation exigent un **SMTP réel** en production. Sans SMTP configuré, aucun lien n'est livré (voir `docs/DEPLOY_VPS.md`).
4. **Énumération de comptes** : l'inscription répond « compte existant » (nécessaire à l'UX) ; elle est limitée à 10 essais/heure/origine. Connexion et « mot de passe oublié » sont neutres.
5. Le jeton de réinitialisation voyage dans l'URL du lien e-mail (historique du navigateur, journaux de proxy). Il est à usage unique et expire vite ; l'application envoie `Referrer-Policy: strict-origin-when-cross-origin`.
