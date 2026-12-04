#!/bin/sh
# macOS version of update-site.ps1. Publishes the latest merged code from
# GitHub to the live site.
#
#   sh scripts/update-site-mac.sh
#
# 1. Backs up the site's data (members, posts, pictures, content edits).
# 2. Downloads the latest `main` from GitHub (fast-forward only).
# 3. Installs packages if they changed, and runs the tests.
# 4. Restarts the "com.patchwork.site" LaunchAgent so the new code goes live.
# If the tests fail, the previous version is put back and the site isn't restarted.
set -e

ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
LABEL=com.patchwork.site
PORT=${PORT:-3000}

if [ -t 1 ]; then
  CYAN=$(printf '\033[36m'); GREEN=$(printf '\033[32m'); RED=$(printf '\033[31m'); OFF=$(printf '\033[0m')
else
  CYAN=; GREEN=; RED=; OFF=
fi
say()  { printf '\n%s%s%s\n' "$CYAN" "$1" "$OFF"; }
fail() { printf '\n%s%s%s\n' "$RED" "$1" "$OFF" >&2; exit 1; }

# Use the Node in ~/.local/node if there is one.
[ -x "$HOME/.local/node/bin/node" ] && PATH="$HOME/.local/node/bin:$PATH" && export PATH
command -v node >/dev/null 2>&1 || fail "Node.js was not found."
# On a Mac without Apple's command line tools, /usr/bin/git only offers to install them.
xcode-select -p >/dev/null 2>&1 || command -v brew >/dev/null 2>&1 ||
  fail "Git isn't installed yet. Run 'xcode-select --install' first."

# --- make sure it's safe to update ------------------------------------------
branch=$(git rev-parse --abbrev-ref HEAD)
[ "$branch" = main ] || fail "This folder is on branch '$branch'. Run 'git switch main' first."
[ -z "$(git status --porcelain --untracked-files=no)" ] ||
  fail "There are uncommitted changes to the code here. Commit or undo them first (git status shows them)."

before=$(git rev-parse HEAD)
git fetch --quiet origin main || fail "Checking GitHub failed."
after=$(git rev-parse origin/main)
if [ "$before" = "$after" ]; then
  printf '%sAlready up to date. Nothing to publish.%s\n' "$GREEN" "$OFF"
  exit 0
fi

say "Changes to publish:"
git log --oneline "$before..$after"

# --- back up, then update -----------------------------------------------------
say "Backing up site data..."
npm run --silent backup || fail "Backup failed. Nothing was changed."

git merge --ff-only --quiet origin/main || fail "Downloading the new code failed. Nothing was changed."
packages_changed=$(git diff --name-only "$before" "$after" -- package.json package-lock.json)

put_back() {
  printf '\n%s%s Putting the previous version back; the live site is unchanged.%s\n' "$RED" "$1" "$OFF" >&2
  git reset --hard --quiet "$before"
  [ -n "$packages_changed" ] && npm ci --no-audit --no-fund >/dev/null
  exit 1
}

if [ -n "$packages_changed" ]; then
  say "Packages changed; installing..."
  npm ci --no-audit --no-fund || put_back "Installing packages failed."
fi
say "Running the tests..."
npm test --silent || put_back "The tests failed."

# --- restart the live site ----------------------------------------------------
say "Restarting the site..."
launchctl kickstart -k "gui/$(id -u)/$LABEL" ||
  fail "Couldn't restart the site. Is auto-start installed? (sh scripts/install-autostart-mac.sh)"

i=0
while [ $i -lt 15 ]; do
  sleep 1
  if [ "$(curl -s -o /dev/null -m 3 -w '%{http_code}' "http://127.0.0.1:$PORT/")" = 200 ]; then
    short=$(git rev-parse --short HEAD)
    printf '\n%sDone. The live site is running the new version (%s).%s\n' "$GREEN" "$short" "$OFF"
    echo "Admins may need Cmd+Shift+R once to load new scripts and styles."
    exit 0
  fi
  i=$((i + 1))
done

short=$(git rev-parse --short "$before")
printf '\n%sThe site didn'"'"'t come back within 15 seconds. Check data/server.log.%s\n' "$RED" "$OFF" >&2
echo "To go back to the previous version:  git reset --hard $short  then  launchctl kickstart -k gui/\$(id -u)/$LABEL" >&2
exit 1
