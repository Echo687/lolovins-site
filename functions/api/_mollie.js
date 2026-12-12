// Gedeelde hulpfuncties voor de betaalserver (Cloudflare Pages Functions).
// Geheimen staan alleen in Cloudflare (Settings → Variables and Secrets), nooit in deze code:
//   MOLLIE_API_KEY  test_... (testmodus) of live_... (pas bij de lancering)
//   ALLOW_LIVE      "yes" pas bij de lancering; zonder deze waarde weigert de server een live-sleutel
//   MOLLIE_API_BASE alleen voor lokaal testen met een nep-Mollie; in Cloudflare niet invullen

export const API = env => (env.MOLLIE_API_BASE || 'https://api.mollie.com/v2').replace(/\/$/, '');

// Welke sleutel mag deze server gebruiken? null = betalen staat (nog) niet aan.
export function mollieKey(env) {
  const k = String(env.MOLLIE_API_KEY || '').trim();
  if (/^test_[A-Za-z0-9]{20,}$/.test(k)) return k;
  if (/^live_[A-Za-z0-9]{20,}$/.test(k) && env.ALLOW_LIVE === 'yes') return k;
  return null;
}
export const isTestKey = k => k.startsWith('test_');

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    },
  });
}

// Algemene foutmelding naar buiten, details alleen in de Cloudflare-logboeken.
export const fail = (code, status = 400) => json({ ok: false, error: code }, status);

export async function mollie(env, key, method, path, body) {
  const r = await fetch(API(env) + path, {
    method,
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await r.json(); } catch (e) { /* lege of geen JSON */ }
  return { ok: r.ok, status: r.status, data };
}

// centen → "12.34" (Mollie wil precies twee decimalen als tekst)
export const money = c => ({ currency: 'EUR', value: (c < 0 ? '-' : '') + (Math.abs(c) / 100).toFixed(2) });
// afronden zoals op de kassabon: .5 weg van nul
export const round = x => Math.sign(x) * Math.round(Math.abs(x));
