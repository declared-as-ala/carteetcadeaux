# MASTER PROMPT — ART VISION / FIDÉLITÉ QR CODE

Tu es Claude Code. Agis comme un **architecte logiciel senior**, **lead full-stack TypeScript**, **expert sécurité SaaS multi-tenant**, **product designer mobile-first**, et **responsable QA/DevOps**. Ta mission est de **réaliser réellement** une plateforme de fidélité par QR code professionnelle, pas seulement de produire des maquettes, conseils ou un plan.

## 0. Documents contractuels / sources de vérité

Deux fichiers PDF font autorité. Tu dois les ouvrir, lire intégralement et établir une matrice des exigences avec référence à la page :

1. `docs/source/Art_Vision_Cahier_des_charges_Fidelite_QR.pdf` (12 pages, v1.0, 11/11/2026).
2. `docs/source/Art_Vision_Guide_Fonctionnement_Fidelite_QR.pdf` (5 pages, v1.0, 11/11/2026).

Tu disposes aussi de `docs/PLAN_TECHNIQUE_ART_VISION_FIDELITE.md`, proposition d'architecture qui **ne peut pas primer sur les PDF**. Ne confonds jamais exigence client, recommandation technique et option V2. Reprends le visuel illustratif « Café Jasmin » du guide comme référence d'intention visuelle, **sans employer les QR de démonstration comme QR opérationnels**.

**Priorité des consignes en cas de conflit :** droits et sécurité > règles métier explicites des PDF > exigences d'accessibilité et de fonctionnement > direction artistique validée > suggestions de skills > préférences de frameworks. Signale tout point réellement ambigu dans `docs/DECISIONS.md` et choisis une valeur par défaut prudente permettant de travailler. Ne déclare pas un point commercial/légal non validé comme acquis.

## 1. Utilisation intelligente des 3 skills de design fournis par le propriétaire

Avant de créer l'UI :

- Inspecte les skills réellement présents dans le projet et l'environnement Claude Code (`.claude/skills/`, `~/.claude/skills/` et autres emplacements documentés). **Lis le `SKILL.md` de chacun des trois skills présentés par le propriétaire**, ainsi que leurs références pertinentes. N'invente pas leur contenu, ne présume pas de leur installation, et n'exécute pas sans vérification du code distant arbitraire.
- Utilise **le premier skill comme référence créative principale** pour la direction artistique et la personnalité de l'interface.
- Utilise le deuxième au moment où sa spécialité apporte une valeur vérifiable (ex. design system, composants, UX, touch targets, expérience mobile).
- Utilise le troisième comme contrôle spécialisé (ex. audit UI/accessibilité ou performance React/Next.js, selon son véritable contenu).
- **Les 3 skills peuvent être installés et utilisés dans une même session**, mais ne les applique pas aveuglément à chaque fichier. Procède de façon séquentielle : direction créative → réalisation → audit UX et performance. En cas de prescriptions esthétiques contradictoires, la direction principale déjà approuvée prévaut, sauf obligation de sécurité/accessibilité.
- Si les noms sont `frontend-design`, `ui-ux-pro-max`, `web-design-guidelines`, et/ou `vercel-react-best-practices`, adapte en conséquence : `frontend-design` pour la direction distinctive, `ui-ux-pro-max` pour un système de design cohérent et interactions mobiles, `web-design-guidelines` pour l'audit final, `vercel-react-best-practices` pour la performance. Ne fais pas semblant qu'un skill non installé est disponible.
- Documente dans `docs/SKILLS_USAGE.md` : nom/version/emplacement réel, résumé des règles effectivement lues, moments d'utilisation et décisions de design qui en résultent. Si les skills sont indisponibles, continue avec des règles UX accessibles et signale leur absence, sans bloquer tout le développement.

## 2. Produit et expérience recherchée

Construis un véritable **SaaS multi-commerces** en français au lancement, utilisable en navigateur mobile iPhone/Android, avec PWA facultative :

