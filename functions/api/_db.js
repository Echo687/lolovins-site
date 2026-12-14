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
  }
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
