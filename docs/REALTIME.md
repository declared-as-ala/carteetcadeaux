# Temps réel (Socket.IO) — architecture hybride

**REST = vérité et écritures** (achat, cadeau, correction, connexion). **Socket.IO = notifications** : un événement n'est jamais une preuve de succès.

```
Employé (scan) ──REST POST /pro/cards/:id/purchases──▶ API (transaction PostgreSQL : verrou carte + idempotence + opération)
                                                         └─ même transaction : INSERT realtime_outbox (événements)
                                                       COMMIT ──▶ kick() ──▶ publication (SELECT … FOR UPDATE SKIP LOCKED)
                                                                              ├─ salle user:<clientId>      → card.updated  (carte du client)
                                                                              ├─ salle merchant:<commerceId> → ops.created   (scanner, dashboard, historique)
                                                                              └─ salle admin                 → merchant.created / merchant.status_changed
```

## Garanties
- **Jamais d'événement pour une transaction annulée** : l'événement est écrit dans la *même* transaction que l'opération (outbox transactionnelle). Test : commerce suspendu → 403 → aucune ligne dans l'outbox, aucun événement.
- **Pas de perte entre commit et publication** : un balayage toutes les 2 s publie tout ce qui reste (`published_at IS NULL`) ; `SKIP LOCKED` rend la publication sûre avec plusieurs instances. Les événements de plus de 5 min sont ignorés (les clients se resynchronisent par REST) ; purge à 24 h.
- **Pas de doublon de transaction** : un rejeu idempotent (même `Idempotency-Key`) ne produit ni opération ni événement supplémentaire (testé avec 3 requêtes simultanées).
- **Ordre / péremption** : chaque événement porte `eventId` (identifiant d'outbox) et, pour les cartes, `opSeq` (version de la carte). L'interface ignore tout `opSeq` ≤ celui déjà appliqué. L'ordre d'`eventId` n'est pas garanti entre transactions concurrentes ; `opSeq` l'est (verrou de carte).
- **Reconnexion** : à chaque `ready` (connexion ou reconnexion) l'interface relit l'état par REST ; aucun événement manqué n'est rejoué. Test E2E : coupure réseau + 2 achats pendant la coupure → 2 tampons exacts après reconnexion.

## Sécurité
- Authentification du socket par le **cookie de session HttpOnly** (jamais de jeton dans l'URL) ; contrôle d'`Origin` contre `ALLOWED_ORIGINS`.
- Les **salles sont choisies par le serveur** d'après la session ; le serveur n'écoute **aucun** événement entrant (un client ne peut ni rejoindre ni écouter une autre salle — testé).
  - client → `user:<id>` ; salarié/gérant → `merchant:<id du commerce actif>` (membership ACTIVE exigé) ; super admin → `admin`.
- Révocation : session fermée, rôle révoqué ou compte désactivé ⇒ socket coupé (immédiatement lors d'une révocation par le gérant, sinon par revalidation toutes les 10 s).
- Aucune donnée personnelle globale : les événements `merchant:` contiennent le prénom et les 4 derniers caractères de la carte (comme l'historique REST), jamais d'e-mail, de QR, de code de secours ni de secret.

## Mise à l'échelle horizontale
Une seule instance d'API : rien à faire. **Plusieurs instances** : (1) ajouter l'adaptateur Redis (`@socket.io/redis-adapter`) afin que `io.to(room).emit` atteigne les sockets de toutes les instances ; (2) conserver la publication par outbox (`SKIP LOCKED`, déjà multi-instance) ; (3) sticky sessions ou transport WebSocket seul au niveau du proxy. Non implémenté (non nécessaire pour la démonstration).

## Proxy
`/api/socket.io/` doit passer les en-têtes `Upgrade`/`Connection` (voir `infra/nginx-cartefidelite.conf.template`). En développement, Next.js proxifie en HTTP long-polling puis passe en WebSocket si possible.
