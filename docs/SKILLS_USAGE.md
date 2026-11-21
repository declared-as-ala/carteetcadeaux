# Utilisation des skills (état réel vérifié)

Inspection de `~/.claude/skills/` et de `.claude/skills/` du projet (le projet n'en contient pas).

| Skill demandé | Présent ? | Emplacement | Utilisation |
|---|---|---|---|
| `frontend-design` | **Oui** | `~/.claude/skills/frontend-design/SKILL.md` (4,4 Ko, lu en entier) | Direction artistique principale |
| `ui-ux-pro-max` | **Oui** | `~/.claude/skills/ui-ux-pro-max/SKILL.md` (45 Ko ; **seules les ~60 premières lignes** — catégories de règles prioritaires — ont été lues ; `data/` et `scripts/` non exécutés) | Garde-fous UX : accessibilité, cibles 44 px, contraste 4,5:1, pas d'emoji-icônes, reduced-motion |
| `web-design-guidelines` | **Non installé** | — | Audit non réalisé avec ce skill |
| `vercel-react-best-practices` | **Non installé** | — | Audit performance non réalisé avec ce skill |

Aucun code distant n'a été téléchargé ni exécuté.

## Règles effectivement appliquées
- **frontend-design** : choisir une direction tranchée, éviter polices génériques (Inter/Arial) → *Fraunces* (display) + *Instrument Sans* ; variables CSS ; atmosphère (dégradés, cercles concentriques, grain léger) ; une seule animation orchestrée (apparition + « tampon » qui pop), désactivée par `prefers-reduced-motion`.
- **ui-ux-pro-max (lignes lues)** : contraste ≥ 4,5:1 (le cuivre `#B87333` n'est pas utilisé pour le texte courant ; `--accent-text #8A4F1D` à la place), focus visible, cibles ≥ 44 px (vérifié en E2E sur `.btn`), feedback de chargement, pas de dépendance au survol, tokens sémantiques plutôt que hex dans les composants.

## Décisions de design
Direction « Café Jasmin » (émeraude profond / crème / cuivre) pour la démo ; design system **neutre et adaptable** : `--brand`/`--accent` sont surchargés par commerce (page commerce, carte, espace pro). Pas de branding Art Vision définitif (D-17).

## Audit final
Le skill d'audit demandé étant absent, l'audit a été fait par contrôles automatisés (Playwright : pas de défilement horizontal à 360/390/768/1280 px, cibles tactiles ≥ 44 px, captures dans `e2e/screenshots/`) et revue manuelle. **Reste à faire** : audit WCAG complet (lecteur d'écran, contrastes mesurés outillés) et audit de performance React (Lighthouse/INP) — ⬜.
