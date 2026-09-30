# Test de charge (branche jetable, jamais mergée)

Scripts [k6](https://k6.io) lancés via Docker : rien n'est ajouté aux
dépendances du projet. **Lecture seule** : aucun POST (candidatures,
`/refresh`, Discord, Twitch), donc rien n'est écrit en base, aucun appel Riot
déclenché.

## Lancer (sur ta machine)

Docker Desktop démarré, depuis la racine du dépôt :

```powershell
.\loadtest\run.ps1 -Scenario smoke                 # vérification, 30 s
.\loadtest\run.ps1 -Scenario load                  # ~9 min, 300 visiteurs
.\loadtest\run.ps1 -Scenario all -PauseSeconds 300 # toute la batterie (~1 h)
```

Linux / macOS / Git Bash / second VPS : `./loadtest/run.sh load`.
Résumés JSON dans `loadtest/results/` (ignoré par git).

| Scénario     | But                                                          |
|--------------|--------------------------------------------------------------|
| `smoke`      | 2 visiteurs, 30 s : le script et le site répondent           |
| `load`       | montée à 300 visiteurs simultanés (charge de lancement)      |
| `spike`      | 10 → 500 en 15 s (annonce Discord / live Twitch)             |
| `stress`     | paliers jusqu'à 1000 : où ça casse, et comment               |
| `breakpoint` | débit d'arrivée croissant (jusqu'à 300 visiteurs/s) ; s'arrête seul à 5 % d'échecs |
| `soak`       | 80 visiteurs pendant 30 min : fuites de connexions / mémoire |

Ordre conseillé : `smoke` → `load` → `spike` → `stress` → `breakpoint`. Laisser
le VPS se calmer (quelques minutes) entre deux.

## Surveiller le VPS pendant le test

Deux terminaux SSH sur le VPS, dans le dépôt (`cd ~/le-cercle-website`) :

```bash
# 1. Relevé chiffré toutes les 5 s, sauvegardé en CSV (Ctrl+C pour finir)
bash loadtest/monitor-vps.sh

# 2. Logs du backend en direct (erreurs, connexions refusées, redémarrages)
docker compose -f docker-compose.prod.yml logs -f --tail=0 backend
```

Facultatif, un 3e terminal : `htop` (CPU par cœur) et `docker stats`.
Le CSV est dans `loadtest/results/vps-*.csv` sur le VPS ; le récupérer avec
`scp user@vps:~/le-cercle-website/loadtest/results/vps-*.csv .`. Noter l'heure de
début et de fin affichée par `run.ps1` pour aligner les deux relevés.

Colonnes : `load1` (charge CPU, à comparer au nombre de cœurs), `ram_pct`,
`swap_mo`, `tcp_443`, CPU% / Mo du backend, de Caddy et de la base, et
`pg_total / pg_actives / pg_max` (connexions Postgres).

## Lire les résultats

Ce qui limite, dans l'ordre probable, et comment le reconnaître :

| Symptôme                                                        | Cause probable |
|-----------------------------------------------------------------|----------------|
| `pg_total` approche `pg_max` (100) ; logs `too many clients already` ; erreurs 500 | **Pas de pool de connexions** : une connexion Postgres par requête (`app/db/session.py`). Plafond dur. |
| `backend_cpu` ≈ 100 % (1 cœur) alors que `load1` est bas ; latence API qui grimpe sans erreur | Un seul process Python (contrainte n°1, pas de `--workers`) : le GIL plafonne à un cœur. |
| Latence API qui monte par paliers alors que CPU et Postgres sont calmes | Pool de threads AnyIO (40) saturé : les requêtes font la queue. |
| `load1` > nombre de cœurs, `caddy_cpu` haut, p95 des fichiers statiques qui monte | Caddy / TLS / gzip, ou bande passante : une visite à froid pèse ~0,5 Mo. |
| `ram_pct` haut, `swap_mo` qui monte, `backend_restarts` qui augmente | Mémoire : OOM-kill du backend. Vérifier `dmesg -T \| grep -i oom`. |
| Timeouts brusques **sans** 5xx ni pic CPU sur le VPS            | Réseau : anti-DDoS OVH, ou ta propre connexion / ton CPU. Pas le site. |

Chiffres à retenir d'un run :
- **Capacité confortable** : dernier palier où `http_req_failed` < 1 % ET p95 < 800 ms.
- **Point de rupture** : palier où les erreurs dépassent 5 % (`breakpoint` s'arrête là tout seul).
- Un visiteur simultané ≈ un visiteur actif toutes les ~15 s (think time du script) ;
  les visiteurs réels « par jour » sont donc très au-dessus des VUs affichés.

## Limites du test

- **La machine qui tire est un goulot** : sa connexion et son CPU plafonnent
  avant le VPS au-delà de quelques centaines de visiteurs (surveiller le CPU de
  Docker Desktop). Si le plafond apparaît avec un VPS à l'aise, tirer depuis un
  second serveur (`run.sh`).
- Une seule IP source : l'anti-DDoS d'OVH peut limiter ou couper le trafic.
- Éviter de tirer pendant une synchronisation Riot importante : elle occupe le
  même backend (toutes les 5 min pour le classement, 2 min pour « en ce moment »).
- Ne jamais lancer cette branche depuis un endroit où elle pourrait être mergée ;
  ne pas l'ouvrir en pull request.
