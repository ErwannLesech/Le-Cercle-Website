# Journal d'audit (modération)

Décision développeur du 2026-09-30, à valider avec le client (ajout au DAT §4.1.3).

Les administrateurs disposent d'une rubrique **Journal** (`/admin/journal`) qui liste, du plus
récent au plus ancien, qui a modifié quoi sur le site, **avec le texte avant et après**. Le
cas type : un joueur change sa phrase signature depuis `/compte` et y met des mots
vulgaires - l'entrée est là, avec l'ancien et le nouveau texte, et la recherche retrouve un
mot précis dans le texte modifié.

## Ce qui est journalisé

| Élément (`entity_type`) | Actions | Qui |
|---|---|---|
| Équipe (`team`) | création, modification (champs + chronologie), suppression | administrateur, manager général |
| Joueur (`player`) | création, modification, suppression ; récit et poste modifiés depuis `/compte` | administrateur, manager (d'équipe), **le joueur lui-même** |
| Compte Riot (`riot_account`) | ajout, rattachement/détachement à un joueur, modification, suppression ; lien depuis `/compte` ou le bot `/lier` `/delier` | administrateur, manager, joueur, bot |
| Permissions (`permissions`) | rôles accordés/retirés, administrateur nommé/retiré | administrateur |

Pas encore couverts (suite logique, même mécanisme) : actualités, événements, partenaires,
créateurs, candidatures.

## Fonctionnement

- Table `audit_logs` (`app/db/schema.py`) : acteur (`actor_label` copié au moment de l'action,
  `actor_role`), `action`, `entity_type`/`entity_id`/`entity_label`, `changes` (JSONB
  `{"champ": {"avant": …, "apres": …}}`, seulement les champs qui ont réellement changé) et
  l'horodatage. Une modification qui ne change rien n'écrit rien.
- Une seule fonction d'écriture, `audit.record` (`app/services/audit.py`), appelée par les
  routes **après** la validation de la modification. Un échec d'écriture du journal est
  signalé dans les logs du serveur mais ne fait pas échouer l'action.
  Limite connue : les services valident leur propre transaction, donc modification et
  journal ne sont pas dans la même transaction - si le processus s'arrête pile entre les deux,
  la modification existe sans sa trace.
- Lecture : `GET /api/admin/audit` (`app/api/audit.py`), **administrateurs seulement** (les
  managers et rédacteurs n'y ont pas accès). Filtres : recherche texte (acteur, élément, texte
  modifié), type d'élément, action, période ; pagination par 50.
- Écriture seule : aucune route ne modifie ni ne supprime une ligne.

## RGPD

- **Finalité** : sécurité et modération du site (intérêt légitime). À mentionner dans la
  politique de confidentialité : les actions d'administration et les modifications de fiche
  sont journalisées.
- **Minimisation** : ni mot de passe, ni jeton, ni email, ni adresse IP, ni user-agent. Seuls
  les champs éditoriaux des équipes, joueurs, comptes Riot et rôles sont conservés.
- **Conservation** : `AUDIT_RETENTION_DAYS` (défaut 365 jours). La purge s'exécute au fil des
  écritures (au plus une fois par heure et par processus), sans tâche de fond ni dépendance.
- **Effacement** : `audit.anonymize_actor(conn, user_id)` remplace le pseudo de l'acteur par
  « Compte supprimé » sur toutes ses lignes. À appeler au moment où la suppression de compte
  sera construite (`users.deletion_requested_at` existe déjà, l'export/suppression reste à
  faire, cf. CLAUDE.md contrainte n°5).
  Les textes que la personne a saisis sur SA fiche (récit) figurent dans `changes` : ils
  disparaissent avec la purge, ou plus tôt sur demande en effaçant les lignes concernées.

## Réglage

`AUDIT_RETENTION_DAYS=365` (variable d'environnement, cf. `.env.example`).
