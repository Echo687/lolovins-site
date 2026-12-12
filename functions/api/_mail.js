// Mails na een betaalde bestelling, verstuurd via Lettermint (Nederland, gegevens in de EU).
// Geheimen alleen in Cloudflare:
//   LETTERMINT_TOKEN   project-token van Lettermint (Secret)
// Optioneel (Text):
//   MAIL_FROM          afzender, standaard "Lolo Vins <shop@lolovins.club>"
//   SHOP_EMAIL         waar de bestelmelding heen gaat, standaard het shop-adres
//   LETTERMINT_API_BASE alleen voor lokaal testen
import { PRODUCTS, SHOP } from './_catalog.js';

export const mailReady = env => String(env.LETTERMINT_TOKEN || '').trim().length >= 20;
const API = env => (env.LETTERMINT_API_BASE || 'https://api.lettermint.co/v1').replace(/\/$/, '');

export async function sendMail(env, m) {
  const r = await fetch(API(env) + '/send', {
    method: 'POST',
    headers: { 'x-lettermint-token': String(env.LETTERMINT_TOKEN).trim(), 'Content-Type': 'application/json', Accept: 'application/json', 'Idempotency-Key': m.key },
    body: JSON.stringify({ from: env.MAIL_FROM || `${SHOP.name} <${SHOP.email}>`, to: [m.to], reply_to: [m.replyTo], subject: m.subject, html: m.html, text: m.text, tag: m.tag }),
  });
  return { ok: r.ok, status: r.status };
}

const METHOD = { ideal: 'iDEAL', creditcard: 'creditcard', applepay: 'Apple Pay', googlepay: 'Google Pay', paypal: 'PayPal', bancontact: 'Bancontact', paybybank: 'Pay by Bank' };
const methodName = m => METHOD[m] || m || '';
const dateOf = (iso, lang) => { const d = new Date(iso); return isNaN(d) ? '' : new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'nl-NL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Amsterdam' }).format(d); };
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const eur = c => '€ ' + (c / 100).toFixed(2).replace('.', ',');

const T = {
  nl: {
    subject: o => `Je bestelling bij Lolo Vins (${o})`,
    hi: n => `Hoi ${n},`,
    thanks: a => `Dank je wel voor je bestelling. Je betaling van ${a} is binnen.`,
    order: 'Bestelnummer', date: 'Besteld op', paidWith: 'Betaald met', subtotal: 'Subtotaal', discount: c => `Korting (${c})`, shipping: 'Bezorging', free: 'gratis',
    total: 'Totaal (incl. btw)', vat: 'waarvan 21% btw',
    ship: {
      pickup: 'Ophalen in Rotterdam, op afspraak. Ik neem contact met je op om een moment af te spreken.',
      bike: 'Bezorgd in Rotterdam: ik breng het zelf langs, binnen 3 dagen.',
      post: 'Verzonden met PostNL of DPD, meestal binnen 2 werkdagen.',
    },
    address: 'Bezorgadres', age: 'Bij aflevering of ophalen wordt je leeftijd gecontroleerd. Houd je ID bij de hand.',
    withdrawH: 'Bedenktijd',
    withdraw: (u, e) => `Je hebt 14 dagen bedenktijd na ontvangst. Annuleren kan via ${u}, door te mailen naar ${e}, of met het modelformulier onderaan deze mail.`,
    links: 'Voorwaarden en privacy', bye: 'Merci, en proost!',
    test: 'Dit is een testbestelling: er is niets afgeschreven.',
  },
  en: {
    subject: o => `Your Lolo Vins order (${o})`,
    hi: n => `Hi ${n},`,
    thanks: a => `Thank you for your order. Your payment of ${a} has come through.`,
    order: 'Order number', date: 'Order date', paidWith: 'Paid with', subtotal: 'Subtotal', discount: c => `Discount (${c})`, shipping: 'Delivery', free: 'free',
    total: 'Total (incl. VAT)', vat: 'of which 21% VAT',
    ship: {
      pickup: 'Pick-up in Rotterdam, by appointment. I will get in touch to arrange a time.',
      bike: 'Delivered in Rotterdam: I bring it round myself, within 3 days.',
      post: 'Shipped with PostNL or DPD, usually within 2 working days.',
    },
    address: 'Delivery address', age: 'Your age is checked on delivery or pick-up. Please have your ID ready.',
    withdrawH: 'Cooling-off period',
    withdraw: (u, e) => `You have 14 days to change your mind after receipt. You can cancel via ${u}, by emailing ${e}, or with the model form at the bottom of this email.`,
    links: 'Terms and privacy', bye: 'Merci, and cheers!',
    test: 'This is a test order: nothing was charged.',
  },
};

