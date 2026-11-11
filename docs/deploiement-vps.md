# Déploiement en production (VPS OVH)

Guide pas à pas pour mettre en ligne le site (backend, frontend, bot Discord,
base PostgreSQL) sur un seul VPS. Décisions développeur du 2026-09-28, à
valider avec le client - cf. le résumé en fin de document.

## Vue d'ensemble

```
                        Internet
                           |
                    (80/443, DNS: DOMAIN)
                           |
                    +-------------+
                    |    Caddy    |  HTTPS automatique (Let's Encrypt)
                    +-------------+
                     /            \
        /api/*, /media/*        tout le reste
                   |                    |
          +----------------+   fichiers statiques
          |    backend     |   (build du frontend,
          | FastAPI, 1 seul|    servis par Caddy)
          |    process     |
          +----------------+
                   |
          (réseau Docker interne, jamais exposé)
                   |
          +----------------+
          |   PostgreSQL   |  conteneur, sur le même VPS
          +----------------+
```

Points clés, cohérents avec `CLAUDE.md` :

- **PostgreSQL tourne en conteneur, sur le même VPS** - décision développeur
  du 2026-09-28 : l'offre de base de données managée d'OVH (Public Cloud
  Databases) a été écartée pour son coût, jugé trop élevé pour ce projet.
  Conséquence directe : le VPS devient l'**unique copie des données** ; les
  sauvegardes (section dédiée plus bas) ne sont plus un filet de sécurité en
  plus de celui de l'hébergeur, elles sont le seul filet.
- **Pas de conteneur « bot Discord »** : les commandes `/lier`, `/delier`,
  `/rang`, `/classement` arrivent en HTTP (Interactions Endpoint) sur le
  backend, comme le reste de l'API (contrainte n°9). Les notifications de
  recrutement partent aussi du backend, en HTTP sortant vers l'API Discord.
  Il n'y a donc rien à isoler : un bot qui « plante » n'est jamais un
  processus à part qui pourrait faire tomber autre chose - juste une requête
  HTTP en échec, comme n'importe quel appel à l'API Discord ou Riot,
  gérée dans le même code (déjà écrit) que le reste du backend.
- **Un seul processus backend, toujours** (contrainte n°1) : le limiteur Riot
  et le verrou anti-rafraîchissement simultané vivent en mémoire dans ce seul
  process. `docker-compose.prod.yml` ne le duplique jamais (pas de
  `--workers`, pas de replicas).
- **Caddy** sert de reverse proxy et de terminaison TLS : HTTPS automatique
  et renouvelé sans intervention. Un simple conteneur Docker officiel, pas
  une dépendance de code - remplaçable par Traefik ou nginx+certbot si le
  client ou une reprise du projet le préfère.

Ce guide suppose un VPS Debian/Ubuntu chez OVH, mais rien n'y est spécifique
à OVH hormis le fournisseur du nom de domaine : le reste (Docker Compose,
Caddy, PostgreSQL en conteneur) fonctionne sur n'importe quel VPS, conformément
au choix d'hébergement agnostique du DAT.

---

## Étape 1 - Le VPS

1. Commander un VPS OVH (gamme peu importe pour démarrer ; 2 Go de RAM
   suffisent largement pour ce site - backend + Caddy, pas de base locale).
2. Se connecter en SSH, créer un utilisateur non-root avec `sudo`, désactiver
   la connexion SSH root et par mot de passe (clé publique uniquement) -
   pratique standard, indépendante de ce projet.
3. Installer Docker et le plugin Compose :

   ```bash
   curl -fsSL https://get.docker.com | sh
   sudo usermod -aG docker $USER   # puis se reconnecter
   docker compose version          # vérifie le plugin
   ```

4. Pare-feu : n'ouvrir que ce qui est nécessaire.

   ```bash
   sudo ufw allow OpenSSH
   sudo ufw allow 80/tcp
   sudo ufw allow 443/tcp
   sudo ufw enable
   ```

   Le port 8000 (backend) et le port 5432 (PostgreSQL) n'ont **jamais** à
   être ouverts : `docker-compose.prod.yml` les expose seulement au réseau
   Docker interne (`expose`, pas `ports`) - Caddy seul atteint le backend, et
   le backend seul atteint la base.

