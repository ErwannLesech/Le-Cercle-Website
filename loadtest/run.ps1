# Lanceur du test de charge (Windows / PowerShell). À lancer depuis la racine du dépôt :
#
#   .\loadtest\run.ps1 -Scenario smoke
#   .\loadtest\run.ps1 -Scenario load -BaseUrl https://www.le-cercle-esport.fr
#   .\loadtest\run.ps1 -Scenario all        # smoke, load, spike, stress, breakpoint (pauses entre)
#
# Prérequis : Docker Desktop démarré. Résumés JSON dans loadtest\results\.
param(
  [ValidateSet("smoke", "load", "stress", "spike", "soak", "breakpoint", "all")]
  [string]$Scenario = "smoke",
  [string]$BaseUrl = "https://www.le-cercle-esport.fr",
  [int]$PauseSeconds = 300
)

$ErrorActionPreference = "Stop"
$here = Join-Path $PSScriptRoot "."
$results = Join-Path $PSScriptRoot "results"
New-Item -ItemType Directory -Force $results | Out-Null

function Invoke-K6([string]$name) {
  $stamp = Get-Date -Format "yyyyMMdd-HHmmss"
  Write-Host "=== $name  ->  $BaseUrl  ($stamp) ===" -ForegroundColor Cyan
  # Note l'heure de début : à rapprocher des relevés du VPS (monitor-vps.sh).
  docker run --rm -i -v "${PSScriptRoot}:/t" -e SCENARIO=$name -e BASE_URL=$BaseUrl `
    grafana/k6 run --summary-export "/t/results/$name-$stamp.json" /t/site.js
  Write-Host "=== $name terminé à $(Get-Date -Format 'HH:mm:ss') ===" -ForegroundColor Cyan
}

if ($Scenario -eq "all") {
  # Ordre du plus doux au plus brutal ; pause pour laisser le VPS se vider.
  foreach ($s in @("smoke", "load", "spike", "stress", "breakpoint")) {
    Invoke-K6 $s
    if ($s -ne "breakpoint") { Write-Host "Pause $PauseSeconds s..."; Start-Sleep -Seconds $PauseSeconds }
  }
} else {
  Invoke-K6 $Scenario
}
