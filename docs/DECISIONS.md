# Décisions et points ouverts

Légende : **[Tech]** choix technique du développeur · **[Défaut]** valeur prudente par défaut en attendant Art Vision · **[Ouvert]** à arbitrer par Art Vision (⚖️ = commercial/légal, non validé).

| ID | Type | Décision / question | Valeur retenue |
|---|---|---|---|
| D-01 | Tech | Monorepo pnpm : `apps/api` (NestJS), `apps/web` (Next 15 App Router), `e2e`. `packages/contracts` : **non créé** (types dupliqués côté web, volontairement simple en V1). | — |
| D-02 | Tech | Prisma **6.x** épinglé (la 8.x a une CLI incompatible). TypeScript 5.9. | — |
| D-03 | Tech | Pas de Redis : limites de débit persistées en base (`rate_limit_events`), partagées entre instances. | — |
| D-04 | Tech | Interface et API sur la **même origine** (`/api/*` réécrit par Next ou le reverse proxy) → cookies `SameSite=Lax`, pas de CORS en usage normal. | — |
| D-05 | Tech | Idempotence : clé `Idempotency-Key` par **intention** ; portée `PURCHASE/REDEEM/REVERSE` ; empreinte = type + cible (+ motif). | — |
| D-06 | Tech | Concurrence : verrou ligne carte `FOR UPDATE`, verrou commerce `FOR SHARE` (suspension sérialisée avec les écritures). | — |
| D-07 | Défaut | Durée des sessions : client 30 j, salarié/gérant 12 h, admin 2 h. | ⚖️ à confirmer |
| D-08 | Défaut | Un salarié peut appartenir à plusieurs commerces (changement de contexte contrôlé côté serveur). | — |
| D-09 | Défaut | Le gérant peut inviter `STAFF` ou `MANAGER` ; ne peut pas révoquer son propre accès (anti-verrouillage). | — |
| D-10 | Ouvert ⚖️ | Responsable de traitement, pays d'hébergement, prestataires, **durées de conservation**. Aucune durée n'est annoncée ; la notice est un **brouillon** marqué comme tel. | à arbitrer |
| D-11 | Ouvert ⚖️ | Changement d'e-mail et récupération : non implémenté ; procédure support : vérifier les deux adresses par OTP, puis `UPDATE users` tracé dans `audit_logs`. | à valider |
| D-12 | Ouvert ⚖️ | Sort des cadeaux en cas de fermeture du commerce (CDC p.9) : à écrire dans les conditions du programme. | à arbitrer |
| D-13 | Défaut | Fermeture d'un commerce = état **final** (aucune réouverture via l'API). | — |
| D-14 | Défaut | Après une correction, l'achat précédent n'est plus « dernier » (la compensation est une opération ultérieure) : pas de chaînage de corrections par le gérant. | strict |
| D-15 | Défaut | KPI « achats validés » exclut les achats annulés ; « cadeaux gagnés » exclut les cadeaux annulés. Les corrections sont comptées à part. | — |
| D-16 | Défaut | Code de secours : 10 caractères (alphabet de 31 sans ambiguïtés, ≈ 50 bits) ; essais échoués limités (10/5 min/salarié, 60/5 min/commerce). | — |
| D-17 | Ouvert | Nom commercial, domaine, icône, charte Art Vision : **non fixés**. Nom d'attente « Art Vision », icône générique temporaire (`public/icon.svg`). | à fournir |
| D-18 | Ouvert | Logo commerce : V1 = URL HTTPS fournie par l'admin ; **upload de fichier non implémenté** (surface d'attaque SVG/PNG à traiter). | à décider |
| D-19 | Ouvert | Hébergeur, prestataire e-mail, chiffrement des sauvegardes, RPO 1 h / RTO 4 h : **objectifs non garantis**, à chiffrer avec l'infrastructure. | à décider |
| D-20 | Tech | Super admin créé hors API (seed/SQL `is_platform_admin=true`) ; MFA TOTP obligatoire, secret chiffré AES-256-GCM au repos. | — |