// Wettelijk modelformulier voor herroeping (bijlage bij de Consumentenrichtlijn), met onze gegevens ingevuld
const modelForm = () => [
  'Modelformulier voor herroeping',
  '(dit formulier alleen invullen en terugzenden als u de overeenkomst wilt herroepen)',
  `— Aan: ${SHOP.name}, ${SHOP.street}, ${SHOP.postal} ${SHOP.city}, ${SHOP.email}`,
  '— Ik/Wij* deel/delen* u hierbij mede dat ik/wij* onze overeenkomst betreffende de verkoop van de volgende goederen herroep/herroepen*:',
  '— Besteld op*/Ontvangen op*:',
  '— Naam/Namen consument(en):',
  '— Adres consument(en):',
  '— Handtekening van consument(en) (alleen wanneer dit formulier op papier wordt ingediend):',
  '— Datum:',
  '* Doorhalen wat niet van toepassing is.',
];

// Gegevens van de bestelling uit de Mollie-betaling (metadata, gezet door checkout.js)
export function orderFrom(p) {
  const m = p.metadata || {};
  const [subtotal, disc, ship, total] = String(m.bedragen || '').split('/').map(Number);
  const items = String(m.items || '').split(',').filter(Boolean).map(x => {
    const [id, q] = x.split(':'); const pr = PRODUCTS[id];
    return { id, q: Number(q) || 0, name: pr ? pr.name : id, cents: pr ? pr.cents : 0 };
  });
  return {
    id: p.id, test: p.mode === 'test', method: p.method || '', paidAt: p.paidAt || p.createdAt || '',
    order: String(m.order || ''), lang: m.taal === 'en' ? 'en' : 'nl', ship: m.bezorging || 'pickup', code: m.code || '',
    newsletter: m.nieuwsbrief === 'ja', email: m.email || '', name: m.naam || '', first: m.voornaam || m.naam || '', tel: m.tel || m.telefoon || '', address: m.adres || '',
    items, subtotal: subtotal || 0, disc: disc || 0, shipC: ship || 0, total: Number.isFinite(total) ? total : Math.round(Number(p.amount && p.amount.value) * 100),
  };
}

const row = (a, b, strong) => `<tr><td style="padding:6px 0;${strong ? 'font-weight:bold;' : ''}">${a}</td><td style="padding:6px 0;text-align:right;white-space:nowrap;${strong ? 'font-weight:bold;' : ''}">${b}</td></tr>`;
const wrap = (inner, origin) => `<!doctype html><html><body style="margin:0;background:#fdfcf9;"><div style="max-width:560px;margin:0 auto;padding:28px 20px;font-family:Georgia,'Times New Roman',serif;font-size:16px;line-height:1.55;color:#163531;">${origin ? `<p style="text-align:center;margin:0 0 24px;"><img src="${esc(origin)}/img/mail-logo.png" width="96" height="82" alt="Lolo Vins" style="display:inline-block;border:0;"></p>` : ''}${inner}</div></body></html>`;
const footer = () => `<p style="margin-top:28px;font-size:13px;color:#6b665e;">${esc(SHOP.name)} · ${esc(SHOP.street)}, ${esc(SHOP.postal)} ${esc(SHOP.city)} · KvK ${esc(SHOP.kvk)} · btw ${esc(SHOP.vat)} · <a href="mailto:${esc(SHOP.email)}" style="color:#163531;">${esc(SHOP.email)}</a></p>`;

function amounts(o, t) {
  const vat = Math.round(o.total * 21 / 121);
  return [
    [t.subtotal, eur(o.subtotal)],
    ...(o.disc ? [[t.discount(o.code), '− ' + eur(o.disc)]] : []),
    [t.shipping, o.shipC ? eur(o.shipC) : t.free],
    [t.total, eur(o.total), true],
    [t.vat, eur(vat)],
  ];
}

