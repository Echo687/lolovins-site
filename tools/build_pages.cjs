// Lolo Vins — eigen webadressen per wijn, box, bier en maker.
//
// Maakt van index.html een kopie per adres, met eigen <title>, beschrijving,
// canonical, og-tags, JSON-LD en een <noscript>-versie van de inhoud:
//   /wijn/<slug>/  /box/<slug>/  /bier/<slug>/  /makers/<slug>/, /sitemap.xml, /llms.txt en /.well-known/security.txt
// Het <script> in elke kopie is precies dat van index.html, dus dezelfde CSP-hash.
//
// LET OP: draai dit na ELKE wijziging aan index.html (en zet daarna de hash in _headers),
// anders tonen de kopieën oude tekst of blokkeert de browser hun script.
//
// Gebruik (vanuit de map van de repo, met een lokale server op deze map):
//   python3 /home/claude/perf/serve3.py <repo> 8094 <repo>/_headers &
//   node tools/build_pages.cjs
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const PUP = process.env.PUPPETEER || '/home/claude/perf/lh13/node_modules/puppeteer-core';
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const LOCAL = process.env.LOCAL || 'http://localhost:8094';
const ROOT = path.resolve(__dirname, '..');
const SEGS = ['wijn', 'box', 'bier', 'makers'];

const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const SITE = src.match(/<meta property="og:url" content="([^"]+)">/)[1].replace(/\/$/, '');
const script = src.match(/<script>([\s\S]*?)<\/script>/)[1];
const hash = crypto.createHash('sha256').update(script, 'utf8').digest('base64');
const headers = fs.readFileSync(path.join(ROOT, '_headers'), 'utf8');
if (!headers.includes(`'sha256-${hash}'`)) { console.error(`STOP: _headers heeft niet de hash van index.html (sha256-${hash}).`); process.exit(1); }

const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const eur = n => '€ ' + Number(n).toFixed(2).replace('.', ',');
const cut = (s, n = 155) => { s = String(s || '').trim(); if (s.length <= n) return s; const i = s.lastIndexOf(' ', n - 1); return s.slice(0, i > 60 ? i : n - 1).replace(/[,;:.\s]+$/, '') + '…'; };
function sub(h, re, to) { if (!re.test(h)) throw new Error('niet gevonden in index.html: ' + re); return h.replace(re, to); }

