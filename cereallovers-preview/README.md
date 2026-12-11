# Cereal Lovers 2026 — private preview


> **Now (7 Oct 2026): the site shows one version only, Option B Louder, at the home page `/`.**
> Old addresses (`/b`, `/a`, `/b-september`, `/hands`, `/costs`) redirect to it (see `vercel.json`).
> The other versions and the costs page are kept on the Desktop in `website-2026/preview-other-versions/`
> and in the GitHub history, so any of them can go back up in a minute.

> **English only for now (12 Oct 2026).** The French page is hidden until we switch it back on.
> `/` shows the English page without the FR | EN switch; `/en` and `/fr` redirect to `/`. The French page is
> still built, as `fr.html`, so it stays up to date. One switch turns French back on: `FRENCH_LIVE` in
> `website-2026/i18n/build_fr.py` (its header says the three steps). The heart logo is in the header (`el/logo.svg`).
> The "Two languages" notes below describe the site with French switched on.

> **Two languages (7 Oct 2026, boss feedback round):** French is the home page `/` (the main audience),
> English is `/en`. The FR | EN switch sits at the top right and keeps your place on the page.
> - `en.html` is the English page and the one to edit.
> - `index.html` (French) is made from it by `website-2026/i18n/build_fr.py` (on the Desktop, outside this folder;
>   the same script is in the GitHub repo under `tools/i18n/`):
>   every English line is listed there with its French. Run `python3 website-2026/i18n/build_fr.py` after any
>   change to `en.html`; it stops and names any line it cannot find.
> - The page script picks its own words from `<html lang>`, and `courses.json` holds both languages
>   (`{"en": "...", "fr": "..."}` wherever the text differs).
> - The French Migra words (Café, Visite, Colombie, Éthiopie) are built from the existing letters by
>   `website-2026/i18n/mg_fr.py`.
>
> Same round: **The wall** (after the atelier) shows the team, two short videos with sound on tap
> (`img/b2/live/`), the clients' pin wall ("tag @cerealloves") and the Instagram and Facebook links, which are
> also in the footer. The professional course links straight to its House of Training page (FR or EN) instead of
> a "send me info" button. No machine brand anywhere on the site.
>
> **Two addresses, on purpose (since 11 Nov 2026).** The café is at 11C Place du Théâtre. All the courses take place
> at the atelier, 1–5 rue de Neuerburg, L-2215 Luxembourg (Beggen): the `"where"` lines in `courses.json`, the atelier
> label and the Visit section say so. Keep both; do not fold them back into one.
>
> Also: **café sound**. The "café sound" button (bottom left) plays `snd/cafe.m4a`, a 30-second murmur loop recorded in
> the shop, muffled so no words can be made out. It only starts when someone taps it. **Visit** has the walk-in video
> (`img/b2/live/walk.mp4`); the people in it agreed to be shown. Team faces are fine on the site; other customers
> only with their OK, otherwise blur them with `website-2026/video/blurfaces.swift`.

Two versions of a new cereallovers.lu, for internal review only.
Plain HTML, CSS, images and fonts, plus three small functions in `api/` for course requests. No build step, no dependencies.

| file | what it is |
|---|---|
| `index.html` | the home page, made from `en.html` by `build_fr.py`: English for now (French when `FRENCH_LIVE` is on) |
| `en.html` | the English page. Edit this one |
| `fr.html` | the French page, built and kept but hidden (redirects to `/`) |
| `a.html` (kept aside) | **Option A, Ink** — cream paper ground, colour in the marks |
| `b-september.html` (kept aside) | **Option B, Loud**, the September version — every section a full brand colour |
| `hands.html` (kept aside) | nine handwriting faces, to settle which pen the site uses |
| `img/` `mg/` `el/` `thumb/` | photographs, PP Migra outlines cut to SVG, toolbox elements, thumbnails |
| `fonts/` `fonts.css` | the webfonts, served from this site, not from Google |
| `vercel.json` | clean URLs (`/a` instead of `/a.html`), caching, no-index headers |
| `robots.txt` | tells search engines to stay away |

## New, October 2026: Option B pushed further (the home page)

`b.html` is now Option B with the volume up and the barista courses first. The September version
of Option B is kept at `b-september.html` (`/b-september`). The front page shows the new one first,
and `costs.html` explains what running it would cost.

