# Instructions for AI coding assistants

Patchwork is a small, self-hosted community site for neurodivergent people:
a forum with 12 tags, image uploads, accounts, moderation, and an admin content
editor. It runs on the owner's home computer and is reached through a tunnel.
Read `CONTRIBUTING.md` for the human workflow. This file covers what you need
to know to change the code safely.

## Stack (keep it this simple)

- Node.js 22.13+ (CommonJS), Express 5, built-in `node:sqlite` (`DatabaseSync`),
  multer for uploads. **No build step, no front-end framework, no TypeScript.**
  Don't add dependencies without being asked.
- Pages are rendered on the server from `views/layout.html` + `views/pages/*.html`.
  Placeholders: `{{name}}` is a value passed to `render()`, which the caller
  must escape. `{{c:some.key}}` is admin-editable content from `server/content.js`.
- Browser JavaScript is plain ES5-style scripts in `public/js/`, one per page,
  using the helpers in `site.js`: `pw.api(url, {method, body})`, `pw.el(tag, attrs, children)`,
  `pw.when(date)`, `pw.ready` (resolves to the logged-in user or null).

## Map

| Area | Files |
| --- | --- |
| Routes, page rendering, security headers | `server/index.js` |
| JSON API (forum, accounts, moderation, content editor) | `server/api.js` |
| Passwords, sessions, reset links, `requireUser` / `requireAdmin` | `server/auth.js`, `/reset-password`, `npm run reset-password` |
| Updating the live site from GitHub (super users) | `server/update.js`, `/admin/update`, `public/js/admin-update.js` |
| Activity log for admins (events, uptime, visit counts) | `server/activity.js`, `/admin/activity`, `npm run log` |
| Admin guide for the admin team, also shown at `/admin/guide` | `docs/admin-guide.md`, `server/guide.js` |
| Database tables | `server/db.js` (data lives in `DATA_DIR`, default `./data`) |
| Upload checks | `server/uploads.js` |
| Bringing old Softr posts over (owner runs it once) | `scripts/import-softr.js`, `npm run import-softr` |
| Admin-editable text and pictures (field list + original wording) | `server/content.js`, `server/content-conditions.js` |
| Safe mini-markup for edited text | `server/markup.js` |
| Tag slugs and old Softr URLs | `server/tags.js` |
| Styles (colors at the top) | `public/css/style.css` |
| Tests | `test/site.test.js` (run `npm test`) |

## Rules you must follow

1. **Never read, copy, modify or commit `data/` or `backups/`.** They contain
   real members' accounts, posts and pictures. Never put real user data in code,
   tests, prompts or examples.
2. **No inline scripts or event-handler attributes.** CSP is `script-src 'self'`.
   Use files in `public/js/` and `addEventListener`.
3. **Escape all user- or admin-supplied text** before it reaches HTML. Server:
   `esc()` / `markup.js`. Browser: `textContent` / `pw.el`. Only use `innerHTML`
   for HTML the server has already escaped.
4. **SQL uses prepared statements with `?` placeholders**, never string building.
5. **New API routes** need the right guard (`auth.requireUser` / `auth.requireAdmin`)
   and rate limits where people could spam. Non-GET requests are rejected
   without the `X-Requested-With: patchwork` header, and `pw.api` adds it. Don't weaken this.
6. **Uploads** must go through `server/uploads.js`, which sniffs the file's real type.
   New actions that change accounts, posts, moderation or site content should
   call `activity.record(...)` with a plain-language sentence. Never log
   passwords, IP addresses or what people typed into a login form.
7. **Text that admins should be able to change** belongs in `server/content.js`
   as a field, not hard-coded in a view.
8. **Accessibility matters to this community.** Use plain, kind language. Use
   semantic HTML, labels on inputs, and alt text. Layouts must work at 2x text
   size (`--text-scale`) and with the OpenDyslexic font. Don't break the reading
   preferences bar or Listen buttons.
9. **Don't touch hosting or secrets.** Leave Tailscale, Cloudflare, scheduled
   tasks and `.env` alone unless explicitly asked. Never commit tokens.
10. Don't commit, push, or open pull requests unless the person you're working
    with asks you to.
11. **Keep the admin guide up to date.** `docs/admin-guide.md` is what the
    admins read, on GitHub and at `/admin/guide`. When a change adds, removes
    or changes something admins see or do, update the guide in the same pull
    request, in the same plain, friendly style. Add a
    FAQ entry if admins are likely to ask about it. The tests check that the
    guide's addresses, `npm run` commands and section links still exist.

## Before you say you're done

- `npm test` passes. Add or update a test in `test/` for behaviour you changed.
- If admins see or do anything differently, `docs/admin-guide.md` says so.
- You ran the site (`npm run dev`, <http://localhost:3000>) and checked the
  pages you changed, including at 2x text size.
- `git status` shows no files from `data/`, `backups/` or `.env`.
- Summarize what changed and anything you couldn't check. Pull requests merge
  without a required review, so the person you're working with is the only
  check besides the tests.
