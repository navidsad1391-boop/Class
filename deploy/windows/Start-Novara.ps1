$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
Set-Location $Root
if (-not (Test-Path '.env')) { throw 'Missing .env. Run Install-Novara.ps1 first.' }
if (-not (Test-Path 'dist/index.html')) { throw 'Missing production UI. Build or extract the full server package.' }
& node --env-file=.env --no-warnings --import tsx server/index.ts
exit $LASTEXITCODE
