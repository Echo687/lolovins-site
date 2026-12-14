// GET /api/status?id=tr_... — status van een betaling, rechtstreeks bij Mollie opgevraagd.
// Geeft alleen status, bestelnummer en bedrag terug: geen persoonsgegevens.
import { mollieKey, json, fail, mollie } from './_mollie.js';
import { mailReady } from './_mail.js';
import { tooMany, LIMITS } from './_rate.js';

export async function onRequestGet({ request, env }) {
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!/^tr_[A-Za-z0-9]{4,40}$/.test(id)) return fail('input');
  const key = mollieKey(env);
  if (!key) return fail('notready', 503);
  if (await tooMany(env, request, 'status', ...LIMITS.status(env))) return fail('busy', 429);
  const r = await mollie(env, key, 'GET', '/payments/' + id);
  if (r.status === 404) return fail('notfound', 404);
  if (!r.ok || !r.data) { console.error('mollie status failed', r.status); return fail('payment', 502); }
  const m = r.data.metadata || {};
  return json({ ok: true, status: r.data.status, order: typeof m.order === 'string' ? m.order : '', amount: r.data.amount ? r.data.amount.value : '', test: r.data.mode === 'test', mail: mailReady(env) });
}
