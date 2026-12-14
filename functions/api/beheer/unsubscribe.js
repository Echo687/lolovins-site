// POST /api/beheer/unsubscribe {email} — iemand afmelden voor de nieuwsbrief vanuit /beheer (bijv. na een mail "afmelden").
import { admin } from '../_access.js';
import { hasDb, unsubscribe } from '../_db.js';
import { json, fail } from '../_mollie.js';

export async function onRequestPost({ request, env }) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) return fail('origin', 403);
  const a = await admin(request, env);
  if (a.error) return fail(a.error, a.error === 'notready' ? 503 : a.error === 'forbidden' ? 403 : 401);
  if (!hasDb(env)) return fail('nodb', 503);
  let b;
  try { b = await request.json(); } catch (e) { return fail('input'); }
  const email = String((b && b.email) || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) return fail('email');
  return json({ ok: true, email, ...(await unsubscribe(env, email)) });
}
