# Bot Discord du classement : `/lier`, `/delier`, `/rang`, `/classement`

Décision développeur du 2026-09-27, à valider avec le client (ajout au DAT) :
ouvre le classement à la communauté du serveur Discord, sans compte sur le
site. `/lier` rattache le compte Riot à un **vrai joueur** (`players`), pas à
un compte orphelin : retrouvé par `discord_id` (stable, jamais le pseudo,
qui peut changer) s'il existe déjà, sinon créé à la volée — la fiche se gère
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
   (pas de scope `bot`, pas de permission à cocher — les commandes « slash »
   fonctionnent en HTTP pur, sans utilisateur bot classique) :

   ```
   https://discord.com/api/oauth2/authorize?client_id=<APPLICATION_ID>&scope=applications.commands
   ```
4. Copier trois valeurs (page *General Information* et menu *Bot*) : l'**Application
   ID**, la **Public Key**, et le **jeton du bot** (*Bot* → *Reset Token* — ne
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

- **`/lier riot_id:Pseudo#TAG`** — rattache un compte Riot au joueur de la
  personne qui tape la commande :
  - un joueur existe déjà pour son `discord_id` (un joueur de la structure qui
    lie ses comptes, ou un joueur communauté d'un précédent `/lier`) → le
    compte s'y ajoute, jamais de doublon ;
  - sinon, un nouveau joueur **communauté** est créé (`team_id` NULL,
    `is_global_staff` false, pseudo Discord par défaut) — visible et éditable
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
  `DISCORD_LADDER_MAX_ACCOUNTS_PER_PERSON` comptes **ajoutés par le bot**
  (`source='bot'`) pour la même personne — les comptes qu'un administrateur a
  ajoutés à la main ne comptent pas dans ce plafond.
- **`/delier`** — retire les comptes ajoutés **par cette commande** pour la
  personne qui l'exécute (RGPD). Ne touche jamais un compte qu'un
  administrateur a rattaché à la main (`source='admin'`), même si son
  `discord_id` correspond. Si la fiche joueur redevient vide (plus aucun
  compte Riot) ET qu'elle n'est rattachée à aucune équipe ni cochée « Staff
  global », elle est supprimée avec ; sinon (joueur de la structure, staff)
  elle est conservée, vide, en attendant un nouveau compte.
- **`/rang`** — rang SoloQ de ses propres comptes liés. Réponse privée,
  lecture seule (aucun appel Riot : la donnée vient de la dernière
  synchronisation, comme la page Classement du site).
- **`/classement top:10`** — le haut du classement (10 par défaut, 25 au
  maximum). Réponse **publique** dans le salon : c'est le but recherché
  (« se comparer »), contrairement à `/lier`/`/delier`/`/rang`.

## Staff global (`players.is_global_staff`)

Un joueur sans équipe (`team_id` NULL) n'apparaît sur la page publique
Équipes, section « sans équipe », que si cette case est cochée en
administration (fiche joueur, panneau de droite). Coché pour le staff qui
n'appartient à aucune équipe (head coach, manager général, recruteur…) ;
décoché par défaut — en particulier pour un joueur communauté créé par
`/lier`, qui reste géré en administration sans être public tant qu'un
administrateur ne l'a pas explicitement coché ou rattaché à une équipe.
L'administration, elle, voit toujours tout le monde, coché ou non.

## Ce qui reste à trancher avec le client

- **Rate limits.** Chaque `/lier` ajoute un compte de plus à synchroniser :
  avec une clé de développement, les tâches périodiques (ladder + live)
  utilisent déjà ~88 % du budget (cf. `docs/joueurs-riot.md`). Un afflux de
  demandes `/lier` peut dégrader la fraîcheur du classement de la structure. À
  surveiller ; une clé de production lève largement cette contrainte.
- **Usurpation.** Rien ne prouve que la personne qui tape `/lier` possède
  réellement ce compte Riot — le pseudo est de toute façon public sur le
  classement, et un administrateur peut supprimer un compte ou une fiche
  joueur (`/admin/joueurs`) en cas d'abus.
- **Handle par défaut.** Un joueur communauté créé à la volée reprend le
  pseudo Discord tel quel (aucune vérification d'unicité ni de contenu au-delà
  des règles habituelles d'une fiche joueur) : à surveiller si des pseudos
  déplacés apparaissent en administration.
