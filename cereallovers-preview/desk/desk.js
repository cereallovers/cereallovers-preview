// Team desk, in the browser: draws the voucher card on a canvas (the real printed card as the
// background, the handwriting on top, the tear-off strip with code + QR), shows it live while the
// form is typed, downloads it as PNG or PDF, and sends it to the customer through the site.
(function () {
  'use strict';
  var W = 1200, H = 1220, CARD_H = 834, S = 2;               // logical size; drawn at 2x
  var INK = '#191919', SAGE = '#d0ddd9', COBALT = '#001ffc', RED = '#ef3936';
  var GEO = '"Futura","Avenir Next","Century Gothic","Trebuchet MS",sans-serif';
  var AV = '"Avenir Next","Futura","Century Gothic","Trebuchet MS",sans-serif';
  var MONTHS = {
    fr: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
    en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  };
  var TXT = {
    en: { tear: 'your voucher code', code: 'CODE', until: ['VALID UNTIL'], how: ['HOW TO USE'], once: ['VALID', 'ONCE'],
      course: { scan: 'we scan it when you come', l1: ['Course:', ' book your Saturday on cereallovers.lu.'], l2: ['A question?', ' Ask us at the counter, 11C Place du Théâtre.'] },
      amount: { scan: 'scan me at the counter', l1: ['Coffee:', ' show it at the counter, 11C Place du Théâtre.'], l2: ['Course:', ' book your date on cereallovers.lu with your code.'] },
      l3: 'We scan it once, then it is used. Keep it like cash.' },
    fr: { tear: 'le code de votre bon', code: 'CODE', until: ['VALABLE', 'JUSQU’AU'], how: ['COMMENT', 'L’UTILISER'], once: ['UNE SEULE', 'FOIS'],
      course: { scan: 'on le scanne sur place', l1: ['Cours :', ' réservez votre samedi sur cereallovers.lu.'], l2: ['Une question ?', ' Au comptoir, 11C Place du Théâtre.'] },
      amount: { scan: 'à scanner au comptoir', l1: ['Café :', ' montrez-le au comptoir, 11C Place du Théâtre.'], l2: ['Cours :', ' réservez votre date sur cereallovers.lu avec ce code.'] },
      l3: 'Scanné une fois, il est utilisé. Gardez-le comme de l’argent.' },
  };

  var cardImg = null, ready = null;
  function load() {
    if (ready) return ready;
    cardImg = new Image();
    var img = new Promise(function (ok) { cardImg.onload = ok; cardImg.onerror = ok; cardImg.src = '/desk/card.png'; });
    var fonts = Promise.all(['60px "Caveat Brush"', '34px "Just Another Hand"', '17px "Permanent Marker"'].map(function (f) {
      return document.fonts && document.fonts.load ? document.fonts.load(f).catch(function () {}) : null;
    }));
    ready = Promise.all([img, fonts]);
    return ready;
  }

  function longDate(ymd, lang) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd || '')) return '';
    var p = ymd.split('-');
    return Number(p[2]) + ' ' + MONTHS[lang][Number(p[1]) - 1] + ' ' + p[0];
  }
  function shortDate(ymd) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd || '')) return '';
    var p = ymd.split('-');
    return p[2] + ' / ' + p[1] + ' / ' + p[0];
  }
  function spacing(ctx, v) { if ('letterSpacing' in ctx) ctx.letterSpacing = v; }

  // one handwritten line sitting on its rule; shrinks until it fits
  function hand(ctx, text, y, size, deg) {
    if (!text) return;
    ctx.save();
    var s = size;
    ctx.font = s + 'px "Caveat Brush", cursive';
    while (ctx.measureText(text).width > 524 && s > 22) { s -= 1; ctx.font = s + 'px "Caveat Brush", cursive'; }
    ctx.translate(646, y); ctx.rotate(deg * Math.PI / 180);
    ctx.fillStyle = COBALT; ctx.textBaseline = 'alphabetic';
    ctx.fillText(text, 0, -s * 0.2);
    ctx.restore();
  }
  function wrap(ctx, text, width) {
    var out = [];
    String(text || '').split('\n').forEach(function (para) {
      var line = '';
      para.split(/\s+/).forEach(function (w) {
        var t = line ? line + ' ' + w : w;
        if (ctx.measureText(t).width > width && line) { out.push(line); line = w; } else line = t;
      });
      out.push(line);
    });
    return out;
  }
  function message(ctx, text) {
    if (!text) return;
    var s = 44, lines;
    for (;;) {
      ctx.font = s + 'px "Caveat Brush", cursive';
      lines = wrap(ctx, text, 524);
      if (lines.length * s * 1.12 <= 198 || s <= 18) break;
      s -= 1;
    }
    ctx.save(); ctx.translate(646, 566); ctx.rotate(-1.4 * Math.PI / 180);
    ctx.fillStyle = COBALT; ctx.textBaseline = 'top';
    lines.forEach(function (l, i) { ctx.fillText(l, 0, i * s * 1.12 + s * 0.06); });
    ctx.restore();
  }
  function rect(ctx, x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); }

  function qr(ctx, rows, x, y, size) {
    if (!rows || !rows.length) {                     // before payment: a soft "no code yet" box
      ctx.save(); ctx.fillStyle = '#eef2f1'; ctx.fillRect(x, y, size, size);
      ctx.strokeStyle = '#9aa'; ctx.setLineDash([6, 6]); ctx.strokeRect(x + 8, y + 8, size - 16, size - 16);
      ctx.fillStyle = '#778'; ctx.font = '26px "Just Another Hand", cursive'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('le QR arrive', x + size / 2, y + size / 2 - 14); ctx.fillText('après le paiement', x + size / 2, y + size / 2 + 16);
      ctx.restore(); return;
    }
    var n = rows.length, m = size / n;
    ctx.fillStyle = '#000';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (rows[r].charAt(c) === '1') ctx.fillRect(x + c * m, y + r * m, Math.ceil(m), Math.ceil(m));
  }

  function draw(canvas, v) {
    var lang = v.lang === 'en' ? 'en' : 'fr', t = TXT[lang], k = v.kind === 'course' ? t.course : t.amount;
    canvas.width = W * S; canvas.height = H * S;
    var ctx = canvas.getContext('2d');
    ctx.setTransform(S, 0, 0, S, 0, 0);
    rect(ctx, 0, 0, W, H, '#fff');
    if (cardImg && cardImg.naturalWidth) ctx.drawImage(cardImg, 0, 0, W, CARD_H); else rect(ctx, 0, 0, W, CARD_H, SAGE);
    hand(ctx, v.to, 158, 60, -1.2);
    hand(ctx, v.from, 286, 60, -0.6);
    hand(ctx, shortDate(v.date), 412, 50, -0.8);
    hand(ctx, v.value, 539, 52, -1);
    message(ctx, v.message);

    // the tear line
    var y0 = CARD_H;
    rect(ctx, 0, y0, W, 46, SAGE);
    ctx.save(); ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.setLineDash([9, 6]);
    ctx.beginPath(); ctx.moveTo(34, y0 + 23.5); ctx.lineTo(W - 34, y0 + 23.5); ctx.stroke(); ctx.restore();
    ctx.fillStyle = '#fff';
    [0, W].forEach(function (x) { ctx.beginPath(); ctx.arc(x, y0 + 23, 23, 0, Math.PI * 2); ctx.fill(); });
    ctx.save(); ctx.font = '500 15px ' + GEO; spacing(ctx, '3.3px');
    var label = '✂ ' + t.tear.toUpperCase(), lw = ctx.measureText(label).width + 28;
    rect(ctx, (W - lw) / 2, y0 + 9, lw, 28, SAGE);
    ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, W / 2, y0 + 23);
    ctx.restore();

    // the stub
    var y1 = y0 + 46;
    rect(ctx, 0, y1, W, 340, SAGE);
    rect(ctx, 30, y1 + 340 - 26 - 7, W - 60, 7, INK);
    [420, 428, 617].forEach(function (x) { rect(ctx, x, y1, 2, 340 - 56, INK); });
    [98, 172].forEach(function (y) { rect(ctx, 428, y1 + y, W - 30 - 428, 2, INK); });
    rect(ctx, 105, y1 + 14, 212, 212, INK); rect(ctx, 107, y1 + 16, 208, 208, '#fff');
    qr(ctx, v.qr, 121, y1 + 30, 180);
    ctx.save(); ctx.font = '34px "Just Another Hand", cursive'; ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillText(k.scan, 210, y1 + 236); ctx.restore();

    ctx.save(); ctx.font = '500 19px ' + GEO; spacing(ctx, '0.8px'); ctx.fillStyle = INK; ctx.textAlign = 'right'; ctx.textBaseline = 'top';
    ctx.fillText(t.code, 600, y1 + 38);
    t.until.forEach(function (l, i) { ctx.fillText(l, 600, y1 + (lang === 'en' ? 118 : 112) + i * 21); });
    t.how.forEach(function (l, i) { ctx.fillText(l, 600, y1 + (lang === 'en' ? 196 : 190) + i * 21); });
    ctx.restore();

    ctx.save(); ctx.fillStyle = INK; ctx.textBaseline = 'top';
    ctx.font = '600 54px ' + AV; spacing(ctx, '3.8px');
    ctx.fillStyle = v.code ? INK : '#8a9693';
    ctx.fillText(v.code || 'CL-····-····', 646, y1 + 22);
    spacing(ctx, '0px'); ctx.fillStyle = INK;
    ctx.font = '500 27px ' + AV; ctx.fillText(longDate(v.until, lang) || '—', 646, y1 + 124);
    var fs = 18;
    function lineB(y, b, rest) {
      ctx.font = '600 ' + fs + 'px ' + AV; ctx.fillText(b, 646, y);
      var bw = ctx.measureText(b).width;
      ctx.font = '400 ' + fs + 'px ' + AV; ctx.fillText(rest, 646 + bw, y);
      return ctx.measureText(rest).width + bw;
    }
    // shrink the three lines until the longest fits the column
    for (; fs > 12; fs--) {
      ctx.font = '400 ' + fs + 'px ' + AV;
      var wmax = Math.max(ctx.measureText(k.l1.join('')).width, ctx.measureText(k.l2.join('')).width, ctx.measureText(t.l3).width) + 10;
      if (wmax < W - 40 - 646) break;
    }
    lineB(y1 + 188, k.l1[0], k.l1[1]);
    lineB(y1 + 188 + fs * 1.38, k.l2[0], k.l2[1]);
    ctx.font = 'italic 400 ' + fs + 'px ' + AV; ctx.fillText(t.l3, 646, y1 + 191 + fs * 2.76);
    ctx.restore();

    // the red stamp
    ctx.save(); ctx.translate(1098, y1 + 130); ctx.rotate(-14 * Math.PI / 180);
    ctx.fillStyle = 'rgba(208,221,217,.88)'; ctx.beginPath(); ctx.arc(0, 0, 52, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = RED; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 50.5, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(0, 0, 44, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = RED; ctx.font = (lang === 'fr' ? 14 : 17) + 'px "Permanent Marker", cursive'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(t.once[0], 0, -10); ctx.fillText(t.once[1], 0, 10);
    ctx.restore();
  }

  // ---------- files ----------
  function b64(bytes) {
    var s = '', CH = 0x8000;
    for (var i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(s);
  }
  function blobBytes(canvas, type, q) {
    return new Promise(function (ok) {
      canvas.toBlob(function (b) { b.arrayBuffer().then(function (a) { ok(new Uint8Array(a)); }); }, type, q);
    });
  }
  // a one-page A4 PDF holding the card as a JPEG, written by hand (no library)
  function pdfFromJpeg(jpg, wpx, hpx) {
    var pw = 595.28, ph = 841.89, iw = 515, ih = iw * hpx / wpx, x = (pw - iw) / 2, y = ph - 40 - ih;
    var content = 'q ' + iw.toFixed(2) + ' 0 0 ' + ih.toFixed(2) + ' ' + x.toFixed(2) + ' ' + y.toFixed(2) + ' cm /Im0 Do Q';
    var parts = [], offsets = [], len = 0;
    function add(p) { if (typeof p === 'string') p = new TextEncoder().encode(p); parts.push(p); len += p.length; }
    function obj(n, body, stream) {
      offsets[n] = len;
      add(n + ' 0 obj\n' + body + '\n');
      if (stream) { add('stream\n'); add(stream); add('\nendstream\n'); }
      add('endobj\n');
    }
    add('%PDF-1.4\n%âã\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pw + ' ' + ph + '] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>');
    obj(4, '<< /Type /XObject /Subtype /Image /Width ' + wpx + ' /Height ' + hpx + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpg.length + ' >>', jpg);
    obj(5, '<< /Length ' + content.length + ' >>', content);
    var xref = len;
    var x2 = 'xref\n0 6\n0000000000 65535 f \n';
    for (var i = 1; i <= 5; i++) x2 += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    add(x2 + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    var out = new Uint8Array(len), o = 0;
    parts.forEach(function (p) { out.set(p, o); o += p.length; });
    return out;
  }
  function save(bytes, name, type) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: type }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function files(canvas) {
    return Promise.all([blobBytes(canvas, 'image/png'), blobBytes(canvas, 'image/jpeg', 0.9)]).then(function (r) {
      return { png: r[0], pdf: pdfFromJpeg(r[1], canvas.width, canvas.height) };
    });
  }

  // ---------- the pages ----------
  function readJSON(id) { var e = document.getElementById(id); return e ? JSON.parse(e.textContent) : null; }

  function voucherPage() {
    var data = readJSON('card-data'), canvas = document.getElementById('card');
    if (!data || !canvas) return;
    load().then(function () { draw(canvas, data); canvas.classList.add('in'); });
    var name = 'bon-cereal-lovers-' + (data.code || 'apercu');
    document.querySelectorAll('[data-dl]').forEach(function (b) {
      b.addEventListener('click', function () {
        b.classList.add('busy');
        files(canvas).then(function (f) {
          if (b.dataset.dl === 'png') save(f.png, name + '.png', 'image/png'); else save(f.pdf, name + '.pdf', 'application/pdf');
          b.classList.remove('busy');
        });
      });
    });
    var send = document.getElementById('send-form');
    if (send) send.addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = send.querySelector('button'), out = document.getElementById('send-out');
      btn.disabled = true; btn.textContent = 'J’envoie…';
      files(canvas).then(function (f) {
        var body = new URLSearchParams(new FormData(send));
        body.set('png', b64(f.png)); body.set('pdf', b64(f.pdf));
        return fetch('/equipe', { method: 'POST', body: body, headers: { Accept: 'application/json' } });
      }).then(function (r) { return r.json(); }).then(function (j) {
        out.textContent = j.ok ? '✓ ' + j.message : '✗ ' + (j.message || 'Pas envoyé.');
        out.className = j.ok ? 'out ok' : 'out no';
        btn.disabled = false; btn.textContent = j.ok ? 'Renvoyer' : 'Envoyer';
        if (j.ok) confetti(40);
      }).catch(function () { out.textContent = '✗ Pas envoyé, réessaie.'; out.className = 'out no'; btn.disabled = false; btn.textContent = 'Envoyer'; });
    });
    var copy = document.querySelector('[data-copy]');
    if (copy) copy.addEventListener('click', function () {
      var t = document.getElementById(copy.dataset.copy).value;
      (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { copy.textContent = '✓ Copié'; })
        .catch(function () { document.getElementById(copy.dataset.copy).select(); });
    });
  }

  // the generator: the card follows what you type
  function generator() {
    var form = document.getElementById('gen'), canvas = document.getElementById('card');
    if (!form || !canvas) return;
    var themes = { latte: 'latte art', espresso: 'espresso', choix: '' };
    function val() {
      var f = new FormData(form), lang = f.get('lang') === 'en' ? 'en' : 'fr', offer = f.get('offer');
      var value = '';
      if (offer === 'hobby') value = (lang === 'en' ? '1 Hobby course' : '1 cours Hobby') + (themes[f.get('theme')] ? ' · ' + themes[f.get('theme')] : '');
      if (offer === 'montant') value = (f.get('amount') || '…') + ' €';
      if (offer === 'autre') value = f.get('other') || '';
      form.querySelectorAll('[data-for]').forEach(function (el) { el.hidden = el.dataset.for.split(' ').indexOf(offer) < 0; });
      var seen = form.querySelector('[name=seen]').checked;
      var go = form.querySelector('.go');
      go.textContent = seen ? 'Créer le bon ✨' : 'Garder en attente de paiement';
      go.classList.toggle('wait', !seen);
      var paid = f.get('paidOn') || new Date().toISOString().slice(0, 10);
      var p = paid.split('-');
      return { to: f.get('to'), from: f.get('from'), message: f.get('message'), value: value, lang: lang,
        kind: offer === 'hobby' ? 'course' : 'amount', date: paid, until: seen ? (Number(p[0]) + 1) + '-' + p[1] + '-' + (p[1] === '02' && p[2] === '29' ? '28' : p[2]) : '', code: '', qr: null };
    }
    var raf = 0;
    function redraw() { cancelAnimationFrame(raf); raf = requestAnimationFrame(function () { draw(canvas, val()); }); }
    load().then(function () { redraw(); canvas.classList.add('in'); });
    form.addEventListener('input', redraw);
    form.addEventListener('change', redraw);
    form.addEventListener('submit', function () {            // one tap = one voucher
      var go = form.querySelector('.go');
      setTimeout(function () { go.disabled = true; go.textContent = 'Un instant…'; }, 0);
    });
  }

  // login: the bubbles light up as you type your name
  function login() {
    // the button in the code e-mail opens /equipe?pour=Name#c=123456: put the code in the box,
    // then take it out of the address bar
    var six = document.querySelector('input.six'), m = location.hash.match(/c=(\d{6})/);
    if (six && m) {
      six.value = m[1].slice(0, 3) + ' ' + m[1].slice(3);
      history.replaceState(null, '', location.pathname + location.search);
      var go = six.form && six.form.querySelector('button');
      if (go) go.focus();
    }
    var input = document.getElementById('who');
    if (!input) return;
    var fold = function (s) { return s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase(); };
    var bubbles = document.querySelectorAll('.bubble');
    function light() {
      var v = fold(input.value).split(/\s+/)[0] || '';
      bubbles.forEach(function (b) {
        var n = fold(b.dataset.name).replace(/@$/, '');
        b.classList.toggle('lit', v.length > 0 && n.indexOf(v) === 0);
        b.classList.toggle('dim', v.length > 0 && n.indexOf(v) !== 0);
      });
    }
    input.addEventListener('input', light);
    bubbles.forEach(function (b) { b.addEventListener('click', function () { input.value = b.dataset.name; light(); input.form.requestSubmit ? input.form.requestSubmit() : input.form.submit(); }); });
  }

  // a little party
  function confetti(n) {
    var colors = ['#f05158', '#7eb24f', '#5fc5bf', '#b87490', '#e8ff3a', '#001ffc'];
    var box = document.createElement('div'); box.className = 'confetti'; document.body.appendChild(box);
    for (var i = 0; i < (n || 90); i++) {
      var p = document.createElement('i');
      p.style.left = Math.random() * 100 + 'vw';
      p.style.background = colors[i % colors.length];
      p.style.animationDelay = Math.random() * 0.6 + 's';
      p.style.animationDuration = 1.8 + Math.random() * 1.6 + 's';
      p.style.transform = 'rotate(' + Math.random() * 360 + 'deg)';
      box.appendChild(p);
    }
    setTimeout(function () { box.remove(); }, 4200);
  }

  // confirm before the irreversible buttons
  function confirms() {
    document.querySelectorAll('form[data-sure]').forEach(function (f) {
      f.addEventListener('submit', function (e) { if (!confirm(f.dataset.sure)) e.preventDefault(); });
    });
  }

  window.CLDesk = { draw: draw, load: load, files: files, pdfFromJpeg: pdfFromJpeg };
  document.addEventListener('DOMContentLoaded', function () {
    voucherPage(); generator(); login(); confirms();
    if (document.body.dataset.party) setTimeout(function () { confetti(); }, 250);
  });
})();
