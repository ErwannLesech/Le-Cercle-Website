# Déploiement en production (VPS OVH)

Guide pas à pas pour mettre en ligne le site (backend, frontend, bot Discord)
sur un VPS, avec la base PostgreSQL confiée à l'offre managée d'OVH. Décisions
développeur du 2026-09-28, à valider avec le client — cf. le résumé en fin de
document.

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
        (réseau, hors du VPS)
                   |
        PostgreSQL managée OVH
```

Points clés, cohérents avec `CLAUDE.md` :

- **Pas de conteneur `db`** : la base est hébergée par OVH, en dehors du VPS
  (Public Cloud Databases). `docker-compose.prod.yml` n'a donc que deux
  services : `backend` et `caddy`.
- **Pas de conteneur « bot Discord »** : les commandes `/lier`, `/delier`,
  `/rang`, `/classement` arrivent en HTTP (Interactions Endpoint) sur le
  backend, comme le reste de l'API (contrainte n°9). Les notifications de
  recrutement partent aussi du backend, en HTTP sortant vers l'API Discord.
  Il n'y a donc rien à isoler : un bot qui « plante » n'est jamais un
  processus à part qui pourrait faire tomber autre chose — juste une requête
  HTTP en échec, comme n'importe quel appel à l'API Discord ou Riot,
  gérée dans le même code (déjà écrit) que le reste du backend.
- **Un seul processus backend, toujours** (contrainte n°1) : le limiteur Riot
  et le verrou anti-rafraîchissement simultané vivent en mémoire dans ce seul
  process. `docker-compose.prod.yml` ne le duplique jamais (pas de
  `--workers`, pas de replicas).
- **Caddy** sert de reverse proxy et de terminaison TLS : HTTPS automatique
  et renouvelé sans intervention. Un simple conteneur Docker officiel, pas
  une dépendance de code — remplaçable par Traefik ou nginx+certbot si le
  client ou une reprise du projet le préfère.

Ce guide suppose un VPS Debian/Ubuntu chez OVH, mais rien n'y est spécifique
à OVH hormis la base managée et le fournisseur du nom de domaine : le reste
(Docker Compose, Caddy) fonctionne sur n'importe quel VPS, conformément au
choix d'hébergement agnostique du DAT.

---

## Étape 1 — Le VPS

1. Commander un VPS OVH (gamme peu importe pour démarrer ; 2 Go de RAM
   suffisent largement pour ce site — backend + Caddy, pas de base locale).
2. Se connecter en SSH, créer un utilisateur non-root avec `sudo`, désactiver
   la connexion SSH root et par mot de passe (clé publique uniquement) —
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

   Le port 8000 (backend) n'a **jamais** à être ouvert : `docker-compose.prod.yml`
   l'expose seulement au réseau Docker interne (`expose`, pas `ports`), Caddy
   seul y accède.

5. Cloner le dépôt sur le VPS, dans le compte non-root :

   ```bash
   git clone <url-du-dépôt> /opt/le-cercle
   cd /opt/le-cercle
   ```

---

## Étape 2 — La base PostgreSQL managée (OVH)

1. Dans le manager OVH, créer une instance **Public Cloud Databases →
   PostgreSQL** (une offre distincte du VPS lui-même). Choisir une version
   PostgreSQL 16 pour rester aligné avec l'image `postgres:16-alpine`
   utilisée en développement.
2. **Restreindre l'accès réseau** de la base à l'IP publique du VPS (liste
   d'IP autorisées, dans les réglages de l'instance) — ne jamais l'ouvrir à
   `0.0.0.0/0`.
3. Créer une base et un utilisateur dédiés à ce projet (pas l'utilisateur
   admin de l'instance).
4. Récupérer la chaîne de connexion fournie par OVH et la reformater au
   format attendu par le backend (`psycopg`), avec SSL exigé :

   ```
   DATABASE_URL=postgresql://<utilisateur>:<mot de passe>@<hôte>:<port>/<base>?sslmode=require
   ```

5. Le backend crée lui-même les tables manquantes à son démarrage
   (`DB_AUTO_INIT=true`, pas d'outil de migration dans ce projet) : rien à
   exécuter à la main sur une base neuve.
6. Si la base existe déjà depuis une version antérieure à l'extension à 9
   rôles de candidature, appliquer la correction SQL décrite dans
   `docs/README.md` / le `README.md` du backend avant d'ouvrir le formulaire
   de recrutement (cf. aussi `mise-en-production-recrutement.md`).

---

## Étape 3 — Nom de domaine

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

---

## Étape 4 — Le fichier `.env` de production

Sur le VPS uniquement, **jamais commité** :

```bash
cp .env.example .env
chmod 600 .env
```

Puis le remplir. Points spécifiques à la production, au-delà des sections déjà
documentées dans `.env.example` :

| Variable | Valeur en production |
| --- | --- |
| `DATABASE_URL` | La chaîne OVH de l'étape 2, avec `sslmode=require` |
| `DOMAIN` | Le nom de domaine de l'étape 3 |
| `ACME_EMAIL` | Une adresse mail suivie (alertes Let's Encrypt) |
| `SESSION_COOKIE_SECURE` | `true` (le site est en HTTPS) |
| `DISCORD_REDIRECT_URI` | `https://<domaine>/api/auth/discord/callback` |
| `SECRET_KEY` | Une valeur générée (`openssl rand -hex 32`), jamais celle de développement |
| `RIOT_API_KEY` | La clé Riot en cours (développement pour l'instant, cf. `CLAUDE.md`) |

Pour le reste (recrutement par email/Discord, bot Discord du classement,
Twitch), suivre `notifications-recrutement.md` et `discord-classement.md` —
inchangés en production, seules les adresses de callback changent (étape 3).

---

## Étape 5 — Premier déploiement

```bash
cd /opt/le-cercle
docker compose -f docker-compose.prod.yml build
docker compose -f docker-compose.prod.yml up -d
docker compose -f docker-compose.prod.yml logs -f
```

Au premier démarrage, Caddy demande son certificat à Let's Encrypt (quelques
secondes si le DNS est déjà propagé). Le backend crée les tables
(`DB_AUTO_INIT`) puis démarre ses tâches périodiques (classement, « en ce
moment »).

