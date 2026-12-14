// POST /api/webhook — Mollie meldt hier dat de status van een betaling veranderde (alleen het ID).
// We vertrouwen niets uit het verzoek: de status halen we zelf bij Mollie op.
// Is de betaling betaald, dan gaan de orderbevestiging (klant) en de bestelmelding (shop) de deur uit.
// Daarna zetten we "mail: verzonden" in de metadata van de betaling, zodat er nooit twee keer gemaild wordt;
// Lettermint krijgt bovendien per mail een vaste Idempotency-Key.
import { mollieKey, mollie } from './_mollie.js';
import { mailReady, sendMail, orderFrom, customerMail, shopMail } from './_mail.js';
import { hasDb, saveOrder, maybePurge } from './_db.js';
import { tooMany, LIMITS } from './_rate.js';

const say = (txt, status = 200) => new Response(txt, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } });

export async function onRequestPost({ request, env, waitUntil }) {
  if (waitUntil && hasDb(env)) waitUntil(maybePurge(env));
  let id = '';
  try { const f = await request.formData(); id = String(f.get('id') || ''); } catch (e) { /* geen formulier */ }
  if (!/^tr_[A-Za-z0-9]{4,40}$/.test(id)) return say('ok');
  const key = mollieKey(env);
  if (!key) return say('not ready', 503);
  if (await tooMany(env, request, 'webhook', ...LIMITS.webhook(env))) return say('busy', 429);
  const r = await mollie(env, key, 'GET', '/payments/' + id);
  if (r.status === 404) return say('ok');
  if (!r.ok || !r.data) { console.error('webhook: mollie get failed', r.status); return say('retry', 502); }
  const p = r.data, meta = p.metadata || {};
  if (!(p.status === 'paid' || p.status === 'authorized')) return say('ok');
  if (meta.mail === 'verzonden') return say('ok');
  // mail nog niet ingesteld: 503, dan probeert Mollie het later opnieuw (tot ongeveer een dag)
  if (!mailReady(env)) { console.error('webhook: LETTERMINT_TOKEN ontbreekt'); return say('mail not ready', 503); }
  const o = orderFrom(p);
  // bestelling vastleggen voor de beheerpagina (eerst, zodat een mislukte opslag opnieuw geprobeerd wordt vóór er gemaild is)
  if (hasDb(env)) {
    try { await saveOrder(env, o); } catch (e) { console.error('webhook: save failed', e && e.message); return say('retry', 502); }
  }
  const origin = new URL(request.url).origin;
  const mails = [shopMail(o, env)];
  if (o.email) mails.unshift(customerMail(o, origin));
  for (const m of mails) {
    const s = await sendMail(env, m);
    if (!s.ok) { console.error('webhook: mail failed', m.tag, s.status); return say('retry', 502); }
  }
  const u = await mollie(env, key, 'PATCH', '/payments/' + id, { metadata: { ...meta, mail: 'verzonden' } });
  if (!u.ok) console.error('webhook: metadata patch failed', u.status);
  return say('ok');
}
