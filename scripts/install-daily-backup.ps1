# Creates (or replaces) a Windows scheduled task named "Patchwork Backup" that
# backs up the site's data every day at 3:00 AM. If the computer is off or
# asleep then, the backup runs as soon as possible afterwards.
#   Install:   powershell -ExecutionPolicy Bypass -File scripts\install-daily-backup.ps1
#   Run now:   Start-ScheduledTask -TaskName "Patchwork Backup"
#   Remove:    Unregister-ScheduledTask -TaskName "Patchwork Backup" -Confirm:$false
# Output goes to backups\backup.log. The newest 14 backups are kept.

param([string]$At = '3:00AM', [int]$Keep = 14)

$root = Split-Path -Parent $PSScriptRoot
$user = "$env:USERDOMAIN\$env:USERNAME"
$node = (Get-Command node -ErrorAction Stop).Source
New-Item -ItemType Directory -Force (Join-Path $root 'backups') | Out-Null

$cmd = "& '$node' 'scripts\backup.js' --keep $Keep *>&1 | ForEach-Object { `"`$_`" } | Out-File -Append -Encoding utf8 'backups\backup.log'"
$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -Command `"$cmd`"" `
  -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -Daily -At $At
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 1) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName 'Patchwork Backup' -Force `
  -Description "Backs up Patchwork's database and uploads every day (keeps $Keep)." `
  -Action $action -Trigger $trigger -Settings $settings -Principal $principal | Out-Null

Write-Host "Daily backup scheduled at $At (keeping the newest $Keep)."
Write-Host "Log: $(Join-Path $root 'backups\backup.log')"
