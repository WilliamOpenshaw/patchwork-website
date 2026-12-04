#!/bin/sh
# macOS version of install-autostart.ps1.
# Creates (or replaces) a LaunchAgent named "com.patchwork.site" that starts
# the site in the background every time you log in, and restarts it if it
# ever stops. Same settings as start-patchwork.ps1: production mode, reachable
# only from this computer and the tunnel (HOST=127.0.0.1), log in data/server.log.
#
# Also creates "com.patchwork.awake", which keeps the Mac from going to sleep
# (the display can still turn off) so the site stays online. To skip it, or to
# remove it after installing:  NO_AWAKE=1 sh scripts/install-autostart-mac.sh
#
#   Install:  sh scripts/install-autostart-mac.sh
#   Remove:   launchctl bootout gui/$(id -u)/com.patchwork.site
#             rm ~/Library/LaunchAgents/com.patchwork.site.plist
#             (and the same for com.patchwork.awake)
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

# --- keep the Mac awake -------------------------------------------------------
# caffeinate -i stops idle sleep, -s stops system sleep while on mains power.
# The display can still turn off. Runs whenever you're logged in.
AWAKE=com.patchwork.awake
AWAKE_PLIST="$HOME/Library/LaunchAgents/$AWAKE.plist"
launchctl bootout "$DOMAIN/$AWAKE" 2>/dev/null || true
if [ -n "$NO_AWAKE" ]; then
  if [ -f "$AWAKE_PLIST" ]; then
    rm -f "$AWAKE_PLIST"
    echo "Keep-awake is off: the Mac can sleep again, and the site goes offline while it does."
  fi
  exit 0
fi
cat > "$AWAKE_PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$AWAKE</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/bin/caffeinate</string>
    <string>-i</string>
    <string>-s</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
</dict>
</plist>
EOF
launchctl bootstrap "$DOMAIN" "$AWAKE_PLIST"
echo "The Mac will stay awake while you're logged in, so the site stays online (the display can still turn off)."
