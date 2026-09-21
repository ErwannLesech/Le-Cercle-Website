# Créateurs — roster et statut « En direct » Twitch

La page **Créateurs** est un roster : chaque créateur a une fiche (avatar, pseudo, spécialité,
jeu, présentation FR/EN, chaîne Twitch, autres réseaux). Quand une chaîne est en live, son
badge « En direct » apparaît sur sa fiche, dans un encart en tête de la page Créateurs et dans
le Hero de l'accueil.

Tout se gère dans **Administration → Créateurs**. Le site fonctionne sans aucune configuration
Twitch ; celle-ci sert uniquement à ce que le badge se mette à jour **tout seul**.

## Comment le badge se met à jour

Aucun polling : le backend s'abonne une fois par chaîne aux événements Twitch EventSub
`stream.online` et `stream.offline` (DAT §4.1.5), et Twitch appelle ensuite
`POST /api/twitch/eventsub`. Chaque appel est signé (HMAC-SHA256) : sans signature valide, il
est refusé. Le site ne lit que la base (`creators.is_live`) et se rafraîchit toutes les 60 s
côté navigateur ; aucun visiteur ne déclenche d'appel vers Twitch. Aucune autorisation du
créateur n'est nécessaire, l'identifiant public de sa chaîne suffit.

Seuls les vrais lives comptent (les rediffusions et premières annoncées par Twitch sont
ignorées).

## Mise en place

1. **Créer une application Twitch** sur <https://dev.twitch.tv/console/apps> (catégorie
   « Website Integration », type de client « Confidential »). L'URL de redirection OAuth est
   obligatoire dans le formulaire mais non utilisée ici (`http://localhost` convient). Relever
   l'**ID client** et générer un **secret client**.
2. **Inventer un secret pour les notifications** (10 à 100 caractères, ex.
   `openssl rand -hex 24`) : il sert à signer chaque message reçu de Twitch.
3. **Renseigner le `.env`** (jamais committé) :

   ```
   TWITCH_CLIENT_ID=…
   TWITCH_CLIENT_SECRET=…
   TWITCH_EVENTSUB_SECRET=…
   TWITCH_EVENTSUB_CALLBACK_URL=https://<domaine>/api/twitch/eventsub
   ```

   L'adresse doit être **publique, en https (port 443, certificat valide)** : Twitch la
   contacte lui-même pour la vérifier au moment de l'abonnement, le backend doit donc déjà être
   joignable à ce moment-là. Tant qu'un de ces quatre réglages manque (ou vaut `changeme`), le
   suivi reste inactif, sans erreur.
4. **Redémarrer le backend**, puis ajouter (ou ouvrir) un créateur dans l'administration :
   à l'enregistrement, la chaîne est abonnée et le bloc « Statut Twitch » de la fiche passe à
   **Suivi actif**. L'état actuel de la chaîne est lu une seule fois à ce moment-là, pour que le
   badge soit juste dès l'ajout.
5. Pour les créateurs ajoutés **avant** la configuration : ouvrir la fiche, bouton
   **Relancer le suivi**.

En développement, l'adresse publique s'obtient avec un tunnel (ngrok, cloudflared…) vers le
port 8000 du backend. Sans tunnel, on teste l'affichage avec la bascule manuelle (ci-dessous).

## Quand le suivi ne marche pas

- **« Suivi inactif »** sur une fiche : Twitch n'est pas configuré sur ce serveur, la chaîne
  est introuvable (faute de frappe dans l'identifiant) ou Twitch a refusé l'abonnement (adresse
  inaccessible depuis Internet, secret hors 10–100 caractères…). **Relancer le suivi** affiche
  la cause exacte renvoyée par Twitch ; le détail est aussi dans les logs du backend.
- **Badge resté bloqué** (« En direct » alors que la chaîne est éteinte) : bouton
  **Repasser hors ligne** dans la fiche. La même bascule (**Forcer « En direct »**) permet de
  tester l'affichage ; quand le suivi est actif, Twitch reprend la main au prochain événement.
- **Abonnement révoqué par Twitch** (compte supprimé, secret changé…) : la fiche repasse en
  « Suivi inactif » ; **Relancer le suivi** le recrée.
- Changer l'identifiant Twitch d'une fiche désabonne l'ancienne chaîne et suit la nouvelle ;
  supprimer un créateur désabonne sa chaîne.

## Données (à reporter dans `Mapping_BDD_Le_Cercle`)

Colonnes **ajoutées** à `creators` (le schéma se complète tout seul au démarrage, sans rien
perdre) :

| Colonne | Type | Rôle |
|---|---|---|
| `description_en` | varchar(500), nul | Présentation anglaise (repli sur `description`) |
| `role` / `role_en` | varchar(60), nul | Spécialité sous le pseudo (« Streamer », « Vidéaste »…) |
| `socials` | jsonb, défaut `{}` | Autres réseaux : `{ "youtube": "https://…", … }`, un lien par réseau |
| `sort_order` | integer, défaut 0 | Ordre dans le roster (les lives passent devant) |
| `is_visible` | boolean, défaut true | Masqué du site, conservé en administration |

Les réseaux admis (YouTube, X, Instagram, TikTok, Discord, site web) sont listés à un seul
endroit par côté : `SOCIAL_NETWORKS` dans `backend/app/models/creator.py` et
`frontend/src/data/creators.ts`. Aucune contrainte en base : en ajouter un ne demande pas de
migration.

## Périmètre

- **Twitch seule plateforme de suivi live**, conformément au DAT §4.1.5 et au point ouvert n°11.
  Un créateur YouTube seul n'est pas prévu (la chaîne Twitch est obligatoire) ; ses autres
  réseaux, YouTube compris, sont de simples liens. Détecter les lives YouTube serait une
  intégration distincte, à chiffrer à part.
- **Reste à faire** : la liste admin des candidatures et le passage d'une candidature
  « Créateur » validée vers cette table (DAT §4.1.6, sans double saisie).