| file | what it is |
|---|---|
| `index.html` | **Option B, Louder**, the home page. Courses first, a "send me more info" note at the top, the four granolas as their jar labels, three coffees, bars, cookies |
| `courses.json` | **the only file to edit to keep the courses fresh** |
| `costs.html` | hosting, sign-up and upkeep costs, for the decision |
| `img/b2/` | the new photographs, graded and cropped (no customers, no price tags). `img/b2/bars/` holds the six studio bars, cut out with Adobe |
| `img/b2/wall/` `img/b2/live/` | the wall: team photos (staff only, from the 2025 shoot and October 2026) and the two videos with their poster frames |
| `img/b2/eat/` | the bagels and bowls section: menu-art bagels and bowls cut out as rough stickers, plus one real shot of a bowl being made (pro shoot, hands only) |
| `img/bags/coffee-n16–18.webp` | the three coffee bags, drawn clean from the real labels (front view, transparent background). Used by Option A and both Option B pages |
| `mg/n1–n4.svg` | the N°1–N°4 granola numerals in Migra, cut from the toolbox. N° numbers are used only on the products they belong to; the menu uses words |

### Keeping the course dates fresh

Open `courses.json` on GitHub, click the pencil, change it, click **Commit changes**. Vercel
publishes it within a minute.

- Each date is one line under `"sessions"`. Dates are written `2026-10-24`. A professional
  course over two mornings gets a `"start"` and an `"end"`.
- A session disappears by itself the day after it ends. Nothing old ever shows.
- Change `"updated"` to today's date whenever you edit. It is printed on the page.
- `"show_prices": true` shows the `"price"` of each session. It is `false` now, as everywhere else.
- Course descriptions, photos and the yellow ticker lines are in the same file.
- So are the city's big days (`"events"`, from the Cityshopping Luxembourg 2027 calendar). Same rule: an event drops off the day after it ends. Add next year's dates the same way.

Keep the commas and quotes exactly as they are. If the page says "the course list did not load",
a comma is missing. GitHub shows a red mark on the line.

### The "send me more info" note: course requests (since December 2026)

Course requests are Laura's job, not hello@'s. The note posts to `/api/note` (`"endpoint"` in
`courses.json`). It saves the request, then emails Laura in French. If the save fails, the page
falls back to opening the visitor's own mail app, addressed to Laura (`signup.to`) with hello@ in
copy (`signup.cc`).

