# Run elevated, AFTER Install-Novara.ps1 and after checking C:/NovaraData paths in .env.
# Installs a boot task under the restricted built-in LocalService identity, not SYSTEM.
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
if (-not (Test-Path (Join-Path $Root '.env'))) { throw 'Run Install-Novara.ps1 first.' }
$Node = (Get-Command node.exe).Source
foreach ($Dir in @('C:\NovaraData\data','C:\NovaraData\uploads','C:\NovaraData\logs')) {
  New-Item -ItemType Directory -Force -Path $Dir | Out-Null
  & icacls.exe $Dir /grant '*S-1-5-19:(OI)(CI)M' | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Unable to grant LocalService write access: $Dir" }
}
& icacls.exe $Root /grant '*S-1-5-19:(OI)(CI)RX' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Unable to grant LocalService read access.' }
$Action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File `"$PSScriptRoot\Run-NovaraTask.ps1`"" -WorkingDirectory $Root
$Principal = New-ScheduledTaskPrincipal -UserId 'S-1-5-19' -LogonType ServiceAccount -RunLevel Limited
$Trigger = New-ScheduledTaskTrigger -AtStartup
$Settings = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'NOVARA' -Action $Action -Principal $Principal -Trigger $Trigger -Settings $Settings -Force | Out-Null
Start-ScheduledTask -TaskName 'NOVARA'
Write-Host 'NOVARA boot task installed. Test health, reboot, and test again. HTTPS proxy needs its own service.'
