# Bot Discord du classement : `/lier`, `/delier`, `/rang`, `/classement`

Décision développeur du 2026-09-27, à valider avec le client (ajout au DAT) :
ouvre le classement à la communauté du serveur Discord, sans compte sur le
site. `/lier` rattache le compte Riot à un **vrai joueur** (`players`), pas à
un compte orphelin : retrouvé par `discord_id` (stable, jamais le pseudo,
qui peut changer) s'il existe déjà, sinon créé à la volée - la fiche se gère
tout de suite en administration, comme n'importe quel joueur.

```
Discord (/lier riot_id) ──► backend (Interactions Endpoint) ──┬─► Riot (1 appel, limiteur)
                                                                └─► base de données (players, riot_accounts)
```

Contrairement au bot de recrutement (`docs/notifications-recrutement.md`), ce
bot **reçoit** des commandes : il lui faut une adresse HTTPS publique que
Discord appelle à chaque frappe de commande (« Interactions Endpoint »).
Toujours en HTTP pur, jamais de connexion permanente (gateway) : un seul
processus backend, comme le reste du projet (CLAUDE.md contrainte n°1).

| Partie | Qui | Durée |
| --- | --- | --- |
| [A. L'application Discord](#a-lapplication-discord) | Un administrateur du serveur Discord du Cercle | ~10 min |
| [B. Le `.env`](#b-le-env) | Le développeur | ~5 min |
| [C. Enregistrer les commandes](#c-enregistrer-les-commandes) | Le développeur | ~2 min |
| [D. Tester en local (tunnel)](#d-tester-en-local-tunnel) | Le développeur | ~10 min |

---

## A. L'application Discord

1. Mode développeur activé (Paramètres utilisateur → Avancés).
2. <https://discord.com/developers/applications> → **New Application** → nom
   « Le Cercle Classement » (application séparée de celle du recrutement : un
   jeton qui fuit ne compromet que ce bot).
3. Inviter le bot sur le serveur, **scope `applications.commands` seulement**
   (pas de scope `bot`, pas de permission à cocher - les commandes « slash »
   fonctionnent en HTTP pur, sans utilisateur bot classique) :

   ```
   https://discord.com/api/oauth2/authorize?client_id=<APPLICATION_ID>&scope=applications.commands
   ```
4. Copier trois valeurs (page *General Information* et menu *Bot*) : l'**Application
   ID**, la **Public Key**, et le **jeton du bot** (*Bot* → *Reset Token* - ne
   s'affiche qu'une fois).
5. Clic droit sur le serveur du Cercle → *Copier l'identifiant du serveur*.

## B. Le `.env`

À la racine du dépôt, jamais commité :

```
DISCORD_LADDER_APP_ID=<Application ID>
DISCORD_LADDER_PUBLIC_KEY=<Public Key>
DISCORD_LADDER_BOT_TOKEN=<jeton du bot>
DISCORD_LADDER_GUILD_ID=<ID du serveur>
DISCORD_LADDER_MAX_ACCOUNTS_PER_PERSON=2
```

Tant que les trois premières valeurs ne sont pas toutes renseignées,
`/api/discord/interactions` répond 503 : rien ne casse, le bot est simplement
inactif (même logique que les canaux du recrutement).

## C. Enregistrer les commandes

```
docker compose exec backend python -m app.cli.register_discord_commands
```

Enregistrées pour **ce serveur seulement** (`DISCORD_LADDER_GUILD_ID`) : elles
apparaissent tout de suite, contrairement à des commandes globales (jusqu'à une
heure de propagation). À relancer à chaque fois qu'une commande change
(le script remplace toute la liste).

## D. Tester en local (tunnel)

Discord doit pouvoir appeler ton backend en HTTPS : en développement, un tunnel
(par exemple `cloudflared tunnel --url http://localhost:8000`) donne une
adresse `https://….trycloudflare.com`. Dans le portail développeur, onglet
*General Information*, champ **Interactions Endpoint URL** :

```
https://<adresse-du-tunnel-ou-du-domaine>/api/discord/interactions
```

Discord envoie un `PING` de vérification dès l'enregistrement du champ ; s'il
échoue, le champ n'est pas sauvegardé (vérifier que le backend tourne et que le
tunnel pointe bien sur le port 8000). En production, c'est l'adresse du VPS.

---

## Les commandes

- **`/lier riot_id:Pseudo#TAG`** - rattache un compte Riot au joueur de la
  personne qui tape la commande :
  - un joueur existe déjà pour son `discord_id` (un joueur de la structure qui
    lie ses comptes, ou un joueur communauté d'un précédent `/lier`) → le
    compte s'y ajoute, jamais de doublon ;
  - sinon, un nouveau joueur **communauté** est créé (aucune équipe dans `player_teams`,
    `is_global_staff` false, pseudo Discord par défaut) - visible et éditable
    tout de suite en administration, mais invisible sur la page publique
    Équipes tant qu'un administrateur ne l'a pas rattaché à une équipe ou coché
    « Staff global » (cf. plus bas).

  Réponse **privée** (visible par la seule personne qui tape la commande). Un
  seul appel Riot synchrone (résoudre le Riot ID, comme l'ajout par
  l'administration), puis un rafraîchissement complet est déposé dans la file
  habituelle (`app/services/riot_queue.py`) : jamais d'appel Riot hors du
  limiteur centralisé (CLAUDE.md contrainte n°1). Discord n'accordant que 3
  secondes pour répondre, la commande accuse réception tout de suite
  (« … réfléchit ») puis remplace son message une fois le compte traité.
  Garde-fous : un Riot ID déjà enregistré (le sien ou celui de quelqu'un
  d'autre) est refusé, de même qu'au-delà de
  `DISCORD_LADDER_MAX_ACCOUNTS_PER_PERSON` comptes **self-service**
  (`source` IN `('bot', 'site')`, cf. [page Compte du site](#page-compte-du-site)
  plus bas) pour la même personne - les comptes qu'un administrateur a
  ajoutés à la main (`source='admin'`) ne comptent pas dans ce plafond.
- **`/delier`** - retire TOUS les comptes self-service (`source` IN
  `('bot', 'site')`) de la personne qui exécute la commande, qu'ils aient été
  liés par `/lier` ou depuis la page Compte du site (RGPD). Ne touche jamais
  un compte qu'un administrateur a rattaché à la main (`source='admin'`),
  même si son `discord_id` correspond. Si la fiche joueur redevient vide
  (plus aucun compte Riot) ET qu'elle n'est rattachée à aucune équipe ni
  cochée « Staff global », elle est supprimée avec ; sinon (joueur de la
  structure, staff) elle est conservée, vide, en attendant un nouveau compte.
- **`/rang`** - rang SoloQ de ses propres comptes liés, une carte par compte
  (icône d'invocateur, emblème et jauge de LP, bilan, winrate). Réponse privée,
  lecture seule (aucun appel Riot : la donnée vient de la dernière
  synchronisation, comme la page Classement du site).
- **`/classement top:10`** - le haut du classement (10 par défaut, 25 au
  maximum). Réponse **publique** dans le salon : c'est le but recherché
  (« se comparer »), contrairement à `/lier`/`/delier`/`/rang`. Mise en forme
  façon page Classement : **podium en trois cartes** (or, argent, bronze, avec
  icône du joueur et emblème du rang) puis un tableau pour les places suivantes ;
  un lien vers le site s'ajoute si `SITE_URL` est renseigné.

## Mise en forme des réponses

Toutes les réponses du bot sont des « embeds » Discord construits par
`app/services/discord_embeds.py` (fonctions pures, sans réseau) : couleurs de
la DA du site (rouge encre, doré, argent, bronze), erreurs en rouge, confirmations
en doré. Les paliers sont en français (Fer… Challenger). Discord n'affiche pas
le SVG : les emblèmes de rang viennent de la version PNG de Community Dragon
(`riot_assets.rank_emblem_png_url`). Aucune réponse ne peut mentionner
quelqu'un (`allowed_mentions: {parse: []}`), même si un pseudo contient `@everyone`.

## Staff global (`players.is_global_staff`)

Un joueur sans équipe (aucune ligne dans `player_teams`) n'apparaît sur la page publique
Équipes, section « sans équipe », que si cette case est cochée en
administration (fiche joueur, panneau de droite). Coché pour le staff qui
n'appartient à aucune équipe (head coach, manager général, recruteur…) ;
décoché par défaut - en particulier pour un joueur communauté créé par
`/lier`, qui reste géré en administration sans être public tant qu'un
administrateur ne l'a pas explicitement coché ou rattaché à une équipe.
L'administration, elle, voit toujours tout le monde, coché ou non.

## Page Compte du site

Décision développeur du 2026-09-27, à valider avec le client : la page Compte
du site (`/compte`) fait maintenant la même chose que `/lier` et `/delier`,
pour qui préfère un formulaire à une commande Discord - un champ Riot ID et,
sous chaque compte déjà lié, un bouton corbeille.

La page Classement invite à lier son compte : à côté du bouton « Actualiser », un
bouton rouge « Lier mon compte Riot » (`LinkAccountPrompt`) mène à `/compte#comptes-riot`.
La page Compte y défile, met le focus sur le champ Riot ID et entoure la section
un instant. Le lien disparaît dès que la personne connectée a un compte lié ;
un visiteur non connecté est renvoyé vers la connexion, l'ancre est conservée.

```
Site (page Compte) ──► POST/DELETE /api/players/me/riot-accounts ──┬─► Riot (même limiteur/file)
                                                                     └─► base de données (mêmes tables)
```

Mêmes fonctions, mêmes garde-fous que le bot - pas un second chemin parallèle :

- `POST /api/players/me/riot-accounts` appelle
  `teams.get_or_create_player_by_discord` (retrouve ou crée le joueur par
  `discord_id`, comme `/lier`) puis `riot_refresh.add_account`, avec
  `source='site'` au lieu de `source='bot'`.
- `DELETE /api/players/me/riot-accounts/{id}` appelle
  `riot_accounts.delete_self_service` restreint à UN compte - jamais un
  compte `source='admin'`, même sur sa propre fiche - et supprime la fiche
  joueur dans les mêmes conditions que `/delier` (vide, sans équipe, sans
  « Staff global »).
- Le plafond (`DISCORD_LADDER_MAX_ACCOUNTS_PER_PERSON`,
  `riot_accounts.count_self_service`) est PARTAGÉ entre les deux canaux : lier
  2 comptes par `/lier` puis en retenter un 3ᵉ sur le site (ou l'inverse) est
  refusé de la même façon.
- La personne doit être connectée au site (donc déjà passée par Discord OAuth,
  cf. CLAUDE.md contrainte n°5) : son `discord_id` est celui de sa session,
  jamais saisi.

## Ce qui reste à trancher avec le client

- **Rate limits.** Chaque compte lié (bot ou site) ajoute un compte de plus à
  synchroniser : avec une clé de développement, les tâches périodiques
  (ladder + live) utilisent déjà ~88 % du budget (cf. `docs/joueurs-riot.md`).
  Un afflux de demandes de liaison peut dégrader la fraîcheur du classement de
  la structure. À surveiller ; une clé de production lève largement cette
  contrainte.
- **Usurpation.** Rien ne prouve que la personne qui lie un compte (Discord ou
  site) possède réellement ce compte Riot - le pseudo est de toute façon
  public sur le classement, et un administrateur peut supprimer un compte ou
  une fiche joueur (`/admin/joueurs`) en cas d'abus.
- **Handle par défaut.** Un joueur communauté créé à la volée reprend le
  pseudo Discord tel quel (aucune vérification d'unicité ni de contenu au-delà
  des règles habituelles d'une fiche joueur) : à surveiller si des pseudos
  déplacés apparaissent en administration.
