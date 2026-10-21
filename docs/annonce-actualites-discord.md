# Annonce Discord d'une actualité publiée

Quand une actualité reste publiée quelques minutes, le bot Discord du classement
(« Le Cercle », celui de `/lier`) publie une annonce dans un salon dédié.

Le message contient :

- l'**image** de l'actualité en grand (couverture, ou vignette de la vidéo) ;
- le **titre**, cliquable vers la page de l'actualité ;
- le début du **texte en markdown** (titres, listes, citations, gras, liens), environ
  1000 caractères coupés en fin de paragraphe, avec « Lire la suite sur le site » si le texte
  est plus long. Discord n'affiche pas les images ni les tableaux : les images sont retirées
  et chaque rangée de tableau devient une ligne ;
- la catégorie juste sous le titre, et l'auteur pour une actualité de la communauté ;
- une invitation **« Un like fait plaisir »** et deux boutons : **Lire l'article** et **Liker
  l'article**. Ce dernier ouvre la page sur `#like` : le site défile jusqu'au bloc d'invitation
  à liker (`NewsDetail.tsx`). Les annonces d'avant les likes pointent vers `#avis`, toujours géré.

## Quand l'annonce part

- **Après 3 minutes de publication** (`NEWS_ANNOUNCE_DELAY_SECONDS=180`) : on peut
  publier pour tester puis repasser en brouillon dans l'intervalle sans que le salon ne le voie.
- « Publiée » a le sens du site public : date de publication atteinte et, pour la
  communauté, validée par la modération. Une actualité **programmée** est comptée à
  partir de sa date de publication, pas de sa création.
- **Une annonce par date de publication** (`posts.announced_at`) : modifier une actualité sans
  toucher à sa date ne la ré-annonce pas. **Changer la date de publication** (à la minute près)
  remet l'annonce à faire : elle part 3 minutes après la nouvelle date si l'actualité est toujours
  publiée. Repasser en brouillon puis republier fixe une nouvelle date, donc relance aussi
  l'annonce. Pour annoncer sans toucher à la date, remettre `announced_at` à `NULL` en base.
- Les actualités publiées **avant** ce déploiement sont marquées comme déjà annoncées
  au premier démarrage : l'historique n'est pas republié.
- Fenêtre de 24 h (`NEWS_ANNOUNCE_MAX_AGE_SECONDS`) : une date de publication volontairement
  ancienne, ou une longue panne, ne fait pas ressortir une actualité des jours plus tard.
- Les événements ne sont pas concernés (actualités seulement).

La vérification tourne toutes les minutes (`NEWS_ANNOUNCE_INTERVAL_SECONDS`), dans le
processus backend, comme les tâches du classement : pas de worker ni d'ordonnanceur en
plus. En cas d'échec d'envoi (Discord injoignable, salon inaccessible), l'annonce est
retentée à la minute suivante tant que l'actualité est dans la fenêtre, et l'échec
est écrit dans les logs.

## Mise en place

1. **Donner au bot le droit d'écrire.** Le bot du classement a été invité avec le
   seul scope `applications.commands` (cf. `discord-classement.md`), ce qui suffit aux
   commandes mais pas pour poster dans un salon. Le ré-inviter avec le scope `bot` et
   les permissions *Voir le salon*, *Envoyer des messages* et *Intégrer des liens*
   (valeur `19456`) :

   ```
   https://discord.com/oauth2/authorize?client_id=<APPLICATION_ID>&scope=bot+applications.commands&permissions=19456
   ```

   Ou, sans ré-invitation, ajouter le bot à la main dans les permissions du salon
   d'annonce si le bot est déjà membre du serveur avec le scope `bot`.
2. **Créer le salon** (par exemple `#actualités`) et copier son identifiant (clic droit,
   *Copier l'identifiant du salon*, mode développeur activé).
3. **Renseigner le `.env`** puis redémarrer le backend :

   ```
   DISCORD_NEWS_CHANNEL_ID=<identifiant du salon>
   DISCORD_NEWS_ROLE_IDS=            # facultatif : rôles à mentionner, séparés par des virgules
   SITE_URL=https://<domaine>        # déjà requis par les autres messages Discord
   ```

   Le jeton utilisé est `DISCORD_LADDER_BOT_TOKEN`. Tant que le salon, le jeton ou
   `SITE_URL` manquent, aucune annonce n'est envoyée (rien ne casse, les actualités
   restent publiées normalement).

## Comprendre une annonce qui n'est pas partie

Les logs du backend disent tout (ligne `Actualité <8 premiers caractères de l'id>` pour chaque
annonce) :

```bash
docker compose -f docker-compose.prod.yml logs --since 24h backend | grep -i "annonce"
```

- `Annonce Discord des actualités désactivée, réglage manquant : …` au démarrage : la
  tâche n'a pas été lancée, le message nomme les variables absentes du `.env`. Un `.env` modifié
  n'est lu qu'à la recréation du conteneur (`--force-recreate --no-deps backend`, cf.
  `deploiement-vps.md`).
- `Annonce Discord des actualités activée` : la tâche tourne. Une ligne
  `annonce Discord échouée : …` donne alors la raison renvoyée par Discord (403 : le bot n'a pas
  accès au salon ; 404 : mauvais identifiant de salon ; 401 : jeton invalide).
- Aucune ligne pour l'actualité : elle ne remplissait pas les conditions. Vérifier en base :

  ```sql
  SELECT slug, published_at, review_status, announced_at FROM posts
  WHERE kind = 'news' ORDER BY published_at DESC LIMIT 5;
  ```

  `announced_at` renseigné = déjà annoncée (voir plus haut), `review_status` autre que `approved`
  = en attente de modération, `published_at` à plus de 24 h = hors fenêtre.
- Les logs Docker repartent à zéro quand le conteneur est recréé (déploiement) : une annonce
  ratée avant un redéploiement n'y figure plus.

## Sécurité du message

Le texte d'une actualité (surtout celui d'un contributeur de la communauté) ne peut
jamais mentionner `@everyone` ni un rôle : les mentions de
`allowed_mentions` se limitent aux seuls rôles configurés dans `DISCORD_NEWS_ROLE_IDS`.

Aucune donnée nouvelle n'est collectée : le nom de l'auteur d'une actualité de la
communauté est déjà affiché publiquement sur le site.