5. Cloner le dépôt sur le VPS, dans le compte non-root :

   ```bash
   git clone <url-du-dépôt> /home/deploy/Le-Cercle-Website
   cd /home/deploy/Le-Cercle-Website
   ```

---

## Étape 2 - PostgreSQL (conteneur, sur le VPS)

Le service `db` de `docker-compose.prod.yml` reprend l'image
`postgres:16-alpine` déjà utilisée en développement, avec un volume nommé
(`db_data`) pour la persistance des données entre redémarrages/mises à jour.

1. Dans `.env` (étape 4), définir `POSTGRES_USER`, `POSTGRES_PASSWORD` et
   `POSTGRES_DB` avec une **vraie valeur générée** pour le mot de passe
   (jamais `changeme`, la valeur de développement) - par exemple
   `openssl rand -base64 24`.
2. `DATABASE_URL` garde le même format qu'en développement
   (`postgresql://<user>:<mot de passe>@db:5432/<base>`), `db` étant le nom
   du service dans le réseau Docker interne - à adapter seulement si
   `POSTGRES_USER`/`POSTGRES_DB` changent de valeur.
3. Le backend crée lui-même les tables manquantes à son démarrage
   (`DB_AUTO_INIT=true`, pas d'outil de migration dans ce projet) : rien à
   exécuter à la main sur une base neuve.
4. Si la base existe déjà depuis une version antérieure à l'extension à 9
   rôles de candidature, appliquer la correction SQL décrite dans
   `docs/README.md` / le `README.md` du backend avant d'ouvrir le formulaire
   de recrutement (cf. aussi `mise-en-production-recrutement.md`).

Aucun port n'est publié vers l'hôte : pour une inspection ponctuelle
(`psql`), passer par le conteneur lui-même plutôt que d'ouvrir 5432 :

```bash
docker compose -f docker-compose.prod.yml exec db psql -U "$POSTGRES_USER" "$POSTGRES_DB"
```

Compromis assumé de ce choix (coût contre exploitation) : contrairement à une
offre managée, les sauvegardes, les mises à jour de sécurité de PostgreSQL et
la capacité disque du VPS deviennent la responsabilité de l'équipe - cf. la
section Sauvegardes plus bas, désormais critique.

---

## Étape 3 - Nom de domaine

1. Le domaine doit être acheté et sa zone DNS accessible (cf. les mêmes
   questions que `mise-en-production-recrutement.md`, étape 1 : quel domaine,
   au nom de qui, chez quel bureau d'enregistrement).
2. Créer un enregistrement **A** (et **AAAA** si le VPS a une IPv6) pointant
   ce domaine vers l'IP publique du VPS.
3. Attendre la propagation DNS avant l'étape 5 (Caddy ne peut obtenir de
   certificat Let's Encrypt que si le domaine résout déjà vers le VPS).
4. Mettre à jour, dans le portail développeur Discord et dans la console
   Twitch, les adresses de callback en `https://<domaine>/...` (elles
   pointent vers `localhost` en développement) :
   - Discord OAuth (connexion) : `https://<domaine>/api/auth/discord/callback`
   - Discord Interactions Endpoint (bot classement) : `https://<domaine>/api/discord/interactions`
   - Twitch EventSub : `https://<domaine>/api/twitch/eventsub`
5. Environnement de recette sur un sous-domaine (`recette.<domaine>`), déployé automatiquement
   depuis la branche `dev` : `docs/recette.md`.

---

## Étape 4 - Le fichier `.env` de production

Sur le VPS uniquement, **jamais commité** :

```bash
cp .env.example .env
chmod 600 .env
```

Puis le remplir. Points spécifiques à la production, au-delà des sections déjà
documentées dans `.env.example` :

| Variable | Valeur en production |
| --- | --- |
| `POSTGRES_PASSWORD` | Une vraie valeur générée (étape 2), jamais `changeme` |
| `DATABASE_URL` | Même format qu'en développement, avec ce mot de passe (étape 2) |
| `DOMAIN` | Le nom de domaine de l'étape 3 |
| `ACME_EMAIL` | Une adresse mail suivie (alertes Let's Encrypt) |
| `SESSION_COOKIE_SECURE` | `true` (le site est en HTTPS) |
| `DISCORD_REDIRECT_URI` | `https://<domaine>/api/auth/discord/callback` |
| `SECRET_KEY` | Une valeur générée (`openssl rand -hex 32`), jamais celle de développement |
| `RIOT_API_KEY` | La clé Riot en cours (développement pour l'instant, cf. `CLAUDE.md`) |

Pour le reste (recrutement par email/Discord, bot Discord du classement,
Twitch), suivre `notifications-recrutement.md` et `discord-classement.md` -
inchangés en production, seules les adresses de callback changent (étape 3).

---

## Étape 5 - Premier déploiement

```bash
cd /home/deploy/Le-Cercle-Website
docker compose -f docker-compose.prod.yml build
docker compose -f docker-compose.prod.yml up -d
docker compose -f docker-compose.prod.yml logs -f
```

Au premier démarrage : PostgreSQL s'initialise (`db`), le backend attend
qu'il soit prêt (`depends_on: condition: service_healthy`) puis crée les
tables (`DB_AUTO_INIT`) et démarre ses tâches périodiques (classement, « en
ce moment ») ; Caddy demande en parallèle son certificat à Let's Encrypt
(quelques secondes si le DNS est déjà propagé).

Ensuite, une seule fois :

```bash
# Enregistre les commandes /lier /delier /rang /classement sur le serveur Discord
docker compose -f docker-compose.prod.yml exec backend python -m app.cli.register_discord_commands
```

## Étape 6 - Vérifications

- `https://<domaine>` répond, avec un cadenas valide.
- `https://<domaine>/api/...` (n'importe quelle route publique, ex.
  `/api/partners`) répond en JSON.
- `docker compose -f docker-compose.prod.yml logs backend` : pas d'erreur au
  démarrage, la tâche périodique du classement tourne
  (`RIOT_SYNC_ENABLED=true`, cf. `CLAUDE.md`).
- Une commande `/rang` ou `/lier` sur Discord répond (confirme l'Interactions
  Endpoint et sa signature).
- Le disclaimer légal Riot (`docs/riot-legal-disclaimer.txt`) est visible en
  pied de page.

---

## Sauvegardes

Avec une base en conteneur sur le VPS, il n'y a **plus de filet de sécurité
côté hébergeur** : contrairement à une offre managée, rien n'est sauvegardé
tant que ce qui suit n'est pas en place. Sur ce projet, `deploy/backup-postgres.sh`
**est** la sauvegarde, pas un complément.

### 1. Sauvegarde locale automatisée

Le script fait un `pg_dump` de la base, via le conteneur `db` lui-même
(format `custom`, compressé, restaurable en tout ou en partie), vers
`/var/backups/le-cercle` sur le VPS, et purge les sauvegardes de plus de 14
jours (réglable, `BACKUP_KEEP_DAYS`). Rien de plus à installer sur l'hôte.

Mise en place :

```bash
chmod +x deploy/backup-postgres.sh   # déjà fait dans le dépôt, à vérifier après clonage
sudo mkdir -p /var/backups/le-cercle
crontab -e
```

Ajouter, par exemple pour une sauvegarde quotidienne à 3h du matin :

```cron
0 3 * * * /home/deploy/Le-Cercle-Website/deploy/backup-postgres.sh >> /var/log/le-cercle-backup.log 2>&1
```

### 2. Copie hors du VPS - à ne pas repousser

Tant que les sauvegardes ne vivent que dans `/var/backups/le-cercle`, **une
panne ou une perte du VPS emporte la base et ses sauvegardes en même temps.**
Ce n'est pas une amélioration facultative avec cette architecture : c'est ce
qui rend les sauvegardes ci-dessus utiles en cas de vrai incident. Deux
options simples, sans nouvelle dépendance de code (outils VPS, pas des
paquets du projet) :

- **`rsync`/`scp`** vers une autre machine (poste personnel, autre VPS),
  déclenché par cron juste après le script de sauvegarde.
- **Stockage objet** (OVH Object Storage ou équivalent, S3-compatible,
  facturé au Go stocké - nettement moins cher qu'une base managée pour ce
  seul usage) synchronisé avec `rclone`.

Choisir une des deux options et la mettre en place avant l'ouverture au
public, pas après.

### Tester une restauration

Une sauvegarde qui n'a jamais été restaurée n'est qu'une hypothèse. À faire
au moins une fois après la mise en place, puis périodiquement - sur une base
de test, **jamais** sur celle de production :

```bash
docker run --rm -i --network <réseau-du-projet> postgres:16-alpine \
  pg_restore --no-owner --clean --if-exists \
  --dbname="postgresql://<utilisateur>:<mdp>@<hôte-test>:5432/<base-test>" \
  < /var/backups/le-cercle/le-cercle-<horodatage>.dump
```

Le plus simple pour un test local : lancer un second conteneur PostgreSQL
jetable (`docker run --rm -e POSTGRES_PASSWORD=test -p 5433:5432 postgres:16-alpine`)
et y restaurer, plutôt que de risquer la base réelle.

---

## Mises à jour (déploiement continu)

Décision développeur du 2026-09-29, à valider avec le client : ces commandes
sont désormais rejouées automatiquement par `.github/workflows/deploy.yml` à
chaque push sur `main` (cf. section CI/CD ci-dessous) - la procédure manuelle
reste valable en secours (panne du runner GitHub, déploiement ponctuel hors
`main`, diagnostic) :

```bash
cd /home/deploy/Le-Cercle-Website
git pull
docker compose -f docker-compose.prod.yml build
docker compose -f docker-compose.prod.yml up -d
```

`up -d` ne recrée que les conteneurs dont l'image a changé ; le service
`caddy` garde son certificat (volume `caddy_data`), le service `backend`
garde les fichiers envoyés depuis l'administration (volume `backend_uploads`).
Une coupure de quelques secondes du backend est normale le temps du
redémarrage (toujours un seul process, donc pas de bascule sans interruption
possible sans en ajouter un second - ce que la contrainte n°1 interdit
justement).

Pour ne recréer qu'un seul service (ex. après un changement de `.env` qui ne
touche que le backend) :

```bash
docker compose -f docker-compose.prod.yml up -d --force-recreate --no-deps backend
```

### CI/CD - déploiement automatique depuis GitHub Actions

Décision développeur du 2026-09-29, à valider avec le client (ajout au DAT,
hébergement §3) : `.github/workflows/deploy.yml` se connecte en SSH au VPS à
chaque push sur `main` et rejoue exactement les commandes ci-dessus (`git
pull` en réalité `git fetch` + `merge --ff-only`, `build`, `up -d`, puis
`docker image prune -f`). Rien d'autre ne change : pas de nouveau service, pas
de nouvelle dépendance de code - seul un utilisateur SSH dédié apparaît sur le
VPS. Deux déploiements ne se chevauchent jamais (`concurrency` du workflow),
cohérent avec la contrainte n°1 (un seul processus backend).

**Mise en place, à faire une fois (aucune de ces valeurs n'a besoin d'être
communiquée à Claude Code : secrets GitHub et clé du VPS uniquement) :**

1. Sur le VPS, générer une paire de clés SSH dédiée au déploiement (pas la
   clé personnelle utilisée pour l'étape 1) :

   ```bash
   ssh-keygen -t ed25519 -C "deploy-github-actions" -f ~/.ssh/deploy_github -N ""
   cat ~/.ssh/deploy_github.pub >> ~/.ssh/authorized_keys
   ```

2. Dans le dépôt GitHub : **Settings → Secrets and variables → Actions →
   New repository secret**, ajouter :

   | Secret | Valeur |
   | --- | --- |
   | `VPS_HOST` | IP publique ou domaine du VPS |
   | `VPS_USER` | L'utilisateur non-root créé à l'étape 1 (ex. `deploy`) |
   | `VPS_SSH_PRIVATE_KEY` | Contenu de `~/.ssh/deploy_github` (la clé **privée**, générée à l'étape précédente) |
   | `VPS_SSH_PORT` | Uniquement si le SSH du VPS n'écoute pas sur le port 22 |

3. Vérifier que l'utilisateur `VPS_USER` peut lancer `docker compose` sans
   `sudo` (membre du groupe `docker`, cf. étape 1) et que `/home/deploy/Le-Cercle-Website` lui
   appartient (ou lui est accessible en écriture).
4. Pousser sur `main` : l'onglet **Actions** du dépôt GitHub affiche le
   déploiement (`Déploiement VPS`) et son résultat.

Limite assumée : un `.env` modifié sur le VPS ne redémarre pas seul le
service concerné (`docker compose up -d` ne recrée que les images changées,
pas la configuration d'environnement) - après une modification de `.env`,
relancer à la main la commande `--force-recreate --no-deps` ci-dessus.

---

## Supervision

```bash
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f backend
docker compose -f docker-compose.prod.yml logs -f caddy
```

À surveiller particulièrement :

- Le backend : une ligne `notification … échouée` (recrutement, cf.
  `mise-en-production-recrutement.md`), ou un passage en échec de la
  synchronisation Riot (l'indicateur « synchronisé il y a Xmin » de la page
  Classement cesse d'avancer - clé Riot expirée, à renouveler quotidiennement
  tant qu'elle reste une clé de développement).
- `docker system df` de temps en temps : les images des anciens déploiements
  s'accumulent (`docker image prune` pour nettoyer).

---

## Checklist avant ouverture au public

Cette checklist complète celle de `mise-en-production-recrutement.md`
(notifications, anti-spam, RGPD) - ne pas la dupliquer, la lire aussi.

- [ ] DNS propagé, certificat HTTPS valide (Caddy, automatique).
- [ ] `.env` de production rempli, `chmod 600`, absent du dépôt git.
- [ ] `SESSION_COOKIE_SECURE=true`.
- [ ] Callbacks Discord OAuth, Interactions Endpoint et Twitch EventSub mis à
      jour avec le domaine de production (étape 3).
- [ ] Commandes Discord enregistrées (`register_discord_commands`).
- [ ] `POSTGRES_PASSWORD` remplacé par une vraie valeur générée (jamais
      `changeme`).
- [ ] Script de sauvegarde installé (cron) et **testé** (restauration
      comprise, pas seulement l'exécution du `pg_dump`).
- [ ] Copie des sauvegardes descendue hors du VPS (`rsync` ou stockage
      objet), pas seulement dans `/var/backups/le-cercle`.
- [ ] Checklist de `mise-en-production-recrutement.md` passée en revue.
- [ ] CI/CD : clé SSH dédiée générée sur le VPS, secrets `VPS_HOST` /
      `VPS_USER` / `VPS_SSH_PRIVATE_KEY` renseignés dans GitHub Actions,
      un push de test sur `main` vérifié dans l'onglet **Actions**.

---

## Décisions développeur du 2026-09-28, à valider avec le client

Ajouts au DAT (hébergement §3, non détaillé au niveau de ces choix) :

1. **PostgreSQL en conteneur sur le VPS**, plutôt que l'offre managée OVH
   (Public Cloud Databases) envisagée initialement - écartée pour son coût,
   jugé trop élevé pour ce projet. Reste cohérent avec le choix d'un
   hébergement agnostique du provider (le code ne dépend que d'une URL
   PostgreSQL standard). Contrepartie assumée : les sauvegardes et les mises
   à jour de sécurité de PostgreSQL deviennent la responsabilité de l'équipe,
   plus celle de l'hébergeur - cf. `deploy/backup-postgres.sh` et la section
   Sauvegardes, qui n'est plus un filet secondaire mais le seul.
2. **Caddy comme reverse proxy / terminaison TLS**, pour un HTTPS automatique
   sans certificat à renouveler à la main.
3. **Bot Discord non externalisé** : confirmé qu'il n'y a rien à isoler,
   ses commandes passant déjà par l'API HTTP du backend (contrainte n°9),
   jamais par une connexion « gateway » séparée.
4. **Copie des sauvegardes hors du VPS** (`rsync` ou stockage objet, cf.
   section Sauvegardes) à mettre en place avant l'ouverture au public : sans
   elle, une panne du VPS emporterait la base et ses sauvegardes ensemble.

## Décision développeur du 2026-09-29, à valider avec le client

**Déploiement continu par GitHub Actions** (`.github/workflows/deploy.yml`) :
un push sur `main` déclenche automatiquement, par SSH, exactement les
commandes déjà documentées dans « Mises à jour » - aucun nouveau service, pas
de nouvelle dépendance de code, un seul utilisateur SSH dédié en plus sur le
VPS. Détail et mise en place : section « CI/CD » ci-dessus.
