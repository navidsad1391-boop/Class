param([Parameter(Mandatory=$true)][string]$PublicOrigin)
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
Set-Location $Root
$Origin = [Uri]$PublicOrigin
if ($Origin.Scheme -ne 'https' -or $Origin.AbsolutePath -ne '/' -or $Origin.Query -or $Origin.Fragment -or $Origin.UserInfo) { throw 'PublicOrigin must be an HTTPS origin, e.g. https://class.example.com' }
$Version = & node -p 'process.versions.node'
if ($LASTEXITCODE -ne 0 -or [Version]$Version -lt [Version]'22.13.0') { throw 'Install Node.js 22.13+ (Node 22 LTS recommended), then rerun.' }
if (-not (Test-Path '.env')) {
  $Config = Get-Content (Join-Path $PSScriptRoot '.env.example') -Raw
  $Config = $Config.Replace('https://class.example.com', $Origin.GetLeftPart([UriPartial]::Authority))
  [IO.File]::WriteAllText((Join-Path $Root '.env'), $Config, (New-Object Text.UTF8Encoding($false)))
} else { Write-Host 'Existing .env preserved. Review domain/origins and data paths manually.' }
& npm.cmd ci --omit=dev
if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
if (-not (Test-Path 'dist/index.html')) { throw 'Use the complete server ZIP with dist included, or run npm ci and npm run build from the source checkout.' }
Write-Host 'Setup complete. Review .env, then run deploy/windows/Start-Novara.ps1.'
Write-Host 'Node listens only on loopback. Configure HTTPS reverse proxy before public access.'
