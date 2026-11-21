# Utilisation des skills (état réel vérifié — mis à jour session 2)

Inspection de `~/.claude/skills/` et `.claude/skills/` (le projet n'en contient pas). Aucun code distant n'a été installé ni exécuté.

| Skill | Présent ? | Lu | Décision |
|---|---|---|---|
| `frontend-design` | Oui (`~/.claude/skills/frontend-design/SKILL.md`) | en entier | **Direction artistique principale** |
| `ui-ux-pro-max` | Oui (`~/.claude/skills/ui-ux-pro-max/SKILL.md`, 45 Ko) | ~60 premières lignes (catégories prioritaires) ; `data/`, `scripts/` non exécutés | Garde-fous UX/accessibilité |
| `emil-design-eng` (Emil Kowalski) | Oui (`~/.claude/skills/emil-design-eng/SKILL.md`, 28 Ko) | cadre de décision d'animation + principes de composants (titres et règles clés) | **Utilisé** pour l'audit du mouvement et des états |
| `web-design-guidelines`, `vercel-react-best-practices` | Non installés | — | Remplacés par **axe-core (WCAG 2.2 AA)** + contrôles Playwright ; audit Lighthouse/perf React ⬜ |
| **Taste Skill** (`Leonxlnx/taste-skill`, skill `design-taste-frontend` 2.5.1) | Non installé | SKILL.md + README lus à distance (lecture seule) | **Non installé — incompatible** (voir ci-dessous) |
| **StageShow** (`benjitaylor/skills`, `stageshow`) | Non installé | SKILL.md lu à distance (lecture seule) ; `references/`, scripts, kit non lus | **Non installé — hors sujet** (voir ci-dessous) |

## Pourquoi Taste Skill et StageShow n'ont pas été installés
- **Taste Skill** vise des sites marketing et impose : mouvement obligatoire (entrée de hero + « moment » par page), palettes tirées au hasard par métier (l'émeraude/crème/cuivre validé n'en fait pas partie), son propre `system.css` à côté de Tailwind, un export statique Next (`output: 'export'`) incompatible avec cette PWA à routes serveur, un **hook Stop** shell et des scripts qui écrivent dans le projet (`.taste-skill/`, copie d'assets), et il autorise des horaires/prix inventés — risqué pour une application réelle de commerçants. Règles de priorité : sécurité, PDF et accessibilité l'emportent sur ce skill.
- **StageShow** produit de **fausses interfaces** pour illustrations/démos marketing (boucles de 10–16 s sans contrôle de pause, WCAG 2.2.2) et n'apporte rien à l'UI réelle. Utile éventuellement plus tard pour une page de présentation commerciale, après validation d'Art Vision.
Si vous voulez malgré tout l'un d'eux, à installer à la main après revue des scripts (`gate.mjs`, hook Stop) : je ne l'ai pas fait.

## Règles effectivement appliquées
- **frontend-design** : direction tranchée, polices caractérisées (*Fraunces* + *Instrument Sans*), variables CSS, atmosphère (dégradés, cercles concentriques), une animation orchestrée.
- **ui-ux-pro-max (lignes lues)** : contraste ≥ 4,5:1 (cuivre `#B87333` décoratif ; texte en `#8A4F1D`), focus visible, cibles ≥ 44 px, feedback de chargement, pas de dépendance au survol, jetons sémantiques.
- **emil-design-eng** : audit « avant/après » du mouvement. Corrigé : entrée `.rise` 500 → 300 ms avec courbe `cubic-bezier(.23,1,.32,1)` (pas d'`ease-in`), « tampon » animé depuis `scale(.8)` (jamais depuis 0) en 280 ms, feedback de pression `scale(.97)` sur les boutons ; aucune animation sur les actions fréquentes du scanner ; `prefers-reduced-motion` désactive tout.

## Audit UI/UX (session 2)
Voir `docs/UI_AUDIT.md` : captures, défauts trouvés/corrigés, défauts restants.