let base = src, PRE = null;
function page({ url, title, desc, ogType, img, imgAlt, ld, body, shop, h1 }) {
  let h = base;
  // de noscript-inhoud telt niet mee als koppen; de view krijgt de h1, net als vt() in de app doet
  body = body.replace(/<h2>/g, '<h3>').replace(/<\/h2>/g, '</h3>').replace(/<h1>/g, '<h2>').replace(/<\/h1>/g, '</h2>');
  if (shop) { // wijn-, bier- en boxpagina's: de winkel staat zonder JavaScript al zichtbaar in de HTML
    h = sub(h, /<div class="view" data-view="shop">/, '<div class="view on" data-view="shop">');
    h = sub(h, /<div class="grid" id="grid"><\/div>/, () => `<div class="grid" id="grid"><!--p-->${PRE.grid}<!--/p--></div>`);
  }
  if (shop) h = sub(h, /<h2 class="vt" data-t="nav_shop">([\s\S]*?)<\/h2>/, (m, x) => `<h1 class="vt" data-t="nav_shop">${x}</h1>`);
  else { // makerpagina: de makerview staat aan met de naam als h1; renderMaker() vervangt de inhoud
    h = sub(h, /<div class="view" data-view="maker">\s*<div class="wrap page maker" id="maker"><\/div>/, () => `<div class="view on" data-view="maker">\n    <div class="wrap page maker" id="maker"><h1 class="vt">${esc(h1)}</h1></div>`);
  }
  h = sub(h, /<div class="view on" data-view="home"><h1 class="vh vt" data-t="home_h1">([\s\S]*?)<\/h1>/, (m, x) => `<div class="view" data-view="home"><h2 class="vh vt" data-t="home_h1">${x}</h2>`);
  h = sub(h, /<meta charset="utf-8">/, '<meta charset="utf-8">\n<base href="/">');
  h = sub(h, /<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`);
  h = sub(h, /<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(desc)}">`);
  h = sub(h, /<meta property="og:type" content="[^"]*">/, `<meta property="og:type" content="${ogType}">`);
  h = sub(h, /<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(title)}">`);
  h = sub(h, /<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${esc(desc)}">`);
  h = sub(h, /<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${SITE + url}">`);
  h = sub(h, /<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${SITE + url}">`);
  if (img) {
    h = sub(h, /<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${SITE}/${img}">`);
    h = h.replace(/<meta property="og:image:width" content="[^"]*">\n?/, '').replace(/<meta property="og:image:height" content="[^"]*">\n?/, '');
    h = sub(h, /<meta property="og:image:alt" content="[^"]*">/, `<meta property="og:image:alt" content="${esc(imgAlt)}">`);
  }
  h = sub(h, /<script type="application\/ld\+json">[\s\S]*?<\/script>/, () => `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`);
  h = sub(h, /<\/head>\s*<body>/, () => `</head>\n<body>\n<noscript><main class="ssr" style="max-width:640px;margin:40px auto;padding:0 20px">${body}</main></noscript>`);
  const out = path.join(ROOT, url, 'index.html');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, h);
}

(async () => {
  const puppeteer = require(PUP);
  const b = await puppeteer.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  const pg = await b.newPage();
  await pg.evaluateOnNewDocument(() => { try { sessionStorage.setItem('lolo-splash', '1'); localStorage.setItem('lolo-lang', 'nl') } catch (e) {} });
  await pg.goto(LOCAL + '/', { waitUntil: 'networkidle0' });
  // teksten voor de server-HTML: elke data-t (NL) en de homeblokken, zoals de browser ze toont
  PRE = await pg.evaluate(() => {
    const t = {};
    document.querySelectorAll('[data-t]').forEach(e => { const k = e.dataset.t; if (!(k in t)) t[k] = e.innerHTML; });
    return { t, blocks: document.querySelector('#hBlocks').innerHTML, grid: document.querySelector('#grid').innerHTML };
  });
  const D = await pg.evaluate(() => {
    const N = v => v && typeof v === 'object' ? v.nl : v;
    const txt = h => String(h || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const pic = k => !k ? null : (IMG[k] || k);
    const mk = allMakers();
    const prods = P.map(p => ({
      id: p.id, url: purl(p), seg: pseg(p), name: N(p.name), vint: p.vint || '', maker: N(p.prod),
      makerUrl: mk[N(p.prod)] !== undefined ? murl(N(p.prod)) : null, region: p.region ? REG.nl[p.region] : '', regionKey: p.region || '',
      type: T.nl.types[p.type] || p.type, grapes: N(p.grapes) || '', price: p.price, note: txt(N(p.note)), cls: N(p.cls) || '',
      abv: p.abv || '', size: N(p.size) || '75 cl', sub: !!p.sub, img: pic(p.img)
    }));
    const makers = Object.keys(mk).sort().map(n => {
      const own = P.filter(p => N(p.prod) === n);
      const hvp = (makerHarvests(n).find(x => x.pics.length) || { pics: [] }).pics[0];
      const img = [MAKER_IMG[n], ...(MAKER_GAL[n] || []), hvp].find(x => x && !String(x).endsWith('.mp4')) || null;
      return {
        name: n, url: murl(n), region: mk[n] ? REG.nl[mk[n]] : '', regionKey: mk[n] || '', subreg: SUBREG[n] || '',
        story: N(STORY[n]) || '', img, beer: own.length > 0 && own.every(p => p.type === 'Beer'),
        wines: own.map(p => ({ name: N(p.name), vint: p.vint || '', url: purl(p), type: T.nl.types[p.type] || p.type, price: p.price }))
      };
    });
    const L = T.nl;
    // prijzen, verzendkosten en kortingscodes voor de server (functions/api/_catalog.js): de server rekent zelf na
    const shop = { prods: P.map(p => ({ id: p.id, name: N(p.name) + (p.vint ? ' ' + p.vint : ''), maker: N(p.prod) || '', box: p.type === 'Box', price: p.price })),
      ship: Object.fromEntries(SHIP.map(x => [x.id, x.p()])), free: Object.fromEntries(SHIP.map(x => [x.id, x.f])), codes: CODES };
    return { shop, prods, makers, del: (L.h_del || []).map(txt), delEn: (T.en.h_del || []).map(txt), lab: { maker: L.maker, vintage: L.vintage, grapes: L.grapes, region: L.region, sulphur: L.sulphur, none: L.noneadded, size: L.size, cls: L.cls, abv: L.abv } };
  });
  await b.close();

  // server-HTML van de homepage: korte teksten (geen *_body, max. 500 tekens) en de homeblokken, tussen <!--p--> en <!--/p-->
  {
    const si = src.indexOf('<script>');
    let html = src.slice(0, si);
    const keys = Object.keys(PRE.t).filter(k => !/_body$/.test(k) && PRE.t[k] && PRE.t[k].length <= 500 && !PRE.t[k].includes('<!--'));
    for (const k of keys) {
      const re = new RegExp(`(<(\\w+)\\b[^>]*\\bdata-t="${k}"[^>]*>)(?:<!--p-->[\\s\\S]*?<!--\\/p-->)?(<\\/\\2>)`, 'g');
      html = html.replace(re, (m, open, tag, close) => `${open}<!--p-->${PRE.t[k]}<!--/p-->${close}`);
    }
    html = sub(html, /(<div class="hblocks" id="hBlocks">)(?:<!--p-->[\s\S]*?<!--\/p-->)?(<\/div>)/, (m, a, c) => `${a}<!--p-->${PRE.blocks}<!--/p-->${c}`);
    base = html + src.slice(si);
    const s2 = base.match(/<script>([\s\S]*?)<\/script>/)[1];
    if (crypto.createHash('sha256').update(s2, 'utf8').digest('base64') !== hash) throw new Error('script veranderd door het vullen');
    if (base !== src) fs.writeFileSync(path.join(ROOT, 'index.html'), base);
  }

  for (const s of SEGS) fs.rmSync(path.join(ROOT, s), { recursive: true, force: true });
  const lab = D.lab, home = SITE + '/', urls = ['/'];
  const crumb = items => ({ '@type': 'BreadcrumbList', itemListElement: items.map((x, i) => ({ '@type': 'ListItem', position: i + 1, name: x[0], item: x[1] })) });
  const makerImg = n => (D.makers.find(m => m.name === n) || {}).img;

  for (const p of D.prods) {
    const nameV = p.name + (p.vint ? ' ' + p.vint : '');
    const isWine = p.seg !== 'box';
    const desc = cut(p.note || (isWine
      ? `${nameV} van ${p.maker}${p.region ? ' (' + p.region + ')' : ''}: ${p.type.toLowerCase()}${p.grapes ? ' van ' + p.grapes : ''}, geen toegevoegde zwavel. ${p.price != null ? eur(p.price) + ' bij Lolo Vins' : 'Bij Lolo Vins'}, bezorgd in heel Nederland.`
      : `${p.name} van Lolo Vins: natuurwijn van kleine Franse wijnmakers, bezorgd in heel Nederland.`));
    const descU = isWine ? desc : cut(`${p.name}${p.price != null ? ', ' + eur(p.price) : ''}. ${p.note || 'Natuurwijn van kleine Franse wijnmakers.'}`);
    let title = isWine ? `${nameV} · ${p.maker} | Lolo Vins` : `${p.name} | Lolo Vins`;
    if (title.length > 70) title = `${nameV} | Lolo Vins`;
    const img = p.img || (isWine ? makerImg(p.maker) : null);
    const U = SITE + p.url;
    const prod = { '@type': 'Product', '@id': U + '#product', name: nameV, description: descU, url: U, category: p.type };
    if (isWine) prod.brand = { '@type': 'Brand', name: p.maker };
    if (img) prod.image = [SITE + '/' + img];
    if (p.price != null) prod.offers = { '@type': 'Offer', url: U, priceCurrency: 'EUR', price: Number(p.price).toFixed(2), availability: 'https://schema.org/InStock', itemCondition: 'https://schema.org/NewCondition', seller: { '@type': 'Organization', name: 'Lolo Vins', url: home } };
    const trail = [['Lolo Vins', home]]; if (isWine && p.makerUrl) trail.push([p.maker, SITE + p.makerUrl]); trail.push([nameV, U]);
    const facts = [
      isWine && p.makerUrl ? [lab.maker, `<a href="${p.makerUrl}">${esc(p.maker)}</a>`] : null,
      p.vint ? [lab.vintage, p.vint] : null, p.grapes ? [lab.grapes, esc(p.grapes)] : null, p.region ? [lab.region, esc(p.region)] : null,
      p.cls ? [lab.cls, esc(p.cls)] : null, p.abv ? [lab.abv, p.abv + '%'] : null, isWine ? [lab.sulphur, lab.none] : null, isWine ? [lab.size, esc(p.size)] : null
    ].filter(Boolean);
    const body = `<p><a href="/">Lolo Vins</a> · <a href="/#shop">Winkel</a></p><h1>${esc(nameV)}</h1>`
      + (isWine ? `<p>${esc(p.maker)}${p.region ? ' · ' + esc(p.region) : ''} · ${esc(p.type)}</p>` : '')
      + (p.price != null ? `<p>${eur(p.price)}</p>` : '') + (p.note ? `<p>${esc(p.note)}</p>` : '')
      + (facts.length ? `<dl>${facts.map(f => `<dt>${f[0]}</dt><dd>${f[1]}</dd>`).join('')}</dl>` : '')
      + `<p>Zet JavaScript aan om te bestellen, of ga naar <a href="/#shop">de winkel</a>.</p>`;
    page({ shop: true, h1: nameV, url: p.url, title, desc: descU, ogType: 'product', img, imgAlt: nameV, ld: { '@context': 'https://schema.org', '@graph': [prod, crumb(trail)] }, body });
    urls.push(p.url);
  }

  for (const m of D.makers) {
    const where = [m.subreg, m.region].filter(Boolean).join(', ');
    const storyTxt = m.story.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const desc = cut(storyTxt || `${m.name}${where ? ', ' + where : ''}. Natuurwijn bij Lolo Vins.`);
    const title = `${m.name}${m.region ? ', ' + m.region : ''} | Lolo Vins`;
    const U = SITE + m.url;
    const about = { '@type': m.beer ? 'Brewery' : 'Winery', name: m.name, address: { '@type': 'PostalAddress', addressRegion: where || undefined, addressCountry: m.regionKey === 'Netherlands' ? 'NL' : 'FR' } };
    if (m.img) about.image = SITE + '/' + m.img;
    const story = m.story.replace(/<(img|video|source|figure|picture)\b[^>]*>(<\/\1>)?/gi, '');
    const body = `<p><a href="/">Lolo Vins</a> · <a href="/#winemakers">Wijnmakers</a></p><h1>${esc(m.name)}</h1>${where ? `<p>${esc(where)}</p>` : ''}${story}`
      + (m.wines.length ? `<h2>Bij Lolo Vins</h2><ul>${m.wines.map(w => `<li><a href="${w.url}">${esc(w.name + (w.vint ? ' ' + w.vint : ''))}</a> · ${esc(w.type)}${w.price != null ? ' · ' + eur(w.price) : ''}</li>`).join('')}</ul>` : '');
    page({ h1: m.name, url: m.url, title, desc, ogType: 'website', img: m.img, imgAlt: m.name, ld: { '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage', '@id': U, url: U, name: title, description: desc, inLanguage: 'nl', about }, crumb([['Lolo Vins', home], [m.name, U]])] }, body });
    urls.push(m.url);
  }

  // llms.txt: korte uitleg voor AI-assistenten, met dezelfde adressen als de sitemap
  const wines = D.prods.filter(p => p.seg !== 'box');
  const llms = `# Lolo Vins — webshop

> Lolo Vins is een Nederlandse importeur van natuurwijn uit Rotterdam, opgericht in 2022. Laurens haalt de wijn rechtstreeks bij kleine Franse wijnmakers, werkt elk jaar mee aan een oogst, en verkoopt de wijn in deze webshop aan particulieren in heel Nederland. Geen toegevoegde zwavel.

## Bestellen
${D.del.map(x => '- ' + x).join('\n')}
- Alleen voor 18 jaar en ouder: leeftijdscheck bij het afrekenen en bij de bezorging.
- Prijzen in euro, inclusief btw.
- Winkel: ${home}#shop

## Wijnmakers
${D.makers.map(m => `- [${m.name}](${SITE + m.url})${m.region ? ': ' + m.region : ''}`).join('\n')}

## Wijnen en bier
${wines.map(p => `- [${p.name}${p.vint ? ' ' + p.vint : ''}](${SITE + p.url}): ${p.maker}, ${p.type.toLowerCase()}${p.grapes ? ', ' + p.grapes : ''}${p.price != null ? ', ' + eur(p.price) : ''}`).join('\n')}

## Boxen
${D.prods.filter(p => p.seg === 'box').map(p => `- [${p.name}](${SITE + p.url})${p.price != null ? ': ' + eur(p.price) : ''}`).join('\n')}

## Contact
- Webshop: shop@lolovins.club
- Horeca: info@lolovins.nl
- Instagram: https://www.instagram.com/lolo.vins/
- KvK 86052268 · btw NL004183160B49

## English
Lolo Vins is a natural wine importer from Rotterdam, founded in 2022, bringing wine from small French growers to private customers across the Netherlands. ${D.delEn.join(' ')} 18+ only. Shop: ${home}#shop
`;
  fs.writeFileSync(path.join(ROOT, 'llms.txt'), llms);

  // security.txt (RFC 9116): contactadres voor beveiligingsmeldingen; verloopt na 360 dagen, dus elk jaar opnieuw draaien
  const exp = new Date(Date.now() + 360 * 864e5).toISOString().replace(/\.\d+Z$/, '.000Z');
  fs.mkdirSync(path.join(ROOT, '.well-known'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, '.well-known', 'security.txt'), `Contact: mailto:shop@lolovins.club\nExpires: ${exp}\nPreferred-Languages: nl, en\nCanonical: ${SITE}/.well-known/security.txt\n`);

  const day = new Date().toISOString().slice(0, 10);
  fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `  <url><loc>${SITE + u}</loc><lastmod>${day}</lastmod></url>`).join('\n')}\n</urlset>\n`);
  { // catalogus voor de betaalserver: één bron (index.html), bedragen in centen
    const S = D.shop, c = n => Math.round(Number(n) * 100);
    // bedrijfsgegevens voor de mails, uit de JSON-LD van index.html (Store)
    const ldStore = JSON.parse(src.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'].find(x => x['@type'] === 'Store');
    const shopInfo = { name: ldStore.name, email: ldStore.email, street: ldStore.address.streetAddress, postal: ldStore.address.postalCode, city: ldStore.address.addressLocality, vat: ldStore.vatID, kvk: ldStore.identifier && ldStore.identifier.value };
    const prods = {};
    for (const p of S.prods) if (p.price != null && isFinite(p.price) && p.price > 0) prods[p.id] = { name: p.name + (p.box ? '' : ' · ' + p.maker), box: p.box, cents: c(p.price) };
    const codes = {};
    for (const [k, v] of Object.entries(S.codes)) codes[k] = { pct: v.pct || 0, eurCents: v.eur ? c(v.eur) : 0, bottlesOnly: !!v.bottlesOnly, once: !!v.once };
    const ship = Object.fromEntries(Object.entries(S.ship).map(([k, v]) => [k, c(v)]));
    const out = `// GEMAAKT DOOR tools/build_pages.cjs uit index.html — niet met de hand aanpassen.\n`
      + `// De betaalserver rekent hiermee prijzen, korting en verzendkosten na; wat de browser stuurt, telt niet.\n`
      + `export const PRODUCTS = ${JSON.stringify(prods, null, 1)};\n`
      + `export const SHIP_CENTS = ${JSON.stringify(ship)};\n`
      + `export const FREE_FROM_CENTS = ${JSON.stringify(Object.fromEntries(Object.entries(S.free).map(([k, v]) => [k, c(v)])))};\n`
      + `export const CODES = ${JSON.stringify(codes)};\n`
      + `export const SHOP = ${JSON.stringify(shopInfo)};\n`;
    fs.mkdirSync(path.join(ROOT, 'functions', 'api'), { recursive: true });
    fs.writeFileSync(path.join(ROOT, 'functions', 'api', '_catalog.js'), out);
  }
  console.log(`${D.prods.length} producten, ${D.makers.length} makers, sitemap met ${urls.length} adressen. Basis: ${SITE}. Hash: sha256-${hash}`);
})().catch(e => { console.error(e); process.exit(1); });
