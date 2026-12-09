# Starts the Patchwork site in production mode, reachable only from this
# computer (and therefore through Tailscale Funnel / Cloudflare Tunnel).
# Used by the "Patchwork" Windows scheduled task; you can also run it by hand.
# Output is written to data\server.log.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$env:HOST = '127.0.0.1'
$env:NODE_ENV = 'production'
if (-not $env:PORT) { $env:PORT = '3000' }
# Tells the site that this loop starts it again whenever it stops, so super
# users can update it from the website (server/update.js).
$env:PATCHWORK_AUTOSTART = '1'

New-Item -ItemType Directory -Force (Join-Path $root 'data') | Out-Null
$log = Join-Path $root 'data\server.log'

# Keep the log from growing forever: start a fresh one when it passes 5 MB.
if ((Test-Path $log) -and (Get-Item $log).Length -gt 5MB) {
  Move-Item -Force $log "$log.old"
}

$node = (Get-Command node -ErrorAction Stop).Source

# If the site ever crashes, start it again after a short pause.
while ($true) {
  "[$(Get-Date -Format s)] starting Patchwork on port $env:PORT" | Out-File -Append -Encoding utf8 $log
  & $node (Join-Path $root 'server\index.js') 2>&1 | ForEach-Object { "$_" } | Out-File -Append -Encoding utf8 $log
  "[$(Get-Date -Format s)] Patchwork stopped (exit code $LASTEXITCODE); restarting in 5 seconds" | Out-File -Append -Encoding utf8 $log
  Start-Sleep -Seconds 5
}
