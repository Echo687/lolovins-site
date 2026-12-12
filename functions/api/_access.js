// Toegang tot de beheerpagina. Cloudflare Access zet bij een geldige login een ondertekend JWT
// (header Cf-Access-Jwt-Assertion, of cookie CF_Authorization). De server controleert dat JWT zelf,
// zodat de beheer-API ook dicht blijft als Access ooit verkeerd staat ("fail closed").
// Instellen in Cloudflare (Text):
//   ACCESS_TEAM_DOMAIN  bijvoorbeeld lolovins.cloudflareaccess.com
//   ACCESS_AUD          de "Application Audience (AUD) Tag" van de Access-applicatie
//   ADMIN_EMAILS        e-mailadres(sen) die mogen beheren, gescheiden door komma's
// ACCESS_CERTS_URL is alleen voor lokaal testen.

let certs = { url: '', at: 0, keys: [] };

const b64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), c => c.charCodeAt(0));
const dec = s => JSON.parse(new TextDecoder().decode(b64u(s)));

async function keysFor(url, fresh = false) {
  if (!fresh && certs.url === url && Date.now() - certs.at < 3600e3 && certs.keys.length) return certs.keys;
  const r = await fetch(url);
  if (!r.ok) throw new Error('certs ' + r.status);
  const j = await r.json();
  certs = { url, at: Date.now(), keys: j.keys || [] };
  return certs.keys;
}

function tokenFrom(request) {
  const h = request.headers.get('Cf-Access-Jwt-Assertion');
  if (h) return h;
  const m = (request.headers.get('Cookie') || '').match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
  return m ? m[1] : '';
}

// { email } bij een geldige beheerder, anders { error: 'notready' | 'auth' | 'forbidden' }
export async function admin(request, env) {
  const team = String(env.ACCESS_TEAM_DOMAIN || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
  const aud = String(env.ACCESS_AUD || '').trim();
  const allowed = String(env.ADMIN_EMAILS || '').toLowerCase().split(/[\s,;]+/).filter(Boolean);
  if (!team || !aud || !allowed.length) return { error: 'notready' };
  const jwt = tokenFrom(request);
  const parts = jwt.split('.');
  if (parts.length !== 3) return { error: 'auth' };
  try {
    const head = dec(parts[0]), body = dec(parts[1]);
    if (head.alg !== 'RS256') return { error: 'auth' };
    const certUrl = env.ACCESS_CERTS_URL || `https://${team}/cdn-cgi/access/certs`;
    let jwk = (await keysFor(certUrl)).find(k => k.kid === head.kid);
    // Cloudflare wisselt de sleutels af en toe: onbekende sleutel → één keer vers ophalen
    if (!jwk) jwk = (await keysFor(certUrl, true)).find(k => k.kid === head.kid);
    if (!jwk) return { error: 'auth' };
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64u(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
    if (!ok) return { error: 'auth' };
    const now = Math.floor(Date.now() / 1000);
    const auds = Array.isArray(body.aud) ? body.aud : [body.aud];
    if (!auds.includes(aud) || !(body.exp > now) || (body.nbf && body.nbf > now + 60) || body.iss !== `https://${team}`) return { error: 'auth' };
    const email = String(body.email || '').toLowerCase();
    if (!allowed.includes(email)) return { error: 'forbidden' };
    return { email };
  } catch (e) {
    console.error('access check failed', e && e.message);
    return { error: 'auth' };
  }
}
