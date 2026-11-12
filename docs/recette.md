# Environnement de recette (sous-domaine sur le VPS)

Une copie du site, sur `https://recette.le-cercle-esport.fr`, pour faire tester une fonctionnalité
(le coaching et ses paiements, par exemple) par quelques testeurs avant de la mettre en production.
Même VPS, même domaine : aucun coût en plus.

## Principe

```
Internet ──443──> Caddy de la PRODUCTION ──┬── www.le-cercle-esport.fr ──> backend de production
                  (HTTPS, seul sur 80/443) │
                                           └── recette.le-cercle-esport.fr
                                                 mot de passe des testeurs, noindex
                                                 └── réseau cercle_edge ──> recette-web (Caddy interne)
                                                                              └── backend de recette ── base de recette
```

- La recette est une **copie indépendante** : son propre dossier sur le VPS, sa propre branche, son
  propre `.env`, sa propre base (vide au départ, jamais une copie de la production : données
  personnelles) et ses propres images Docker (projet Compose `le-cercle-recette`).
- Aucun port n'est ouvert pour elle : le Caddy de la production (seul à écouter 80 et 443) aiguille le
  sous-domaine vers le service `web` de la recette par le réseau Docker partagé `cercle_edge`.
- Le site de recette est déclaré dans `deploy/sites/recette.caddy`, fichier propre au VPS et non
  versionné. Sans ce fichier, la production ignore la recette : rien ne change pour elle.
- Si la recette est arrêtée, son sous-domaine répond 502 ; la production n'est pas touchée.

| Fichier | Rôle |
| --- | --- |
| `docker-compose.recette.yml` | Base, backend et `web` (frontend + proxy `/api`) de la recette |
| `deploy/Caddyfile.recette` | Caddy interne de la recette (HTTP, IP réelle des testeurs conservée) |
| `deploy/recette.caddy.example` | Bloc du sous-domaine pour le Caddy de la production (mot de passe, noindex) |
| `deploy/recette.env.example` | Variables propres à la recette |
| `deploy/Caddyfile`, `docker-compose.prod.yml` | Production : `import` de `deploy/sites/*.caddy` et réseau `cercle_edge` |

## Ce que la recette fait et ne fait pas

| Service | En recette | Pourquoi |
| --- | --- | --- |
| Stripe | **Mode test** (`sk_test_…`), webhook de test | Vrais parcours (redirection, inscription des coachs, remboursements), cartes de test, aucun argent réel |
| Connexion Discord | Oui | Adresse de retour de recette à déclarer dans le portail Discord |
| Messages privés du coaching | Oui (bot du classement) | Les testeurs reçoivent les vrais messages |
| Alertes du coaching | Salon de test, ou logs | Jamais le salon de l'équipe |
| Riot (classement, « En ce moment ») | **Coupé** | Clé et quota partagés avec la production ; le limiteur ne connaît que son processus (contrainte n°1) |
| Twitch | **Coupé** | Les abonnements EventSub sont ceux de la production |
| Annonces, recrutement, modération Discord | **Coupés** | Aucun message dans les salons de la communauté |
| Commandes du bot (`/lier`…) | Production seulement | Un seul Interactions Endpoint par application Discord |

Pourquoi pas les clés Stripe de production en recette : les comptes connectés créés en recette
seraient de vrais comptes Stripe, inutilisables par la production (base séparée), et l'argent des
testeurs serait réel. L'argent réel se valide une fois en production : un paiement de quelques euros,
puis son remboursement.

## Mise en place (une fois)

**Prérequis :** la production tourne avec la version qui contient le réseau `cercle_edge` et l'import
de `deploy/sites/` (sinon `docker compose -f docker-compose.prod.yml up -d` après mise à jour).
Prévoir 300 à 500 Mo de mémoire en plus sur le VPS (`free -h`).

### 1. DNS

Zone DNS du domaine chez OVH : enregistrement **A** `recette` vers l'IP du VPS (et **AAAA** si le VPS a
une IPv6). Attendre la propagation (`nslookup recette.le-cercle-esport.fr`) avant l'étape 5.

### 2. Discord et Stripe

- Portail développeur Discord, application de connexion > OAuth2 > Redirects : ajouter
  `https://recette.le-cercle-esport.fr/api/auth/discord/callback`.
- Tableau de bord Stripe en **mode test** > Développeurs > Webhooks > ajouter un endpoint
  **« Événements des comptes connectés »** : `https://recette.le-cercle-esport.fr/api/coaching/stripe/webhook`,
  mêmes événements qu'en production (`docs/coaching.md`). Copier son `whsec_…`.
- Mode test : Connect activé et « Accounts v1 support » activé (`docs/coaching.md`, « En local »).

### 3. Dossier et `.env` de la recette

```bash
git clone <url-du-dépôt> /home/deploy/Le-Cercle-Recette
cd /home/deploy/Le-Cercle-Recette
git checkout dev                     # la recette suit la branche dev
cp .env.example .env
nano .env                            # régler les valeurs de deploy/recette.env.example
```

Chaque variable n'apparaît qu'une fois dans le `.env`. Mots de passe et `SECRET_KEY` : nouvelles
valeurs (`openssl rand -hex 32`), jamais celles de la production.

