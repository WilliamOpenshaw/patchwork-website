# Publishes the latest merged code from GitHub to the live site.
#
#   powershell -ExecutionPolicy Bypass -File scripts\update-site.ps1
#
# 1. Backs up the site's data (members, posts, pictures, content edits).
# 2. Downloads the latest `main` from GitHub (fast-forward only).
# 3. Installs packages if they changed, and runs the tests.
# 4. Restarts the "Patchwork" scheduled task so the new code goes live.
# If the tests fail, the previous version is put back and the site isn't restarted.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Invoke-Checked([string]$what, [scriptblock]$cmd) {
  & $cmd
  if ($LASTEXITCODE -ne 0) { throw "$what failed (exit code $LASTEXITCODE)." }
}

# --- make sure it's safe to update ------------------------------------------
$branch = (git rev-parse --abbrev-ref HEAD).Trim()
if ($branch -ne 'main') { throw "This folder is on branch '$branch'. Run 'git switch main' first." }
if (git status --porcelain --untracked-files=no) {
  throw 'There are uncommitted changes to the code here. Commit or undo them first (git status shows them).'
}

$before = (git rev-parse HEAD).Trim()
Invoke-Checked 'Checking GitHub' { git fetch --quiet origin main }
$after = (git rev-parse origin/main).Trim()
if ($before -eq $after) {
  Write-Host 'Already up to date. Nothing to publish.' -ForegroundColor Green
  exit 0
}

Write-Host "`nChanges to publish:" -ForegroundColor Cyan
git log --oneline "$before..$after"

# --- back up, then update -----------------------------------------------------
Write-Host "`nBacking up site data..." -ForegroundColor Cyan
Invoke-Checked 'Backup' { npm run --silent backup }

Invoke-Checked 'Downloading the new code' { git merge --ff-only --quiet origin/main }
$packagesChanged = [bool](git diff --name-only $before $after -- package.json package-lock.json)

try {
  if ($packagesChanged) {
    Write-Host "`nPackages changed; installing..." -ForegroundColor Cyan
    Invoke-Checked 'npm ci' { npm ci --no-audit --no-fund }
  }
  Write-Host "`nRunning the tests..." -ForegroundColor Cyan
  Invoke-Checked 'Tests' { npm test --silent }
} catch {
  Write-Host "`n$($_.Exception.Message) Putting the previous version back; the live site is unchanged." -ForegroundColor Red
  git reset --hard --quiet $before
  if ($packagesChanged) { npm ci --no-audit --no-fund | Out-Null }
  exit 1
}

# --- restart the live site ----------------------------------------------------
Write-Host "`nRestarting the site..." -ForegroundColor Cyan
Stop-ScheduledTask -TaskName Patchwork -ErrorAction SilentlyContinue
$listener = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
if ($listener) { Stop-Process -Id $listener.OwningProcess -Force -Confirm:$false -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 1
Start-ScheduledTask -TaskName Patchwork

$ok = $false
foreach ($i in 1..15) {
  Start-Sleep -Seconds 1
  try {
    if ((Invoke-WebRequest 'http://127.0.0.1:3000/' -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200) { $ok = $true; break }
  } catch {}
}
if ($ok) {
  Write-Host "`nDone. The live site is running the new version ($($after.Substring(0, 7)))." -ForegroundColor Green
  Write-Host 'Admins may need Ctrl+F5 once to load new scripts and styles.'
} else {
  Write-Host "`nThe site didn't come back within 15 seconds. Check data\server.log." -ForegroundColor Red
  Write-Host "To go back to the previous version:  git reset --hard $($before.Substring(0, 7))  then run this script's restart steps, or reboot."
  exit 1
}