Ensuite, une seule fois :

```bash
# Enregistre les commandes /lier /delier /rang /classement sur le serveur Discord
docker compose -f docker-compose.prod.yml exec backend python -m app.cli.register_discord_commands
```

## Étape 6 — Vérifications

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

Deux niveaux, volontairement indépendants l'un de l'autre :

### 1. Sauvegardes automatiques du service managé OVH

À activer dans les réglages de l'instance Public Cloud Databases : OVH prend
des sauvegardes régulières de la base et permet une restauration à un point
dans le temps, sur une fenêtre de rétention qui dépend du plan choisi. C'est
la première ligne de défense, à vérifier (pas seulement supposer active) dans
la console OVH — et à noter dans un endroit accessible à l'équipe : la
fenêtre de rétention exacte du plan choisi.

### 2. Sauvegarde complémentaire, indépendante du compte OVH

Ne pas dépendre d'un seul prestataire pour ses sauvegardes : si l'accès au
compte OVH est un jour compromis ou suspendu, une copie qui vit ailleurs
évite de tout perdre en même temps que l'original. `deploy/backup-postgres.sh`
fait un `pg_dump` de la base (format `custom`, compressé) vers
`/var/backups/le-cercle` sur le VPS, et purge les sauvegardes de plus de 14
jours (réglable, `BACKUP_KEEP_DAYS`). Il ne nécessite rien d'installé sur
l'hôte : il réutilise l'image `postgres:16-alpine` (déjà utilisée en
développement) juste pour son `pg_dump`.

Mise en place :

```bash
chmod +x deploy/backup-postgres.sh   # déjà fait dans le dépôt, à vérifier après clonage
sudo mkdir -p /var/backups/le-cercle
crontab -e
```

Ajouter, par exemple pour une sauvegarde quotidienne à 3h du matin :

```cron
0 3 * * * /opt/le-cercle/deploy/backup-postgres.sh >> /var/log/le-cercle-backup.log 2>&1
```

