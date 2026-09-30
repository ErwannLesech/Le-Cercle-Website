#!/usr/bin/env bash
# À lancer SUR LE VPS, dans le dépôt, pendant le test. Lecture seule : ne modifie
# rien, n'arrête rien. Un relevé toutes les INTERVAL secondes, en CSV + affichage.
#
#   cd ~/le-cercle-website && bash loadtest/monitor-vps.sh            # Ctrl+C pour finir
#   INTERVAL=2 bash loadtest/monitor-vps.sh
#
# Colonnes : heure, charge CPU (1 min), RAM utilisée %, swap utilisé Mo, connexions
# TCP :443 établies, CPU%/RAM Mo du backend, de Caddy et de Postgres, connexions
# Postgres (total / actives / max), nombre de redémarrages du backend.
set -u
COMPOSE="docker compose -f docker-compose.prod.yml"
INTERVAL="${INTERVAL:-5}"
OUT="loadtest/results/vps-$(date +%Y%m%d-%H%M%S).csv"
mkdir -p loadtest/results
echo "heure,load1,ram_pct,swap_mo,tcp_443,backend_cpu,backend_mo,caddy_cpu,caddy_mo,db_cpu,db_mo,pg_total,pg_actives,pg_max,backend_restarts" | tee "$OUT"

# Mo d'une valeur docker stats "123.4MiB / 1.9GiB"
mo() { echo "$1" | awk '{v=$1; if (v~/GiB/) {sub(/GiB/,"",v); print v*1024} else {sub(/MiB|kB|B/,"",v); print v}}'; }

trap 'echo; echo "Relevé enregistré : $OUT"; exit 0' INT TERM
while true; do
  now="$(date +%H:%M:%S)"
  load1="$(cut -d' ' -f1 /proc/loadavg)"
  ram="$(free | awk '/Mem:/ {printf "%.0f", $3/$2*100}')"
  swap="$(free -m | awk '/Swap:/ {print $3}')"
  tcp="$(ss -Htn state established '( sport = :443 )' | wc -l)"

  # docker stats : une seule passe, triée par nom de service.
  stats="$(docker stats --no-stream --format '{{.Name}};{{.CPUPerc}};{{.MemUsage}}' 2>/dev/null)"
  pick() { echo "$stats" | grep -i "$1" | head -1; }
  b="$(pick backend)"; c="$(pick caddy)"; d="$(pick '[-_]db')"
  bcpu="$(echo "$b" | cut -d';' -f2 | tr -d '%')"; bmo="$(mo "$(echo "$b" | cut -d';' -f3)")"
  ccpu="$(echo "$c" | cut -d';' -f2 | tr -d '%')"; cmo="$(mo "$(echo "$c" | cut -d';' -f3)")"
  dcpu="$(echo "$d" | cut -d';' -f2 | tr -d '%')"; dmo="$(mo "$(echo "$d" | cut -d';' -f3)")"

  pg="$(echo "select count(*), count(*) filter (where state = 'active'), current_setting('max_connections') from pg_stat_activity where backend_type = 'client backend'" \
    | $COMPOSE exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At' 2>/dev/null | tr '|' ',')"
  restarts="$(docker inspect -f '{{.RestartCount}}' "$($COMPOSE ps -q backend)" 2>/dev/null)"

  echo "$now,$load1,$ram,$swap,$tcp,$bcpu,$bmo,$ccpu,$cmo,$dcpu,$dmo,${pg:-,,},${restarts:-?}" | tee -a "$OUT"
  sleep "$INTERVAL"
done