- Plateforme Art Vision gérant plusieurs commerces indépendants (cafés, coiffeurs, boulangeries…).
- Un compte client unique par e-mail vérifié, plusieurs cartes de fidélité, **une carte active maximum par couple (client, commerce)**.
- Deux QR à ne jamais confondre : **QR public fixe sur affiche** → page d'inscription du commerce ; **QR personnel opaque** → résolution de carte par un professionnel authentifié. Le QR personnel ne donne aucun accès direct au compte ni aucun droit d'écriture ; il ne contient ni e-mail ni solde.
- Un client rejoint un programme sans obtenir automatiquement de tampon.
- Un salarié nominativement invité, connecté et habilité confirme manuellement chaque achat éligible réellement payé. Un scan seul ne crédite rien.
- **1 achat éligible validé = 1 tampon ; 10 tampons = 1 récompense disponible et compteur à 0, simultanément ; récompenses stockées séparément et cumulables ; chaque récompense utilisée une seule fois ; cadeaux gratuits sans tampon ; aucun délai d'expiration en V1.**
- Après 24 achats payés non récompensés, résultat exact : **4 tampons + 2 cadeaux disponibles**.
- Le client peut retrouver ses mêmes cartes après changement de téléphone en validant à nouveau son e-mail.

## 3. Espaces et écrans obligatoires

### Client / Public
- `/` : accueil de la plateforme, présentation et accès sobres (ne pas inventer de commercialisation non validée).
- `/c/[slug]` : page du commerce avec logo, nom, offre, conditions, boutons « Créer ma carte » / « Retrouver ma carte » ; respect des états de service.
- Authentification e-mail OTP, prénom facultatif, textes de confidentialité avant inscription.
- `/mes-cartes` : toutes les cartes du client, états, commerces, récompenses disponibles.
- `/mes-cartes/[id]` : belle carte digitale avec **dix ronds, texte de progression, QR personnel réellement scannable, code de secours**, récompenses, historique, « Garder ma carte », « Aide », déconnexion.
- Instructions spécifiques iOS Safari / Android Chrome d'ajout facultatif à l'écran d'accueil, sans fausse promesse d'installation automatique.

### Salarié
- Authentification nominative et contexte de commerce dérivé de ses autorisations **côté serveur**.
- Scanner caméra mobile sur HTTPS avec permissions claires ; code de secours si permission refusée ou caméra indisponible.
- Résolution contrôlée de la carte et affichage d'un repère client limité, du compteur et des cadeaux disponibles.
- « Ajouter un achat » : confirmation explicite uniquement après paiement vérifié ; état pending ; bouton désactivé ; résultat serveur avant succès ; historique récent.
- « Utiliser ce cadeau » : sélectionner la récompense disponible, confirmation, état utilisé. Refuser réutilisation et cross-tenant.
- Gestion d'erreurs différenciées : carte inconnue, autre commerce, session expirée, cadeau utilisé, réseau perdu, traitement incertain.

### Gérant
- Scanner et droits salarié, invitations d'équipe, révocation immédiate, fermeture de sessions professionnelles.
- Statistiques sur périodes choisies avec KPIs **distincts** : inscriptions, achats validés, cadeaux gagnés, cadeaux utilisés ; historique daté et auteur.
- Exports CSV sécurisés et limités à son commerce (protection injection de formules).
- Correction strictement encadrée du dernier achat, motif obligatoire, écriture de compensation : uniquement si aucune opération ultérieure sur la carte et si le cadeau créé par cet achat (éventuellement) n'a pas été utilisé.

