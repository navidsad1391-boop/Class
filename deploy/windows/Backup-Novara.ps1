# Stop Node before copying SQLite + uploads to obtain one consistent snapshot.
param([Parameter(Mandatory=$true)][string]$Destination, [switch]$NodeStoppedManually)
$ErrorActionPreference = 'Stop'
$Task = Get-ScheduledTask -TaskName 'NOVARA' -ErrorAction SilentlyContinue
$Running = $Task -and $Task.State -eq 'Running'
if (-not $Task -and -not $NodeStoppedManually) { throw 'Stop manually launched Node first, then pass -NodeStoppedManually.' }
if ($Running) { Stop-ScheduledTask -TaskName 'NOVARA'; Start-Sleep -Seconds 4 }
try {
  $Target = Join-Path $Destination ('novara-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
  New-Item -ItemType Directory -Path $Target | Out-Null
  Copy-Item 'C:\NovaraData\data' $Target -Recurse
  Copy-Item 'C:\NovaraData\uploads' $Target -Recurse
  $Root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
  Copy-Item (Join-Path $Root '.env') $Target
  Write-Host "Backup written to $Target. Protect it: it contains private data and the signing key."
} finally { if ($Running) { Start-ScheduledTask -TaskName 'NOVARA' } }
