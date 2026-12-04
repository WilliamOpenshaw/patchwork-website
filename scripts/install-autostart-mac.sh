#!/bin/sh
# macOS version of install-autostart.ps1.
# Creates (or replaces) a LaunchAgent named "com.patchwork.site" that starts
# the site in the background every time you log in, and restarts it if it
# ever stops. Same settings as start-patchwork.ps1: production mode, reachable
# only from this computer and the tunnel (HOST=127.0.0.1), log in data/server.log.
#
#   Install:  sh scripts/install-autostart-mac.sh
#   Remove:   launchctl bootout gui/$(id -u)/com.patchwork.site
#             rm ~/Library/LaunchAgents/com.patchwork.site.plist
set -e

LABEL=com.patchwork.site
ROOT=$(cd "$(dirname "$0")/.." && pwd)
PORT=${PORT:-3000}

case "$ROOT" in
  "$HOME/Documents"*|"$HOME/Desktop"*|"$HOME/Downloads"*)
    echo "macOS doesn't let background services use $ROOT." >&2
    echo "Move the patchwork folder to your home folder (for example ~/patchwork) first." >&2
    exit 1 ;;
esac

# Find Node: the copy in ~/.local/node first, then whatever is on PATH.
NODE="$HOME/.local/node/bin/node"
[ -x "$NODE" ] || NODE=$(command -v node || true)
if [ -z "$NODE" ] || [ ! -x "$NODE" ]; then
  echo "Node.js was not found. Install Node 22.13 or newer first." >&2
  exit 1
fi

mkdir -p "$ROOT/data" "$HOME/Library/LaunchAgents"
LOG="$ROOT/data/server.log"
# Keep the log from growing forever: start a fresh one when it passes 5 MB.
if [ -f "$LOG" ] && [ "$(wc -c < "$LOG")" -gt 5242880 ]; then
  mv -f "$LOG" "$LOG.old"
fi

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
    <string>$ROOT/server/index.js</string>
  </array>
  <key>WorkingDirectory</key><string>$ROOT</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>HOST</key><string>127.0.0.1</string>
    <key>NODE_ENV</key><string>production</string>
    <key>PORT</key><string>$PORT</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>5</integer>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
EOF

DOMAIN="gui/$(id -u)"
launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
launchctl bootstrap "$DOMAIN" "$PLIST"

echo "Patchwork will now start automatically when you log in (and is starting now)."
echo "Site: http://127.0.0.1:$PORT"
echo "Log file: $LOG"
