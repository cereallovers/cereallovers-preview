# Team workspace (Espace équipe) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A logged-in team area at `www.cereallovers.lu/equipe`: log in by typing your first name, make a voucher only once the payment is seen (live card preview while typing), the voucher list right beside the generator, download / send the card, book a voucher onto a 2027 course date, and a 2027 calendar with places.

**Architecture:** Same stack as the live scan page: Vercel Node functions in `cereallovers-preview/api/`, Upstash Redis through `_lib/store.js`, Resend through `_lib/mail.js`, server-rendered HTML. The card is drawn in the team member's browser on a canvas (real card scan as background, QR from the server as 0/1 rows), so PNG and PDF need no server rendering; "send" uploads that PNG/PDF and the server mails it with Resend.

**Tech Stack:** Node 20+ built-ins only (crypto, zlib), plain browser JS, no packages.

**Spec:** `docs/superpowers/specs/2026-12-12-team-workspace-design.md` (Ivana approved by "start working", 12 Dec 2026; she skipped the places question → default 8 per Saturday, editable per date).

## Global Constraints

- No email from a preview reaches anyone but `ivana.thill@cereallovers.lu`: every preview send is redirected there, subject prefixed `[TEST → <real recipient>]`, cc/bcc dropped.
- Production team = `VOUCHER_TEAM` env (today: Ivana only). Laura, Jordan, Josy are added by an admin later, on Ivana's go.
- Batch-1 codes are never generated, logged, committed or put in tests. Tests use made-up codes only.
- A code exists only after "J'ai vu le paiement" is ticked; otherwise the order is saved as "en attente de paiement" with no code.
- Valid until = one year from the payment date (end of that day, Luxembourg).
- Public check page never shows the giver. Printed list masks codes `CL-2KMA-••••`.
- Team UI in French; fun but clear: greeting by name, live card preview, confetti on a new voucher, a stamp when used.
- Session 90 days, cookie `cl_team` Path=/ HttpOnly Secure SameSite=Lax. POSTs same-origin only.

## Review Focus

1. Two people press "Créer" for the last batch-1 stock code at once → each gets a different code (claim with HSETNX on the stock code).
2. Name typed with accent/case/space differences ("laura ", "LAURA", "Lauraa") → exact first-name match only after trim/lowercase/accent-strip; unknown name gets the same neutral page as a known one.
3. A preview send to a customer address → goes to ivana.thill@ only.
4. Booking a date that is full → warning shown, booking still saved when confirmed; a used/blocked voucher cannot be booked twice onto two dates (moving it replaces the old booking).
5. Very long names/messages → card text shrinks to fit; stored fields capped (80 / 300 chars).

---

### Task 1: QR module — `api/_lib/qr.js` (delegated, verified against segno)
- Produces: `qrMatrix(text, ecl)`, `qrRows(text)`, `qrSvg(text, opts)`, `qrPng(text, opts)`. Test: `tools/vouchers/qr-test.mjs`.

### Task 2: Team roster + login by name — `api/_lib/team.js`, `api/_lib/vouchers.js`
- Produces: `roster(store, cfg) → [{email,name,admin,color}]` (seeded from `cfg.team` into hash `team` when empty), `findByName(list, typed) → member|null`, `addMember/removeMember(store, …)`, `readSession(cookie, cfg, now, list)` (now takes the roster), `requestLoginByName({store,send,cfg,now,name,ip})`, `checkLogin` unchanged; session 90 days, Path=/.
- Preview default roster: Ivana (admin), Laura, Jordan, Josy (address to confirm), hello@ (admin).
- Tests: login by "laura" / " LAURA " / "Laurà" works; "lauraa" and "bob" give the same page and no mail; removed member's cookie stops working; preview send of any login code goes to ivana.thill@ with `[TEST → laura…]`.

### Task 3: Desk logic — `api/_lib/desk.js`
- Produces: `OFFERS` (hobby 175 € course, amount, other), `createOrder(d, form) → {ok, order?, voucher?}` (paid → voucher, else waiting order `o:<id>`), `markPaid(d, id, form)`, `takeStock(d, kind)` (oldest unsold code of that kind, HSETNX `claimedAt`), `register(d, filter) → rows` (waiting orders + vouchers, newest first, state chip), `stats(d)`, `sessions2027(courses)`, `places(d, date)`, `setPlaces`, `book(d, code|null, date, people, name, note)`, `unbook`, `bookingsOn(d, date)`.
- Tests: unpaid → no code; paid hobby takes stock before making a new code; race on last stock code; valid-until = paidOn + 1 year; booking full date warns but saves; moving a booking frees the old date.

### Task 4: Pages + client — `api/_lib/deskpages.js`, `desk/desk.js`, `desk/card.png`, `api/equipe.js`, `vercel.json`
- Routes: `/equipe` home tiles · `/equipe/bons` generator (left) + list (right) · `/equipe/attente/<id>` waiting order · `/bon/<CODE>` team view gains card, send, booking · `/equipe/calendrier` 2027 months · `/equipe/jour/<YYYY-MM-DD>` bookings + places · `/equipe/equipe` roster (admin) · `/bon/equipe` → 303 `/equipe`.
- Client: live card preview while typing; Télécharger PNG (canvas 2×), PDF (hand-written one-page PDF with the JPEG), Envoyer (POST PNG+PDF base64 → Resend, reply-to the sender).
- Tests: each route 200 for a team cookie, login page without; generator POST creates; send op redirected on preview; calendar lists 12 Hobby + 11 Pro 2027 dates.

### Task 5: Preview run + show Ivana
- Push branch `workspace`, seed made-up stock + sample vouchers on the preview, click through in the browser pane (desktop + 375 px phone), screenshots to Ivana.

Later (next round, same branch): Requests tab (merge `lead-followup`), Monday numbers email to hello@, printable list.
