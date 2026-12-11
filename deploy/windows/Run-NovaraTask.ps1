$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
Set-Location $Root
$Log = 'C:\NovaraData\logs\novara-' + (Get-Date -Format 'yyyy-MM-dd') + '.log'
& node.exe --env-file=.env --no-warnings --import tsx server/index.ts >> $Log 2>&1
exit $LASTEXITCODE
