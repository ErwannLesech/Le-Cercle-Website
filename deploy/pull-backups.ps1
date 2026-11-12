<#
.SYNOPSIS
  Rapatrie sur ce poste Windows les sauvegardes PostgreSQL du VPS (prod et recette).

.DESCRIPTION
  Pendant de deploy/backup-postgres.sh : le VPS produit les dumps, ce script les
  télécharge (SFTP, clé SSH dédiée et en lecture seule, cf. docs/sauvegardes.md),
  vérifie leur empreinte SHA-256, applique la même durée de conservation que le
  VPS et signale une sauvegarde de production trop ancienne (cron du VPS en
  panne). Le poste n'a pas besoin d'être allumé à heure fixe : la tâche planifiée
  rattrape le passage manqué au démarrage suivant.

  Aucune dépendance : PowerShell 5.1 et le client OpenSSH livrés avec Windows.

.EXAMPLE
  # Premier essai, à la main
  .\deploy\pull-backups.ps1 -VpsHost 203.0.113.10

.EXAMPLE
  # Installe la tâche planifiée quotidienne (copie le script hors du dépôt)
  .\deploy\pull-backups.ps1 -VpsHost 203.0.113.10 -Register
#>
[CmdletBinding()]
param(
  # Adresse IP ou nom du VPS.
  [string]$VpsHost = $env:LE_CERCLE_VPS_HOST,
  # Utilisateur SSH du VPS (celui dont le cron écrit les sauvegardes).
  [string]$VpsUser = "deploy",
  # Port SSH du VPS.
  [int]$Port = 22,
  # Clé privée dédiée aux sauvegardes (pas la clé du déploiement GitHub).
  [string]$IdentityFile = (Join-Path $env:USERPROFILE ".ssh\le-cercle-backup"),
  [string]$RemoteRoot = "/var/backups/le-cercle",
  [string]$LocalRoot = (Join-Path $env:USERPROFILE "Sauvegardes\le-cercle"),
  [string[]]$Environments = @("prod", "recette"),
  # Alignée sur RETENTION.backupDays (frontend/src/legal/entity.ts), annoncée dans
  # la politique de confidentialité : l'allonger impose de mettre à jour ce texte.
  [int]$KeepDays = 14,
  # Nombre de dumps toujours gardés par environnement, quel que soit leur âge (si
  # le VPS cesse de sauvegarder, la purge ne doit pas effacer les derniers).
  [int]$KeepMin = 3,
  # Au-delà, la dernière sauvegarde est jugée trop ancienne (alerte).
  [int]$MaxAgeHours = 30,
  # Environnements dont l'ancienneté déclenche une alerte (la recette peut être
  # arrêtée volontairement).
  [string[]]$CheckFreshness = @("prod"),
  # Installe (ou met à jour) la tâche planifiée au lieu de lancer un rapatriement.
  [switch]$Register,
  # Heure du passage quotidien de la tâche planifiée.
  [string]$At = "10:00"
)

$TaskName = "Le Cercle - Sauvegardes"
$DumpPattern = '^le-cercle-(?<env>[a-z]+)-(?<stamp>\d{8}-\d{6})\.dump(?<sum>\.sha256)?$'
$LogFile = Join-Path $LocalRoot "pull-backups.log"
$script:Errors = @()

function Write-Log([string]$Message, [string]$Level = "INFO") {
  $line = "{0} [{1}] {2}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $Level, $Message
  Write-Host $line
  Add-Content -Path $LogFile -Value $line -Encoding UTF8
  if ($Level -eq "ERREUR") { $script:Errors += $Message }
}

function Show-Alert([string]$Text) {
  # Notification Windows, sans module externe. Sans effet si la tâche tourne
  # hors session ouverte : le journal et le résultat de la tâche restent.
  try {
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $icon = New-Object System.Windows.Forms.NotifyIcon
    $icon.Icon = [System.Drawing.SystemIcons]::Warning
    $icon.Visible = $true
    $icon.ShowBalloonTip(20000, "Sauvegardes Le Cercle", $Text, [System.Windows.Forms.ToolTipIcon]::Warning)
    Start-Sleep -Seconds 20
    $icon.Dispose()
  } catch {
    Write-Host "Notification impossible : $_"
  }
}

function Quote([string]$Value) { '"' + $Value + '"' }

