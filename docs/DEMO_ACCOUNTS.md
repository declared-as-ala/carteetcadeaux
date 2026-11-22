# Comptes de démonstration (aucun mot de passe dans ce fichier)

Tous les comptes `@demo.test` et les commerces ci-dessous sont marqués `is_demo = true` (données fictives, aucun e-mail réel ; le domaine `.test` est réservé).

**Mots de passe :** fournis séparément et de façon sécurisée. Ils sont sur le serveur dans `/opt/cartefidelite/CREDENTIALS.txt` (lecture root) :
`DEMO_PASSWORD` (commun aux comptes de démonstration) et `ADMIN_INITIAL_PASSWORD` (Super Admin ; changement exigé, page « Sécurité »). Transmettre par un canal chiffré, puis supprimer le fichier.

| Rôle | E-mail | Espace / URL |
|---|---|---|
| Super Admin | `admin@demo.test` | `/admin/connexion` |
| Café Jasmin — Gérant | `gerant.jasmin@demo.test` | `/pro/connexion` |
| Café Jasmin — Salarié 1 / 2 | `salarie1.jasmin@demo.test`, `salarie2.jasmin@demo.test` | `/pro/connexion` |
| Café Jasmin — Clients 1 à 6 | `client1.jasmin@demo.test` … `client6.jasmin@demo.test` | `/connexion` |
| Blé Doré — Gérant | `gerant.ble@demo.test` | `/pro/connexion` |
| Blé Doré — Salarié 1 / 2 | `salarie1.ble@demo.test`, `salarie2.ble@demo.test` | `/pro/connexion` |
| Blé Doré — Clients 1 à 5 | `client1.ble@demo.test` … `client5.ble@demo.test` | `/connexion` |

**État des cartes (Café Jasmin ; Blé Doré identique pour les clients 1 à 5)** : client 1 = 10 achats, cadeau disponible ; client 2 = 10 achats, cadeau utilisé ; client 3 = 7 tampons ; client 4 = 4 ; client 5 = 2 ; client 6 = 0 (1 achat de vérification de déploiement a été effectué dessus).

## Parcours à tester
1. Admin → créer un commerce, logo, activer, télécharger QR/affiche.
2. Client (téléphone) → ouvrir sa carte ; Employé → scanner (QR ou code de secours affiché sur la carte) → confirmer l'achat → **la carte du client se met à jour en direct** (animation, annonce du cadeau au 10ᵉ achat).
3. Gérant → tableau de bord en direct (KPI, activité récente), clients, opérations, équipe, export CSV.
4. Créer un compte client (inscription par mot de passe) depuis `/c/cafe-jasmin`.

Re-jouer le seed (idempotent) : `docker exec -e DEMO_PASSWORD cartefidelite-api-1 node apps/api/dist/seed.js demo`.
