// POST /api/adres — zoekt straat en plaats bij postcode + huisnummer (Launch-Check PRIV-009).
// De browser stuurt postcode en huisnummer in de body naar onze eigen server, niet in een link.
// De server vraagt het op bij PDOK (Kadaster); PDOK ziet zo nooit het IP-adres van de klant.
// We bewaren niets en loggen geen adressen.
import { json, fail } from './_mollie.js';
import { tooMany } from './_rate.js';

const PDOK = 'https://api.pdok.nl/bzk/locatieserver/search/v3_1/free';

export async function onRequestPost({ request, env }) {
  const origin = new URL(request.url).origin;
  if (request.headers.get('Origin') !== origin) return fail('origin', 403);
  if (!(request.headers.get('Content-Type') || '').includes('application/json')) return fail('type', 415);
  let b = null;
  try {
    const raw = await request.text();
    if (raw.length > 200) return fail('size', 413);
    b = JSON.parse(raw);
  } catch (e) { return fail('input'); }
  const pc = String((b && b.pc) || '').replace(/\s/g, '').toUpperCase();
  const nr = String((b && b.nr) || '');
  if (!/^\d{4}[A-Z]{2}$/.test(pc) || !/^\d{1,5}$/.test(nr)) return fail('input');
  if (await tooMany(env, request, 'adres', Number(env.RATE_ADRES || 30), 60)) return fail('busy', 429);
  const q = new URLSearchParams({ q: `postcode:${pc} AND huisnummer:${nr}`, fq: 'type:adres', rows: '1', fl: 'straatnaam,woonplaatsnaam' });
  let doc = null;
  try {
    const r = await fetch((env.PDOK_URL || PDOK) + '?' + q, { signal: AbortSignal.timeout(4000), headers: { Accept: 'application/json' } });
    if (!r.ok) return fail('lookup', 502);
    const j = await r.json();
    doc = j && j.response && j.response.docs && j.response.docs[0];
  } catch (e) { return fail('lookup', 502); }
  if (!doc || !doc.straatnaam || !doc.woonplaatsnaam) return fail('notfound', 404);
  return json({ ok: true, street: String(doc.straatnaam).slice(0, 100), city: String(doc.woonplaatsnaam).slice(0, 60) });
}
