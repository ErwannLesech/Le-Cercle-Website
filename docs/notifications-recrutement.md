# Notifications de candidature : bot Discord et email

Quand quelqu'un envoie une candidature depuis la page **Recrutement** du site,
le backend :

1. l'enregistre en base (table `applications`) ;
2. la publie dans un **salon Discord privé** de l'équipe, par un **bot du
   Cercle** ;
3. l'envoie par **email** aux recruteurs.

```
Formulaire ──► API du site ──┬─► base de données  (toujours)
   (public)                  ├─► bot Discord ──► #candidatures   (si configuré)
                             └─► email SMTP ──► recruteurs        (si configuré)
```

Les deux notifications sont **indépendantes et facultatives** : un canal dont
les réglages sont vides est simplement désactivé, et la panne de l'un
(Discord injoignable, serveur mail refusant la connexion…) n'empêche ni
l'autre canal ni l'enregistrement de la candidature. Les échecs sont écrits
dans les logs du backend.

| Partie | Qui | Durée |
| --- | --- | --- |
| [A. Bot Discord](#a-le-bot-discord), étapes 1 à 6 | Un administrateur du serveur Discord du Cercle | ~15 min |
| [A. Bot Discord](#a-le-bot-discord), étapes 7 à 9 | Le développeur (fichier `.env`) | ~5 min |
| [B. Email](#b-lemail-smtp) | Le développeur, avec l'adresse d'envoi du Cercle | ~10 min |

---

## A. Le bot Discord

### Ce qu'il faut savoir avant de commencer

- Le bot **n'écoute rien** et ne se « connecte » pas au serveur : le backend
  appelle simplement l'API de Discord avec le jeton du bot pour poster un
  message. Conséquence : **le bot apparaît hors ligne** dans la liste des
  membres. C'est normal, il fonctionne quand même.
- Il n'a besoin que de trois permissions dans **un seul salon** : voir le
  salon, y écrire, y afficher des liens/embeds.
- Aucune bibliothèque supplémentaire n'est installée (pas de `discord.py`).

### Étape 1. Activer le mode développeur de Discord

Nécessaire pour copier des identifiants (salon, rôle).

*Paramètres utilisateur* (la roue crantée en bas à gauche) → **Avancés** →
activer **Mode développeur**.

### Étape 2. Créer l'application Discord

1. Ouvrir <https://discord.com/developers/applications> avec le compte
   Discord qui administre le serveur du Cercle.
2. **New Application** → nom : `Le Cercle Recrutement` (c'est le nom sous
   lequel le bot postera) → accepter les conditions → **Create**.
3. Dans **General Information**, ajouter si possible le logo du Cercle : ce
   sera l'avatar du bot.

> **Pourquoi une application séparée** de celle utilisée pour la connexion au
> site (`DISCORD_CLIENT_ID`) ? Pour isoler les accès : si le jeton du bot fuit,
> on le régénère sans toucher à la connexion des membres. Réutiliser la même
> application reste techniquement possible.

> **Bonne pratique :** dans le portail, menu **Teams**, créer une équipe
> « Le Cercle » et y transférer l'application, pour qu'elle ne dépende pas d'un
> seul compte personnel.

### Étape 3. Configurer le bot et récupérer son jeton

Dans le menu de gauche : **Bot**.

1. **Public Bot** : **désactiver**. Sans cela, n'importe qui pourrait inviter
   ce bot sur son propre serveur.
2. **Privileged Gateway Intents** : laisser **tout désactivé** (le bot n'en
   utilise aucun).
3. **Reset Token** → confirmer → **copier le jeton**. Discord ne l'affiche
   **qu'une seule fois** : le coller tout de suite dans un endroit sûr (gestionnaire
   de mots de passe). Il servira à l'étape 7 (`DISCORD_BOT_TOKEN`).

> ⚠️ Ce jeton donne le contrôle du bot. Ne jamais le publier, le coller dans
> un message Discord, ni le committer dans le dépôt. S'il fuit : **Reset
> Token** (l'ancien cesse de fonctionner immédiatement) puis mettre à jour le
> `.env`.

### Étape 4. Créer le salon privé des candidatures

Dans le serveur Discord du Cercle :

1. Créer un salon texte, par exemple `#candidatures`, **privé** :
   *Modifier le salon* → **Permissions** → activer **Salon privé** (ou retirer
   « Voir le salon » à `@everyone`).
2. Donner l'accès aux recruteurs (le rôle de l'équipe, ou les personnes une à
   une) : « Voir le salon » et « Envoyer des messages ».

Les candidatures contiennent des données personnelles (pseudo, contact,
motivation) : ce salon ne doit être visible que des personnes qui recrutent.

### Étape 5. Inviter le bot sur le serveur

1. Dans le portail : **OAuth2** → **URL Generator**.
2. **Scopes** : cocher uniquement **`bot`**.
3. **Bot Permissions** : cocher uniquement :
   - **View Channels**
   - **Send Messages**
   - **Embed Links**
4. Copier l'**URL générée** en bas de page, l'ouvrir dans le navigateur,
   choisir le serveur du Cercle → **Autoriser**.

Raccourci équivalent (remplacer `APPLICATION_ID` par l'*Application ID*
visible dans **General Information**) :

```
https://discord.com/oauth2/authorize?client_id=APPLICATION_ID&scope=bot&permissions=19456
```

`19456` = View Channels (1024) + Send Messages (2048) + Embed Links (16384).

Le bot apparaît alors dans la liste des membres (hors ligne, c'est normal),
avec un rôle du même nom que l'application.

> **Piège classique.** Si le salon `#candidatures` est privé (étape 4), le bot
> **ne le voit pas** par défaut, même avec la permission « View Channels » sur
> le serveur : le refus appliqué à `@everyone` dans le salon lui est aussi
> appliqué. Il faut l'autoriser **explicitement dans ce salon** :
> *Modifier le salon* → **Permissions** → **+** → choisir le rôle
> **Le Cercle Recrutement** (le rôle du bot) → activer **Voir le salon**,
> **Envoyer des messages**, **Intégrer des liens**.

### Étape 6. Copier les identifiants

Avec le mode développeur activé (étape 1) :

- **Salon** : clic droit sur `#candidatures` → **Copier l'identifiant du
  salon** → c'est `DISCORD_RECRUITMENT_CHANNEL_ID` (un nombre de 17 à 20
  chiffres).
- **Rôles à prévenir** *(facultatifs)* : le bot peut mentionner **deux** rôles à
  chaque candidature — *Chef recruteur* et *Recruteur*. *Paramètres du
  serveur* → **Rôles** → clic droit sur le rôle → **Copier l'identifiant du
  rôle** → `DISCORD_RECRUITMENT_HEAD_ROLE_ID` (chef recruteur) et
  `DISCORD_RECRUITMENT_ROLE_ID` (recruteur). Chacun est indépendant : un seul
  renseigné = un seul rôle mentionné, aucun = pas de mention. Les rôles doivent
  être **mentionnables** (option « Autoriser tout le monde à @mentionner ce
  rôle » dans leurs réglages), sinon Discord ignore la mention.
- **Adresse du site** *(facultatif)* : `SITE_URL` (`https://<domaine>`, sans
  `/` final) ajoute un lien vers le site dans les messages Discord du
  classement et dans l'email.

### Étape 7. Renseigner le fichier `.env`

À la racine du dépôt (le fichier `.env` réel n'est jamais committé) :

```env
DISCORD_BOT_TOKEN=le_jeton_copié_à_l_étape_3
DISCORD_RECRUITMENT_CHANNEL_ID=123456789012345678
# Facultatif : rôles mentionnés à chaque candidature (laisser vide sinon).
DISCORD_RECRUITMENT_HEAD_ROLE_ID=   # chef recruteur
DISCORD_RECRUITMENT_ROLE_ID=        # recruteur
SITE_URL=https://<domaine>
```

Puis redémarrer le backend pour qu'il relise le fichier :

```bash
docker compose up -d --force-recreate --no-deps backend
```

> `docker compose restart backend` ne suffit **pas** : il ne relit pas
> `env_file`.

### Étape 8. Tester le bot seul

Sans passer par le site, en envoyant un message brut avec le jeton.

**PowerShell** (Windows) :

```powershell
$token   = "COLLER_LE_JETON"
$channel = "COLLER_L_ID_DU_SALON"
Invoke-RestMethod -Method Post `
  -Uri "https://discord.com/api/v10/channels/$channel/messages" `
  -Headers @{ Authorization = "Bot $token" } `
  -UserAgent "DiscordBot (https://github.com/ErwannLesech/le-cercle-website, 1.0)" `
  -ContentType "application/json" `
  -Body '{"content":"Test du bot de recrutement"}'
```

**Bash** :

```bash
curl -X POST "https://discord.com/api/v10/channels/$CHANNEL/messages" \
  -H "Authorization: Bot $TOKEN" -H "Content-Type: application/json" \
  -H "User-Agent: DiscordBot (https://github.com/ErwannLesech/le-cercle-website, 1.0)" \
  -d '{"content":"Test du bot de recrutement"}'
```

Le message doit apparaître dans `#candidatures`, posté par le bot. En cas
d'erreur, voir le [dépannage](#dépannage-discord).

### Étape 9. Tester avec une vraie notification

Une fausse candidature, sans rien enregistrer en base (à lancer avec le
backend configuré) :

```bash
docker compose exec backend python -c "
import logging; logging.basicConfig(level=logging.INFO, format='%(levelname)s: %(message)s')
from datetime import UTC, datetime; from uuid import uuid4
from app.services import notifications
notifications.notify_new_application({'id': uuid4(), 'role_sought': 'coach', 'handle': 'Test', 'contact': 'test@example.com', 'motivation': 'Message de test des notifications.', 'link': None, 'created_at': datetime.now(UTC)})"
```

Sortie attendue : `INFO: Candidature xxxxxxxx : équipe prévenue par Discord`
(et `par email` si la partie B est configurée). Ou remplir le vrai formulaire
sur <http://localhost:5173/recrutement> (la candidature sera alors bien
enregistrée en base).

### À quoi ressemble le message

Un « embed » à la couleur du site (rouge encre) :

```
@Chef recruteur @Recruteur — nouvelle candidature à examiner.   ← si les rôles sont renseignés
┃ Nouvelle candidature — Joueur
┃ Support depuis trois saisons, Diamant 2. Je cherche une structure
┃ sérieuse pour progresser en équipe.
┃
┃ Pseudo            Contact
┃ Nova#EUW          nova@example.com
┃
┃ Lien
┃ https://www.op.gg/summoners/euw/Nova-EUW
┃
┃ Candidature 8f14e45f · aujourd'hui à 14:30
```

Le texte saisi par le candidat **ne peut jamais mentionner** `@everyone`,
`@here` ni un rôle : le backend interdit toutes les mentions sauf celle du rôle
de recrutement configurés (chef recruteur, recruteur).

### Dépannage Discord

Le détail est dans les logs : `docker compose logs backend`, ligne
`Candidature xxxxxxxx : notification Discord échouée : …`.

| Message dans les logs | Cause probable | Correction |
| --- | --- | --- |
| `HTTP 401` | Jeton invalide, ou régénéré depuis | Copier à nouveau le jeton (étape 3), recréer le backend (étape 7) |
| `HTTP 403 — Missing Access (code 50001)` | Le bot n'est pas sur le serveur, ou **ne voit pas le salon** | Vérifier l'invitation (étape 5) et surtout l'autorisation **dans le salon** (piège de l'étape 5) |
| `HTTP 403 — Missing Permissions (code 50013)` | Il manque « Envoyer des messages » ou « Intégrer des liens » | Ajouter la permission dans le salon |
| `HTTP 404 — Unknown Channel (code 10003)` | Mauvais identifiant de salon | Recopier l'identifiant du **salon** (pas du serveur ni du message) |
| `HTTP 429` | Trop de messages d'un coup | Le backend réessaie une fois si l'attente est courte ; sinon la candidature reste en base |
| `Discord injoignable` | Réseau du serveur, panne Discord | Réessayer ; la candidature est déjà en base |
| Aucun message, aucun log | `DISCORD_BOT_TOKEN` ou `DISCORD_RECRUITMENT_CHANNEL_ID` vide | Le canal est désactivé : renseigner les deux |
| Le message arrive sans mention | Rôle non mentionnable, ou identifiant incorrect | Voir l'étape 6 |
| Le bot est « hors ligne » | **Normal** | Rien à faire |

---

## B. L'email (SMTP)

Le backend envoie l'email avec la bibliothèque standard Python : il suffit
d'un compte d'envoi (SMTP). Le message est en **HTML aux couleurs du site** (fond crème, filet rouge encre, motivation
en citation, boutons « Répondre » et « Voir le profil »), avec une version texte brut
pour les clients qui n'affichent pas le HTML. Tout ce que saisit le candidat est échappé :
aucun HTML injecté ne s'exécute, et un lien qui n'est pas en http(s) n'est jamais cliquable.
Si le candidat
a donné une adresse email comme moyen de contact, le bouton « Répondre » écrit
directement à cette personne.

### Réglages

Dans le `.env` :

| Variable | Rôle |
| --- | --- |
| `SMTP_HOST` | Serveur d'envoi. **Vide = email désactivé.** |
| `SMTP_PORT` | `587` (STARTTLS, courant) ou `465` (SSL) |
| `SMTP_SECURITY` | `starttls`, `ssl` ou `none` (relais local de confiance uniquement) |
| `SMTP_USER` / `SMTP_PASSWORD` | Identifiants du compte d'envoi |
| `SMTP_FROM` | Expéditeur affiché, ex. `Le Cercle <recrutement@lecercle.example>`. À défaut : `SMTP_USER` |
| `RECRUITMENT_EMAIL_TO` | Destinataires, séparés par des virgules. **Vide = email désactivé.** |

Exemples (à confirmer dans l'aide de ton fournisseur) :

```env
# Gmail / Google Workspace — nécessite la validation en deux étapes et un
# « mot de passe d'application » (compte Google → Sécurité), pas le mot de
# passe habituel.
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURITY=starttls
SMTP_USER=recrutement@lecercle.example
SMTP_PASSWORD=mot_de_passe_d_application
RECRUITMENT_EMAIL_TO=aton@lecercle.example, recrutement@lecercle.example
```

```env
# Hébergeur avec boîte mail sur le domaine (exemple : port SSL)
SMTP_HOST=ssl0.ovh.net
SMTP_PORT=465
SMTP_SECURITY=ssl
SMTP_USER=recrutement@lecercle.example
SMTP_PASSWORD=...
```

Après modification : `docker compose up -d --force-recreate --no-deps backend`, puis
relancer le test de l'étape 9.

### Dépannage email

| Message dans les logs | Cause probable |
| --- | --- |
| `SMTPAuthenticationError` | Identifiants refusés (avec Gmail : mot de passe d'application requis) |
| `ConnectionRefusedError`, `TimeoutError` | Mauvais hôte ou port, ou sortie SMTP bloquée par l'hébergeur du serveur |
| `SSLError` | `SMTP_SECURITY` ne correspond pas au port (587 ↔ `starttls`, 465 ↔ `ssl`) |
| Email envoyé mais introuvable | Regarder les indésirables ; utiliser une adresse d'expédition du domaine du Cercle, et configurer SPF/DKIM chez l'hébergeur |

---

## Mise en production : à ne pas oublier

> La feuille de route complète (créer l'adresse mail du Cercle, authentifier le
> domaine, checklist avant ouverture) est dans
> [`mise-en-production-recrutement.md`](mise-en-production-recrutement.md).

- **Adresse IP des visiteurs.** Le formulaire limite les envois par adresse IP
  (5 par heure, `APPLICATION_MAX_PER_IP_PER_HOUR`) et au total (40 par heure,
  `APPLICATION_MAX_PER_HOUR`) pour éviter qu'un script n'inonde la base, la
  boîte mail et le salon Discord. Derrière un reverse proxy (Caddy, Nginx…),
  le backend ne voit que l'adresse **du proxy** : **tous les visiteurs
  partageraient alors le même plafond de 5 candidatures par heure**. Il faut
  dire à uvicorn de faire confiance à l'en-tête `X-Forwarded-For` du proxy, en
  définissant la variable d'environnement `FORWARDED_ALLOW_IPS` (l'adresse du
  proxy ; `*` uniquement si le port du backend n'est **pas** joignable
  directement depuis l'extérieur).
- **Durée de conservation.** Une candidature non acceptée est supprimée au
  bout de `APPLICATION_RETENTION_DAYS` jours (365 par défaut, point encore
  ouvert avec le client, DAT §4.1.6). La suppression a lieu à chaque nouvelle
  candidature, sans tâche planifiée. Le texte affiché sur le formulaire
  (« 12 mois ») est dans `frontend/src/data/recruitment.ts`
  (`RETENTION_MONTHS`) : à garder aligné.
- **Données personnelles.** Les candidatures passent par Discord et par un
  fournisseur de messagerie : à mentionner dans la politique de
  confidentialité (le consentement affiché au candidat l'indique déjà).
- **Secrets.** `DISCORD_BOT_TOKEN` et `SMTP_PASSWORD` ne vont que dans le
  `.env` du serveur, jamais dans le dépôt.

## Évolutions possibles (hors périmètre actuel)

- Liste des candidatures dans l'espace d'administration (statut
  nouveau / accepté / refusé, notes internes) ; une candidature « Créateur »
  acceptée alimenterait directement la page Créateurs (DAT §4.1.6).
- Un fil de discussion créé automatiquement sous chaque candidature, pour que
  l'équipe en débatte sans polluer le salon (permission supplémentaire
  « Create Public Threads » pour le bot).
- Boutons « Accepter / Refuser » sous le message : ils demandent un point
  d'entrée « Interactions » côté backend, donc plus de mise en place.
