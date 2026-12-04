#!/bin/sh
# macOS version of install-daily-backup.ps1.
# Creates (or replaces) a LaunchAgent named "com.patchwork.backup" that backs
# up the site's data every day at 3:00 AM. If the Mac is asleep then, the
# backup runs as soon as it wakes. (If it is switched off, that day's backup
# is skipped.) Output goes to backups/backup.log.
#
#   Install:        sh scripts/install-daily-backup-mac.sh
#   Different time: sh scripts/install-daily-backup-mac.sh 1 30   (1:30 AM)
#   Keep more:      KEEP=30 sh scripts/install-daily-backup-mac.sh
#   Run now:        launchctl kickstart gui/$(id -u)/com.patchwork.backup
#   Remove:         launchctl bootout gui/$(id -u)/com.patchwork.backup
#                   rm ~/Library/LaunchAgents/com.patchwork.backup.plist
set -e

LABEL=com.patchwork.backup
ROOT=$(cd "$(dirname "$0")/.." && pwd)
HOUR=${1:-3}
MINUTE=${2:-0}
KEEP=${KEEP:-14}

case "$ROOT" in
  "$HOME/Documents"*|"$HOME/Desktop"*|"$HOME/Downloads"*)
    echo "macOS doesn't let background jobs use $ROOT." >&2
    echo "Move the patchwork folder to your home folder (for example ~/patchwork) first." >&2
    exit 1 ;;
esac

NODE="$HOME/.local/node/bin/node"
[ -x "$NODE" ] || NODE=$(command -v node || true)
if [ -z "$NODE" ] || [ ! -x "$NODE" ]; then
  echo "Node.js was not found. Install Node 22.13 or newer first." >&2
  exit 1
fi

mkdir -p "$ROOT/backups" "$HOME/Library/LaunchAgents"
LOG="$ROOT/backups/backup.log"

PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$NODE</string>
    <string>$ROOT/scripts/backup.js</string>
    <string>--keep</string>
    <string>$KEEP</string>
  </array>
  <key>WorkingDirectory</key><string>$ROOT</string>
  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key><integer>$HOUR</integer>
    <key>Minute</key><integer>$MINUTE</integer>
  </dict>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
EOF

DOMAIN="gui/$(id -u)"
launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
launchctl bootstrap "$DOMAIN" "$PLIST"

printf 'Daily backup scheduled at %d:%02d (keeping the newest %s).\n' "$HOUR" "$MINUTE" "$KEEP"
echo "Log: $LOG"
