# Patchwork admin guide

Welcome to the admin team, and thank you for helping. 💛

This guide explains what admins do on Patchwork, what you can and can't do,
and what to do when you're not sure. You don't need to memorise it. Come back
whenever something comes up. On the site it's at **Moderation → Admin guide**.

## What being an admin means

Patchwork is a community for neurodivergent people. Members share art,
writing, advice, questions and stories in whatever way feels comfortable to
them. Many of them have been left out or misunderstood in other places
online, so feeling safe here really matters.

As an admin, your job is to:

- **Keep the space safe and kind**, mostly by checking reports and removing
  posts or replies that break the rules.
- **Help members** who are stuck, for example someone who can't log in.
- **Keep the site's words and pictures up to date** with the content editor.
- **Notice when something is wrong** and tell the site owner.

You're not expected to fix everything yourself, or to be online all the time.
When in doubt, **pause and ask** another admin or the site owner. Asking is
always better than guessing.

## The golden rules

1. **Be kind, even when you're removing something.** Most mistakes are
   misunderstandings, not bad intentions. Different people communicate in
   different ways, and that's part of what this community celebrates.
2. **Keep members' information private.** Don't share screenshots of reports,
   members' posts or the activity log outside the admin team.
3. **Never ask for anyone's password.** You never need it, and nobody, not
   even the site owner, can see it.
4. **Your actions are recorded.** Deleting, suspending, editing site content
   and making reset links all show in the activity log with your username.
   That protects you as well as the members.
