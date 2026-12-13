# Team workspace ("Espace équipe"): design

12 December 2026 · Cereal Lovers · for Ivana's approval, then the build plan

## 1. Why

Ivana runs Cereal Lovers. Gift vouchers have started selling (Christmas 2026: a first batch of 10 Hobby barista course vouchers at 175 €). Course requests come in from the website, and Laura answers them. Today the vouchers depend on Claude: a script on Ivana's Mac draws each voucher and its QR, and the codes sit in a spreadsheet.

Ivana wants the team to do all of it from the website, without Claude or Ivana in the middle:

- create a voucher, with its own one-time code and QR, **only once the payment is confirmed**;
- send it to the customer, or download it and send it from their own mailbox;
- see every voucher on a register next to the generator (used, not used, booked, valid until), so a voucher can also be checked by hand, not only by scanning;
- see the 2027 course calendar with who is booked on each date;
- follow the course requests (the system with Laura's 24 h / 72 h reminders) in the same place;
- give hello@ a weekly overview in clear numbers, not a lot of text.

Volume is small: tens of vouchers and requests a month at most. Accuracy matters more than features. Ivana asked for a lot of testing before it goes live.

## 2. Goals

1. **One team area at `www.cereallovers.lu/equipe`.** Each person logs in with their own @cereallovers.lu address.
2. **A voucher generator.** It creates the code, the QR and the green voucher card on the website, and only after the person using it confirms the payment.
3. **Send or download.** "Send to customer" emails the voucher from the website. Download gives the picture and the PDF to print.
4. **The voucher register**, next to the generator. It is searchable, can be filtered by status, and prints as a paper list for hand checks.
5. **The 2027 calendar**, built from the course dates already on the website, showing the bookings on each date and the free places.
6. **Course requests in the workspace**, linked to the existing reminder system. A request can be tied to a date and to a voucher.
7. **A Monday summary for hello@**: numbers first.
8. **Tested before going live**: automated tests for every rule, then a hands-on run on the test copy with Ivana.

## 3. Non-goals (not in this version)

- Customers paying or booking online by themselves. Card payments.
- Automatic matching of bank or Wero payments. A person still looks at the bank account and confirms.
- Editing course dates inside the workspace. Dates stay in the site's course file (`courses.json`), which Claude edits on request. The workspace only reads them. This can come later.
- Remaining balances on amount vouchers (for example 50 € spent in parts). In this version every voucher is used once, as a whole.
- Changing the public website's forms. The gift order button stays an email link to Laura and Jordan, and the course request form stays as it is until the request system goes live (see 7.5).

## 4. Anti-goals (would be a failure even if it "works")

- A customer or a stranger seeing a name, an email address or any list.
- A voucher becoming valid before someone confirmed the payment.
- One voucher used twice.
- An email from the test copy reaching Laura, Jordan, hello@ or a real customer.
- Anything that needs David (DNS, new accounts, new services) or new paid subscriptions.
- The real batch 1 codes appearing in logs, test data, Notion or memory.

## 5. Constraints (fixed)

- **Hosting:** Vercel team "Cereal Lovers", project `cereallovers-preview`, repo `cereallovers/cereallovers-preview`. The live site is `main`. Work happens on a branch and is tried on a Vercel test copy. Going live needs Ivana's explicit yes.
- **Storage:** the Upstash Redis store already connected to the project (`KV_REST_API_URL` / `KV_REST_API_TOKEN`, every environment, keys prefixed `cl:<environment>:`).
- **Email:** Resend, EU region. The `cereallovers.lu` domain is verified. `RESEND_API_KEY` is set for Production and Preview. Any `…@cereallovers.lu` sender works.
- **Secrets:** `LEAD_SECRET` (for signing) and `CRON_SECRET` exist. Claude never reads, types or prints secret values.
- **Code style:** no framework. Plain Node functions in `api/` using the Web `Request`/`Response` style, and pages written as HTML strings by the server. The public site stays static HTML. Small, well-known npm packages are allowed where they save real work (QR drawing, image and PDF output).
- **Languages:** the team pages are in French, using "tu". Emails to customers are in French or English, using "vous".
- **Design:** the existing voucher (the green "Enjoy your day" card, a tear-off strip with the code, QR and how to use) is the reference. The server-made card must look like the cards made so far (`DIGITAL VOUCHER/_source/build.py`).
- **QR target:** always `https://www.cereallovers.lu/bon/<CODE>`. Codes look like `CL-XXXX-XXXX` and use the alphabet `23456789ABCDEFGHJKMNPQRSTUVWXYZ` (no 0/O/1/I/L).
- **Batch 1:** 10 codes already exist (made on Ivana's Mac). Voucher 01 went to the first customer and is not paid yet. These codes must be importable once, as they are: never regenerated, never printed in logs.
- **Test copies:** only `ivana.thill@cereallovers.lu` can log in, and emails go to that address only.

## 6. Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Extend what the site already runs: Vercel functions, the Upstash store and Resend. One workspace at `/equipe` holding vouchers, the calendar and course requests. | Nothing new to set up. Builds on code that already exists and is tested (voucher check, team login, request reminders). We write the pages ourselves. |
| B | Off-the-shelf tools (a Notion database or Google Sheet, plus a booking app). | No code for the lists, but more logins and subscriptions. The one-time QR check still needs the website, so the data ends up split across tools. |
| C | Rebuild as a full web app (for example Next.js) with an SQL database. | Room for the far future, but a rebuild of working parts, a new database to set up, and more moving parts than this volume needs. |

Ivana left the technical choice to Claude, and Claude chose A.

## 7. What the team sees and does

These rules are decided with Ivana, unless marked *(Claude's proposal)*.

### 7.1 Login (exists, to adapt)
- Go to `/equipe`, type your @cereallovers.lu address, get a 6-digit code by email, and type it in. That phone or computer then stays logged in for **90 days** *(Claude's proposal; today's test version says 400)*.
- The team list: Ivana, Laura, Jordan, hello@.
- **Admins** (Ivana, hello@) manage the team list from the workspace: add or remove a person, and "log out everywhere". *(Claude's proposal: the list lives in the store, seeded with these four, so no code change is needed to add someone.)*

### 7.2 Home
- Tiles with counts: **valid**, **booked**, **used**, **expiring within 30 days**, **waiting for payment**, plus **open course requests**.
- A search box for a code or a name, a camera hint ("scan a voucher with your phone camera"), and buttons: **New voucher**, **Register**, **Calendar**, **Requests**.

### 7.3 New voucher (the generator), with the register next to it
- The register sits beside the generator on a wide screen, and below it on a phone.
- The form fields:
  - **what it offers**: "1 Hobby barista course · 175 €" ready to pick, or another course, or an amount in €;
  - **from** (the person who paid, required);
  - **for** (optional);
  - **message** (optional, written on the card);
  - **paid by**: counter / Wero / bank transfer (shown to the team only, never on the voucher: Ivana, 13 Dec 2026);
  - **payment date**;
  - **name shown on the payment** (for Wero or transfer);
  - **customer email** (optional; needed only to send);
  - **voucher language**: FR or EN.
- A required box: **"I have seen the payment"** (cash register, Wero or bank account). Without it, nothing is created.
- **"Waiting for payment"** *(Claude's proposal, to give hello@ the "on the wait" number)*: the same form can save an order **without a code**, for someone who got the step-1 email but hasn't paid. When the money arrives, the order is opened, the box ticked, and the voucher created. **A code exists only once payment is confirmed.**
- On creation, the website:
  - makes a unique code;
  - makes the voucher valid 3 months, to the last day of that month: paid 13 Dec, valid until 31 March (Raoul and Ivana, 13 Dec 2026; was one year);
  - draws the green card with the code and QR, as a picture (PNG) and an A4 PDF to print;
  - records who created it and when.
- The result screen shows the card and four buttons:
  - **Send to customer**: from `bons@cereallovers.lu`; replies go to the team member who sent it. It uses the step-2 email text in the voucher's language, with the picture and the PDF attached.
  - **Download picture**.
  - **Download PDF**.
  - **Copy the email text**: to send from your own mailbox instead.

### 7.4 The register
- Every voucher, with its code, status, from, for, offer, valid until, booked date and used date.
- Filters: all / **valid, not booked** / **booked** / **used** / **expiring within 30 days** / **blocked or expired** / **waiting for payment**.
- **Print**: an A4 list with an empty tick box per line, for checking by hand at the counter or the atelier.
- Batch 1 is imported once (Ivana pastes her list, which the test version already supports) and shows up like any other voucher. It carries the label "lot 1".

### 7.5 A voucher's page (what the QR opens for a logged-in person)
- Exists: the green, red or yellow banner; from; valid until; **Use** (asks "sure?", works once); **Block**.
- New:
  - a **Booking** box: pick a date from the calendar (Hobby dates only) and type the name of the person coming;
  - **Change** or **cancel** the booking;
  - **Send again** and **Download**.
- A logged-out person (the customer) still sees only: valid / used / blocked / expired / unknown, with what it offers and the validity date. Never names.

### 7.6 Calendar 2027
- Built from the dates in `courses.json`. For 2027 these are: 12 Hobby Saturdays (09:30–12:30, atelier in Beggen) and 11 Pro two-day sessions (booked on the House of Training site, shown for information only).
- Each Hobby date shows: who is booked (from vouchers and from course requests tied to that date), places taken / places available, and a link to each voucher or request.
- A month-by-month list. The next date sits on top.

### 7.7 Course requests (link to Laura's reminder system)
- The request system (branch `lead-followup`, not live yet) is merged into the workspace branch. Nothing changes in how requests are saved, how Laura is told, the 24 h / 72 h reminders or the "J'ai répondu" page.
- New in the workspace:
  - a **Requests** list (open / answered), with name, course, wished date, age and reminder state;
  - the same "J'ai répondu" choices, from inside the workspace;
  - on a request, **tie it to a date** (it then shows in the calendar) and **tie it to a voucher** (when the person booking has one).
- Going live with the request system (briefing Laura first) is still Ivana's separate decision. Until then, the Requests tab is empty on the live site.

### 7.8 Monday summary for hello@
- Monday 08:00, Luxembourg time. It replaces the request summary that exists on the `lead-followup` branch.
- Numbers in tiles, few words:
  - **Requests** this week: new / answered / still open;
  - **Vouchers** this week: sold (count and €), waiting for payment, used;
  - **In total**: valid and not booked, booked, expiring within 30 days;
  - **The next Hobby dates**: places taken out of total.
- One link to `/equipe`. The test copy sends it only to ivana.thill@.

## 8. Security (*Claude's proposal, to keep*)

- Login code: 6 digits, valid 15 minutes, 5 tries. Limits on how many codes per hour, per address and per network.
- The session is a signed, HttpOnly, Secure cookie. On every page the person is checked against the team list, so being removed means being out at once, and "log out everywhere" works.
- Every change must come from the site's own pages (origin check). Pages are never cached and never indexed.
- "Use" is atomic, so two phones tapping together cannot both use a voucher. Every action (create, send, book, use, block, import, team change) goes into a log with who and when.
- Public voucher pages show no personal data. Repeated guessing is slowed down.
- Test copies use their own storage and can only email ivana.thill@.

## 9. Testing (Ivana asked for many tests)

1. **Automated tests** (`node tools/…/test.mjs`, storage in memory, clock faked, mail captured) for every rule in this document:
   - no code without the payment box;
   - codes are unique and in the right alphabet;
   - one-time use, including two phones at once;
   - expiry;
   - booking: places, cancelling, only Hobby dates;
   - permissions: team vs admin vs nobody;
   - a test copy never emails anyone but ivana.thill@;
   - summary numbers match the data;
   - the card's QR decodes to the right address;
   - batch import skips duplicates and bad lines.
2. **A scripted run on the test copy** by Claude: every page answers, there are no errors in the logs, and the emails arrive at ivana.thill@.
3. **A hands-on run with Ivana** on her phone. She logs in, creates a test voucher, sends it to herself, scans it, books it, uses it, sees it turn red, prints the register and reads the Monday summary.
4. Only then does it go live, with her yes. Then she imports batch 1.

## 10. Left to the builder

- The exact libraries for the QR, the image and the PDF, as long as the card matches the existing design and the QR scans.
- File layout, page addresses other than `/equipe` and `/bon/<code>`, and how data is stored in Redis.
- Visual details of the team pages, within the site's look: black and white, the CL colours, Helvetica Neue and Futura labels, handwriting only as an accent.
- How the `vouchers` and `lead-followup` branches are combined.

## 11. Calls made after the review (Claude's, for Ivana to check)

- **Batch 1 codes are sold first.** The 9 unsold lot 1 codes, and voucher 01, stay in the store as "not yet sold". On a scan they look like an unknown code to the public. The generator uses the next unsold lot 1 code before it makes new ones, so the list hello@ holds stays true. Valid-until is one year from the day the payment is confirmed, for lot 1 too. The card is drawn again at that moment with the right date, which replaces the voucher 01 picture made on 12 Dec. Voucher 01 (Georgiana) is entered as **waiting for payment** and counts in that number.
- **Two stages.** Stage 1: the scan page already built and tested (branch `vouchers`) can go live on its own once Ivana says so, so that vouchers sold for Christmas don't show "page not found" when scanned. Stage 2: the full workspace, after all the tests, ideally before the first 2027 Hobby Saturday (9 January).
- **Reminders keep running every 15 minutes.** The Cereal Lovers Vercel team is on the Pro plan (checked 12 Dec), which allows that schedule. Nothing else is needed.
- **Fonts on the server card:** Futura and Avenir Next are Mac fonts that can't go on a server. The card uses free look-alikes (Jost for Futura, a close match for Avenir), plus the free handwriting fonts already in use. The test run shows Ivana the old and new card side by side.
- **The printed register hides most of each code** (for example `CL-2KMA-••••`) and shows the giver's name and status. A code works like cash and the paper may lie on a counter. On screen, logged-in people see the full code.

## 12. Open questions for Ivana

1. **Places per Hobby Saturday:** how many people fit? (Proposal: one number for every date, changeable per date in the course file. When a date is full the team sees a warning but can still add someone. Each booking says how many people it is for, 1 by default.)