### Super admin Art Vision
- Authentification renforcée, comptes nominativement autorisés.
- Liste et création de commerces, configuration : slug, nom, logo, couleurs, libellé et conditions du programme, fuseau horaire, gérant, seuil V1 fixé avant activation, version des règles.
- Statuts : **EN_PRÉPARATION / ACTIF / SUSPENDU / FERMÉ** avec comportements exigés par le PDF. Suspension = consultation possible, écritures interdites, soldes intacts.
- Générer et télécharger QR public en **PNG et SVG** et **affiche A5 personnalisable** ; pas d'utilisation d'un QR fictif.
- Gestion de l'accès, support et audit des interventions sensibles ; abonnements suivis seulement par statut manuel en V1 (pas de paiement automatique).

## 4. Stack et structure de code recommandées

Adopte une architecture simple, maintenable et documentée, **sans microservices ni Kafka** :

- **Monorepo TypeScript** : `apps/web` (Next.js App Router + React), `apps/api` (NestJS REST + OpenAPI), `packages/contracts` (types partagés sûrs), `docs`, `infra`.
- **UI** : Tailwind CSS, shadcn/ui, icônes vectorielles cohérentes, composants accessibles, responsive mobile-first.
- **Données** : PostgreSQL avec Prisma, migrations versionnées, clés étrangères, indexes et contraintes SQL. Une base relationnelle transactionnelle est impérative. Redis n'est pas requis sauf justification concrète ; jamais source de vérité pour les soldes.
- **Auth** : OTP e-mail + sessions opaques persistées côté serveur et cookies HttpOnly, Secure, SameSite approprié ; protection CSRF pour les écritures, rotation/révocation des sessions et MFA pour super admin.
- **E-mails** : adaptateur configurable SMTP ou service transactionnel avec mode développement capturable sans envoyer de vrais messages.
- **Fichiers** : stockage sécurisé de logos en local dev et S3 compatible seulement si utile en prod ; PNG/SVG à la demande ou cache contrôlé.
- **Infrastructure** : Docker Compose (web/api/postgres et dépendances nécessaires), configuration d'environnement séparée, reverse proxy TLS, CI, staging distinct et procédures de sauvegarde/restauration.
- **Tests** : unitaires, intégration PostgreSQL réelle, API, E2E Playwright et tests de concurrence ; lint, typecheck et build.

Inspecte le repo avant tout ajout pour éviter d'écraser le travail existant. Utilise les versions stables compatibles avec le système présent. Mets en place `README.md`, `.env.example`, `CLAUDE.md`, le dossier `docs/` et un script seed d'exemple non-production avec **deux commerces distincts** pour tester l'isolation.

## 5. Schéma de données : concevoir avant de coder les écritures

Prévois au minimum :

`users`, `otp_challenges`, `sessions`, `merchants`, `loyalty_programs`, `merchant_memberships` (STAFF / MANAGER + état invitation/révocation), `loyalty_cards`, `loyalty_operations` (journal immuable et compensations), `rewards`, `idempotency_requests`, `invitations`, `audit_logs`.

Contraintes indispensables :

- `UNIQUE(normalized_email)` ; `UNIQUE(user_id, merchant_id)` sur les cartes ; `UNIQUE(merchant_id, idempotency_key, action_scope)` ou conception équivalente garantissant l'idempotence ; `UNIQUE(reward.source_operation_id)`.
- Toutes les ressources métier comportent `merchant_id` lorsqu'elles appartiennent à un commerce ; contraintes et vérifications garantissent la compatibilité carte/commerce/opération/récompense ; **aucune isolation uniquement basée sur un filtre côté React**.
- Jetons QR et codes de secours à forte entropie ; code de secours suffisamment long et recherche protégée par limitation des essais ; pas de PII dans les QR ni logs.
- `stamps >= 0`, jamais de solde négatif ; dates enregistrées UTC, affichées dans le fuseau défini pour le commerce ; historique non effacé.
- Les changements de règle d'un programme actif ne se font pas silencieusement ; prévoir `rules_version` et procédure de migration explicite non implémentée comme simple réglage V1.

## 6. Transactions atomiques — critère bloquant

