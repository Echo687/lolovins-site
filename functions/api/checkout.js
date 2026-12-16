// POST /api/checkout — maakt een Mollie-betaling voor de winkelmand.
// De server rekent prijzen, korting en verzendkosten zelf na met _catalog.js;
// bedragen uit de browser worden alleen vergeleken, nooit gebruikt.
import { PRODUCTS, SHIP_CENTS, FREE_FROM_CENTS, CODES } from './_catalog.js';
import { mollieKey, isTestKey, json, fail, mollie, money, round } from './_mollie.js';
import { hasDb, codeUsed } from './_db.js';
import { tooMany, LIMITS } from './_rate.js';

const MAX_BODY = 8000, MAX_LINES = 30, MAX_QTY = 48, VAT = 21;
const SHIP_TXT = { bike: 'Bezorgen in Rotterdam (fiets)', post: 'Verzenden in Nederland' };

// tekst schoonmaken: geen stuurtekens, spaties samenvoegen, maximale lengte
const str = (v, max) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
const zipOk = z => /^\d{4} ?[A-Za-z]{2}$/.test(z);
const zipFmt = z => z.replace(/\s/g, '').toUpperCase().replace(/^(\d{4})/, '$1 ');
// per fiets bezorgen alleen in Rotterdam: postcode 3011 t/m 3089
const rdam = z => { const n = parseInt(String(z).slice(0, 4), 10); return n >= 3011 && n <= 3089; };
// Nederlands nummer → +31…; anders laten we het veld weg (Mollie wil E.164)
// EU-landen: klanten daarvandaan mogen bestellen (geoblocking-verordening); bezorgen alleen in Nederland of ophalen
const EU = ['AT','BE','BG','CY','CZ','DE','DK','EE','ES','FI','FR','GR','HR','HU','IE','IT','LT','LU','LV','MT','NL','PL','PT','RO','SE','SI','SK'];
const zipAny = z => /^[A-Za-z0-9][A-Za-z0-9 -]{1,9}$/.test(z);
function e164(tel, country = 'NL') {
  let t = tel.replace(/[\s().\-\/]/g, '');
  if (t.startsWith('00')) t = '+' + t.slice(2);
  else if (country === 'NL' && /^0\d{9}$/.test(t)) t = '+31' + t.slice(1);
  return /^\+[1-9]\d{7,14}$/.test(t) ? t : null;
}
function orderId() {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = crypto.getRandomValues(new Uint8Array(4));
  return `LV-${String(d.getUTCFullYear()).slice(2)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${[...r].map(x => abc[x % abc.length]).join('')}`;
}
const vatOf = c => round(c * VAT / (100 + VAT));
const line = (type, description, quantity, unitCents) => {
  const total = unitCents * quantity;
  return { type, description: description.slice(0, 100), quantity, unitPrice: money(unitCents), totalAmount: money(total), vatRate: VAT.toFixed(2), vatAmount: money(vatOf(total)) };
};

