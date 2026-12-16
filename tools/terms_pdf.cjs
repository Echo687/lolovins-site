// Maakt de algemene voorwaarden als pdf (NL en EN) uit dezelfde tekst als de site (T.nl.terms_body / T.en.terms_body).
// Draai na elke wijziging van de voorwaarden, met de lokale server op 8094 (zelfde als build_pages.cjs):
//   node tools/terms_pdf.cjs
// Schrijft voorwaarden-lolo-vins.pdf en terms-lolo-vins.pdf in de map van de site.
const path = require('path');
const puppeteer = require('/home/claude/perf/lh13/node_modules/puppeteer-core');
const BASE = process.env.SITE || 'http://127.0.0.1:8094/';
const OUT = path.resolve(__dirname, '..');

const FILES = {
  nl: { file: 'voorwaarden-lolo-vins.pdf', title: 'Algemene voorwaarden', lang: 'nl' },
  en: { file: 'terms-lolo-vins.pdf', title: 'Terms and conditions', lang: 'en' },
};

(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  try {
    const p = await b.newPage();
    await p.goto(BASE, { waitUntil: 'load' });
    const bodies = await p.evaluate(() => ({ nl: T.nl.terms_body, en: T.en.terms_body }));
    for (const [k, f] of Object.entries(FILES)) {
      // links binnen de site (#privacy, #withdraw) worden volledige adressen, zodat ze in de pdf werken
      const body = bodies[k]
        .replace(/href="#([a-z]+)"/g, (m, h) => `href="https://www.lolovins.club/#${h}"`);
      const html = `<!doctype html><html lang="${f.lang}"><head><meta charset="utf-8"><title>Lolo Vins — ${f.title}</title>
<style>
@font-face{font-family:'EB Garamond';font-weight:400;src:url(${BASE}fonts/eb-garamond-latin-400-normal.woff2) format('woff2')}
@font-face{font-family:'EB Garamond';font-weight:400;src:url(${BASE}fonts/eb-garamond-latin-ext-400-normal.woff2) format('woff2');unicode-range:U+0100-024F}
@font-face{font-family:'EB Garamond';font-weight:500;src:url(${BASE}fonts/eb-garamond-latin-500-normal.woff2) format('woff2')}
@font-face{font-family:'EB Garamond';font-style:italic;font-weight:400;src:url(${BASE}fonts/eb-garamond-latin-400-italic.woff2) format('woff2')}
@page{size:A4;margin:22mm 20mm}
body{font-family:'EB Garamond',Georgia,serif;font-size:11.5pt;line-height:1.45;color:#163531}
h1{font-weight:500;font-size:22pt;margin:0 0 4mm}
h2{font-weight:500;font-size:13.5pt;margin:6mm 0 2mm;break-after:avoid}
p,li{margin:0 0 2mm}
ol{padding-left:6mm;margin:0 0 2mm}
a{color:#163531}
.ver{margin-top:6mm;color:#6b665e;font-size:10pt}
.top{color:#6b665e;font-size:10pt;margin-bottom:6mm}
</style></head><body><h1>Lolo Vins — ${f.title}</h1><div class="top">www.lolovins.club · shop@lolovins.club</div>${body}</body></html>`;
      const q = await b.newPage();
      await q.setContent(html, { waitUntil: 'networkidle0' });
      await q.pdf({ path: path.join(OUT, f.file), format: 'A4', printBackground: true, tagged: true });
      await q.close();
      console.log('pdf', f.file);
    }
  } finally {
    await b.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
