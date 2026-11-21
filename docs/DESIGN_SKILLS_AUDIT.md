# Audit des skills de design (session 2)

Seules les instructions réellement lues et appliquées sont déclarées. Aucun script tiers n'a été exécuté.

| Skill | Source | Installé ? | Lu |
|---|---|---|---|
| frontend-design | local | oui (préexistant) | en entier |
| ui-ux-pro-max | local | oui (préexistant) | ~60 premières lignes seulement |
| emil-design-eng | local + `emilkowalski/skills` | oui | SKILL.md (cadre d'animation, composants) ; `ui-cheatsheet.md`, `performance-cheatsheet.md`, `review-animations/STANDARDS.md` lus |
| choreograph | `emilkowalski/skills` | **installé ce jour** (SKILL.md seul) | SKILL.md : plan des sections et règles |
| web-design-guidelines | `vercel-labs/agent-skills` | **installé ce jour** | SKILL.md + `references/command.md` en entier ; SHA-256 conforme au hash épinglé |
| vercel-react-best-practices | `vercel-labs/agent-skills` (`react-best-practices`) | **installé ce jour** | SKILL.md (index des 70 règles) ; fichiers `rules/*.md` non lus |
| Taste Skill | `Leonxlnx/taste-skill` | **non installé** | SKILL.md : règles, checklist, « Never » |
| StageShow | `benjitaylor/skills` | **non installé** | SKILL.md ; `references/`, scripts et kit non lus |

## Exclusions
- **Taste Skill** : hook Stop shell et scripts qui écrivent dans le projet, mouvement obligatoire, palettes tirées au hasard (la palette imposée n'en fait pas partie), export statique Next incompatible avec cette app dynamique, horaires/prix inventés tolérés. Aucun conseil n'a été appliqué en dehors de principes génériques déjà couverts par les autres skills.
- **StageShow** : produit de fausses interfaces marketing ; aucune fonctionnalité factice n'a été générée.

## Techniques appliquées → fichiers
- **web-design-guidelines** : focus-visible partout (`globals.css`), `touch-action: manipulation`, `tabular-nums` sur les nombres, `text-wrap: balance` sur les titres, `autocomplete`/`inputMode`/`spellCheck` des champs, libellés sur tous les champs, `aria-hidden` sur les icônes décoratives, `aria-live` via `Notice`, lien d'évitement, `overscroll-behavior: contain` et piège de focus dans `Dialog`, `width`/`height` sur les `<img>`, `min-w-0` / `overflow-wrap`, confirmation avant actions destructrices (`Dialog`), états vides. Fichiers : `globals.css`, `components/ui.tsx`, `AppShell.tsx`, `OtpFlow.tsx`, pages `pro/`, `admin/`, `mes-cartes/`.
- **Emil Kowalski / choreograph** : animations ≤ 300 ms, courbe `cubic-bezier(.23,1,.32,1)`, aucune entrée depuis `scale(0)`, pression `scale(.97)`, `transition` listant les propriétés (jamais `all`), survol limité à `(hover:hover)`, transform/opacity uniquement, `prefers-reduced-motion`, aucun mouvement sur le scanner (usage fréquent), stagger léger (35 ms) sur les tampons. Fichiers : `globals.css`, `LoyaltyCard.tsx`, `scanner/page.tsx`.
- **vercel-react-best-practices** (règles de l'index uniquement) : imports directs des icônes, dérivation d'état au rendu, `Promise.all` pour les chargements indépendants (tableau de bord), pas de composants définis dans des composants.
- **frontend-design / ui-ux-pro-max (partiel)** : direction bleu/cyan/gris, hiérarchie typographique (Manrope + Figtree), jetons sémantiques, contrastes.

## Écarts assumés
- `#64748B` ne sert pas de texte courant (4,4:1 sur `#F4F7FB`) : `--muted #52627A` est utilisé ; le cyan `#06B6D4` n'est jamais un texte (`--accent-text #0E7490`).
- Pas de mode sombre. shadcn/ui non installé : composants maison équivalents dans `components/ui.tsx`.
