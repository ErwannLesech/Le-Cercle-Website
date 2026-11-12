# Sauvegardes des bases (production et recette)

Les bases PostgreSQL tournent en conteneur sur le VPS, sans offre managée : **rien n'est sauvegardé
côté hébergeur**. Le dispositif tient en deux scripts, sans dépendance ajoutée au projet :

```
VPS (cron, 3h UTC)                                Poste d'Erwann (tâche planifiée Windows)
deploy/backup-postgres.sh prod     ─┐
deploy/backup-postgres.sh recette  ─┴─> /var/backups/le-cercle/{prod,recette}/
                                         le-cercle-<env>-<horodatage>.dump
                                         le-cercle-<env>-<horodatage>.dump.sha256
                                                    │
                                                    │  SFTP, clé dédiée en lecture seule
                                                    ▼
                                         deploy/pull-backups.ps1
                                         %USERPROFILE%\Sauvegardes\le-cercle\{prod,recette}\
```

- **Sur le VPS**, `backup-postgres.sh` fait un `pg_dump` (format `custom`, compressé, restaurable en
  tout ou en partie) depuis le conteneur `db` de l'environnement, contrôle que le dump se relit
  (`pg_restore --list`) avant de l'admettre dans la rotation, écrit son empreinte SHA-256 et purge
  au-delà de 14 jours en production, 7 en recette (`BACKUP_KEEP_DAYS`). Fichiers en `600`.
- **Sur le poste**, `pull-backups.ps1` télécharge les dumps qu'il n'a pas encore, vérifie leur
  empreinte, purge au-delà de 14 jours (en gardant toujours les 3 derniers) et alerte (notification
  Windows, journal, code de sortie de la tâche) si la dernière sauvegarde de production a plus de
  30 h ou si le téléchargement échoue.
- **Le poste tire, le VPS ne pousse pas** : le poste n'a pas d'adresse publique et n'est pas
  toujours allumé. La tâche planifiée rattrape le passage manqué au démarrage suivant, et les 14
  jours de rotation du VPS couvrent deux semaines d'absence.

## Durée de conservation et RGPD

Les dumps contiennent toutes les données personnelles du site (comptes, candidatures, réservations
de coaching, dates de naissance des mineurs, etc.). Deux conséquences :

- **14 jours, ni plus ni moins, partout.** La politique de confidentialité annonce une conservation
  des sauvegardes d'environ 14 jours (`RETENTION.backupDays`, `frontend/src/legal/entity.ts`) : un
  compte supprimé disparaît des sauvegardes à leur renouvellement. Allonger `-KeepDays` sur le
  poste ou `BACKUP_KEEP_DAYS` sur le VPS impose de mettre à jour ce texte et `LEGAL_VERSION`.
- **Le dossier local doit être protégé** : session Windows avec mot de passe, et chiffrement du
  disque (« Chiffrement de l'appareil » dans Paramètres > Confidentialité et sécurité, disponible
  sur Windows 11 Famille selon le matériel). Ne pas placer ce dossier dans un dossier synchronisé
  (OneDrive, Google Drive) : ce serait un sous-traitant de plus, à déclarer.

## Mise en place

### 1. Sur le VPS : le cron des sauvegardes

**Avant le déploiement qui apporte cette version du script** : si `chmod +x` a été fait à la main
sur le VPS, git y voit une modification locale et le déploiement automatique s'arrêterait sur ce
fichier (`git merge --ff-only` en production, `git checkout -B` en recette). Le script est désormais
exécutable dans le dépôt ; dans chacun des deux dossiers, si `git status` signale
`deploy/backup-postgres.sh` comme modifié :

```bash
git checkout -- deploy/backup-postgres.sh
```

```bash
sudo mkdir -p /var/backups/le-cercle
sudo chown deploy:deploy /var/backups/le-cercle     # l'utilisateur qui porte le cron
sudo chmod 700 /var/backups/le-cercle
crontab -e
```

```cron
0 3 * * * /home/deploy/Le-Cercle-Website/deploy/backup-postgres.sh prod >> /home/deploy/le-cercle-backup.log 2>&1
10 3 * * * /home/deploy/Le-Cercle-Recette/deploy/backup-postgres.sh recette >> /home/deploy/le-cercle-backup.log 2>&1
```

Chaque ligne lance le script **depuis le dossier de son environnement** (il en lit le `.env`). La
ligne recette ne fonctionne que si la branche déployée en recette contient cette version du script.
Premier essai à la main : `/home/deploy/Le-Cercle-Website/deploy/backup-postgres.sh prod`, puis
`ls -l /var/backups/le-cercle/prod`.

**Si un ancien cron existe** (script lancé sans argument) : il continue de fonctionner (`prod` par
défaut) mais écrit désormais dans `/var/backups/le-cercle/prod/`. Les anciens dumps posés à la
racine (`/var/backups/le-cercle/le-cercle-<horodatage>.dump`) ne sont plus purgés : les supprimer à
la main une fois les nouveaux rapatriés.

