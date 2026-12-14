# Simple scan screen for the team (14 Dec 2026)

## Why
Ivana, after trying the test copy: scanning a voucher on the course day must be easy.
Laura takes out her phone, scans, and must see at once whether the voucher is still
good, then use it up with one tap. Someone may only be asking "is this still valid?",
so a scan must never use a voucher by itself (Ivana: "she should have options to see if
it's used or not, because somebody could just be asking").

## Approaches
- (a) A team scan uses the voucher at once. Rejected: a check at the counter would burn
  it, and there is no undo.
- (b) **Picked (Ivana, 14 Dec):** after a scan the team sees the state in big, what the
  voucher is and for whom, and ONE big button. Everything else folds away.
- (c) A separate "scan mode" page. Rejected: two pages for one voucher to keep in step.

## Design (team view of /bon/<code> on the test copy, every kind of voucher)
- First the state box (valable / déjà utilisé / expiré / bloqué / en stock), and under it
  one line saying what it is: value · pour X · de Y, then "Réservé : <samedi>" when booked,
  and "jusqu'au <date>".
- Valid: one big button **Utiliser ce bon** (the confirm "Ce sera pour de bon" stays).
  Expired: the button says **Utiliser quand même**. Used or blocked: no button; the state
  says when and by whom. In stock: "Vendre ce code" stays visible.
- Everything else (the facts table, book a Saturday, give the voucher to the client, block,
  and on a phone the card picture) sits under **Plus d'options**: closed after a plain scan,
  open right after the voucher was created, booked or unbooked, or a booking problem.
- Course vouchers and amount vouchers behave the same; amount vouchers simply have no
  booking part.

## Not changing
The guest's page (Réserver mon samedi / Il s'utilise au comptoir), the live site (this
reaches www.cereallovers.lu with the rest of the team desk after the 21 Dec debrief),
codes, bookings, sending.

## Builder's calls (Claude)
- A `<details class="more">` element; the card canvas stays in the page so the PNG/PDF
  buttons still work, only hidden on a phone while the options are closed.
