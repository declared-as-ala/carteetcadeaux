# Matrice des exigences

Sources : **CDC** = Cahier des charges (12 p.), **GUIDE** = Guide de fonctionnement (5 p.), **PLAN** = proposition technique (ne prime pas).
Statut : ✅ implémenté + testé automatiquement · 🟡 implémenté, test partiel/manuel · ⬜ non fait · 📱 test physique requis · ⚖️ décision client requise.

| # | Exigence | Source | Module | Test | Statut |
|---|---|---|---|---|---|
| R01 | Compte client unique par e-mail vérifié, e-mail normalisé unique | CDC p.2-3 | `auth.service`, `users.normalized_email UNIQUE` | security « e-mail normalisé » | ✅ |
| R02 | Une carte par couple (client, commerce), jamais de doublon | CDC p.2, GUIDE p.2 | `client.controller join`, `UNIQUE(user_id,merchant_id)` | T02 loyalty | ✅ |
| R03 | Page commerce publique stable (logo, nom, offre, conditions, 2 boutons) | CDC p.3 | web `/c/[slug]`, `GET /v1/public/merchants/:slug` | security « page publique », E2E | ✅ |
| R04 | OTP : 10 min, 5 essais, 60 s, limites e-mail + IP, haché, usage unique, réponse neutre | CDC p.3, p.8 | `auth.service` | T11, T16 (7 tests) | ✅ |
| R05 | Prénom facultatif ; pas de téléphone/naissance/adresse | CDC p.3 | `OtpFlow`, schéma | E2E T01 | ✅ |
| R06 | Carte : logo, 10 ronds, compteur textuel, QR, code de secours, cadeaux, historique, actions | CDC p.3 | `LoyaltyCard`, `/mes-cartes/[id]` | E2E T01 | ✅ |
| R07 | Session persistante, retour/récupération après changement de téléphone | CDC p.3, GUIDE p.2 | sessions 30 j, OTP | T12 | ✅ |
| R08 | Lien de bienvenue ≠ clé permanente | CDC p.3 | aucun lien magique (OTP seul) | revue | ✅ |
| R09 | Changement d'e-mail : nouvelle vérification + procédure de récupération documentée | CDC p.3 | non implémenté (procédure support) | — | ⬜ ⚖️ voir DECISIONS D-11 |
| R10 | Scan sans écriture ; achat = confirmation explicite ; bouton désactivé pendant l'envoi | CDC p.4 | `pro.controller`, scanner | « scan : aucune écriture », E2E | ✅ |
| R11 | Code de secours borné au commerce ; limitation d'essais | CDC p.4, p.10 | `pro.controller resolve` | T09 « anti-bruteforce », T13 | ✅ |
| R12 | Utiliser un cadeau (sélection, confirmation, une fois, sans tampon) | CDC p.4-5 | `engine.redeemReward` | T06 (4 tests) | ✅ |
| R13 | 1 achat = 1 tampon ; seuil → cadeau + compteur 0 dans la même transaction | CDC p.5 | `engine.addPurchase` | T03, T04 | ✅ |
| R14 | Cadeaux cumulables, 24 achats = 4 tampons + 2 cadeaux, sans expiration | CDC p.5 | `rewards` | T05 | ✅ |
| R15 | Date, auteur, UTC serveur, fuseau du commerce | CDC p.5 | `loyalty_operations`, `fmtDate` | stats/export (tz) | 🟡 |
| R16 | Idempotence : clé par intention, rejeu = même résultat, conflit si contenu différent | CDC p.6 | `idempotency_requests`, `engine.run` | T07 (6 tests) | ✅ |
| R17 | Verrou carte (`FOR UPDATE`), deux achats distincts = +2 | CDC p.6 | `engine.lockCard` | T08 (25 simultanés) | ✅ |
| R18 | Correction du dernier achat, motif, compensation, cadeau retiré s'il est disponible | CDC p.6 | `engine.reverseLastPurchase` | T14 (7 tests) | ✅ |
| R19 | Corrections anciennes / cadeau consommé = support documenté, jamais silencieux | CDC p.6 | refus 409 `support:true`; triggers d'immuabilité | T14, intégrité | ✅ procédure : DEPLOY_RUNBOOK §6 |
| R20 | Erreurs distinctes (carte inconnue, autre commerce, session, cadeau utilisé, réseau, incertain) | CDC p.6 | `errors.ts`, scanner | T09, E2E | ✅ |
| R21 | Réponse incertaine : interroger le statut de la même clé | CDC p.4, GUIDE p.3 | `GET /v1/pro/actions/:key`, scanner | « statut d'une action » (API) ; UI 🟡 | 🟡 |
| R22 | Limite explicite : deux salariés / même achat réel non détectable | CDC p.6 | documentée, aucune heuristique | SECURITY.md | ✅ |
| R23 | Rôles Client / Salarié / Gérant / Admin ; droits serveur à chaque requête | CDC p.2 | `AuthGuard` | T09, T10 | ✅ |
| R24 | Invitation nominative ; e-mail vérifié seul ≠ rôle pro ; révocation immédiate | CDC p.2 | `invitations`, guard | T10 (6 tests) | ✅ |
| R25 | Isolation commerces (lecture/écriture/export), IDOR, QR hors commerce | CDC p.2, p.7-8 | filtres `merchant_id` + FK composites | T09 (11 tests) | ✅ |
| R26 | QR personnel opaque, sans e-mail/solde, sans droit | CDC p.8 | `qrToken` 192 bits | « jeton opaque » | ✅ |
| R27 | Statistiques par période, 4 KPI distincts | CDC p.4 | `manager stats` | T09 stats | ✅ |
| R28 | Historique daté + auteur ; export CSV limité au commerce, anti-formules | CDC p.4, p.9 | `manager export.csv` | T09 export, injection | ✅ |
| R29 | Fermer sessions perdues | CDC p.4 | `members/:id/sessions/revoke` | T10 | ✅ |
| R30 | Admin : créer commerce, branding, offre, fuseau, gérant, seuil fixé avant activation | CDC p.4 | `admin.controller` | P5 tests | ✅ (logo : URL https ; upload ⬜) |
| R31 | États EN_PRÉPARATION/ACTIF/SUSPENDU/FERMÉ et comportements | CDC p.9 | `status`, `assertMerchantActive` | T14 suspendu, P5 | ✅ |
| R32 | QR d'inscription PNG + SVG + affiche A5 | CDC p.4 | `admin qr.png/svg, poster.svg` | P5 | ✅ (impression réelle 📱) |
| R33 | Abonnement : statut manuel seulement | CDC p.4 | `subscription_status` | UI | ✅ |
| R34 | Admin : MFA, audit des actions sensibles | CDC p.8 | TOTP + `audit_logs` | P5 MFA | ✅ |
| R35 | Sessions révocables, cookies protégés, CSRF, CORS, headers | CDC p.8 | `bootstrap`, guard | sessions/CSRF/headers | ✅ |
| R36 | Notice de confidentialité avant inscription ; e-mails de service uniquement | CDC p.9 | `/confidentialite` (brouillon) | E2E | 🟡 ⚖️ D-10 |
| R37 | Demandes accès / fermeture / anonymisation, procédure vérifiée | CDC p.9 | `POST /me/data-requests` + runbook | test CSRF | 🟡 ⚖️ |
| R38 | Mobile 360 px sans scroll horizontal, boutons lisibles, compteur textuel | CDC p.10 | UI Tailwind | E2E responsive 4 tailles | ✅ |
| R39 | QR : marge blanche, contraste ; test imprimé/écran | CDC p.10 | `PersonalQr` | scan réel 📱 | 🟡 📱 |
| R40 | Caméra HTTPS, permission refusée → code de secours | CDC p.10 | scanner | E2E T13 | ✅ (caméra réelle 📱) |
| R41 | PWA : manifeste, installable facultatif, instructions iOS/Android, jamais « automatique » | CDC p.10, GUIDE p.2 | `manifest`, `InstallHelp` | revue | ✅ (iOS/Android 📱) |
| R42 | Internet requis, aucun faux succès hors connexion | CDC p.10 | scanner/`api.ts` | E2E T13 hors ligne | ✅ |
| R43 | Environnement de test distinct, migrations versionnées, déploiement + retour arrière | CDC p.11 | Prisma migrate, compose | runbook | 🟡 (staging réel ⬜) |
| R44 | Sauvegarde chiffrée + restauration vérifiée (T15) | CDC p.11 | `infra/*.sh` | `infra/test-restore.sh` | ✅ restauration · ⬜ chiffrement/hébergeur |
| R45 | Dimensionnement 10 commerces / 5 000 cartes / 30 sessions ; P95 < 2 s | CDC p.11 | — | `perf.test.ts` : P95 ≈ 0,96 s | 🟡 (local) |
| R46 | T01–T16 | CDC p.11 | voir TEST_REPORT | voir TEST_REPORT | voir rapport |
| R47 | Livrables : code, schéma, tests, doc API, affiche, QR, procédures | CDC p.12 | dépôt | — | 🟡 |
| R48 | Aucun appel IA pour tamponner | CDC p.12 | — | — | ✅ |
| R49 | Non-périmètre (NFC, Wallet, natif, points au montant, caisse, paiement, marketing, offline, rotation QR, seuil libre) | CDC p.1 | non implémenté | — | ✅ |
| R50 | Seuil d'un programme actif non modifiable sans migration explicite | CDC p.5 | trigger `av_program_guard`, API 409 | P5, intégrité | ✅ |