### 2. Sur le poste : la clé SSH dédiée

Une clé réservée aux sauvegardes, distincte de celle du déploiement GitHub, et bridée côté VPS :

```powershell
ssh-keygen -t ed25519 -N '""' -C "le-cercle-backup" -f $env:USERPROFILE\.ssh\le-cercle-backup
Get-Content $env:USERPROFILE\.ssh\le-cercle-backup.pub
```

Sur le VPS, ajouter **une** ligne à `/home/deploy/.ssh/authorized_keys`, en remplaçant la fin par la
clé publique affichée :

```
restrict,command="/usr/lib/openssh/sftp-server -R" ssh-ed25519 AAAA... le-cercle-backup
```

`command=` force le serveur SFTP en lecture seule (`-R`) quelle que soit la commande demandée, et
`restrict` coupe le reste (shell, redirections de ports, agent). Une clé volée sur le poste ne
permet donc que de lire des fichiers, jamais de toucher au site ou aux bases. Le chemin de
`sftp-server` est celui de Debian/Ubuntu ; ailleurs, le reprendre de la ligne `Subsystem sftp` de
`/etc/ssh/sshd_config`.

### 3. Sur le poste : premier rapatriement et tâche planifiée

Le client OpenSSH est fourni avec Windows 11 (`sftp.exe`). Depuis la racine du dépôt :

```powershell
.\deploy\pull-backups.ps1 -VpsHost <ip-du-vps>              # essai : doit finir par « Terminé. »
.\deploy\pull-backups.ps1 -VpsHost <ip-du-vps> -Register    # tâche « Le Cercle - Sauvegardes », tous les jours à 10h
```

Options utiles : `-VpsUser` (défaut `deploy`), `-Port` (défaut 22), `-IdentityFile`, `-LocalRoot`
(défaut `%USERPROFILE%\Sauvegardes\le-cercle`), `-At` (heure de la tâche). Si PowerShell refuse le
script (stratégie d'exécution), le lancer une fois avec
`powershell -ExecutionPolicy Bypass -File .\deploy\pull-backups.ps1 ...`.

`-Register` copie le script dans le dossier des sauvegardes et planifie cette copie : changer de
branche dans le dépôt ne casse pas la tâche. Après une modification du script, relancer
`-Register` pour mettre la copie à jour.

## Surveillance

- **Journal** : `%USERPROFILE%\Sauvegardes\le-cercle\pull-backups.log` (et, sur le VPS,
  `/home/deploy/le-cercle-backup.log`).
- **Alerte** : en cas d'échec, une notification Windows s'affiche et la tâche se termine en erreur
  (Planificateur de tâches > « Le Cercle - Sauvegardes » > Résultat de la dernière exécution).
- **Recette** : une sauvegarde absente ou ancienne n'est qu'un avertissement (la recette peut être
  arrêtée volontairement, et elle ne contient que des données de test).

## Restaurer

Une sauvegarde qui n'a jamais été restaurée n'est qu'une hypothèse. À faire une fois après la mise
en place, puis de temps en temps, **sur une base jetable**, jamais sur la production :

```powershell
docker run -d --rm --name restore-test -e POSTGRES_PASSWORD=test postgres:16-alpine
# attendre quelques secondes que la base démarre ; « cmd /c » car la redirection « < »
# de Windows PowerShell 5.1 ne transmet pas un fichier binaire
cmd /c "docker exec -i restore-test pg_restore --no-owner -U postgres -d postgres < %USERPROFILE%\Sauvegardes\le-cercle\prod\le-cercle-prod-<horodatage>.dump"
docker exec restore-test psql -U postgres -c "\dt"     # les tables du site doivent apparaître
docker stop restore-test
```

Restauration réelle en production (incident) : arrêter le backend pour couper les écritures, copier
le dump sur le VPS (`scp`), puis :

```bash
cd /home/deploy/Le-Cercle-Website
docker compose -f docker-compose.prod.yml stop backend
docker compose -f docker-compose.prod.yml exec -T db \
  pg_restore --no-owner --clean --if-exists -U <POSTGRES_USER> -d <POSTGRES_DB> < le-cercle-prod-<horodatage>.dump
docker compose -f docker-compose.prod.yml start backend
```

**Paiements** : l'argent et son historique restent chez Stripe (comptes connectés des coachs),
mais les réservations faites entre la dernière sauvegarde et l'incident manquent en base, et
renvoyer les événements Stripe ne les recrée pas (le webhook confirme une réservation existante,
il ne la fabrique pas). Elles se rapprochent à la main depuis le tableau de bord Stripe (paiements
de la période : recontacter le client, reprogrammer ou rembourser). Avec une sauvegarde par jour,
cette fenêtre peut aller jusqu'à 24 h ; si le volume de réservations le justifie, resserrer le cron
de production (par exemple `0 */6 * * *`) : la rotation reste de 14 jours, seul le nombre de
fichiers augmente.