function Invoke-Sftp([string[]]$Commands) {
  # Start-Process plutôt que « & sftp 2>&1 » : sous PowerShell 5.1, rediriger le
  # stderr d'un exécutable le transforme en erreurs PowerShell.
  $batch = [System.IO.Path]::GetTempFileName()
  $stdout = [System.IO.Path]::GetTempFileName()
  $stderr = [System.IO.Path]::GetTempFileName()
  try {
    [System.IO.File]::WriteAllLines($batch, $Commands)
    $arguments = @(
      "-q", "-b", (Quote $batch), "-i", (Quote $IdentityFile), "-P", $Port,
      "-o", "BatchMode=yes", "-o", "ConnectTimeout=20",
      # Accepte la clé du VPS au premier contact, refuse toute clé qui changerait ensuite.
      "-o", "StrictHostKeyChecking=accept-new",
      "$VpsUser@$VpsHost"
    ) -join " "
    $process = Start-Process -FilePath "sftp.exe" -ArgumentList $arguments -NoNewWindow -Wait -PassThru `
      -RedirectStandardOutput $stdout -RedirectStandardError $stderr
    $out = @(Get-Content -Path $stdout)
    if ($process.ExitCode -ne 0) {
      $err = (Get-Content -Path $stderr) -join " | "
      throw "sftp a échoué (code $($process.ExitCode)) : $err"
    }
    return $out
  } finally {
    Remove-Item -Path $batch, $stdout, $stderr -Force -ErrorAction SilentlyContinue
  }
}

function Get-StampDate([string]$Stamp) {
  [datetime]::ParseExact($Stamp, "yyyyMMdd-HHmmss", [Globalization.CultureInfo]::InvariantCulture,
    [Globalization.DateTimeStyles]"AssumeUniversal, AdjustToUniversal")
}

if (-not $VpsHost) {
  Write-Error "Adresse du VPS manquante : -VpsHost <ip-ou-nom> (ou variable LE_CERCLE_VPS_HOST)."
  exit 2
}
if (-not (Test-Path -Path $IdentityFile)) {
  Write-Error "Clé SSH introuvable : $IdentityFile (cf. docs/sauvegardes.md)."
  exit 2
}
if (-not (Get-Command "sftp.exe" -ErrorAction SilentlyContinue)) {
  Write-Error "Client OpenSSH absent : Paramètres > Applications > Fonctionnalités facultatives > Client OpenSSH."
  exit 2
}
New-Item -ItemType Directory -Force -Path $LocalRoot | Out-Null

# ---------------------------------------------------------------------------
# Installation de la tâche planifiée
# ---------------------------------------------------------------------------
if ($Register) {
  # Le script est copié hors du dépôt : un changement de branche qui ne le
  # contiendrait pas ne doit pas casser la tâche.
  $installed = Join-Path $LocalRoot "pull-backups.ps1"
  if ($PSCommandPath -ne $installed) { Copy-Item -Path $PSCommandPath -Destination $installed -Force }

  $taskArgs = @(
    "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden",
    "-File", (Quote $installed),
    "-VpsHost", (Quote $VpsHost), "-VpsUser", (Quote $VpsUser), "-Port", $Port,
    "-IdentityFile", (Quote $IdentityFile), "-LocalRoot", (Quote $LocalRoot),
    "-KeepDays", $KeepDays, "-KeepMin", $KeepMin, "-MaxAgeHours", $MaxAgeHours
  ) -join " "
  $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $taskArgs
  $trigger = New-ScheduledTaskTrigger -Daily -At $At
  # StartWhenAvailable : poste éteint à l'heure prévue = passage au prochain démarrage.
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1)
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings `
    -Description "Rapatrie les sauvegardes PostgreSQL du VPS Le Cercle (deploy/pull-backups.ps1)." -Force | Out-Null
  Write-Log "Tâche planifiée « $TaskName » installée : tous les jours à $At, script $installed"
  exit 0
}

# ---------------------------------------------------------------------------
# Rapatriement
# ---------------------------------------------------------------------------
if ((Test-Path $LogFile) -and (Get-Item $LogFile).Length -gt 1MB) {
  Move-Item -Path $LogFile -Destination "$LogFile.old" -Force
}
Write-Log "Rapatriement depuis $VpsUser@$VpsHost ($($Environments -join ', '))"

# 1. Inventaire distant, en une connexion. « -ls » : un dossier absent (recette
# jamais sauvegardée) ne fait pas échouer la session.
try {
  $listing = Invoke-Sftp ($Environments | ForEach-Object { "-ls -1 $RemoteRoot/$_" })
} catch {
  Write-Log "$_" "ERREUR"
  Show-Alert "Connexion au VPS impossible, aucune sauvegarde rapatriée. Détail : $LogFile"
  exit 1
}

$remote = @{}
foreach ($envName in $Environments) { $remote[$envName] = @{ Dumps = @(); Sums = @{} } }
foreach ($line in $listing) {
  $name = ($line.Trim() -split "/")[-1]
  if ($name -match $DumpPattern -and $remote.ContainsKey($Matches.env)) {
    if ($Matches.sum) { $remote[$Matches.env].Sums[$name] = $true }
    else { $remote[$Matches.env].Dumps += $name }
  }
}

# 2. Fraîcheur et liste des dumps à télécharger.
$now = (Get-Date).ToUniversalTime()
$toFetch = @()
foreach ($envName in $Environments) {
  $localDir = Join-Path $LocalRoot $envName
  New-Item -ItemType Directory -Force -Path $localDir | Out-Null
  Get-ChildItem -Path $localDir -Filter "*.part" -ErrorAction SilentlyContinue | Remove-Item -Force

  $dumps = @($remote[$envName].Dumps | Sort-Object -Descending)
  if (-not $dumps) {
    $level = if ($CheckFreshness -contains $envName) { "ERREUR" } else { "AVERTISSEMENT" }
    Write-Log "Aucune sauvegarde $envName sur le VPS ($RemoteRoot/$envName)." $level
    continue
  }
  [void]($dumps[0] -match $DumpPattern)
  $ageHours = [math]::Round(($now - (Get-StampDate $Matches.stamp)).TotalHours, 1)
  if ($ageHours -gt $MaxAgeHours) {
    $level = if ($CheckFreshness -contains $envName) { "ERREUR" } else { "AVERTISSEMENT" }
    Write-Log "Dernière sauvegarde $envName vieille de $ageHours h ($($dumps[0])) : le cron du VPS tourne-t-il ?" $level
  }

  foreach ($dump in $dumps) {
    if (Test-Path (Join-Path $localDir $dump)) { continue }
    if (-not $remote[$envName].Sums.ContainsKey("$dump.sha256")) {
      Write-Log "$dump sans empreinte (sauvegarde en cours ?), repris au prochain passage." "AVERTISSEMENT"
      continue
    }
    $toFetch += [pscustomobject]@{ Env = $envName; Name = $dump; LocalDir = $localDir }
  }
}

# 3. Téléchargement (une connexion), puis vérification des empreintes.
if ($toFetch) {
  $commands = foreach ($item in $toFetch) {
    $dest = ($item.LocalDir -replace "\\", "/")
    "get `"$RemoteRoot/$($item.Env)/$($item.Name)`" `"$dest/$($item.Name).part`""
    "get `"$RemoteRoot/$($item.Env)/$($item.Name).sha256`" `"$dest/$($item.Name).sha256`""
  }
  try {
    [void](Invoke-Sftp $commands)
  } catch {
    Write-Log "$_" "ERREUR"
  }

  foreach ($item in $toFetch) {
    $part = Join-Path $item.LocalDir "$($item.Name).part"
    $sumFile = Join-Path $item.LocalDir "$($item.Name).sha256"
    if (-not (Test-Path $part) -or -not (Test-Path $sumFile)) {
      Write-Log "$($item.Name) non téléchargé." "ERREUR"
      Remove-Item -Path $part, $sumFile -Force -ErrorAction SilentlyContinue
      continue
    }
    $expected = ((Get-Content -Path $sumFile -TotalCount 1) -split "\s+")[0].ToLowerInvariant()
    $actual = (Get-FileHash -Path $part -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($expected -ne $actual) {
      Write-Log "$($item.Name) : empreinte SHA-256 différente, fichier écarté." "ERREUR"
      Remove-Item -Path $part, $sumFile -Force
      continue
    }
    Move-Item -Path $part -Destination (Join-Path $item.LocalDir $item.Name) -Force
    $sizeMb = [math]::Round((Get-Item (Join-Path $item.LocalDir $item.Name)).Length / 1MB, 2)
    Write-Log "$($item.Name) rapatrié et vérifié ($sizeMb Mo)."
  }
} else {
  Write-Log "Rien de nouveau à rapatrier."
}

# 4. Conservation locale : même durée que sur le VPS, en gardant toujours les
# $KeepMin derniers dumps.
foreach ($envName in $Environments) {
  $localDir = Join-Path $LocalRoot $envName
  $local = Get-ChildItem -Path $localDir -Filter "le-cercle-$envName-*.dump" -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match $DumpPattern } | Sort-Object Name -Descending
  $local | Select-Object -Skip $KeepMin | ForEach-Object {
    [void]($_.Name -match $DumpPattern)
    if (($now - (Get-StampDate $Matches.stamp)).TotalDays -gt $KeepDays) {
      Remove-Item -Path $_.FullName, "$($_.FullName).sha256" -Force -ErrorAction SilentlyContinue
      Write-Log "$($_.Name) supprimé (plus de $KeepDays jours)."
    }
  }
}

if ($script:Errors.Count -gt 0) {
  Show-Alert ("{0} problème(s) : {1} Détail : {2}" -f $script:Errors.Count, $script:Errors[0], $LogFile)
  exit 1
}
Write-Log "Terminé."
exit 0
