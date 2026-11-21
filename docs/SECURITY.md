# Sécurité — revue V1 (auto-revue, **non** un audit indépendant)

| Menace | Contre-mesure | Preuve |
|---|---|---|
| IDOR / cross-tenant | `merchant_id` dérivé de la session ; filtres systématiques ; FK composites | `security.test.ts` T09 |
| Salarié révoqué | droits relus à chaque requête + sessions fermées | T10 |
| Force brute OTP | 6 chiffres, hash HMAC, 5 essais, 10 min, 60 s, plafonds e-mail/IP | T11, T16 |
| Force brute code de secours | 10 car. ≈ 50 bits ; 10 échecs/5 min/salarié, 60/commerce | T09 |
| Vol de cookie / CSRF | HttpOnly + SameSite=Lax (+ Secure en prod) ; jeton CSRF lié à la session ; contrôle d'`Origin` | tests sessions |
| Double dépense / course | verrous + idempotence | T06–T08 |
| Falsification du journal | triggers d'immuabilité | intégrité |
| Injection CSV | préfixe `'` sur `= + - @ TAB CR` | export |
| XSS | React échappe ; CSP stricte côté API ; affiche SVG : texte XML-échappé | poster |
| MFA admin | TOTP chiffré au repos ; routes admin refusées sans MFA | P5 |
| Fuite via QR | jeton opaque, aucune donnée ; réponse « autre commerce » sans contenu | T09 |
| Secrets/logs | aucun OTP/e-mail dans les logs ; `.env` ignoré ; e-mails de dev en dossier ignoré | revue |

## Limites connues (à ne pas masquer)
1. **Deux salariés, deux intentions pour le même achat réel** : indétectable sans caisse connectée (CDC p.6). Aucune heuristique.
2. Un QR statique peut être photographié : il identifie une carte, ne prouve ni identité ni achat (CDC p.8).
3. `trust proxy=1` : l'IP de limitation dépend du reverse proxy ; à vérifier en déploiement.
4. Rate-limit des OTP par IP : plusieurs clients derrière une même IP NAT partagent le plafond (20/h).
5. Pas encore : upload de logo, rotation de secrets documentée, scan de dépendances, test de pénétration externe, revue juridique RGPD (⚖️).

## Données personnelles
E-mail vérifié, prénom facultatif, cartes/opérations. Aucun marketing. Demandes d'accès/fermeture : `POST /v1/me/data-requests` (tracé) puis traitement manuel vérifié (runbook §7). **Durées de conservation : non fixées** (D-10).
