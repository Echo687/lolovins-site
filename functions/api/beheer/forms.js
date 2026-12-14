// GET /api/beheer/forms — inzendingen van de formulieren voor de beheerpagina (alleen met geldige Cloudflare Access-login)
import { admin } from '../_access.js';
import { hasDb, listForms } from '../_db.js';
import { json, fail } from '../_mollie.js';

export async function onRequestGet({ request, env }) {
  const a = await admin(request, env);
  if (a.error) return fail(a.error, a.error === 'notready' ? 503 : a.error === 'forbidden' ? 403 : 401);
  if (!hasDb(env)) return fail('nodb', 503);
  return json({ ok: true, forms: await listForms(env) });
}
