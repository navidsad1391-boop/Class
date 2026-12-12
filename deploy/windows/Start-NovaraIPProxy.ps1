param(
  [Parameter(Mandatory=$true)][System.Net.IPAddress]$PublicIP,
  [string]$CaddyPath = 'C:\Caddy\caddy.exe'
)
$ErrorActionPreference = 'Stop'
if ($PublicIP.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) { throw 'This installation profile expects a public IPv4 address.' }
if (-not (Test-Path $CaddyPath)) { throw 'Install Caddy 2.11.9+ x64 in C:\Caddy first, or supply -CaddyPath.' }
$VersionText = & $CaddyPath version
if ($LASTEXITCODE -ne 0 -or $VersionText -notmatch '^v(\d+\.\d+\.\d+)') { throw 'Cannot read Caddy version.' }
if ([Version]$Matches[1] -lt [Version]'2.11.9') { throw 'Caddy 2.11.9+ is required by this profile.' }
$env:NOVARA_PUBLIC_HOST = $PublicIP.ToString()
# Persistent, private certificate/account storage. Do not remove this directory during upgrades.
$env:XDG_DATA_HOME = 'C:\NovaraData\caddy-data'
$env:XDG_CONFIG_HOME = 'C:\NovaraData\caddy-config'
& $CaddyPath run --config (Join-Path $PSScriptRoot 'Caddyfile.ip') --adapter caddyfile
exit $LASTEXITCODE
