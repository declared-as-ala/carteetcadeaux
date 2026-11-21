# Audit UI/UX — session 2

Méthode : captures Playwright (`e2e/screenshots/`), axe-core (WCAG 2.0/2.1/2.2 A+AA) à **360 / 768 / 1280 px** sur toutes les pages (publiques, client, salarié/gérant, admin), contrôles automatisés (pas de défilement horizontal, cibles `.btn` ≥ 44 px), revue visuelle manuelle, principes `frontend-design` / `ui-ux-pro-max` (partiel) / `emil-design-eng` (voir `SKILLS_USAGE.md`).
Limites : pas de lecteur d'écran réel, pas d'appareil physique, pas de Lighthouse ; le navigateur Claude n'était pas connecté (captures via Playwright/Chromium).

## Défauts trouvés → corrigés
| Défaut | Correction |
|---|---|
| Lien carte (`/mes-cartes`) : `aria-label` ne contenait pas le texte visible (axe `label-content-name-mismatch`) | `aria-label` retiré (le contenu nomme déjà le lien) |
| Statistiques : `<dl>` invalide (`<p>` dans le groupe) (axe `definition-list`) | définition passée en `<dd>` |
| Admin : slug affiché en capitales (classe `eyebrow`) — information trompeuse | style dédié, casse conservée |
| Admin : e-mails coupés en plein mot sur mobile | `overflow-wrap:anywhere` |
| Admin : valeur brute « NONE » dans le sélecteur d'abonnement | libellés français |
| Admin mobile : boutons d'état non pleine largeur | grille sur mobile |
| Mouvement : entrée 500 ms, « tampon » depuis `scale(.4)` | 300 ms, courbe `cubic-bezier(.23,1,.32,1)`, `scale(.8)`, pression `scale(.97)` |

## Résultat des contrôles
- axe-core : **0 violation** (A/AA, WCAG 2.2) sur les pages auditées aux 3 largeurs.
- Aucun défilement horizontal ; cibles tactiles `.btn` ≥ 44 px (360/390/768/1280).
- Focus visible, `prefers-reduced-motion` respecté, safe areas iOS gérées par CSS.

## Défauts / limites restants (honnêtes)
- Sélecteur de fichier du logo : libellé natif du navigateur (« Choose File ») non traduisible sans composant dédié.
- Pas de mode sombre.
- Tablette : mise en page = colonne centrée large (correcte, non optimisée pour deux colonnes).
- Contraste mesuré par axe seulement ; pas de vérification en plein soleil / luminosité réduite sur appareils.
- Scanner : cadre de visée et lecture QR (`jsQR`) validés seulement en simulation ; **à tester sur iPhone/Android** (`PILOT_CHECKLIST.md`).
- Performance : pas de Lighthouse/INP ; le scanner charge `jsQR` (≈ 53 Ko, page la plus lourde : 164 Ko de JS initial).
- Polices Google chargées par `next/font` (auto-hébergées au build) : vérifier la conformité RGPD de l'hébergement des polices au déploiement.
