// POST /api/beheer/status — status van een bestelling zetten en de klant mailen
// { order, status: klaar | onderweg | verzonden | afgerond, carrier?: postnl | dpd, tracking?, note? }
import { admin } from '../_access.js';
import { hasDb, getOrder, setStatus } from '../_db.js';
import { mailReady, sendMail, statusMail, CARRIERS } from '../_mail.js';
import { json, fail } from '../_mollie.js';

const STATUSES = ['klaar', 'onderweg', 'verzonden', 'afgerond'];
const clean = (v, max) => typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max) : '';

export async function onRequestPost({ request, env }) {
  const origin = new URL(request.url).origin;
  if (request.headers.get('Origin') !== origin) return fail('origin', 403);
  if (!(request.headers.get('Content-Type') || '').includes('application/json')) return fail('type', 415);
  const a = await admin(request, env);
  if (a.error) return fail(a.error, a.error === 'notready' ? 503 : a.error === 'forbidden' ? 403 : 401);
  if (!hasDb(env)) return fail('nodb', 503);
  let b;
  try { const raw = await request.text(); if (raw.length > 4000) return fail('size', 413); b = JSON.parse(raw); } catch (e) { return fail('input'); }
  const orderNo = clean(b && b.order, 30), status = clean(b && b.status, 20), note = clean(b && b.note, 1000);
  if (!/^LV-\d{6}-[A-Z0-9]{4}$/.test(orderNo) || !STATUSES.includes(status)) return fail('input');
  let carrier = null, tracking = null;
  if (status === 'verzonden') {
    carrier = clean(b.carrier, 10);
    tracking = clean(b.tracking, 40).replace(/\s+/g, '').toUpperCase();
    if (!CARRIERS[carrier] || !/^[A-Z0-9]{8,35}$/.test(tracking)) return fail('tracking');
  }
  const o = await getOrder(env, orderNo);
  if (!o) return fail('notfound', 404);
  let mailed = false;
  if (status !== 'afgerond') {
    if (!mailReady(env)) return fail('mail_notready', 503);
    if (!o.email) return fail('noemail');
    const s = await sendMail(env, statusMail(o, status, { carrier, tracking, note }, origin));
    if (!s.ok) { console.error('status mail failed', s.status); return fail('mail', 502); }
    mailed = true;
  }
  const u = await setStatus(env, orderNo, status, { carrier, tracking, by: a.email, mail: mailed, note });
  return json({ ok: true, order: u });
}