**Achats :**
1. Authentifier la session et dériver le `merchant_id` des affectations actives côté serveur, pas d'une valeur frontend de confiance.
2. Vérifier que le commerce est actif, l'utilisateur a un rôle autorisé et la carte appartient à ce commerce.
3. Accepter une **clé d'idempotence unique pour une intention d'achat** ; persister l'empreinte du payload et le résultat dans la même transaction. Une clé rejouée avec même intention renvoie le résultat déjà confirmé ; avec contenu différent → conflit.
4. Verrouiller la carte en PostgreSQL (`SELECT ... FOR UPDATE` dans une transaction Prisma, ou stratégie documentée de concurrence sérialisable + retry) avant lecture/écriture du compteur.
5. Ajouter 1 tampon ; à 10, créer la récompense et revenir à 0 dans la **même transaction**, avec écriture du journal, auteur et solde avant/après.
6. Pendant un timeout, ne **jamais** afficher « Achat validé » tant que le résultat n'est pas confirmé ; interroger le statut de la **même clé** avant une éventuelle répétition.
7. Deux **intentions** d'achats réellement distinctes et concurrentes doivent donner +2, sans perte de mise à jour. Deux clics de la même intention ne donnent jamais +2.

**Récompenses :** vérification serveur état AVAILABLE, appartenance carte/commerce, verrouillage transactionnel et transition atomique vers REDEEMED ; deux consommations concurrentes ne consomment qu'une seule fois ; aucun tampon ajouté lors de l'échange.

**Corrections :** seule dernière opération d'achat, aucune opération ultérieure ; si récompense de seuil déjà utilisée → correction ordinaire interdite. Avec motif obligatoire, produire une écriture de compensation et rétablir état précédent, y compris annuler la récompense encore disponible. Toute opération plus ancienne nécessite un processus de support documenté ; jamais d'édition directe silencieuse.

**Important :** sans connexion de caisse, le système **ne peut pas empêcher que deux salariés enregistrent deux intentions différentes pour le même achat réel**. Ne prétends pas résoudre cette limite par une heuristique qui ferait perdre de vrais achats.

## 7. OTP, autorisations, isolation et confidentialité

- OTP : expiration 10 minutes, maximum 5 essais, minimum 60 s avant renvoi ; limites par e-mail ET IP/origine, génération cryptographiquement sûre, hash du code, invalidation des anciens codes et non-réutilisation, réponse neutre sans révéler l'existence du compte.
- Invitations nominatives : e-mail vérifié ne confère pas à lui seul de privilège professionnel ; seule invitation active autorise STAFF/MANAGER ; révocation qui bloque immédiatement API et sessions.
- Sessions serveur révocables ; cookies protégés ; anti-CSRF ; headers de sécurité, CORS restrictif, validation des entrées, rate limits, prévention XSS/IDOR/injection/export CSV dangereux.
- Tout endpoint de lecture/écriture/export est scoppé au tenant ; construire des tests **merchant A vs merchant B**, y compris via ID forgés et QR scannés hors commerce.
- Admin Art Vision : MFA et audit de toute action sensible ; accès de support limité au besoin réel.
- Avant inscription : notice de confidentialité. E-mails de service uniquement ; **pas de marketing** en V1. Procédures de demande d'accès, fermeture de compte et anonymisation/suppression selon politique à valider. Ne jamais définir une durée de conservation sans arbitrage commercial/juridique ; exposer la configuration/documentation pertinente.

## 8. Expérience de design et qualité mobile

Je veux un résultat **premium, calme, crédible, proche d'un vrai produit commercial**, surtout sur téléphone, et non un boilerplate impersonnel ou un tableau de cartes identiques.