5. **If someone might be in danger, tell the site owner or someone you trust
   straight away.** See [When to get help right away](#when-to-get-help-right-away).

## Where your admin tools are

When you're logged in as an admin, a **Moderation** link appears in the menu.
It opens `/admin`, which has:

- **Open reports**: posts and replies that members have reported.
- **Members**: everyone with an account, with buttons to suspend them or make
  a password reset link.
- **✏️ Edit site content**: change the words and pictures on the site.
- **📋 Activity log**: what has happened on the site, and whether it's running well.
- **📘 Admin guide**: this guide.
- **🔄 Update the site**: only super users see this one. See
  [Updating the site](#updating-the-site).

On posts and replies around the forum, admins also get a **Delete** button on
everyone's posts, not just their own.

To find a post, use the **Patch Gallery** (`/patch-gallery`) in the menu. It
shows every post on the site, newest first, with a search box and a tag menu.

## Super users

A few trusted people are **super users**. A super user is an admin who can
also decide who else is an admin. In the **Members** list, a super user sees a
role menu next to each person, with three choices:

- **member**: a regular account, with no admin tools.
- **admin**: everything in this guide.
- **super user**: everything an admin can do, plus changing other people's roles.

Pick the new role, press **Save**, and confirm. The change works straight away.
It also appears in the activity log, for example "@sam made @alex an admin".

A few things to know:

- **Nobody can change their own role.** Ask another super user. This means
  there's always at least one super user left.
- **Super users can remove each other,** so only make someone a super user
  if you'd trust them with the whole admin team.
- **Only a super user can suspend a super user** or make them a password
  reset link. That stops anyone from taking over a super user's account.
- If you're not sure about making someone an admin, talk it over with the
  other super users first.

### Updating the site

When a pull request is merged on GitHub, the change doesn't reach the live
site straight away. Super users can publish it from the website:
**Moderation → 🔄 Update the site** (`/admin/update`).

The page shows which version the site is running, and lists the changes
waiting on GitHub, newest first. Press **Update site** and confirm. The site
then:

1. **Backs up** members, posts and pictures.
2. **Downloads the new code** from GitHub.
3. **Installs packages**, but only if the change needs new ones.
4. **Runs its tests.**
5. **Restarts** with the new code. The site is offline for about 10 seconds.

Keep the page open to watch each step. When it says **All done**, reload any
page that looks odd once (Cmd+Shift+R on a Mac, Ctrl+F5 on Windows).

If anything goes wrong, the site puts the previous version back and keeps
running as before, so members won't notice. The page says what happened, and
**Technical details** shows the error to pass on to the owner.

Every update shows in the activity log, for example "@sam started updating the
site to version 1a2b3c4 (2 changes)", and then "New code is live" once the site
is back.

A few things to know:

- **Only update with changes you're happy to publish.** Everything merged on
  GitHub's main branch goes live together.
- **Sometimes the button stays greyed out** and the page explains why, for
  example someone changed code on the home computer. Those are jobs for the
  owner. See [the FAQ](#the-update-page-says-it-cant-update-the-site-what-now).
- **Pick a quiet moment** if you can, because the site restarts.

## Checking reports

Members can press **Report** under any post or reply and say what's wrong.
Reports collect under **Open reports** on the Moderation page. Try to look at
them every day or two.

For each report:

1. Read the reason (if they gave one) and the preview.
2. Press **Open** to see it on the site, with everything around it. Context
   matters: a joke between friends can look harsh on its own.
3. Decide:
   - **It's fine.** Press **Mark as handled**. Nothing happens to the post.
   - **It breaks the rules.** Delete the post or reply (see below), then press
     **Mark as handled**.
   - **You're not sure.** Leave it open and ask another admin or the owner.
4. If someone might be in danger, see
   [When to get help right away](#when-to-get-help-right-away) first.

The member who was reported isn't told who reported them, and you shouldn't
tell them either.

## Deleting posts and replies

Open the post and press **Delete** under the post or reply.

- **Deleting a post also deletes all of its replies and pictures.**
- **A post can be in up to 3 tags.** Deleting it removes it from all of them.
- **Deleting a post also deletes its audio recording or PDF**, if it has one.
- **Deleting can't be undone.** There's no bin to restore it from. If you
  might need it later (for example, to show the owner), describe it in your
  message to them before deleting it. Don't keep screenshots of members' posts.
- You can't edit someone else's post. If only one part is a problem, you can
  delete it and kindly let the member know they're welcome to post it again
  without that part.

Delete things that are mean, hateful, unsafe, spam, or someone else's private
information. Don't delete things just because you disagree with them or don't
understand them.

## Suspending and unsuspending members

On the Moderation page, under **Members**, press **Suspend** next to someone.

- They're logged out straight away and can't log back in until someone
  unsuspends them.
- **Their old posts and replies stay on the site.** Delete any that break the rules separately.
- Press **Unsuspend** to undo it. Nothing else about their account changes.
- You can't suspend yourself.

Suspending is a big step. Use it when someone keeps breaking the rules after
a reminder, is clearly here to hurt people, or is posting spam. **Talk to
another admin or the owner first unless it's urgent.** Never suspend another
admin. Talk to the site owner instead.

## Helping someone who can't log in

Accounts on Patchwork don't have email addresses, so there's no "email me a
new password" button. Instead, an admin makes a **reset link**.

**If someone forgot their username:** find them in the **Members** list (look
at when they joined, or what they posted) and tell them their username. That's
all they need.

**If someone forgot their password:**

1. **Make sure it's really them.** Only help if they asked you in person, or
   somewhere you already know is really them. If a stranger messages you
   saying "I'm @someone, reset my password", don't. Anyone with the link can
   take over the account.
2. On the Moderation page, under **Members**, press **Reset link** next to
   their name and confirm.
3. Press **Copy link** and send it to them privately.
4. They open it, choose a new password (typing it twice), and they're logged in.

Good to know:

- The link works **once**, for **24 hours**. If it runs out, make a new one.
- Making a new link cancels the old one.
- Their old password keeps working until they use the link. After that, they're
  logged out on all their other devices.
- **You never see or choose their new password.**
- Making the link and using it both show in the activity log.

**If they can still log in** and just want a new password or username, they
don't need you: they can change both on **Account settings** (`/account`).
Pressing their username at the top of any page takes them there.

## Editing the site's words and pictures

**Moderation → ✏️ Edit site content** lets you change the text and pictures on
the home page, tags, Our Team, Patchy's Story, the glossary, the conditions
page, the Community Guidelines, How To Make A Zine, the Patch Gallery, Share a
patch, My patches, Zine Creator and Account settings pages, the log in page, the
Instagram link, and the announcement bar at the top of every page.

- Each box saves on its own, and the change appears on the site **straight away**.
- Press **Preview** to see how it will look before you save.
- **History** shows every saved version and who saved it. Press
  **Restore this version** to go back to one.
- **Reset to original** brings back the original wording.
- **Formatting help** at the top of the editor shows how to make bold text,
  links, headings, lists and pictures.
- **Insert picture** uploads a picture from your device. Use pictures you're
  allowed to use, and describe each one when it asks, so people using screen
  readers know what's in it.

The **Announcement bar** is good for events or "the site will be down
tonight" notices. Leave it empty to hide it.

### English and Chinese

Visitors can read the site in **English**, **中文** (Traditional Chinese, for
Taiwan) or **English + 中文** (Chinese under the English). They pick it with
**Language · 語言** in the reading preferences bar near the top of every page,
and the site remembers their choice on that device.

In the editor, every box with words in it has a Chinese twin right under it,
marked **· 中文**. That's where the Chinese goes.

- The home page, the tag names and descriptions, and the footer tagline
  already have Chinese.
- **Leave a 中文 box empty** to show the English there instead. That's how
  the pages without a translation yet (like Our Team or the glossary) work
  for now.
- When you change the English, remember to update the Chinese too, or ask a
  team member who reads Chinese to do it.
- The menu and buttons (like "Listen") are translated in the site's code, not
  in the editor. To change those, ask the site owner.

Because everything is saved in History, you can't permanently break anything
here. Still, check the page after you save.

## Checking the activity log

**Moderation → 📋 Activity log** shows:

- **Right now:** whether the site is running, its uptime, the last backup,
  recent warnings and failed logins, and free storage. Anything shown in red
  needs a look.
- **Activity:** what happened and who did it, such as sign-ups, logins, posts,
  deletions, reports, suspensions, content edits and reset links. Filter it
  by kind, or tick **Only warnings**.
- **Last 30 days:** page views, visitors and active members per day.
- **Starts and stops:** each time the site started, and how it stopped.

**What to look for:**

- **Lots of failed logins for one account.** Someone may be trying to guess the
  password. Tell the owner.
- **A backup warning, or "Stopped suddenly".** Tell the owner. It usually means the
  computer lost power or restarted.
- **Something an admin did that you don't recognise.** Ask about it.

The log never contains passwords, IP addresses or what anyone typed into the
log in form. Entries are kept for a year.

## What you can and can't do

**As an admin you can:**

- Read reports and mark them as handled
- Delete anyone's posts and replies
- Suspend and unsuspend members
- Make password reset links for members (but not for super users)
- Look up usernames in the Members list
- Edit the site's words and pictures, and undo edits
- Read the activity log

**As an admin you can't:**

- See anyone's password. They're scrambled so that nobody can read them.
- See email addresses, real names or locations. The site doesn't collect them.
- See who a visitor is from the visit counts. Visitors aren't tracked.
- Edit other people's posts. You can only delete them.
- Undo a deleted post or reply.
- Delete someone's account. Suspend it instead, and ask the owner.
- Make someone an admin, or remove an admin. Only [super users](#super-users) can.
- Change the site's code, design or address.
- Restart the site, run backups or restore old data.

## Things only the site owner does

The site runs on the owner's own computer. These jobs happen there, in
Terminal, so only the owner does them:

- **Making someone an admin or a super user from the computer:** `npm run make-admin`.
  Add `--super` for a super user, or `--remove` to make them a regular member.
  (Super users can also do this on the website.)
- **Resetting a password when no admin can log in:** `npm run reset-password`
- **Checking the site's health from the computer:** `npm run log`
- **Backups:** these run automatically every night, and the owner can restore one.
- **Publishing code changes when the website can't:** run the update script
  (`sh scripts/update-site-mac.sh` on a Mac), after a pull request has been
  merged on GitHub. Most of the time a super user can do this on the website
  instead, with [Update the site](#updating-the-site). The website can only
  do it when the site was started by auto-start (so it can restart itself),
  the home computer's code folder is on the `main` branch, and nobody has
  changed code files there by hand.
- **Fixing the site when it's down.**
- **Bringing over the posts from the old Softr site:** `npm run import-softr`.
  See "Bringing over the old Softr posts" below.

### Bringing over the old Softr posts

This is a one-time job for the owner. All the old posts go under one account,
**@legacy-posts**, and each one starts with "Originally shared by …" and the
name from the old site. They keep their original date and tags. Email
addresses are never saved.

1. Run `npm run backup` first, just in case.
2. In Softr, open the table that holds the posts and download it as a CSV
   file. (If the posts live in Airtable, download the CSV from the Airtable
   view instead.) Run the next steps soon after: some download links for the
   pictures only work for a few hours.
3. Preview, which changes nothing:
   `npm run import-softr -- ~/Downloads/posts.csv`
   It lists which columns it found and anything it can't use, by line
   number. Posts with no tag are skipped unless you add `--tag artwork` (or
   another tag). If the dates look wrong, add `--day-first`.
4. When the preview looks right, run the same command with `--import` at the
   end. Pictures, recordings and PDFs are downloaded and checked like any
   upload.

Running it again is safe: posts it already brought over are skipped. Nobody
can log in to @legacy-posts, sign up with that name, or make a reset link for
it. The options are explained at the top of `scripts/import-softr.js`.

If you'd like to help change the site's code, read `CONTRIBUTING.md` in the
project. It explains how to suggest changes safely.

## When to get help right away

Some things are too big for any admin to handle alone. **Stop and tell the
site owner or someone you trust straight away** if you see:

- Someone saying they might hurt themselves or someone else
- Someone who seems to be in danger, or being hurt or threatened
- Anyone asking a young person for photos, personal details, or to meet up
- Sexual content, especially involving anyone under 18
- Threats, or someone sharing another person's private information

What to do:

1. **If someone is in immediate danger, contact your local emergency number.**
2. Tell the site owner or someone you trust. Say which post it is and when you saw it.
3. Only delete it if leaving it up would hurt people, and describe it to the
   owner before you do.
4. **Look after yourself.** It's OK to find this upsetting. Talk to someone
   you trust about it.

You're never in trouble for asking for help, even if it turns out to be nothing.

## Privacy and keeping members safe

- Don't share anything from the admin pages (reports, the Members list, the
  activity log) outside the admin team.
- Don't try to find out who a member is in real life.
- Don't contact members outside Patchwork about moderation unless you already
  know them, or the owner has said it's OK.
- Only send reset links to someone you're sure is the account owner.
- Log out of the site on shared or school computers.
- Pick a strong password for your own admin account (a long phrase works
  well), and don't use it anywhere else.

## Being a good moderator

- **Assume good intentions first.** Someone who's blunt, uses lots of capitals,
  or goes off topic may just communicate differently.
- **Explain, don't scold.** If you need to remind someone of the rules, keep
  it short, kind and specific: what was the problem, and what they can do instead.
- **Be consistent.** Treat everyone, including your friends, the same way.
- **Take a break when you need one.** Moderating can be tiring. The other
  admins and the owner can cover for you.
- **Talk to each other.** If you made a decision others should know about,
  tell the admin team.

## FAQ

### Can I see someone's password?

No. Passwords are scrambled when they're saved, so they can't be read back,
not even by the site owner. If someone can't log in, make them a reset link.

### A member says they forgot their username. What do I do?

Find them in the **Members** list on the Moderation page and tell them their
username. Usernames aren't secret: they show on every post.

### Someone's username changed. Is that allowed?

Yes. On **Account settings** (`/account`), members can change their username,
using the same rules as signing up, up to 5 times a day. Their posts and
replies move with them. The activity log keeps a note, for example
"@oldname changed their username to @newname", so you can always tell who
someone was. If someone picks a name that's unkind or pretends to be someone
else, handle it like any other problem: talk to them, or suspend the account
if you need to.

### Someone messaged me asking for a password reset. Should I make one?

Only if you're sure it's really them, for example they asked you in person or
somewhere you already know is really them. Anyone with the link can take over
the account. If you're not sure, ask another admin or the owner first.

### I made a reset link but they didn't use it in time. Now what?

Make a new one. Links work for 24 hours, and making a new link cancels the old one.

### I deleted something by mistake. Can I get it back?

Not from the website. Tell the site owner straight away. They may be able to
get it from the nightly backup, but it isn't guaranteed.

### I made a mistake in the site content. How do I fix it?

Open **History** on that box and press **Restore this version** on an earlier
version, or press **Reset to original**.

### Part of a page is still in English after picking 中文. Is that a bug?

No. That part just hasn't been translated yet. Write the Chinese in its
**· 中文** box in **Edit site content** (see
[English and Chinese](#english-and-chinese)). Posts and replies stay in
whatever language members wrote them in.

### Someone shared a recording or a PDF. How do I check it?

Posts can have one audio recording (MP3, M4A, WAV, OGG or FLAC) or one PDF,
up to 20 MB. The site checks that the file really is audio or a PDF, but it
can't tell what's said or written inside. If one is reported, listen to it
or open it on the post page before you decide, the same as you'd read a post.
If you can't listen right now, leave the report open or ask another admin.

### The same post shows up in two tags. Is that a mistake?

No. When members share a patch, they can pick up to 3 tags that fit, so one
post can appear in several tags. It's still one post with one set of replies.
If it needs deleting, deleting it once removes it everywhere. The activity log
lists all of its tags, for example "posted … in Writing and Audio".

### A post says "made" with an older date. What does that mean?

When members share a patch, they can add a **Date made**: the day they made
it, if that was before they shared it. Posts show it next to the sharing
time, for example "just now · made Apr 12, 2025". Posts are still listed in
the order they were shared. The date can't be in the future.

### What is the Zine Creator? Can I see members' drafts?

The **Zine Creator** (`/zine-creator`, under **My Patches** in the menu) lets
members make a digital zine on the site with words, shapes, stickers, washi
tape and their own pictures. They can crop pictures and zoom in on the page
while they work. Drafts are private: **only the person who made a
draft can see it**, and admins can't. When they press **Post to Patchwork**,
each page becomes a picture (up to 4 pages) in an ordinary post, which you
moderate like any other post. The post's text is filled in with the zine's
words, so people using screen readers can follow it too.

The stickers, frames, washi tape and buttons are the team's own art from the
old site. Members' uploaded pictures go through the same checks as pictures
on posts.

### Where are the Patch Gallery, Share a patch and My patches pages?

They're in the menu. **Patch Gallery** (`/patch-gallery`) shows every post.
**My Patches** has **Share a patch** (`/share`), **My patches** (`/my-patches`),
which shows the posts of whoever is logged in, and **Zine Creator**
(`/zine-creator`). The old Softr addresses for these pages still work. You can
change their headings and intro text in **Edit site content**.

### Where are the Community Guidelines? Can I change them?

They're at `/community-guidelines`, under **Resources** in the menu and at the
bottom of every page. The old address from the Softr site still works. You can
change the wording in **Edit site content → Community Guidelines**. Talk to the
other admins first, because the guidelines are the rules everyone follows.

### Will the member know I deleted their post or suspended them?

Their post will just be gone, and a suspended member won't be able to log in.
The site doesn't send messages. If you know them, a short, kind explanation
helps. Other admins can see what you did in the activity log.

### Will a member know who reported them?

No. Only admins can see who sent a report. Keep it that way.

### What's the difference between deleting and suspending?

Deleting removes one post or reply, forever. Suspending stops a person from
logging in, but leaves their posts. You can undo a suspension, but not a deletion.

### Can I make my friend an admin?

Not unless you're a super user. If you think someone would be a good admin,
suggest them to a super user or the owner. If you are a super user, see
[Super users](#super-users).

### How do I know if I'm a super user?

Look at the **Members** list in Moderation. If you see a role menu and a
**Save** button next to other people, you're a super user.

### Who is @legacy-posts?

It's not a person. It holds the posts brought over from the old Softr site,
and each post says who originally shared it. Nobody can log in to it. You can
moderate its posts like any other: delete one if the person who made it asks,
or if it breaks the guidelines.

### I merged a pull request. Why isn't it on the live site yet?

Merging puts the change on GitHub, not on the site. A super user needs to
publish it with **Moderation → 🔄 Update the site**. See
[Updating the site](#updating-the-site). If you're not a super user, ask one,
or the owner.

### The update page says it can't update the site. What now?

The page lists the reason. They're all things to fix on the home computer, so
tell the owner what the page says:

- **"on the branch … not main"** or **"changed code files"**: someone was
  trying something out on the home computer. The owner finishes or undoes it.
- **"wasn't started by auto-start"**: the site was started by hand, so it
  can't restart itself. The owner runs the update script instead.
- **"Couldn't reach GitHub"**: the internet may be down. Try again later.

If an update started but **didn't finish**, the site put the previous version
back and is still running as before. Copy the **Technical details** for the
owner. If the site **didn't come back** after restarting, tell the owner
straight away.

### Can I delete a member's account?

No. Suspend it if needed and tell the owner.

### The site is down or really slow. What should I do?

Tell the site owner. The site runs on their computer, so it may have lost
power or the internet. The activity log's **Starts and stops** section shows
what happened once it's back.

### Someone keeps posting spam. What do I do?

Delete the spam posts, then suspend the account. Tell the owner if there's
a lot of it.

### There's a disagreement between members. Should I step in?

Disagreeing is fine. Step in if it turns mean, personal or hurtful. A short,
kind reminder is usually enough. Delete posts that are hurtful, and ask
another admin if it keeps going.

### I saw something upsetting while moderating. What should I do?

Step away from it and talk to someone you trust. If someone might be in
danger, see [When to get help right away](#when-to-get-help-right-away). You
don't have to deal with it alone.

### Does the site track what I do as an admin?

Yes. Your deletions, suspensions, content edits and reset links show in the
activity log with your username. It isn't there to catch you out. It helps the
team see what happened, and it shows you did the right thing.

### I want to change something about how the site works. How?

Tell the owner your idea. If you're comfortable with code, `CONTRIBUTING.md`
explains how to suggest a change on GitHub.

### Something isn't covered here. Who do I ask?

Another admin or the site owner. If it comes up a lot, ask for it to be added
to this guide.

## About this guide

This guide lives in the project as `docs/admin-guide.md`, and the
**Admin guide** page on the site shows the same file, so the two always match.
To change it, edit that file and open a pull request (see `CONTRIBUTING.md`).
The change appears on the site after a super user or the owner publishes it.