| step | who gets it | what |
|---|---|---|
| new request | Laura | who, which course, their message, and a **J'ai répondu** button. "Répondre" goes straight to the customer |
| new request | the customer | a thank-you in their language (EN/FR): "Laura from our course team will get back to you within 24 hours". Replies go to Laura. Only fixed words go in, never the text they typed |
| after 24 h, still open | Laura | a short reminder: "tu as répondu à … ?" |
| after 72 h, still open | Laura, **hello@ in copy** | a second, last reminder: the only time hello@ is alerted |
| Laura taps the button | hello@, only if it was alerted at 72 h | "Laura a répondu à …": her choice, her note, how long it took |
| every Monday from 08:00 | hello@ | one summary: requests received, answered (with Laura's choice and note), average time, still open |

- No reminders between 21:00 and 08:00 (Luxembourg time); they wait for the morning.
- The button opens `/repondu`, a small French page. Opening it changes nothing (mail scanners open
  links); only her choice on the page closes the request and stops the reminders.
- Where things are: `api/note.js`, `api/remind.js` (Vercel Cron, every 15 minutes), `api/repondu.js`.
  The wording of every email and of the page is in `api/_lib/templates.js`.
- Storage: Upstash Redis (`cl-leads`, free plan, Frankfurt), from the Vercel Marketplace. Each
  request is kept 12 months, as the privacy note under the form says.
- Sending: Resend, from `demandes@cereallovers.lu` (`RESEND_API_KEY`). Without the key nothing is
  sent; messages are kept in a test outbox instead.
- Settings (Vercel → Settings → Environment Variables): `LEAD_TO`, `LEAD_CC`, `REPORT_TO`
  (in production they default to Laura and hello@), `REMIND1_MIN` / `REMIND2_MIN` (default 1440 / 4320
  minutes), `QUIET_HOURS` (`21-8`, or `off`). A preview sends nothing unless it has its own test addresses.
- `THANK_CUSTOMER` (`off` to stop the thank-you), `MAIL_FROM_CUSTOMER` (default `Cereal Lovers <demandes@cereallovers.lu>`).
  On a preview the thank-you only goes to one of the test addresses.
- `/api/remind?digest=1` (with the cron secret) sends the weekly summary at once, for testing.
- Test the engine on a Mac: `node tools/leads/test.mjs` (runs the whole chain with a fake clock).

Gift-voucher orders still open the visitor's mail app: to Laura and Jordan, hello@ in copy
(`signup.gift_to` / `gift_cc`).

### Where the files live on GitHub

In the repository the site sits inside a folder also called `cereallovers-preview`. Edit or upload
files inside that folder, not at the top level, or Vercel will not see them.

---

Both options have the same seven stops: Ouverture, Les produits, Les héros,
La carte, Le mur, La maison, Finale. There is no menu bar. The round red mark
in the bottom right corner is the navigation.

---

## Step 1 — put it on GitHub

1. Go to **github.com → New repository**.
2. Name it `cereallovers-preview`. Choose **Private**.
   Do **not** tick "Add a README", "Add .gitignore" or "Choose a license". This folder already has them.
3. Click **Create repository**.
4. On the empty repository page, click the link **"uploading an existing file"**.
5. Open the `cereallovers-preview` folder on your Desktop. Select **everything inside it**
   (`Cmd + A`) — the files and the folders, *not* the outer folder itself — and drag them
   into the browser window. Wait until all of them appear.
6. Scroll down, click **Commit changes**.

If `.gitignore` does not appear when you select all, that is only macOS hiding files that start
with a dot. Press `Cmd + Shift + .` in Finder to show them, or skip it. Nothing breaks.

## Step 2 — put it on Vercel

1. Go to **vercel.com** and log in **with GitHub**.
2. **Add New → Project**.
3. Find `cereallovers-preview` and click **Import**.
   If it is not listed, click "Adjust GitHub App Permissions" and give Vercel access to it.
4. On the configure screen, leave everything alone except:
   - **Framework Preset:** `Other`
   - **Build Command:** leave empty
   - **Output Directory:** leave empty
   - **Root Directory:** `./`
5. Click **Deploy**. Under a minute.
6. You get a URL like `https://cereallovers-preview-a1b2c3.vercel.app`. That is the link.

## Step 3 — check it before you send it

Open the link on a laptop and on your phone, then check these four pages load:

```
/          the two buttons
/a         Option A, Ink
/b         Option B, Loud
/hands     the handwriting
```

Scroll each option all the way down. The ink lines draw themselves as you go.

## Step 4 — send one link

Send your boss the Vercel URL. Nothing to install, nothing to log in to.

---

## Things worth knowing

**It is not on Google.** Every page carries a `noindex` tag, `robots.txt` blocks crawlers, and
Vercel sends an `X-Robots-Tag` header.

**It is still public to anyone with the link.** There is no password. Vercel's password
protection is a paid feature (Settings → Deployment Protection). For a weekend review an
unindexed link is normally enough. Do not post it anywhere.

**No third-party requests.** The fonts are served from this site, not from Google Fonts.
Nothing about a visit leaves Vercel. One less thing to think about under GDPR.

**Updating it.** Change a file in GitHub and Vercel redeploys on its own within a minute.
Every deploy keeps its own permanent URL, so an older version is never lost.

**Your own address later.** Vercel → Settings → Domains lets you point something like
`preview.cereallovers.lu` at it. That needs a DNS record from whoever runs the domain.

**The live site is untouched.** Nothing here writes to www.cereallovers.lu.

## Photography

All shop photographs were graded with one consistent recipe: gentle white balance, black point,
shadow lift, a soft contrast curve, local contrast and +28% saturation. The same numbers on every
frame, so the set reads as one shoot rather than fifteen phone pictures.

The three coffee packs in **Les héros** are the original cut-outs on transparent background,
edge-cleaned and doubled in resolution. They are the only studio images on the site; everything
else was shot in the shop.

No prices appear anywhere. Frames that showed the price board or a chalk tag were cropped so the
numbers fall outside the picture.

## Fonts and licences

| face | used for | licence |
|---|---|---|
| Neue Haas / Helvetica | all the large type | falls back to Helvetica or Arial on the viewer's machine |
| PP Migra Italic | the display words: *The Epicurean Collection*, *Cœur*, *Colombia*, *Menu* | **not shipped as a font.** Each word was cut from the brand PDF into an SVG outline, so there is no web licence to buy |
| Mansalva | the handwritten statements | SIL Open Font License, free commercially |
| Just Another Hand | the small red margin notes | SIL Open Font License, free commercially |

The seven extra faces in `fonts/` exist only for `hands.html`, the comparison page. All Open Font
License as well.