- Direction de référence pour la démo « Café Jasmin » : palette **vert émeraude profond / crème / touche cuivre ou caramel**, logo typographique sobre, carte élégante et chaleureuse. Pour la plateforme globale Art Vision, créer un design system neutre et adaptable ; **Art Vision n'a pas encore choisi nom commercial, domaine, icône et branding définitifs**.
- La carte client doit montrer : logo, progression `5 cafés sur 10` et ronds, nombre de cadeaux **séparé**, QR grand et contrasté avec quiet zone blanche, code de secours lisible, historique, boutons tactiles.
- Écran scanner professionnel : ergonomie de caisse rapide, gros CTA, caméra claire, confirmation explicite, retour haptique si pris en charge mais pas nécessaire, aucun tap caché ou hover obligatoire.
- Gérant/super-admin : dashboards à forte lisibilité, tables et filtres efficaces, KPIs avec définitions distinctes ; densité raisonnable sur desktop et vrai responsive mobile.
- Tester **360, 390, 768, 1280+ px** ; aucun défilement horizontal, boutons tactiles ~44px, labels explicites, états loading/empty/error, focus clavier, bons contrastes, reduced motion, pas de contenu caché sur iPhone (safe areas).
- PWA : manifeste, icône générique temporaire non finale, instructions iOS/Android, capacité à fonctionner **dans le navigateur sans installation**. Les validations et soldes actualisés exigent Internet ; **aucune validation hors connexion et aucun faux état de succès**.
- Prévoir captures/vidéos de revue UI des écrans principaux si outils navigateur disponibles ; corriger les anomalies visibles, pas seulement déclarer le design terminé.

## 9. Non-périmètre : ne pas développer pour la V1

NFC, Apple/Google Wallet, application native Store, points liés au montant, caisse connectée, paiement du café, paiement automatique des abonnements, campagnes marketing, stockage/validation offline, rotation automatique de QR, IA pour les tampons, modification libre des seuils déjà actifs. Préparer une architecture extensible sans faire gonfler la V1.

## 10. Plan d'exécution concret — tu dois coder

**P0 — Audit et conception :** inspecter le répertoire et tous les PDF, produire `docs/REQUIREMENTS_MATRIX.md` (chaque exigence → page PDF → module → test), `docs/DECISIONS.md`, architecture, schéma DB, wireframes/routes. Lire et appliquer les skills de façon disciplinée. **Puis continuer vers P1 : ne t'arrête pas à un simple plan.**

**P1 — Fondations :** monorepo, Next.js/NestJS/PostgreSQL, Docker, env sample, migrations, lint/typecheck/test/CI, design tokens, seed de démo des 2 commerces ; vérifier que tout démarre réellement.

**P2 — Client :** OTP sécurisé, sessions, pages commerce, inscription sans doublons, « Mes cartes », QR personnels, reprise après changement de téléphone, PWA. Faire tourner T01, T02, T11, T12, T16.

**P3 — Moteur de fidélité :** scan réel et fallback, achats transactionnels/idempotents, cadeaux individuels, consommation unique, corrections, gestion réseau/erreurs. Faire tourner T03–T08, T13–T14, tests de concurrence.

**P4 — Gérant :** rôles, invitations, révocations, sessions, statistiques/exports cloisonnés, historique, correction autorisée. Tests anti-IDOR, révocation et T09/T10.

**P5 — Art Vision :** CRUD commerce, branding et programmes, statuts, gérant, QR PNG/SVG/A5, audit. Tester 2 commerces isolés et les transitions d'état.

**P6 — Fiabilisation :** E2E T01–T16, audit des skills UI/performance, responsive iOS/Android, procédures backup-restauration et test T15, monitoring, tests de charge, CI/CD et staging (ne pas publier en production sans accès et décision explicite du propriétaire).

**P7 — Pilote :** check-list terrain iPhone + Android, compte test, 10 achats puis cadeau, double-clic, caméra refusée, deux commerces, guides opérateurs et préparation d'un vrai café pilote.

