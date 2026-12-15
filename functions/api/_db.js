// Bestellingen in Cloudflare D1 (binding "DB"). Zonder binding werkt de winkel gewoon door, alleen zonder
// beheerpagina en zonder "één keer per klant"-controle.
// De tabellen maakt de server zelf aan (CREATE TABLE IF NOT EXISTS), één keer per opstart.

export const hasDb = env => !!(env.DB && typeof env.DB.prepare === 'function');

let ready = null;
export function schema(env) {
  if (!ready) ready = env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS orders (
      order_no TEXT PRIMARY KEY, payment_id TEXT UNIQUE, test INTEGER NOT NULL DEFAULT 0,
      paid_at TEXT, status TEXT NOT NULL DEFAULT 'betaald', ship TEXT, lang TEXT,
      name TEXT, first TEXT, email TEXT, tel TEXT, address TEXT, postcode TEXT,
      items TEXT, subtotal INTEGER, disc INTEGER, ship_cents INTEGER, total INTEGER,
      code TEXT, newsletter INTEGER, method TEXT, carrier TEXT, tracking TEXT,
      updated_at TEXT, history TEXT)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS orders_paid ON orders (paid_at)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS code_uses (
      code TEXT NOT NULL, email TEXT NOT NULL, order_no TEXT, at TEXT, PRIMARY KEY (code, email))`),
  ]).catch(e => { ready = null; throw e; });
  return ready;
}

const now = () => new Date().toISOString();
export const normEmail = e => String(e || '').trim().toLowerCase();

// Bestelling vastleggen bij "betaald" (webhook). Bestaat hij al, dan verandert er niets.
export async function saveOrder(env, o) {
  await schema(env);
  const pc = (String(o.address || '').match(/\b(\d{4}) ?([A-Z]{2})\b/) || []).slice(1).join('');
  const hist = JSON.stringify([{ at: now(), status: 'betaald' }]);
  await env.DB.prepare(`INSERT OR IGNORE INTO orders (order_no, payment_id, test, paid_at, status, ship, lang, name, first, email, tel, address, postcode,
      items, subtotal, disc, ship_cents, total, code, newsletter, method, updated_at, history)
      VALUES (?,?,?,?, 'betaald', ?,?,?,?,?,?,?,?, ?,?,?,?,?, ?,?,?,?,?)`)
    .bind(o.order, o.id, o.test ? 1 : 0, o.paidAt || now(), o.ship, o.lang, o.name, o.first, o.email, o.tel, o.address, pc || null,
      JSON.stringify(o.items), o.subtotal, o.disc, o.shipC, o.total, o.code || null, o.newsletter ? 1 : 0, o.method || null, now(), hist)
    .run();
  if (o.code && o.email) {
    await env.DB.prepare('INSERT OR IGNORE INTO code_uses (code, email, order_no, at) VALUES (?,?,?,?)')
      .bind(o.code, normEmail(o.email), o.order, now()).run();
  }  // nieuwsbrief aangevinkt bij het afrekenen = nieuwe toestemming
  if (o.newsletter && o.email) await resubscribe(env, o.email);
}

// Is deze code al eens gebruikt bij een betaalde bestelling met dit e-mailadres?
export async function codeUsed(env, code, email) {
  await schema(env);
  const r = await env.DB.prepare('SELECT order_no FROM code_uses WHERE code = ? AND email = ?').bind(code, normEmail(email)).first();
  return !!r;
}

const row = r => r && ({
  order: r.order_no, id: r.payment_id, test: !!r.test, paidAt: r.paid_at, status: r.status, ship: r.ship, lang: r.lang,
  name: r.name, first: r.first, email: r.email, tel: r.tel, address: r.address, postcode: r.postcode,
  items: JSON.parse(r.items || '[]'), subtotal: r.subtotal, disc: r.disc, shipC: r.ship_cents, total: r.total,
  code: r.code || '', newsletter: !!r.newsletter, method: r.method || '', carrier: r.carrier || '', tracking: r.tracking || '',
  updatedAt: r.updated_at, history: JSON.parse(r.history || '[]'),
});

export async function listOrders(env, limit = 200) {
  await schema(env);
  const { results } = await env.DB.prepare('SELECT * FROM orders ORDER BY paid_at DESC LIMIT ?').bind(limit).all();
  return results.map(row);
}

export async function getOrder(env, orderNo) {
  await schema(env);
  return row(await env.DB.prepare('SELECT * FROM orders WHERE order_no = ?').bind(orderNo).first());
}

export async function setStatus(env, orderNo, status, { carrier = null, tracking = null, by = '', mail = false, note = '' } = {}) {
  const o = await getOrder(env, orderNo);
  if (!o) return null;
  const hist = o.history.concat([{ at: now(), status, by, mail, ...(note ? { note: note.slice(0, 300) } : {}), ...(tracking ? { carrier, tracking } : {}) }]).slice(-30);
  await env.DB.prepare('UPDATE orders SET status = ?, carrier = COALESCE(?, carrier), tracking = COALESCE(?, tracking), updated_at = ?, history = ? WHERE order_no = ?')
    .bind(status, carrier, tracking, now(), JSON.stringify(hist), orderNo).run();
  return getOrder(env, orderNo);
}

// ---------- formulieren (nieuwsbrief, abonnement, horeca, herroeping) ----------
let formsReady = null;
function formsSchema(env) {
  if (!formsReady) formsReady = env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS forms (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, at TEXT NOT NULL, lang TEXT,
      email TEXT, name TEXT, data TEXT, order_no TEXT)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS forms_at ON forms (at)'),
  ]).catch(e => { formsReady = null; throw e; });
  return formsReady;
}

export async function saveForm(env, f) {
  await formsSchema(env);
  await env.DB.prepare('INSERT OR IGNORE INTO forms (id, kind, at, lang, email, name, data, order_no) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)')
    .bind(f.id, f.kind, f.at, f.lang, f.email || null, f.name || null, JSON.stringify(f.data || {}), f.order || null).run();
}

export async function listForms(env, limit = 200) {
  await formsSchema(env);
  const r = await env.DB.prepare('SELECT * FROM forms ORDER BY at DESC LIMIT ?1').bind(limit).all();
  return (r.results || []).map(x => {
    let data = {};
    try { data = JSON.parse(x.data || '{}'); } catch (e) { /* oude of kapotte regel */ }
    return { id: x.id, kind: x.kind, at: x.at, lang: x.lang, email: x.email, name: x.name, order: x.order_no, data };
  });
}

// ---------- bewaartermijnen, afmeldlijst en sleutels (zie privacyverklaring) ----------
// Bestellingen, facturen, leeftijdsbevestiging en annuleringen 7 jaar; welkomstcode-gebruik en
// aanvragen voor abonnement/horeca 2 jaar; nieuwsbrief tot afmelden (daarna alleen het adres op de afmeldlijst).
export const RETENTION_DAYS = { orders: 7 * 365 + 2, withdraw: 7 * 365 + 2, codes: 2 * 365 + 1, requests: 2 * 365 + 1 };
let metaReady = null;
function metaSchema(env) {
  if (!metaReady) metaReady = env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS unsubscribes (email TEXT PRIMARY KEY, at TEXT NOT NULL)'),
  ]).catch(e => { metaReady = null; throw e; });
  return metaReady;
}

// Ruimt op wat over de bewaartermijn is. asOf = "vandaag" (alleen anders in tests).
export async function purgeOld(env, asOf = Date.now()) {
  await schema(env); await formsSchema(env); await metaSchema(env);
  const cut = d => new Date(asOf - d * 86400000).toISOString();
  const r = await env.DB.batch([
    env.DB.prepare('DELETE FROM orders WHERE paid_at < ?1').bind(cut(RETENTION_DAYS.orders)),
    env.DB.prepare("DELETE FROM forms WHERE kind = 'withdraw' AND at < ?1").bind(cut(RETENTION_DAYS.withdraw)),
    env.DB.prepare("DELETE FROM forms WHERE kind IN ('subscription', 'horeca') AND at < ?1").bind(cut(RETENTION_DAYS.requests)),
    env.DB.prepare('DELETE FROM code_uses WHERE at < ?1').bind(cut(RETENTION_DAYS.codes)),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS rate_limits (k TEXT PRIMARY KEY, n INTEGER NOT NULL, exp INTEGER NOT NULL)'),
    env.DB.prepare('DELETE FROM rate_limits WHERE exp < ?1').bind(Math.floor(asOf / 1000)),
    env.DB.prepare("INSERT INTO meta (k, v) VALUES ('purged_at', ?1) ON CONFLICT(k) DO UPDATE SET v = ?1").bind(new Date().toISOString()),
  ]);
  const n = i => (r[i] && r[i].meta && r[i].meta.changes) || 0;
  return { orders: n(0), withdraw: n(1), requests: n(2), codes: n(3) };
}

// Hooguit één keer per dag opruimen; wordt aangeroepen bij gewone verzoeken (Pages heeft geen geplande taken).
export async function maybePurge(env) {
  try {
    if (!hasDb(env)) return null;
    await metaSchema(env);
    const today = new Date().toISOString().slice(0, 10);
    const r = await env.DB.prepare("INSERT INTO meta (k, v) VALUES ('purge_day', ?1) ON CONFLICT(k) DO UPDATE SET v = ?1 WHERE v <> ?1 RETURNING v").bind(today).first();
    if (!r) return null;
    return await purgeOld(env);
  } catch (e) { console.error('purge failed', e && e.message); return null; }
}

export async function purgeInfo(env) {
  await metaSchema(env);
  const r = await env.DB.prepare("SELECT v FROM meta WHERE k = 'purged_at'").first();
  return { purgedAt: r ? r.v : null, retentionDays: RETENTION_DAYS };
}

// Geheime sleutel voor afmeldlinks: één keer willekeurig gemaakt en in de database bewaard.
export async function secretKey(env, name = 'unsub_key') {
  await metaSchema(env);
  const get = () => env.DB.prepare('SELECT v FROM meta WHERE k = ?1').bind(name).first();
  let r = await get();
  if (r) return r.v;
  const a = new Uint8Array(32); crypto.getRandomValues(a);
  await env.DB.prepare('INSERT OR IGNORE INTO meta (k, v) VALUES (?1, ?2)').bind(name, [...a].map(b => b.toString(16).padStart(2, '0')).join('')).run();
  r = await get();
  return r.v;
}

// Afmelden: adres op de afmeldlijst, aanmeldingen weg, vinkje bij bestellingen uit.
export async function unsubscribe(env, email) {
  const e = normEmail(email);
  await schema(env); await formsSchema(env); await metaSchema(env);
  const r = await env.DB.batch([
    env.DB.prepare('INSERT INTO unsubscribes (email, at) VALUES (?1, ?2) ON CONFLICT(email) DO UPDATE SET at = ?2').bind(e, now()),
    env.DB.prepare("DELETE FROM forms WHERE kind = 'newsletter' AND lower(email) = ?1").bind(e),
    env.DB.prepare('UPDATE orders SET newsletter = 0 WHERE lower(email) = ?1 AND newsletter = 1').bind(e),
  ]);
  return { signups: (r[1].meta && r[1].meta.changes) || 0, orders: (r[2].meta && r[2].meta.changes) || 0 };
}

// Een aanvraag (abonnement of horeca) wissen op verzoek van de klant (privacyverzoek).
// Annuleringen blijven 7 jaar (wettelijke plicht); nieuwsbriefaanmeldingen gaan via unsubscribe().
export const DELETABLE_KINDS = ['subscription', 'horeca'];
export async function deleteForm(env, id) {
  await formsSchema(env);
  const row = await env.DB.prepare('SELECT kind FROM forms WHERE id = ?1').bind(id).first();
  if (!row) return { deleted: 0, kind: null };
  if (!DELETABLE_KINDS.includes(row.kind)) return { deleted: 0, kind: row.kind, refused: true };
  const r = await env.DB.prepare("DELETE FROM forms WHERE id = ?1 AND kind IN ('subscription', 'horeca')").bind(id).run();
  return { deleted: (r.meta && r.meta.changes) || 0, kind: row.kind };
}

// Opnieuw aanmelden (nieuwe toestemming): van de afmeldlijst af.
export async function resubscribe(env, email) {
  await metaSchema(env);
  await env.DB.prepare('DELETE FROM unsubscribes WHERE email = ?1').bind(normEmail(email)).run();
}

export async function isUnsubscribed(env, email) {
  await metaSchema(env);
  return !!(await env.DB.prepare('SELECT 1 FROM unsubscribes WHERE email = ?1').bind(normEmail(email)).first());
}

export async function listUnsubscribes(env, limit = 500) {
  await metaSchema(env);
  const r = await env.DB.prepare('SELECT email, at FROM unsubscribes ORDER BY at DESC LIMIT ?1').bind(limit).all();
  return r.results || [];
}
