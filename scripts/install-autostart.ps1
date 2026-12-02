# Creates (or replaces) a Windows scheduled task named "Patchwork" that starts
# the site hidden in the background every time you log in.
#   Install:   powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
#   Remove:    Unregister-ScheduledTask -TaskName Patchwork -Confirm:$false

$root = Split-Path -Parent $PSScriptRoot
$script = Join-Path $PSScriptRoot 'start-patchwork.ps1'
$user = "$env:USERDOMAIN\$env:USERNAME"

$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`"" `
  -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -StartWhenAvailable
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName 'Patchwork' -Force `
  -Description 'Starts the Patchwork website (http://127.0.0.1:3000) at logon.' `
  -Action $action -Trigger $trigger -Settings $settings -Principal $principal | Out-Null

Start-ScheduledTask -TaskName 'Patchwork'
Write-Host 'Patchwork will now start automatically when you log in (and is starting now).'
Write-Host "Log file: $(Join-Path $root 'data\server.log')"