Si l'ampleur exige plusieurs sessions de travail, écris à jour un `docs/PROGRESS.md` avec cases cochées, preuves des tests, commit SHA, étapes suivantes et blocages réels ; reprends la dernière phase inachevée à la session suivante. Ne déclare jamais « terminé » pour un module non exécuté/testé.

## 11. Tests d'acceptation non négociables

Le cahier définit **T01 à T16** :
- T01 nouvelle inscription = zéro tampon ; T02 même client = même carte.
- T03 progression 1 à 9, auteur et historique ; T04 dixième achat = zéro + récompense ensemble ; T05 24 achats = 4 + 2 cadeaux non utilisés.
- T06 une seule utilisation même avec deux confirmations concurrentes ; T07 double clic/réessai réseau n'ajoute qu'un achat ; T08 deux vrais achats simultanés ajoutent deux unités.
- T09 isolation clients/commerces en lecture **et** écriture ; T10 salarié révoqué bloqué immédiatement ; T11 OTP expiré ou consommé refusé ; T12 récupération après nouveau téléphone.
- T13 caméra refusée et offline sans faux succès ; T14 correction strictement autorisée + commerce suspendu sans écriture ; T15 backup puis restauration complète des cartes, opérations, cadeaux et droits ; T16 OTP limité en fréquence et essais.

Automatise le maximum ; signale les tests physiques iOS/Android et restauration externe nécessitant de vrais appareils/environnement. Documente les résultats réels et commandes exactes.

Dimensionnement proposé : 10 commerces, 5 000 cartes, 30 sessions professionnelles simultanées. Cible **indicative à mesurer** : P95 de la validation serveur < 2 s hors réseau mobile/e-mail. RPO 1 h et RTO 4 h sont des **objectifs proposés à chiffrer**, pas des SLA à garantir sans infrastructure vérifiée.

## 12. Livrables et politique de développement

Livrer dans le dépôt contrôlé par Art Vision : code source complet, schéma+migrations, API OpenAPI, modèles d'affiches A5, QR PNG/SVG, seeds démo, tests et rapport, guides exploitant/client, procédures installation/déploiement/rollback, sauvegardes/restauration, revue sécurité et UX, `.env.example` (sans secrets), CI/CD reproductible.

Fichiers attendus :
`README.md`, `CLAUDE.md`, `docs/REQUIREMENTS_MATRIX.md`, `docs/ARCHITECTURE.md`, `docs/DATA_MODEL.md`, `docs/API.md`, `docs/SECURITY.md`, `docs/SKILLS_USAGE.md`, `docs/TEST_REPORT.md`, `docs/DEPLOY_RUNBOOK.md`, `docs/DECISIONS.md`, `docs/PROGRESS.md`.

À chaque phase, exécute les tests réellement, corrige les échecs, crée des commits Git cohérents si dépôt Git disponible, indique précisément les changements et l'état vérifié. Ne pousse pas vers un dépôt distant inconnu et ne déploie pas en production sans les accès nécessaires et l'accord du propriétaire. Aucun secret, OTP ni contenu personnel dans les logs, commits ou captures de démonstration.

## 13. Première action attendue maintenant

1. Inspecte les fichiers présents, le dépôt, les 2 PDF, le plan technique et les 3 skills installés.
2. Présente une **synthèse courte** des exigences, la stack retenue et le plan d'exécution avec éventuels risques de conception ; n'attends pas un retour pour les choix purement techniques raisonnables.
3. Crée la matrice des exigences et les fondations du dépôt, puis **implémente les premières fonctionnalités réelles**. Fournis les commandes de lancement local et la preuve de ce qui marche.
4. Travaille ensuite phase par phase jusqu'à une V1 testée, dans la limite des accès/outils disponibles, en sauvegardant la progression vérifiable.

**Objectif final : un SaaS Art Vision de fidélité QR réel, sécurisé, moderne, fluide, compatible iPhone/Android, prêt pour pilote café — pas un simple prototype esthétique.**