export async function onRequestPost({ request, env }) {
  const origin = new URL(request.url).origin;
  // alleen vanaf onze eigen pagina (geen formulieren van andere sites)
  if (request.headers.get('Origin') !== origin) return fail('origin', 403);
  if (!(request.headers.get('Content-Type') || '').includes('application/json')) return fail('type', 415);
  const key = mollieKey(env);
  if (!key) return fail('notready', 503);
  if (await tooMany(env, request, 'checkout', ...LIMITS.checkout(env))) return fail('busy', 429);

  let b;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return fail('size', 413);
    b = JSON.parse(raw);
  } catch (e) { return fail('input'); }
  if (!b || typeof b !== 'object') return fail('input');

  // --- winkelmand ---
  const items = b.items && typeof b.items === 'object' ? Object.entries(b.items) : [];
  if (!items.length || items.length > MAX_LINES) return fail('cart');
  const lines = [];
  for (const [id, q] of items) {
    const p = Object.prototype.hasOwnProperty.call(PRODUCTS, id) ? PRODUCTS[id] : null;
    if (!p || !Number.isInteger(q) || q < 1 || q > MAX_QTY) return fail('cart');
    lines.push({ id, p, q });
  }
  const ship = typeof b.ship === 'string' && Object.prototype.hasOwnProperty.call(SHIP_CENTS, b.ship) ? b.ship : null;
  if (!ship) return fail('ship');
  if (b.adult !== true) return fail('adult');

  // --- klant ---
  const c = b.customer || {};
  const cu = {
    first: str(c.first, 60), last: str(c.last, 60), email: str(c.email, 120), tel: str(c.tel, 25),
    zip: str(c.zip, 8), no: str(c.no, 6), suffix: str(c.suffix, 10), street: str(c.street, 100), city: str(c.city, 60),
  };
  if (!cu.first || !cu.last || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cu.email) || cu.tel.replace(/\D/g, '').length < 6) return fail('name');
  cu.country = String(c.country || 'NL').toUpperCase();
  if (!EU.includes(cu.country)) return fail('addr');
  const nl = cu.country === 'NL';
  if (!cu.street || !/^\d{1,5}$/.test(cu.no) || !(nl ? zipOk(cu.zip) : zipAny(cu.zip)) || !cu.city) return fail('addr');
  // klant buiten Nederland: alleen ophalen, of bezorgen op een Nederlands adres
  if (!nl && ship !== 'pickup' && b.other !== true) return fail('addr_nl');
  let to = null; // ander bezorgadres
  if (ship !== 'pickup' && b.other === true) {
    const s = b.shipTo || {};
    to = { first: str(s.first, 60), last: str(s.last, 60), tel: str(s.tel, 25), zip: str(s.zip, 8), no: str(s.no, 6), suffix: str(s.suffix, 10), street: str(s.street, 100), city: str(s.city, 60) };
    if (!to.first || !to.street || !/^\d{1,5}$/.test(to.no) || !zipOk(to.zip) || !to.city) return fail('addr');
  }
  if (to) to.telCc = cu.country; // telefoonnummer zonder landcode: lees het volgens het land van de klant
  if (ship === 'bike' && !rdam((to || cu).zip)) return fail('bike_zip');

  // --- bedragen (centen) ---
  const subtotal = lines.reduce((a, l) => a + l.p.cents * l.q, 0);
  let code = null, disc = 0;
  if (b.code) {
    code = str(b.code, 20).toUpperCase();
    const k = Object.prototype.hasOwnProperty.call(CODES, code) ? CODES[code] : null;
    if (!k) return fail('code');
    const base = k.bottlesOnly ? lines.filter(l => !l.p.box).reduce((a, l) => a + l.p.cents * l.q, 0) : subtotal;
    if (!base) return fail('code_onlybottles');
    if (k.once && hasDb(env) && await codeUsed(env, code, cu.email)) return fail('code_used');
    // WELKOM10: "één keer per klant" kan pas gecontroleerd worden als er een bestellingenopslag is
    disc = Math.min(base, k.pct ? Math.round(base * k.pct / 100) : k.eurCents);
  }
  const shipC = subtotal >= FREE_FROM_CENTS[ship] ? 0 : SHIP_CENTS[ship];
  const total = subtotal - disc + shipC;
  if (total < 100) return fail('cart');
  // toont de browser een ander totaal (oude pagina)? Dan niet stilletjes iets anders afschrijven.
  if (Number.isInteger(b.total) && b.total !== total) return json({ ok: false, error: 'total', total }, 409);

  // --- Mollie-betaling ---
  const order = orderId();
  const en = b.lang === 'en';
  const mLines = lines.map(l => line('physical', l.p.name, l.q, l.p.cents));
  if (disc) mLines.push(line('discount', 'Korting ' + code, 1, -disc));
  if (shipC) mLines.push(line('shipping_fee', SHIP_TXT[ship], 1, shipC));
  const addr = (a, email) => {
    const cc = a.country || 'NL';
    const o = { givenName: a.first, familyName: a.last || a.first, streetAndNumber: `${a.street} ${a.no}${a.suffix ? ' ' + a.suffix : ''}`, postalCode: cc === 'NL' ? zipFmt(a.zip) : a.zip, city: a.city, country: cc };
    if (email) o.email = email;
    const ph = a.tel && e164(a.tel, a.telCc || cc); if (ph) o.phone = ph;
    return o;
  };
  // metadata: alles wat de mails na betaling nodig hebben (webhook.js); Mollie staat maximaal ongeveer 1 kB toe
  const dest = ship === 'pickup' ? '' : (to ? `${to.first} ${to.last}, ` : '') + (() => { const a = to || cu; return `${a.street} ${a.no}${a.suffix ? ' ' + a.suffix : ''}, ${zipFmt(a.zip)} ${a.city}`; })();
  const meta = {
    order, bezorging: ship, code: code || '', nieuwsbrief: b.newsletter === true ? 'ja' : 'nee', leeftijd18: 'bevestigd', taal: en ? 'en' : 'nl',
    voornaam: cu.first, naam: `${cu.first} ${cu.last}`, email: cu.email, tel: to && to.tel ? `${cu.tel} (bezorging: ${to.tel})` : cu.tel, adres: dest,
    items: lines.map(l => `${l.id}:${l.q}`).join(','), bedragen: `${subtotal}/${disc}/${shipC}/${total}`,
  };
  while (JSON.stringify(meta).length > 960 && meta.adres.length > 40) meta.adres = meta.adres.slice(0, -10);
  if (JSON.stringify(meta).length > 960) return fail('cart');
  const body = {
    amount: money(total),
    description: `Lolo Vins ${order}`,
    redirectUrl: `${origin}/?betaling=wacht#checkout`,
    webhookUrl: `${origin}/api/webhook`,
    locale: en ? 'en_US' : 'nl_NL',
    metadata: meta,
    lines: mLines,
    billingAddress: addr(cu, cu.email),
  };
  if (ship !== 'pickup') body.shippingAddress = to ? addr(to, cu.email) : addr(cu, cu.email);

  let r = await mollie(env, key, 'POST', '/payments', body);
  if (!r.ok && r.status === 422) {
    // Mollie keurt regels of adres af: log het en probeer zonder, met de gegevens in metadata
    console.error('mollie 422', r.data && r.data.field, r.data && r.data.detail);
    const rest = { ...body }; delete rest.lines; delete rest.billingAddress; delete rest.shippingAddress;
    r = await mollie(env, key, 'POST', '/payments', rest);
  }
  if (!r.ok || !r.data || !r.data.id || !r.data._links || !r.data._links.checkout) {
    console.error('mollie create failed', r.status, r.data && r.data.title, r.data && r.data.detail);
    return fail('payment', 502);
  }
  const id = r.data.id;
  // terugkeer-adres met het betaal-ID, zodat de bedankpagina ook werkt als de bank-app een andere browser opent
  const u = await mollie(env, key, 'PATCH', '/payments/' + id, { redirectUrl: `${origin}/?betaling=${id}#checkout` });
  if (!u.ok) console.error('mollie patch redirect failed', u.status);
  return json({ ok: true, id, url: r.data._links.checkout.href, order, total, test: isTestKey(key) });
}

