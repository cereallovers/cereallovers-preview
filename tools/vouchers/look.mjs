// Writes each voucher page as a plain .html file for a visual check. Run: node tools/vouchers/look.mjs <outdir>
import fs from 'node:fs';
import { memoryStore } from '../../cereallovers-preview/api/_lib/store.js';
import * as V from '../../cereallovers-preview/api/_lib/vouchers.js';
const out = process.argv[2]; const T0 = Date.parse('2026-12-12T10:00:00Z');
const store = memoryStore(), me = { email: 'laura.lefevre@cereallovers.lu', name: 'Laura', admin: false }, ivana = { email: 'ivana.thill@cereallovers.lu', name: 'Ivana', admin: true };
await V.importCodes({ store, now: T0, codes: ['CL-7K3M-Q9TX', 'CL-4HWR-8ZPD', 'CL-6E4W-ZJX3'], value: '1 cours barista Hobby · 175 €', batch: 'exemple' });
await V.activate({ store, now: T0, code: 'CL-7K3M-Q9TX', from: 'Georgiana Buturoiu', until: '2027-12-12', by: 'Ivana' });
await V.activate({ store, now: T0, code: 'CL-4HWR-8ZPD', from: 'Marie Dupont', until: '2027-12-12', by: 'Ivana' });
await V.useVoucher({ store, now: Date.parse('2027-01-09T09:12:00Z'), code: 'CL-4HWR-8ZPD', by: 'Laura' });
const g = (c) => V.getVoucher(store, c), now = Date.parse('2027-01-10T10:00:00Z');
const pages = {
  '1-public-valid': V.publicVoucherPage(await g('CL-7K3M-Q9TX'), 'CL-7K3M-Q9TX', now),
  '2-public-used': V.publicVoucherPage(await g('CL-4HWR-8ZPD'), 'CL-4HWR-8ZPD', now),
  '3-public-unknown': V.unknownPage('CL-ABCD-EFGH', null),
  '4-team-valid': V.teamVoucherPage(await g('CL-7K3M-Q9TX'), 'CL-7K3M-Q9TX', me, now),
  '5-team-confirm': V.confirmPage(await g('CL-7K3M-Q9TX'), 'CL-7K3M-Q9TX', 'use', now),
  '6-team-used': V.teamVoucherPage(await g('CL-4HWR-8ZPD'), 'CL-4HWR-8ZPD', me, now),
  '7-team-unsold': V.teamVoucherPage(await g('CL-6E4W-ZJX3'), 'CL-6E4W-ZJX3', ivana, T0),
  '8-team-list': await V.teamPage(ivana, { store, now }, new URLSearchParams()),
  '9-login': V.loginPage(),
  '10-code': V.codePage('laura.lefevre@cereallovers.lu', ''),
};
for (const [k, h] of Object.entries(pages)) fs.writeFileSync(`${out}/${k}.html`, h);
fs.writeFileSync(`${out}/email.html`, V.loginEmail('Laura', '482913', 'https://www.cereallovers.lu/bon/equipe?pour=laura').html);
console.log(Object.keys(pages).length + 1, 'pages');