Le VPS lui-même reste un point de défaillance unique pour cette copie tant
qu'elle n'est pas descendue ailleurs. Amélioration facultative, à ajouter
plus tard si besoin (pas de nouvelle dépendance pour l'instant) : synchroniser
`/var/backups/le-cercle` vers un stockage objet (OVH Object Storage ou
équivalent) avec `rclone`, ou vers une autre machine avec `rsync`/`scp` par
cron.

### Tester une restauration

Une sauvegarde qui n'a jamais été restaurée n'est qu'une hypothèse. À faire
au moins une fois après la mise en place, puis périodiquement :

```bash
# Sur une base de test, jamais sur la base de production
docker run --rm -i postgres:16-alpine \
  pg_restore --no-owner --clean --if-exists \
  --dbname="postgresql://<utilisateur>:<mdp>@<hôte-test>:<port>/<base-test>?sslmode=require" \
  < /var/backups/le-cercle/le-cercle-<horodatage>.dump
```

---

## Mises à jour (déploiement continu)

```bash
cd /opt/le-cercle
git pull
docker compose -f docker-compose.prod.yml build
docker compose -f docker-compose.prod.yml up -d
```

`up -d` ne recrée que les conteneurs dont l'image a changé ; le service
`caddy` garde son certificat (volume `caddy_data`), le service `backend`
garde les fichiers envoyés depuis l'administration (volume `backend_uploads`).
Une coupure de quelques secondes du backend est normale le temps du
redémarrage (toujours un seul process, donc pas de bascule sans interruption
possible sans en ajouter un second — ce que la contrainte n°1 interdit
justement).

Pour ne recréer qu'un seul service (ex. après un changement de `.env` qui ne
touche que le backend) :

```bash
docker compose -f docker-compose.prod.yml up -d --force-recreate --no-deps backend
```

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
  Classement cesse d'avancer — clé Riot expirée, à renouveler quotidiennement
  tant qu'elle reste une clé de développement).
- `docker system df` de temps en temps : les images des anciens déploiements
  s'accumulent (`docker image prune` pour nettoyer).

---

## Checklist avant ouverture au public

Cette checklist complète celle de `mise-en-production-recrutement.md`
(notifications, anti-spam, RGPD) — ne pas la dupliquer, la lire aussi.

- [ ] DNS propagé, certificat HTTPS valide (Caddy, automatique).
- [ ] `.env` de production rempli, `chmod 600`, absent du dépôt git.
- [ ] `SESSION_COOKIE_SECURE=true`.
- [ ] Callbacks Discord OAuth, Interactions Endpoint et Twitch EventSub mis à
      jour avec le domaine de production (étape 3).
- [ ] Commandes Discord enregistrées (`register_discord_commands`).
- [ ] Sauvegardes OVH vérifiées actives ; script complémentaire installé et
      testé (restauration comprise).
- [ ] Checklist de `mise-en-production-recrutement.md` passée en revue.

---

## Décisions développeur du 2026-09-28, à valider avec le client

Ajouts au DAT (hébergement §3, non détaillé au niveau de ces choix) :

1. **Base de données confiée à l'offre managée OVH** (Public Cloud
   Databases) plutôt qu'un conteneur PostgreSQL sur le VPS — sauvegardes et
   mises à jour de sécurité gérées par l'hébergeur, cohérent avec le choix
   d'un hébergement agnostique du provider (le code ne dépend que d'une URL
   PostgreSQL standard, remplaçable par n'importe quel autre PostgreSQL
   managé ou auto-hébergé).
2. **Caddy comme reverse proxy / terminaison TLS**, pour un HTTPS automatique
   sans certificat à renouveler à la main.
3. **Bot Discord non externalisé** : confirmé qu'il n'y a rien à isoler,
   ses commandes passant déjà par l'API HTTP du backend (contrainte n°9),
   jamais par une connexion « gateway » séparée.
4. **Sauvegarde complémentaire indépendante d'OVH** (`deploy/backup-postgres.sh`,
   cron quotidien) en plus des sauvegardes automatiques du service managé.
