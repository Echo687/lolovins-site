// Limiet op het aantal verzoeken per bezoeker (Launch-Check SEC-018).
// We bewaren geen IP-adres: alleen een HMAC (sleutel = geheime Mollie-sleutel) van soort verzoek,
// tijdvak en IP, met een teller. Een regel verloopt na het tijdvak (hooguit 10 minuten) en wordt bij het
// volgende verzoek en bij de dagelijkse opruiming (purgeOld) gewist.
// Zonder database of bij een databasefout laten we het verzoek door (de winkel blijft werken).
const enc = new TextEncoder();
let tableReady = null;
let hmacKey = null, hmacFor = null;

async function mac(secret, text) {
  if (!hmacKey || hmacFor !== secret) {
    hmacKey = await crypto.subtle.importKey('raw', enc.encode(secret || 'lolovins-rate'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    hmacFor = secret;
  }
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', hmacKey, enc.encode(text)));
  return [...sig.slice(0, 16)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// true = te veel verzoeken in dit tijdvak
export async function tooMany(env, request, kind, max, windowSec) {
  if (!env.DB || !(max > 0)) return false;
  const ip = request.headers.get('CF-Connecting-IP') || '';
  if (!ip) return false;
  const now = Math.floor(Date.now() / 1000);
  const slot = Math.floor(now / windowSec);
  try {
    if (!tableReady) tableReady = env.DB.prepare('CREATE TABLE IF NOT EXISTS rate_limits (k TEXT PRIMARY KEY, n INTEGER NOT NULL, exp INTEGER NOT NULL)').run();
    await tableReady;
    const k = await mac(env.MOLLIE_API_KEY || '', `${kind}|${slot}|${ip}`);
    const row = await env.DB.prepare('INSERT INTO rate_limits (k, n, exp) VALUES (?1, 1, ?2) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n')
      .bind(k, (slot + 1) * windowSec).first();
    // Verlopen tellers direct wissen (de privacyverklaring belooft: verloopt na 10 minuten en wordt daarna gewist).
    await env.DB.prepare('DELETE FROM rate_limits WHERE exp < ?1').bind(now).run();
    return !!row && row.n > max;
  } catch (e) {
    tableReady = null;
    console.error('rate limit', e && e.message);
    return false;
  }
}

// Standaardlimieten; per omgeving aan te passen met RATE_CHECKOUT, RATE_STATUS en RATE_WEBHOOK.
export const LIMITS = {
  checkout: env => [Number(env.RATE_CHECKOUT || 10), 600],  // 10 betaalpogingen per 10 minuten
  status: env => [Number(env.RATE_STATUS || 60), 60],       // 60 statusvragen per minuut
  webhook: env => [Number(env.RATE_WEBHOOK || 120), 60],    // 120 meldingen per minuut
};
