// POST /api/beheer/purge — nu opruimen volgens de bewaartermijnen (gebeurt ook vanzelf, hooguit één keer per dag).
// {asOf} (een latere datum) werkt alleen in de testomgeving (PURGE_TEST=yes).
import { admin } from '../_access.js';
import { hasDb, purgeOld, purgeInfo } from '../_db.js';
import { json, fail } from '../_mollie.js';

export async function onRequestPost({ request, env }) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) return fail('origin', 403);
  const a = await admin(request, env);
  if (a.error) return fail(a.error, a.error === 'notready' ? 503 : a.error === 'forbidden' ? 403 : 401);
  if (!hasDb(env)) return fail('nodb', 503);
  let b = {};
  try { b = await request.json(); } catch (e) { /* geen body */ }
  let asOf = Date.now();
  if (b && b.asOf && env.PURGE_TEST === 'yes') { const t = Date.parse(b.asOf); if (Number.isFinite(t)) asOf = t; }
  const removed = await purgeOld(env, asOf);
  return json({ ok: true, removed, ...(await purgeInfo(env)) });
}
