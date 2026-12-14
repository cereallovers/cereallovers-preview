# Simple team scan screen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After a team scan, the voucher screen shows the state, one summary line and one big "Utiliser ce bon" button; everything else folds under "Plus d'options".

**Architecture:** Change only the team view of one voucher (`voucherPage` in `api/_lib/deskpages.js`), let `voucherView` (`api/_lib/deskroutes.js`) say when the options start open, and add a few rules to `desk/desk.css`.

**Tech Stack:** Node ESM, plain HTML strings, Vercel functions; tests in `tools/vouchers/desk-test.mjs` (node, no framework).

**Spec:** docs/superpowers/specs/2026-12-14-simple-scan-design.md

## Global Constraints
- Test copy only (branch `workspace`); the guest page (`publicVoucherPage`) and the live site do not change.
- Exact copy: button "Utiliser ce bon"; expired: "Utiliser quand même"; fold: "Plus d’options"; booked: "Réservé : <dayName>"; confirm stays "… Ce sera pour de bon."
- No real voucher codes in tests, commits or logs.

## Review Focus
1. A voucher just created (`?ok=new`): the seller must still see "Donner le bon" at once → options open.
2. A booking that hits a full Saturday (409, `full`) re-renders the voucher page → options open, or the "ajouter quand même" button is hidden.
3. PNG/PDF download needs the card canvas drawn even while it is hidden on a phone → canvas stays in the DOM (display only).
4. Amount voucher (offer `montant`): same button, no booking part, summary shows its value.
5. Used voucher: no use button at all (form with `name="op" value="use"` absent).

---

### Task 1: The simple scan screen

**Files:**
- Modify: `cereallovers-preview/api/_lib/deskpages.js` (`voucherPage`)
- Modify: `cereallovers-preview/api/_lib/deskroutes.js` (`voucherView`)
- Modify: `cereallovers-preview/desk/desk.css`
- Test: `tools/vouchers/desk-test.mjs`

**Interfaces:**
- `voucherPage(me, { …existing, open = false })`: new boolean `open` → `<details class="more" open>`.
- `voucherView` passes `open: Boolean(extra.full) || ['new', 'book', 'unbook'].includes(ok) || Boolean(q && q.get('bad'))`.
- Markup: `<p class="scan-sum">` summary right under the state box; `<button class="btn wide big">Utiliser ce bon</button>`; `<details class="more"><summary>Plus d’options</summary> … </details>` holding facts, sell-less boxes (block, book, send).

- [ ] **Step 1: Write the failing test** `scan: the team sees the state, what it is and ONE big button; the rest is folded under "Plus d’options"` asserting, for a hobby voucher made with FORM: summary contains `pour Marie` and `de Tom`; `Utiliser ce bon` appears before `<details class="more">`, which appears before `Envoyer le bon par e-mail` and `Réserver un samedi`; plain scan has no `open`; `?ok=new` has `<details class="more" open>`; an amount voucher (offer `montant`, amount `50`) has the button, `50` in the summary and no `Réserver un samedi`; after booking 2027-01-09 the summary says `Réservé : samedi 9 janvier 2027`; after use there is no `value="use"` and the state says `déjà utilisé`; with `t.d.now` = 2027-05-01 the button says `Utiliser quand même`.
- [ ] **Step 2: Run** `node tools/vouchers/desk-test.mjs` → Expected: that test FAILS, the others pass.
- [ ] **Step 3: Implement** in the three files above, as the Interfaces block says; on ≤980px hide the card column while `.more` is closed (`.vcard:has(details.more:not([open]))>div:first-child{display:none}`), canvas stays in the page.
- [ ] **Step 4: Run** `node tools/vouchers/desk-test.mjs`, `node tools/vouchers/test.mjs`, `node tools/vouchers/booking-test.mjs`, `node tools/vouchers/qr-test.mjs` → Expected: all pass, exit 0.
- [ ] **Step 5: Look** at the screen at phone size in the built-in browser (local render), then commit and push to `workspace`.
