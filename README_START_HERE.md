# ART VISION — Démarrage avec Claude Code

## Ce que contient le pack

- `MASTER_PROMPT_CLAUDE.md` — instructions complètes à copier-coller dans Claude Code.
- `CLAUDE.md` — consignes de projet que Claude Code peut découvrir dans le répertoire.
- `docs/PLAN_TECHNIQUE_ART_VISION_FIDELITE.md` — proposition de conception et plan de réalisation.
- `docs/source/Art_Vision_Cahier_des_charges_Fidelite_QR.pdf` — cahier des charges, source principale.
- `docs/source/Art_Vision_Guide_Fonctionnement_Fidelite_QR.pdf` — guide du fonctionnement + visuel Café Jasmin.

## Sur Windows PowerShell

1. Décompresser le ZIP dans un **nouveau dossier** de travail, par exemple `C:\Users\<VotreUtilisateur>\Desktop\art-vision-fidelite`.
2. Dans le terminal, se placer dans ce dossier : `cd "C:\...\art-vision-fidelite"`.
3. Optionnel : installer les trois skills **si leurs noms sont bien ceux des captures**. Consulter leurs sources et leur fichier `SKILL.md` avant installation. Exemples :

   ```powershell
   npx skills add anthropics/skills --skill frontend-design --agent claude-code
   npx skills add nextlevelbuilder/ui-ux-pro-max-skill --skill ui-ux-pro-max --agent claude-code
   npx skills add vercel-labs/agent-skills --skill web-design-guidelines --agent claude-code
   ```

   Si la troisième capture est **Vercel React Best Practices** plutôt que Web Design Guidelines, utiliser à sa place :

   ```powershell
   npx skills add vercel-labs/agent-skills --skill vercel-react-best-practices --agent claude-code
   ```

4. Démarrer `claude`.
5. Copier-coller le contenu de `MASTER_PROMPT_CLAUDE.md` ou demander : « Lis entièrement MASTER_PROMPT_CLAUDE.md et exécute la mission ». Vérifier d'abord que Claude voit bien les 2 PDF.
6. Demander les preuves : `pnpm dev`, tests, captures UI, migration DB, OpenAPI, rapports T01–T16.

## Recommandation sur les skills

- Oui : les trois peuvent coexister et être chargés dans une session Claude Code.
- Non : cela ne veut pas dire qu'il faut appliquer trois directions esthétiques concurrentes au même écran.
- Utiliser **le premier en pilote de la direction artistique**, le deuxième pour les composants/design system, le troisième à l'audit accessibilité et performance (selon sa spécialité réelle).
- Le nom exact des skills à installer doit être **vérifié sur vos captures et dans leur SKILL.md** ; les commandes ci-dessus sont des exemples de skills publics pertinents, non une affirmation sur le contenu précis des captures.

## Notes importantes

- Le nom commercial, domaine, charte Art Vision et décisions de politique de données restent à valider avec le client ; ne pas les inventer.
- La production exige de vrais secrets et la validation du propriétaire des comptes ; ne jamais les commiter.
- Les PDF sont prioritaires sur les propositions d'architecture.
- La V1 est **en ligne uniquement** pour les écritures et ne contient ni paiement, ni app native, ni Apple Wallet / Google Wallet.
