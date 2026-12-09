# Changing Patchwork's code

This guide is for admins and helpers who are comfortable editing code, by hand
or with an AI assistant such as Claude, Gemini, Copilot or Cursor.

**Only want to change words or pictures?** You don't need any of this. Use
**Moderation → Edit site content** on the site itself.

## How a change reaches the live site

```
your computer ──push──▶ branch on GitHub ──pull request──▶ automatic checks
                                                                 │
                       live site ◀── owner runs update ◀── you merge it
```

1. You make the change on a **branch**. GitHub doesn't allow pushing straight
   to `main`.
2. You open a **pull request**. GitHub runs the tests automatically (the
   **Checks** workflow). A green tick means they passed.
3. When all the checks pass, **you merge it yourself**. No approval is needed.
   Ask someone to look first if you'd like a second opinion.
4. A super user publishes merged changes to the live site with
   **Moderation → Update the site** (`/admin/update`), or the owner runs the
   update script on the home computer. Both do the same steps. The live site runs on the owner's own computer, so every merged line
   of code runs there.

## One-time setup

You need [Git](https://git-scm.com), [Node.js](https://nodejs.org) 22.13 or newer,
and a GitHub account. The owner can add you as a collaborator. If you're not
one, fork the repository on GitHub and work in your fork instead.

```powershell
git clone https://github.com/WilliamOpenshaw/patchwork-website.git
cd patchwork-website
npm install
```

## Making a change

```powershell
git switch main
git pull
git switch -c short-description-of-change
npm run dev
```

`npm run dev` runs your own private copy of the site at <http://localhost:3000>.
It restarts when you save a file. Your copy has its own empty database in
`data/`, which never touches the real site's members or posts.

To try admin features on your copy, sign up there and then run
`npm run make-admin -- yourname`.

When it works:

```powershell
npm test
git add -A
git commit -m "Say what changed and why"
git push -u origin HEAD
```

Then open the link Git prints (or use the **Compare & pull request** button on
GitHub), fill in the checklist, and wait for the checks. When they're all
green, click **Merge pull request**.

## Ground rules

- **Never commit `data/` or `backups/`.** They hold members' accounts, posts and
  pictures. `.gitignore` already excludes them, and the checks fail if one slips in.
- **No passwords, tokens or keys in the code.**
- **Keep the site friendly to its community.** Use plain, kind wording and
  readable layouts. Keep the reading preferences (text size, fonts) and the
  Listen buttons working. Check your change at 2x text size and with the
  OpenDyslexic font.
- **Keep it simple.** No build step, no front-end framework. Avoid adding a new
  npm package unless it's clearly worth it, and say why in the pull request.
- **Add or update a test** in `test/` when you change how something behaves.
- **Small pull requests** are easier to follow, and to undo if needed.
- **Changing something admins see or do?** Update the admin guide,
  `docs/admin-guide.md`, in the same pull request. It's what the admin team
  reads, and the site shows it at **Moderation → Admin guide**.

## Security rules the code relies on

Check these yourself before merging, since nobody else has to:

- **No inline JavaScript.** The site's Content Security Policy blocks
  `<script>…</script>` blocks and `onclick="…"` attributes. Put scripts in
  `public/js/` and attach handlers with `addEventListener`.
- **Escape anything users or admins typed** before putting it into HTML. Use
  `esc()` in `server/index.js`, `markup.js` on the server, and `pw.el(...)` /
  `textContent` in the browser, never `innerHTML` with user text.
- **New API routes** go in `server/api.js`. Use `auth.requireUser` or
  `auth.requireAdmin` as needed. Non-GET requests must come from the site's own
  JavaScript (`pw.api`), which sends the `X-Requested-With: patchwork` header.
- **Uploads** go through `server/uploads.js`, which checks a file's real
  contents, not just its name.
- **Database queries** use `db.prepare(... ? ...)` placeholders. Never build SQL
  by joining strings.

## Using an AI assistant

AI assistants are welcome. You're responsible for everything they write.

- The repository includes [`AGENTS.md`](AGENTS.md), with instructions most
  coding assistants read automatically (Claude Code reads it through
  `CLAUDE.md`, Gemini CLI through `GEMINI.md`). It tells them how the project
  works and the rules above.
- **Read the whole diff yourself before you push.** You're responsible for the
  change, not the assistant.
- **Run it.** Click through the change in `npm run dev`, and run `npm test`.
- **Never give an assistant the live site's data**, such as copies of `data/` or
  `backups/`, or members' details. Your local copy's test data is fine.
- In the pull request, tick the box saying an AI assistant helped, so others
  know if something needs a closer look later.

## For the owner: publishing to the live site

Merged changes aren't live until you publish them. Before you do, it's worth a
glance at what's new: the script lists every change it's about to publish.

1. To try a change first:
   `gh pr checkout 123`, then `npm install` and `npm run dev`. Use a different
   port if the live site is running: `$env:PORT=3001; npm run dev`.
2. Publish it to the live site:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\update-site.ps1
   ```

   On a Mac: `sh scripts/update-site-mac.sh`. To try a change on a Mac while
   the live site runs, use `PORT=3001 npm run dev`.

   This backs up the site's data, downloads the merged code, runs the tests and
   restarts the site. If the tests fail, it puts the previous version back and
   leaves the site as it was.
