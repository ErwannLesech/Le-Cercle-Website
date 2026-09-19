# Conventions de développement

## Commits
Conventional Commits : `feat:`, `fix:`, `chore:`, `docs:`, `refactor:`,
`test:`

Exemple : `feat(classement): ajoute le rafraîchissement du classement Riot`

## Branches
- `main` : toujours déployable
- `feature/<nom>` : une fonctionnalité
- `fix/<nom>` : un correctif

## Avant de merger
- Lint + tests passants (CI GitHub Actions)
- Aucun secret ou clé API committé (vérifier que `.env` reste ignoré)
- Se référer au DAT (`docs/`) pour toute question de périmètre ou de
  comportement attendu