### 4. Lancer la recette

```bash
cd /home/deploy/Le-Cercle-Recette
docker compose -f docker-compose.recette.yml up -d --build
docker compose -f docker-compose.recette.yml logs -f backend   # « Application startup complete »
```

### 5. Ouvrir le sous-domaine dans le Caddy de la production

```bash
cd /home/deploy/Le-Cercle-Website                     # dossier de la PRODUCTION
docker compose -f docker-compose.prod.yml exec caddy caddy hash-password --plaintext 'mot-de-passe-des-testeurs'
cp deploy/recette.caddy.example deploy/sites/recette.caddy
nano deploy/sites/recette.caddy                       # coller le hash (et changer l'identifiant si besoin)
docker compose -f docker-compose.prod.yml exec caddy caddy reload --config /etc/caddy/Caddyfile
docker compose -f docker-compose.prod.yml logs --tail 30 caddy   # certificat obtenu pour recette.…
```

`caddy reload` ne coupe pas la production. Une erreur de syntaxe dans `recette.caddy` est refusée et
l'ancienne configuration reste active : corriger le fichier et relancer la commande.

### 6. Vérifier

- `https://recette.le-cercle-esport.fr` demande l'identifiant et le mot de passe, puis affiche le site.
- `curl -sI https://recette.le-cercle-esport.fr -u testeur:… | grep -i x-robots` : `noindex, nofollow`.
- Connexion Discord, puis Administration > Coaching : réglages « Stripe : configuré (mode test) » et
  « Webhook Connect : configuré ».
- Un paiement avec la carte `4242 4242 4242 4242` passe la séance en « confirmée » (le webhook arrive).

## Déploiement automatique depuis `dev`

Circuit : branche `feature/...` ou `fix/...` créée depuis `dev`, pull request vers `dev`, merge :
la recette se met à jour toute seule. Une fois la recette validée, `dev` passe dans `main` (pull
request `dev` vers `main`) et la production se met à jour à son tour (`deploy.yml`).

`.github/workflows/deploy-recette.yml` se connecte en SSH au VPS à chaque push sur `dev` (ou à la
demande : onglet Actions > « Déploiement recette » > Run workflow), place le dossier de la recette sur
`origin/dev`, reconstruit et redémarre les conteneurs modifiés. Il partage le groupe `concurrency` de
la production : deux constructions ne tournent jamais en même temps sur le VPS.

**Mise en place (une fois) :**

1. GitHub > Settings > Environments > **Recette** (déploiement limité à la branche `dev`) : ajouter les
   secrets `VPS_HOST`, `VPS_USER`, `VPS_SSH_PRIVATE_KEY` (et `VPS_SSH_PORT` si le port n'est pas 22),
   avec les mêmes valeurs que l'environnement Production. Les secrets d'un environnement ne sont pas
   lisibles par un autre : il faut les recopier.
2. Sur le VPS, le dossier de la recette appartient à l'utilisateur de déploiement (`VPS_USER`), qui doit
   aussi pouvoir lancer `docker` :
   ```bash
   sudo chown -R <VPS_USER>:<VPS_USER> /home/deploy/Le-Cercle-Recette
   ```

## Au quotidien

**Mise à jour manuelle** (secours, runner GitHub en panne) :

```bash
cd /home/deploy/Le-Cercle-Recette
git fetch origin dev && git checkout -B dev origin/dev
docker compose -f docker-compose.recette.yml up -d --build
docker image prune -f
```

**Tester une autre branche ponctuellement :** `git checkout <branche>` puis
`docker compose -f docker-compose.recette.yml up -d --build`. Le prochain push sur `dev` remet la
recette sur `dev`. La base de recette est conservée ; pour repartir de zéro : `docker compose -f docker-compose.recette.yml down -v` (efface la
base et les images importées de la recette, rien d'autre).

**Donner l'accès à un testeur :** l'adresse, l'identifiant et le mot de passe. Pour en changer, refaire
le hash, modifier `deploy/sites/recette.caddy` et `caddy reload`.

**Couper la recette :**

```bash
cd /home/deploy/Le-Cercle-Website && rm deploy/sites/recette.caddy
docker compose -f docker-compose.prod.yml exec caddy caddy reload --config /etc/caddy/Caddyfile
cd /home/deploy/Le-Cercle-Recette && docker compose -f docker-compose.recette.yml down
```

## Points d'attention

- **La branche déployée doit contenir** `docker-compose.recette.yml` et `deploy/Caddyfile.recette`
  (c'est le cas de `dev` et de toute branche partie de `dev`).
- **Ne jamais lancer `app.cli.riot_sync`** dans la recette, et laisser `RIOT_API_KEY` vide.
- **Sauvegardes :** la base de recette est sauvegardée comme la production (`deploy/backup-postgres.sh recette`,
  7 jours de rotation) et rapatriée sur le poste d'Erwann, cf. `docs/sauvegardes.md`. Une sauvegarde de recette
  absente n'est qu'un avertissement : elle ne contient que des données de test.
- **Déploiement automatique :** `deploy.yml` déploie `main` en production, `deploy-recette.yml` déploie
  `dev` en recette. Le `.env` de chaque dossier n'est jamais touché par les déploiements.
