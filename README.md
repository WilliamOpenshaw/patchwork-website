# Patchwork

A neurodivergent-friendly community site where people share patches (art, writing, questions, wins and more) in 12 tags, reply to each other, and upload images.

This is a self-hosted port of the original Softr site (`patchwork-neuro.softr.app`). You own all of the code and data, and there are no user limits.

## What's included

| Page | URL |
| --- | --- |
| Home (banner, tag search, mission, the 12 tags) | `/` |
| Tag boards: list of posts plus a "share a patch" form | `/tag/artwork`, `/tag/writing`, … |
| A single post with replies | `/post/123` |
| Our Team, plus Patchy the mascot | `/our-team` |
| Patchy's Story | `/patchy-s-story` |
| Feedback (embeds your Google Form) | `/form` |
| Terminology glossary | `/terminology` |
| Neurodivergent Conditions | `/neurodivergent-conditions` |
| Log in / Sign up | `/login`, `/signup` |
| Choose a new password (from a reset link) | `/reset-password` |
| Moderation (admins only) | `/admin` |
| Admin guide (admins only), from `docs/admin-guide.md` | `/admin/guide` |
| Activity log (admins only) | `/admin/activity` |

Features:

- **Reading preferences** on every page: text size (1x, 1.5x, 2x), weight, and font (Standard, Atkinson Hyperlegible, Lexend, OpenDyslexic). Each visitor's choice is saved in their own browser.
- **Listen buttons** read text aloud with the browser's built-in voice.
- **Accounts** need only a username and password, not an email address. Passwords are stored hashed.
- **Posts** can have up to 4 images. **Replies** can have 1 image. Images can be JPG, PNG, GIF or WebP, up to 8 MB each. Files are checked by their contents, not just their names.
- **Moderation:** people can delete their own posts and replies. Anyone logged in can **report** a post or reply. Admins see reports at `/admin`, can delete anything, and can suspend accounts.
- **Activity log** for admins: uptime, starts and stops, visits, sign-ups and logins, posts, moderation, content edits and backups. See [Check on the site](#check-on-the-site).
- **Old Softr links still work.** For example, `/lived-experience` redirects to `/tag/lived-experiences`.
- Basic protection is built in: rate limits on posting and sign-ups, security headers, and blocking of cross-site requests.

## Run it on your computer

You need [Node.js](https://nodejs.org) version 22.13 or newer. You have v24, which is fine.

```powershell
git clone https://github.com/WilliamOpenshaw/patchwork-website.git
cd patchwork-website
npm install
npm start
```

Then open <http://localhost:3000>.

To stop the site, press `Ctrl+C` in that window.

### Make yourself an admin

1. Go to `/signup` and create your account.
2. Run this, using your username:

   ```powershell
   npm run make-admin -- yourusername
   ```

3. Refresh the site. A **Moderation** link appears in the menu.

New admins should read the **Admin guide** (**Moderation → 📘 Admin guide**,
or [`docs/admin-guide.md`](docs/admin-guide.md)). It covers what admins can
and can't do, reports, suspensions, password resets, the content editor, the
activity log, safety, and a FAQ.

### When someone forgets their username or password

Accounts don't have email addresses, so there's no "email me a link". Instead:

- **A member is locked out:** an admin opens **Moderation → Members**, clicks
  **Reset link** next to their name, and sends them the link somewhere they
  already know is really them. The link works once, for 24 hours. The member
  chooses a new password and is logged in. Their old password and any other
  logins stop working. Usernames are in the same Members list.
- **You're locked out (or the only admin):** on the computer the site runs on, run

  ```bash
  npm run reset-password                  # lists the usernames
  npm run reset-password -- yourusername  # prints a reset link
  ```

  Open the `http://localhost:3000/...` link it prints on that computer, or add
  the printed `/reset-password?...` part to your site address to open it on
  another device.

Making a link and using it both appear in the activity log. Passwords and the
links themselves are never logged.

## Letting other people use it (hosting from your computer)

When it's running, the site is at `http://localhost:3000` on your computer only. A **tunnel** lets people on the internet reach it without opening any ports on your router, and gives you https automatically.

### Option 1: Tailscale Funnel (free, permanent address, no card)

Your address looks like `https://patchwork.tailXXXX.ts.net`.

1. Install Tailscale and sign in:

   ```powershell
   winget install --id Tailscale.Tailscale
   tailscale login
   ```

2. Give this computer a nicer name inside Tailscale. This sets the first part of the address:

   ```powershell
   tailscale set --hostname=patchwork
   ```

3. Put the site on the internet:

   ```powershell
   tailscale funnel --bg 3000
   ```

   The first time, it prints a link to turn Funnel on for your account. Open it and click **Enable**, then run the command again. Funnel remembers this setting and turns itself back on after a reboot.

| Do this | Command |
| --- | --- |
| Check what's shared | `tailscale funnel status` |
| Take the site offline (it keeps running locally) | `tailscale funnel --https=443 off` |
| Put it back online | `tailscale funnel --bg 3000` |

Downsides: you can't choose the whole address, bandwidth is limited (fine for a small community), and there's no caching or attack protection in front of your computer.

### Option 2: Cloudflare Tunnel (needs a domain, about $10 a year)

**Quick test link** (temporary, no account needed):

```powershell
winget install --id Cloudflare.cloudflared
cloudflared tunnel --url http://localhost:3000
```

It prints a link like `https://random-words.trycloudflare.com`. The link changes every time, so use it for testing only.

**Permanent address:**

1. Buy a domain in Cloudflare, or move one you already own there.
2. Go to **Zero Trust → Networks → Tunnels → Create a tunnel**, pick **Cloudflared**, and follow the Windows steps. They install the tunnel as a Windows service.
3. Add a **public hostname**, for example `patchwork.yourdomain.com`, pointing to `http://localhost:3000`.

### Keep the site running (auto-start)

The site only works while your computer is on, awake and running the site. To start it automatically, hidden in the background, every time you log in to Windows:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
```

This creates a scheduled task called **Patchwork** that runs `scripts/start-patchwork.ps1`. That script:

- only accepts connections from this computer and the tunnel (`HOST=127.0.0.1`)
- restarts the site within about 5 seconds if it ever crashes
- writes its output to `data/server.log`
- lets super users update the site from the website (**Moderation → Update the site**), because the site knows it will be started again after it stops. If auto-start was set up before this was added, stop and start the task once (or log out and in) so it takes effect.

| Do this | Command |
| --- | --- |
| Stop the site | `Stop-ScheduledTask -TaskName Patchwork` |
| Start the site | `Start-ScheduledTask -TaskName Patchwork` |
| See the latest log lines | `Get-Content data\server.log -Tail 20` |
| Turn off auto-start | `Unregister-ScheduledTask -TaskName Patchwork -Confirm:$false` |

After you change the code or `git pull` updates, stop and start the site so the changes take effect.

Also set your PC to never sleep while plugged in: **Settings → System → Power & battery**.

#### On a Mac

Keep the `patchwork` folder in your home folder (for example `~/patchwork`), not in Documents, Desktop or Downloads: macOS doesn't let background services use those folders. Then run:

```bash
sh scripts/install-autostart-mac.sh
```

This creates a LaunchAgent called **com.patchwork.site** with the same settings as the Windows task (`HOST=127.0.0.1`, restarts after a crash, log in `data/server.log`). It also creates **com.patchwork.awake**, which keeps the Mac from going to sleep while you're logged in (the display can still turn off), so the site stays online.

| Do this | Command |
| --- | --- |
| Restart the site | `launchctl kickstart -k gui/$(id -u)/com.patchwork.site` |
| Stop the site (until next login) | `launchctl bootout gui/$(id -u)/com.patchwork.site` |
| Start it again | `sh scripts/install-autostart-mac.sh` |
| See the latest log lines | `tail -n 20 data/server.log` |
| Turn off auto-start | `launchctl bootout gui/$(id -u)/com.patchwork.site; rm ~/Library/LaunchAgents/com.patchwork.site.plist` |
| Let the Mac sleep again | `NO_AWAKE=1 sh scripts/install-autostart-mac.sh` |

So the site comes back by itself after a power cut, also:

- turn on restart after power loss: `sudo pmset -a autorestart 1`
- turn on **System Settings → Users & Groups → Automatically log in as** (needs FileVault off; keep the Mac somewhere private)

If you later want the site up all the time without leaving your computer on, this same code runs on any small Node host, such as a $5 a month VPS, Render or Railway. Copy the `data/` folder across with it.

## Why not GitHub Pages?

GitHub Pages can only serve fixed files. It can't run a server, so it can't store accounts, posts, replies or uploaded images. Use **GitHub to store and version the code**, and run the site from your computer or a host.

## Back up your community's data

Everything people create lives in the `data/` folder:

- `data/patchwork.db` holds accounts, posts and replies.
- `data/uploads/` holds images.

This folder is deliberately **not** stored in Git, because it's private user data.

Everything stays on your computer. The only exceptions: answers to the Feedback survey go to Google Forms, and each visitor's reading preferences are saved in their own browser.

**Back up now:**

```powershell
npm run backup
```

This copies everything into `backups/<date>_<time>/` and keeps the newest 14 backups (use `npm run backup -- --keep 30` to keep more, or `--keep 0` to keep all). It's safe to run while the site is up.

**Back up automatically every day:**

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-daily-backup.ps1
```

This creates a scheduled task called **Patchwork Backup** that runs every day at 3:00 AM. If the computer is off or asleep at that time, the backup runs as soon as possible afterwards. Results are logged to `backups/backup.log`.

| Do this | Command |
| --- | --- |
| Back up right now | `Start-ScheduledTask -TaskName "Patchwork Backup"` |
| See the backup log | `Get-Content backups\backup.log -Tail 10` |
| Change the time | `powershell -ExecutionPolicy Bypass -File scripts\install-daily-backup.ps1 -At 1:30AM` |
| Turn off daily backups | `Unregister-ScheduledTask -TaskName "Patchwork Backup" -Confirm:$false` |

**On a Mac:**

```bash
sh scripts/install-daily-backup-mac.sh
```

This creates a LaunchAgent called **com.patchwork.backup** that runs every day at 3:00 AM. If the Mac is asleep then, it runs when the Mac wakes; if it's switched off, that day is skipped.

| Do this | Command |
| --- | --- |
| Back up right now | `launchctl kickstart gui/$(id -u)/com.patchwork.backup` |
| See the backup log | `tail -n 10 backups/backup.log` |
| Change the time | `sh scripts/install-daily-backup-mac.sh 1 30` (1:30 AM) |
| Turn off daily backups | `launchctl bootout gui/$(id -u)/com.patchwork.backup; rm ~/Library/LaunchAgents/com.patchwork.backup.plist` |

**Restore a backup:**

1. Stop the site: `Stop-ScheduledTask -TaskName Patchwork`
2. In `data/`, delete `patchwork.db-wal` and `patchwork.db-shm` if they exist. Then copy `patchwork.db` and the `uploads` folder from the backup into `data/`, replacing what's there.
3. Start the site again: `Start-ScheduledTask -TaskName Patchwork`

On a Mac, stop the site with `launchctl bootout gui/$(id -u)/com.patchwork.site` and start it again with `sh scripts/install-autostart-mac.sh`.

Backups live on the same computer as the site, so a dead drive would take both. Copy the `backups` folder to a USB drive or cloud storage now and then.

## Check on the site

The site keeps an **activity log** in its database (the same `data/patchwork.db`, so the daily backup covers it). There are two ways to read it:

- **On the website:** log in as an admin and open **Moderation → Activity log** (`/admin/activity`). Every admin can see it.
- **In Terminal on the computer running the site:**

  ```bash
  cd ~/patchwork && npm run log
  ```

  | Do this | Command |
  | --- | --- |
  | Status and the last 30 entries | `npm run log` |
  | The last 100 entries | `npm run log -- 100` |
  | Only warnings | `npm run log -- --warnings` |
  | Only one kind | `npm run log -- --category account` (or `site`, `forum`, `moderation`, `admin`, `backup`) |

**What it shows**

- **Right now:** how long the site has been running and which version, uptime over the last 24 hours, 7 days and 30 days, the last backup, warnings and failed logins in the last 24 hours, the number of members, and free disk space.
- **Activity:** one line per event, newest first, filterable:
  - *Site:* started, stopped, new code went live, crashed, stopped suddenly (power cut or forced restart), the computer was asleep, server errors
  - *Accounts:* sign-ups, logins, logouts, wrong passwords, logins to suspended accounts
  - *Forum:* new and deleted posts and replies
  - *Moderation:* reports, reports marked as handled, admins removing posts or replies, suspensions
  - *Admin:* content edits, resets and restores, picture uploads, people made admin (or not) in Terminal
  - *Backups:* each backup's size, and failed backups
- **Last 30 days:** uptime, page views, visitors and active members per day, plus the most visited pages this week.
- **Starts and stops:** each time the site ran, how long for, and how it stopped.

**Warnings** are shown in red. They're added when the site crashes or stops suddenly, the computer was asleep for 5 minutes or more, a backup fails, the last backup is more than 36 hours old, or there are 5 wrong passwords for one account within 15 minutes (someone may be guessing).

**Privacy:** the log never stores passwords, IP addresses, or usernames that don't exist (people sometimes type a password into the username box). Visitors are counted with a code that changes every day and is only kept in memory, so visits can't be linked from one day to the next. Robots such as search engines are counted separately. Admin pages aren't counted as visits. Log entries are deleted after a year, and visit counts after two years.

## Putting it on GitHub

1. Create a **new empty repository** on GitHub. Don't add a README; this project already has one.
2. Then run:

   ```powershell
   git add .
   git commit -m "Patchwork site"
   git branch -M main
   git remote add origin https://github.com/YOUR-NAME/patchwork.git
   git push -u origin main
   ```

`.gitignore` already keeps `node_modules/`, `data/` and `backups/` out of the repository.

## Editing the site

### From the website (any admin, no code)

Admins can change the words and pictures on the home page, tags, Our Team,
Patchy's Story, Terminology, Neurodivergent Conditions and Feedback pages, plus
an announcement bar at the top of every page. Go to **Moderation → Edit site
content** (`/admin/content`). Every save is kept in History and can be restored,
and **Reset to original** brings back the wording that's in the code.

These edits are stored in the database (`data/`), so they're included in
backups but not in Git. The original wording lives in `server/content.js` and
`server/content-conditions.js`.

After updating the site's code, admins may need a hard refresh (Ctrl+F5) once
to get the newest editor.

### In the code

Code changes go through GitHub pull requests that collaborators merge
themselves once the automatic tests pass, whether the code is written by hand
or with an AI assistant. See
**[CONTRIBUTING.md](CONTRIBUTING.md)** for the step-by-step workflow, and
[AGENTS.md](AGENTS.md) for the rules AI assistants follow. After merging, a
super user can publish to the live site from any computer or phone, using
**Moderation → Update the site**
(`/admin/update`; it needs the site to be running from auto-start, so it can
restart itself). Or the owner publishes on the home computer with:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\update-site.ps1
```

or, on a Mac:

```bash
sh scripts/update-site-mac.sh
```

| To change… | Edit |
| --- | --- |
| Which fields admins can edit, and their original wording | `server/content.js` |
| Tag pictures (originals) | `public/images/tags/<tag>.png` |
| Page layout | `views/pages/*.html` (`home.html`, `our-team.html`, `patchy.html`, …) |
| Menu and footer (shared by all pages) | `views/layout.html` |
| Colors and layout | `public/css/style.css` (colors are at the top) |
| Forum behaviour | `public/js/forum.js` (browser), `server/api.js` (server) |

While editing, `npm run dev` restarts the server automatically when you save a file.
`npm test` runs the automated checks against a throwaway copy of the site.

### Settings

You can set these environment variables before `npm start`:

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | Port the site listens on |
| `HOST` | `0.0.0.0` | Use `127.0.0.1` to allow only this computer and the tunnel |
| `DATA_DIR` | `./data` | Where the database and uploads are stored |
| `MAX_UPLOAD_MB` | `8` | Largest image size allowed |
| `NODE_ENV` | (unset) | Set to `production` to cache pages for speed |

Example, in PowerShell: `$env:HOST="127.0.0.1"; npm start`

## Project layout

```
server/        Node.js server (Express + built-in SQLite)
  index.js     pages, static files, security headers
  api.js       forum and account API
  activity.js  activity log: events, uptime and visit counts
  content.js   site text admins can edit (+ content-conditions.js)
  markup.js    the simple formatting used in edited text
  auth.js      passwords and login sessions
  db.js        database tables
  uploads.js   image upload checks
  tags.js      the 12 tags
views/         HTML pages (layout.html wraps every page)
public/        CSS, browser JavaScript and images
scripts/       make-admin, reset-password, backup, log, auto-start and update-site helpers
docs/          admin-guide.md: the admin team's guide (also shown at /admin/guide)
test/          automated tests (npm test)
.github/       GitHub checks and pull request template
data/          (created automatically, not in Git) database and uploads
```
