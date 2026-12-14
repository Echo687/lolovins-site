// Afmeldlinks voor de nieuwsbrief. Het e-mailadres staat versleuteld (AES-GCM) in de link,
// zodat er geen persoonsgegevens leesbaar in een adres staan. De sleutel staat in de database (meta).
import { hasDb, secretKey, normEmail } from './_db.js';

const b64u = a => btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const ub64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));

async function aes(env) {
  const hex = await secretKey(env, 'unsub_key');
  const raw = Uint8Array.from(hex.match(/../g).map(h => parseInt(h, 16)));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function unsubUrl(env, origin, email, lang) {
  if (!hasDb(env)) return '';
  const k = await aes(env);
  const iv = new Uint8Array(12); crypto.getRandomValues(iv);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(normEmail(email))));
  const tok = new Uint8Array(12 + ct.length); tok.set(iv); tok.set(ct, 12);
  return `${origin}/api/afmelden?t=${b64u(tok)}${lang === 'en' ? '&l=en' : ''}`;
}

export async function readToken(env, t) {
  try {
    const s = String(t || '');
    if (!/^[A-Za-z0-9_-]{40,400}$/.test(s) || !hasDb(env)) return null;
    const b = ub64u(s);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, await aes(env), b.slice(12));
    const e = new TextDecoder().decode(pt);
    return /^[^\s@]+@[^\s@]+$/.test(e) ? e : null;
  } catch (e) { return null; }
}
