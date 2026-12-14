// GET /api/beheer/orders — bestellingen voor de beheerpagina (alleen met geldige Cloudflare Access-login)
import { admin } from '../_access.js';
import { hasDb, listOrders, maybePurge } from '../_db.js';
import { mailReady } from '../_mail.js';
import { json, fail } from '../_mollie.js';

export async function onRequestGet({ request, env, waitUntil }) {
  const a = await admin(request, env);
  if (a.error) return fail(a.error, a.error === 'notready' ? 503 : a.error === 'forbidden' ? 403 : 401);
  if (!hasDb(env)) return fail('nodb', 503);
  if (waitUntil) waitUntil(maybePurge(env));
  return json({ ok: true, email: a.email, mail: mailReady(env), orders: await listOrders(env) });
}
