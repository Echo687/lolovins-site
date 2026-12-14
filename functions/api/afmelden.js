// /api/afmelden?t=… — afmelden voor de nieuwsbrief via de link in de mail.
// GET toont alleen een bevestigingsknop (mailscanners die links openen melden dus niemand af);
// POST meldt af. Ook "one-click" (RFC 8058): POST op dezelfde link met List-Unsubscribe=One-Click.
import { hasDb, unsubscribe } from './_db.js';
import { readToken } from './_unsub.js';
import { tooMany } from './_rate.js';
import { SHOP } from './_catalog.js';

const T = {
  nl: {
    title: 'Afmelden voor de nieuwsbrief', ask: e => `Wil je ${e} afmelden voor de nieuwsbrief van Lolo Vins?`, btn: 'Ja, meld me af',
    done: 'Je bent afgemeld. Je krijgt geen nieuwsbrief meer van ons.',
    after: 'We bewaren alleen je e-mailadres op onze afmeldlijst, zodat je geen mail meer van ons krijgt. Wil je je later weer aanmelden, dan kan dat op de site.',
    bad: e => `Deze afmeldlink klopt niet. Mail ons op ${e}, dan halen we je van de lijst.`,
    busy: 'Te veel pogingen achter elkaar. Probeer het over een paar minuten opnieuw.',
    off: e => `Afmelden lukt nu even niet. Mail ons op ${e}, dan halen we je van de lijst.`, home: 'Naar de webshop',
  },
  en: {
    title: 'Unsubscribe from the newsletter', ask: e => `Do you want to unsubscribe ${e} from the Lolo Vins newsletter?`, btn: 'Yes, unsubscribe me',
    done: "You're unsubscribed. You won't get our newsletter any more.",
    after: 'We only keep your email address on our unsubscribe list, so you get no more emails from us. You can sign up again on the site at any time.',
    bad: e => `This unsubscribe link is not valid. Email us at ${e} and we will take you off the list.`,
    busy: 'Too many attempts in a row. Please try again in a few minutes.',
    off: e => `Unsubscribing does not work right now. Email us at ${e} and we will take you off the list.`, home: 'Go to the webshop',
  },
};
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const mask = e => { const [u, d] = String(e).split('@'); return `${u.slice(0, 1)}${'•'.repeat(Math.max(2, Math.min(6, u.length - 1)))}@${d}`; };

function page(lang, title, body, status = 200) {
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} · Lolo Vins</title>
<style>body{margin:0;background:#fdfcf9;color:#163531;font:18px/1.55 Georgia,'Times New Roman',serif}main{max-width:520px;margin:0 auto;padding:56px 24px}h1{font-weight:400;font-size:28px;margin:0 0 18px}p{margin:0 0 16px}button{font:inherit;background:#163531;color:#fdfcf9;border:0;padding:12px 22px;cursor:pointer;min-height:44px}button:focus-visible,a:focus-visible{outline:2px solid #163531;outline-offset:3px}a{color:#163531}.small{font-size:15px;color:#5f5a52}</style></head>
<body><main><h1>${esc(title)}</h1>${body}<p class="small"><a href="/">${esc(T[lang].home)}</a></p></main></body></html>`;
  return new Response(html, { status, headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow',
    'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  } });
}

const langOf = u => (u.searchParams.get('l') === 'en' ? 'en' : 'nl');

export async function onRequestGet({ request, env }) {
  const u = new URL(request.url), lang = langOf(u), t = T[lang];
  if (!hasDb(env)) return page(lang, t.title, `<p>${esc(t.off(SHOP.email))}</p>`, 503);
  if (await tooMany(env, request, 'unsub', 30, 600)) return page(lang, t.title, `<p>${esc(t.busy)}</p>`, 429);
  const tok = u.searchParams.get('t') || '';
  const email = await readToken(env, tok);
  if (!email) return page(lang, t.title, `<p>${esc(t.bad(SHOP.email))}</p>`, 400);
  return page(lang, t.title, `<p>${esc(t.ask(mask(email)))}</p><form method="post" action="/api/afmelden?t=${esc(tok)}${lang === 'en' ? '&amp;l=en' : ''}"><p><button type="submit">${esc(t.btn)}</button></p></form>`);
}

export async function onRequestPost({ request, env }) {
  const u = new URL(request.url), lang = langOf(u), t = T[lang];
  if (!hasDb(env)) return page(lang, t.title, `<p>${esc(t.off(SHOP.email))}</p>`, 503);
  if (await tooMany(env, request, 'unsub', 30, 600)) return page(lang, t.title, `<p>${esc(t.busy)}</p>`, 429);
  let tok = u.searchParams.get('t') || '';
  if (!tok && (request.headers.get('Content-Type') || '').includes('application/x-www-form-urlencoded')) {
    try { const f = await request.formData(); tok = String(f.get('t') || ''); } catch (e) { /* leeg */ }
  }
  const email = await readToken(env, tok);
  if (!email) return page(lang, t.title, `<p>${esc(t.bad(SHOP.email))}</p>`, 400);
  try { await unsubscribe(env, email); } catch (e) {
    console.error('unsubscribe failed', e && e.message);
    return page(lang, t.title, `<p>${esc(t.off(SHOP.email))}</p>`, 503);
  }
  return page(lang, t.title, `<p>${esc(t.done)}</p><p class="small">${esc(t.after)}</p>`);
}