export function customerMail(o, origin) {
  const t = T[o.lang];
  const withdrawUrl = origin + '/#withdraw';
  const lines = o.items.map(i => [`${i.q}× ${i.name}`, eur(i.cents * i.q)]);
  const sums = amounts(o, t);
  const shipTxt = t.ship[o.ship] || t.ship.pickup;
  const html = wrap(
    (o.test ? `<p style="background:#fff3cd;padding:8px 12px;">${esc(t.test)}</p>` : '')
    + `<p>${esc(t.hi(o.first))}</p><p>${esc(t.thanks(eur(o.total)))}</p>`
    + `<p><b>${esc(t.order)}:</b> ${esc(o.order)}${o.paidAt ? `<br><b>${esc(t.date)}:</b> ${esc(dateOf(o.paidAt, o.lang))}` : ''}${o.method ? `<br><b>${esc(t.paidWith)}:</b> ${esc(methodName(o.method))}` : ''}</p>`
    + `<table style="width:100%;border-collapse:collapse;border-top:1px solid #d9d4ca;border-bottom:1px solid #d9d4ca;margin:16px 0;">${lines.map(l => row(esc(l[0]), esc(l[1]))).join('')}</table>`
    + `<table style="width:100%;border-collapse:collapse;">${sums.map(s => row(esc(s[0]), esc(s[1]), s[2])).join('')}</table>`
    + `<p style="margin-top:20px;"><b>${esc(t.shipping)}:</b> ${esc(shipTxt)}</p>`
    + (o.ship !== 'pickup' && o.address ? `<p><b>${esc(t.address)}:</b> ${esc(o.address)}</p>` : '')
    + `<p>${esc(t.age)}</p>`
    + `<p><b>${esc(t.withdrawH)}:</b> ${esc(t.withdraw('__W__', SHOP.email)).replace('__W__', `<a href="${esc(withdrawUrl)}" style="color:#163531;">${esc(withdrawUrl)}</a>`)}</p>`
    + `<p>${esc(t.links)}: <a href="${esc(origin)}/#terms" style="color:#163531;">${esc(origin)}/#terms</a> · <a href="${esc(origin)}/#privacy" style="color:#163531;">${esc(origin)}/#privacy</a></p>`
    + `<p style="margin-top:24px;">${esc(t.bye)}<br>Laurens van der Linden<br>${esc(SHOP.name)}</p>`
    + footer()
    + `<div style="margin-top:28px;padding:14px;border:1px solid #d9d4ca;font-size:13px;">${modelForm().map(l => `<p style="margin:4px 0;">${esc(l)}</p>`).join('')}</div>`,
    origin
  );
  const text = [
    ...(o.test ? [t.test, ''] : []),
    t.hi(o.first), '', t.thanks(eur(o.total)), '', `${t.order}: ${o.order}`, ...(o.paidAt ? [`${t.date}: ${dateOf(o.paidAt, o.lang)}`] : []), ...(o.method ? [`${t.paidWith}: ${methodName(o.method)}`] : []), '',
    ...lines.map(l => `${l[0]}  ${l[1]}`), '',
    ...sums.map(s => `${s[0]}: ${s[1]}`), '',
    `${t.shipping}: ${shipTxt}`,
    ...(o.ship !== 'pickup' && o.address ? [`${t.address}: ${o.address}`] : []),
    t.age, '', `${t.withdrawH}: ${t.withdraw(withdrawUrl, SHOP.email)}`, `${t.links}: ${origin}/#terms · ${origin}/#privacy`, '',
    t.bye, 'Laurens van der Linden', SHOP.name, '',
    `${SHOP.name} · ${SHOP.street}, ${SHOP.postal} ${SHOP.city} · KvK ${SHOP.kvk} · btw ${SHOP.vat} · ${SHOP.email}`, '',
    ...modelForm(),
  ].join('\n');
  return { to: o.email, replyTo: SHOP.email, subject: (o.test ? '[TEST] ' : '') + t.subject(o.order), html, text, key: `${o.id}-klant`, tag: 'orderbevestiging' };
}

const SHIP_NL = { pickup: 'Ophalen', bike: 'Bezorgen in Rotterdam', post: 'Verzenden' };
export function shopMail(o, env) {
  const t = T.nl;
  const facts = [
    ['Klant', o.name], ['E-mail', o.email], ['Telefoon', o.tel],
    ['Bezorging', SHIP_NL[o.ship] || o.ship], ...(o.ship !== 'pickup' ? [['Adres', o.address]] : []),
    ['Kortingscode', o.code || '—'], ['Nieuwsbrief', o.newsletter ? 'ja, graag aanmelden' : 'nee'],
    ['Taal', o.lang === 'en' ? 'Engels' : 'Nederlands'], ['Betaald met', methodName(o.method) || '—'], ['Mollie', o.id],
  ];
  const lines = o.items.map(i => [`${i.q}× ${i.name}`, eur(i.cents * i.q)]);
  const sums = amounts(o, t);
  const subject = `${o.test ? '[TEST] ' : ''}Nieuwe bestelling ${o.order}: ${eur(o.total)}, ${(SHIP_NL[o.ship] || o.ship).toLowerCase()}`;
  const html = wrap(
    (o.test ? `<p style="background:#fff3cd;padding:8px 12px;">Testbestelling (Mollie testmodus): er is niets betaald.</p>` : '')
    + `<p><b>${esc(o.order)}</b> is betaald.</p>`
    + `<table style="width:100%;border-collapse:collapse;margin:12px 0;">${facts.map(f => row(esc(f[0]), esc(f[1]))).join('')}</table>`
    + `<table style="width:100%;border-collapse:collapse;border-top:1px solid #d9d4ca;border-bottom:1px solid #d9d4ca;margin:16px 0;">${lines.map(l => row(esc(l[0]), esc(l[1]))).join('')}</table>`
    + `<table style="width:100%;border-collapse:collapse;">${sums.map(s => row(esc(s[0]), esc(s[1]), s[2])).join('')}</table>`
    + `<p style="margin-top:20px;font-size:13px;color:#6b665e;">Beantwoorden gaat rechtstreeks naar de klant.</p>`
  );
  const text = [
    ...(o.test ? ['Testbestelling (Mollie testmodus): er is niets betaald.', ''] : []),
    `${o.order} is betaald.`, '', ...facts.map(f => `${f[0]}: ${f[1]}`), '', ...lines.map(l => `${l[0]}  ${l[1]}`), '', ...sums.map(s => `${s[0]}: ${s[1]}`),
  ].join('\n');
  return { to: env.SHOP_EMAIL || SHOP.email, replyTo: o.email || SHOP.email, subject, html, text, key: `${o.id}-shop`, tag: 'bestelmelding' };
}
