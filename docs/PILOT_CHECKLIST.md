# Check-list de recette terrain iPhone / Android (P7) — **non exécutée**

À réaliser sur de **vrais appareils** avec le staging exposé en HTTPS valide (`STAGING.md`). Cocher et dater chaque ligne ; noter modèle, OS, navigateur. Aucune case n'est cochée : rien de ce qui suit n'a été testé physiquement.

Appareils : iPhone ____ (iOS __ / Safari) · Android ____ (Android __ / Chrome) · une tablette (facultatif)
Comptes : `client@demo.test` (ou e-mail réel de testeur), `salarie.jasmin@demo.test`, `gerant.jasmin@demo.test`, `salarie.ble@demo.test` (OTP lus dans Mailpit `:8026`).

## A. Client (iPhone puis Android)
- [ ] A1 Scanner l'**affiche A5 imprimée** (QR PNG/SVG du commerce) avec l'appareil photo natif → ouvre `/c/<slug>` en HTTPS
- [ ] A2 « Créer ma carte » → e-mail → code reçu → carte à **0 tampon**, 10 ronds vides
- [ ] A3 Le QR personnel est **grand, net, quiet zone blanche** ; luminosité max : lisible par l'autre téléphone
- [ ] A4 Le **code de secours** est lisible (10 caractères)
- [ ] A5 Ajout à l'écran d'accueil (iOS : Partager → Sur l'écran d'accueil ; Android : menu ⋮ → Installer) : suit les instructions de l'app ; l'icône ouvre `/mes-cartes`
- [ ] A6 Fermer le navigateur, rouvrir : carte toujours affichée (session) ; mode avion : message « hors connexion », pas de faux solde
- [ ] A7 Effacer les données du site / autre téléphone : « Retrouver ma carte » → mêmes tampons et cadeaux (T12)
- [ ] A8 Safe areas (encoche, barre d'accueil iPhone) : rien de masqué ; pas de défilement horizontal ; texte lisible

## B. Salarié
- [ ] B1 Connexion salarié (OTP) sur le téléphone du commerce ; refus d'un e-mail non invité
- [ ] B2 **Caméra** : demande de permission claire ; scan du QR **depuis l'écran** du client ; scan du QR **imprimé**
- [ ] B3 Permission **refusée** → message + saisie du code de secours fonctionne (T13)
- [ ] B4 Un scan seul n'ajoute rien ; « Ajouter un achat » exige la case de confirmation ; bouton bloqué pendant l'envoi
- [ ] B5 **10 achats de test** → 10e : compteur 0 + 1 cadeau ; la carte du client se met à jour (≤ 15 s ou au retour sur la page)
- [ ] B6 « Utiliser ce cadeau » puis **seconde tentative** (autre téléphone/onglet) : une seule acceptée (T06)
- [ ] B7 **Double appui** rapide sur « Ajouter un achat » : +1 seulement (T07)
- [ ] B8 **Coupure réseau** (mode avion) pendant l'envoi : « Résultat à vérifier », jamais « Achat validé » ; après retour du réseau : « Vérifier le résultat » puis éventuel renvoi sans doublon
- [ ] B9 Carte d'un **autre commerce** (scanner la carte Blé Doré au Café Jasmin) : message « autre commerce », aucune donnée
- [ ] B10 Ergonomie caisse : gros boutons atteignables au pouce, aucun élément caché, une main

## C. Gérant
- [ ] C1 Inviter un salarié ; il se connecte ; le gérant **révoque** : le salarié est bloqué sans reconnexion (T10)
- [ ] C2 Statistiques sur période ; 4 KPI cohérents avec les opérations réalisées
- [ ] C3 Correction du dernier achat (motif obligatoire) ; refus si opération ultérieure
- [ ] C4 Export CSV ouvert dans Excel/Numbers : aucune formule exécutée, rien d'un autre commerce

## D. Deux commerces / Admin
- [ ] D1 Café Jasmin et Blé Doré : aucun croisement (cartes, équipe, stats, export) (T09)
- [ ] D2 Admin : création d'un commerce de test, logo, activation, **suspension** → écritures refusées, consultation OK (T14)
- [ ] D3 QR PNG/SVG et affiche A5 : imprimer, vérifier lisibilité à 30 cm et en lumière faible

## E. Exploitation (avant le vrai café pilote)
- [ ] E1 Restauration d'une sauvegarde sur l'**infrastructure réelle** (T15) · [ ] E2 Domaine + HTTPS public + SMTP réel · [ ] E3 Salarié formé (limite : deux salariés / même achat réel non détectable) · [ ] E4 Notice de confidentialité validée (D-10) · [ ] E5 Offre exacte et conditions du café pilote

Anomalies relevées : _______________________________________________
