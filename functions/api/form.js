// POST /api/form — de formulieren op de site: nieuwsbrief, wijnabonnement, horeca en annuleren (herroeping).
// Bewaart de aanvraag in D1 (zichtbaar op /beheer) en mailt via Lettermint een bevestiging naar de klant
// en een melding naar Lolo Vins. Zonder database én zonder mail: 503 "notready" (de site valt dan terug op een mailtje).
import { json, fail } from './_mollie.js';
import { tooMany } from './_rate.js';
import { hasDb, saveForm, getOrder, normEmail, resubscribe, maybePurge } from './_db.js';
import { unsubUrl } from './_unsub.js';
import { mailReady, sendMail } from './_mail.js';
import { KINDS, customerFormMail, shopFormMail } from './_forms.js';

const MAX_BODY = 4000;
const str = (v, max) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
const okEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 120;
const rnd = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(b => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 31]).join(''); };
async function sha(s) { const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(d)].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join(''); }

export async function onRequestPost({ request, env, waitUntil }) {
  const origin = new URL(request.url).origin;
  if (request.headers.get('Origin') !== origin) return fail('origin', 403);
  if (!(request.headers.get('Content-Type') || '').includes('application/json')) return fail('type', 415);
  const db = hasDb(env), mail = mailReady(env);
  if (!db && !mail) return fail('notready', 503);
  let b;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return fail('size', 413);
    b = JSON.parse(raw);
  } catch (e) { return fail('input'); }
  if (!b || typeof b !== 'object' || !KINDS.includes(b.kind)) return fail('input');
  if (await tooMany(env, request, 'form', Number(env.RATE_FORM || 10), 600)) return fail('busy', 429);

  const kind = b.kind, lang = b.lang === 'en' ? 'en' : 'nl';
  const email = str(b.email, 120).toLowerCase();
  if (!okEmail(email)) return fail('email');
  let data = {}, name = '';
  if (kind === 'subscription') {
    data = { name: str(b.name, 80), city: str(b.city, 60), box: str(b.box, 60), pref: str(b.pref, 60), note: str(b.note, 500) };
    if (!data.name || !data.city || b.adult !== true) return fail('input');
    name = data.name;
  } else if (kind === 'horeca') {
    const ints = Array.isArray(b.interests) ? b.interests.slice(0, 8).map(x => str(x, 40)).filter(Boolean) : [];
    data = { venue: str(b.venue, 80), city: str(b.city, 60), name: str(b.name, 80), tel: str(b.tel, 25), interests: ints };
    if (!data.venue || !data.name) return fail('input');
    name = data.name;
  } else if (kind === 'withdraw') {
    data = { order: str(b.order, 40).toUpperCase(), items: str(b.items, 500) };
    if (!data.order) return fail('input');
  }

  const at = new Date().toISOString();
  const d = at.slice(2, 10).replace(/-/g, '');
  const f = { id: `F-${d}-${rnd(4)}`, kind, at, lang, email, name, data, order: kind === 'withdraw' ? data.order : null, emailKey: await sha(normEmail(email)) };

  let saved = false;
  if (db) {
    try { await saveForm(env, f); saved = true; } catch (e) { console.error('form save failed', e && e.message); }
  }
  if (db && kind === 'newsletter') {
    // nieuwe aanmelding = nieuwe toestemming: van de afmeldlijst af, en een afmeldlink in de welkomstmail
    try { await resubscribe(env, email); f.unsubUrl = await unsubUrl(env, origin, email, lang); } catch (e) { console.error('unsub link failed', e && e.message); }
  }
  if (db && waitUntil) waitUntil(maybePurge(env));
  // annulering: kijken of de bestelling bekend is (alleen voor de melding aan Lolo Vins, niet voor de klant)
  const extra = [];
  if (kind === 'withdraw' && db) {
    try {
      const o = await getOrder(env, data.order);
      extra.push(['Bestelling in beheer', o ? `gevonden (${o.status}${normEmail(o.email) === email ? ', e-mail klopt' : ', ander e-mailadres: ' + o.email})` : 'niet gevonden — controleer het nummer']);
    } catch (e) { /* geen database */ }
  }
  let sent = false;
  if (mail) {
    try {
      const c = await sendMail(env, customerFormMail(f, origin));
      // nieuwsbrief: geen melding aan Lolo Vins (staat op /beheer); de rest wel
      const s = kind === 'newsletter' ? { ok: true } : await sendMail(env, shopFormMail(f, env, extra));
      sent = c.ok;
      if (!c.ok || !s.ok) console.error('form mail failed', c.status, s.status);
    } catch (e) { console.error('form mail error', e && e.message); }
  }
  if (!saved && !sent) return fail('notready', 503);
  return json({ ok: true, id: f.id, at, mail: sent });
}
