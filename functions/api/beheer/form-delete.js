// POST /api/beheer/form-delete {id} — een aanvraag voor abonnement of horeca wissen (privacyverzoek van de klant).
// Annuleringen (herroeping) blijven 7 jaar bewaard en worden geweigerd; nieuwsbrief gaat via /api/beheer/unsubscribe.
import { admin } from '../_access.js';
import { hasDb, deleteForm } from '../_db.js';
import { json, fail } from '../_mollie.js';

export async function onRequestPost({ request, env }) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) return fail('origin', 403);
  const a = await admin(request, env);
  if (a.error) return fail(a.error, a.error === 'notready' ? 503 : a.error === 'forbidden' ? 403 : 401);
  if (!hasDb(env)) return fail('nodb', 503);
  let b;
  try { b = await request.json(); } catch (e) { return fail('input'); }
  const id = String((b && b.id) || '').trim();
  if (!/^F-\d{6}-[A-Z0-9]{4}$/.test(id)) return fail('id');
  const r = await deleteForm(env, id);
  if (r.refused) return fail('kind', 409);
  if (!r.deleted) return fail('notfound_form', 404);
  return json({ ok: true, id, kind: r.kind });
}
