// Mails bij de formulieren: een bevestiging voor de klant en een melding voor Lolo Vins.
// Soorten: newsletter (nieuwsbrief), subscription (wijnabonnement), horeca, withdraw (herroeping/annulering).
import { SHOP, CODES } from './_catalog.js';
import { esc, row, wrap, footer } from './_mail.js';

export const KINDS = ['newsletter', 'subscription', 'horeca', 'withdraw'];
const KIND_NL = { newsletter: 'Nieuwsbrief', subscription: 'Wijnabonnement', horeca: 'Horeca', withdraw: 'Annulering (herroeping)' };

export const when = (iso, lang) => new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'nl-NL',
  { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' }).format(new Date(iso));

const L = {
  nl: {
    name: 'Naam', email: 'E-mail', city: 'Woonplaats', box: 'Box', pref: 'Voorkeur', note: 'Opmerking',
    venue: 'Zaak', venueCity: 'Plaats', tel: 'Telefoon', interest: 'Interesse in',
    order: 'Bestelnummer', items: 'Welke wijnen', at: 'Ontvangen op',
    hi: n => n ? `Hoi ${n},` : 'Hoi,',
    nlSubject: 'Welkom bij de nieuwsbrief van Lolo Vins',
    nlBody: 'Leuk dat je je hebt aangemeld. Een paar keer per jaar mail ik over nieuwe wijnen, nieuwe makers, proeverijen en de oogst.',
    nlCode: (c, p) => `Als welkom krijg je ${p}% korting op de losse flessen in je eerste bestelling, met de code <b>${c}</b>. Vul hem in bij het afrekenen; je kunt hem één keer gebruiken.`,
    nlCodeTxt: (c, p) => `Als welkom krijg je ${p}% korting op de losse flessen in je eerste bestelling, met de code ${c}. Vul hem in bij het afrekenen; je kunt hem één keer gebruiken.`,
    nlOff: 'Wil je geen mails meer? Beantwoord deze mail met "afmelden", dan halen we je van de lijst.',
    nlOffLink: u => [`Wil je geen mails meer? <a href="${esc(u)}" style="color:#163531;">Meld je hier af</a>, of beantwoord deze mail met "afmelden".`, `Wil je geen mails meer? Meld je af via ${u}, of beantwoord deze mail met "afmelden".`],
    subSubject: 'Je aanmelding voor het wijnabonnement',
    subBody: 'Dank je wel voor je aanmelding. Ik neem binnen een paar dagen contact met je op om de eerste box af te spreken. Je hebt nog niets betaald en zit nergens aan vast.',
    hrSubject: 'Je aanvraag bij Lolo Vins',
    hrBody: 'Dank je wel voor je aanvraag. Ik neem binnen een dag of twee contact met je op, met de horecalijst.',
    wdSubject: o => `Ontvangstbevestiging: annulering van bestelling ${o}`,
    wdBody: d => `We hebben je annulering ontvangen op ${d}. Dit is je bevestiging; bewaar deze mail.`,
    wdNext: 'Breng de wijn binnen 14 dagen na je annulering op afspraak terug in Rotterdam, of stuur hem terug, goed ingepakt in een wijndoos. Stuur je hem op, dan zijn de verzendkosten voor jou. Een fles die je hebt geopend of beschadigd, is voor jouw rekening: we trekken de waarde ervan af van je terugbetaling.',
    wdMoney: 'We betalen je binnen 14 dagen na je annulering terug, inclusief de standaard bezorgkosten, via dezelfde betaalmethode. We mogen wachten tot we de wijn terug hebben of je bewijs hebt gestuurd dat hij onderweg is.',
    wdReply: 'Klopt er iets niet, of wil je een afspraak maken om de wijn terug te brengen? Beantwoord deze mail.',
    summary: 'Wat je ons stuurde',
  },
  en: {
    name: 'Name', email: 'Email', city: 'Town', box: 'Box', pref: 'Preference', note: 'Note',
    venue: 'Venue', venueCity: 'Town', tel: 'Phone', interest: 'Interested in',
    order: 'Order number', items: 'Which wines', at: 'Received on',
    hi: n => n ? `Hi ${n},` : 'Hi,',
    nlSubject: 'Welcome to the Lolo Vins newsletter',
    nlBody: 'Thanks for signing up. A few times a year I write about new wines, new growers, tastings and the harvest.',
    nlCode: (c, p) => `As a welcome you get ${p}% off the single bottles in your first order with the code <b>${c}</b>. Enter it at checkout; it can be used once.`,
    nlCodeTxt: (c, p) => `As a welcome you get ${p}% off the single bottles in your first order with the code ${c}. Enter it at checkout; it can be used once.`,
    nlOff: 'No longer want these emails? Reply "unsubscribe" and we will take you off the list.',
    nlOffLink: u => [`No longer want these emails? <a href="${esc(u)}" style="color:#163531;">Unsubscribe here</a>, or reply "unsubscribe" to this email.`, `No longer want these emails? Unsubscribe at ${u}, or reply "unsubscribe" to this email.`],
    subSubject: 'Your wine subscription sign-up',
    subBody: 'Thank you for signing up. I will be in touch within a few days to arrange your first box. You have not paid anything and are not committed to anything.',
    hrSubject: 'Your request to Lolo Vins',
    hrBody: 'Thank you for your request. I will get back to you within a day or two with the trade list.',
    wdSubject: o => `Confirmation of receipt: cancellation of order ${o}`,
    wdBody: d => `We received your cancellation on ${d}. This is your confirmation; please keep this email.`,
    wdNext: 'Bring the wine back by appointment in Rotterdam within 14 days of your cancellation, or send it back, well packed in a wine box. If you send it, the shipping costs are yours. A bottle you have opened or damaged is at your own cost: we deduct its value from your refund.',
    wdMoney: "We refund you within 14 days of your cancellation, including the standard delivery costs, using the same payment method. We may wait until we have the wine back or you've sent proof it is on its way.",
    wdReply: 'Something not right, or want to arrange a time to bring the wine back? Just reply to this email.',
    summary: 'What you sent us',
  },
};

// [label, waarde] per soort, in de taal van de klant
export function fields(f, lang) {
  const t = L[lang === 'en' ? 'en' : 'nl'], d = f.data;
  if (f.kind === 'newsletter') return [[t.email, f.email]];
  if (f.kind === 'subscription') return [[t.name, d.name], [t.email, f.email], [t.city, d.city], [t.box, d.box], [t.pref, d.pref], ...(d.note ? [[t.note, d.note]] : [])];
  if (f.kind === 'horeca') return [[t.venue, d.venue], [t.venueCity, d.city], [t.name, d.name], [t.email, f.email], ...(d.tel ? [[t.tel, d.tel]] : []), [t.interest, (d.interests || []).join(', ') || '—']];
  if (f.kind === 'withdraw') return [[t.order, d.order], [t.email, f.email], ...(d.items ? [[t.items, d.items]] : []), [t.at, when(f.at, lang)]];
  return [];
}

const table = rows => `<table style="width:100%;border-collapse:collapse;margin:12px 0;">${rows.map(r => row(esc(r[0]), esc(r[1]))).join('')}</table>`;

export function customerFormMail(f, origin) {
  const lang = f.lang === 'en' ? 'en' : 'nl', t = L[lang];
  const first = f.kind === 'newsletter' ? '' : String((f.data.name || '').split(' ')[0] || '');
  let subject, paras, keyPart = 'klant';
  if (f.kind === 'newsletter') {
    const c = CODES.WELKOM10;
    subject = t.nlSubject;
    paras = [t.nlBody, ...(c ? [[t.nlCode('WELKOM10', c.pct), t.nlCodeTxt('WELKOM10', c.pct)]] : []), f.unsubUrl ? t.nlOffLink(f.unsubUrl) : t.nlOff];
  } else if (f.kind === 'subscription') { subject = t.subSubject; paras = [t.subBody]; }
  else if (f.kind === 'horeca') { subject = t.hrSubject; paras = [t.hrBody]; }
  else { subject = t.wdSubject(f.data.order); paras = [t.wdBody(when(f.at, lang)), t.wdNext, t.wdMoney, t.wdReply]; }
  const htmlP = p => Array.isArray(p) ? p[0] : esc(p);
  const textP = p => Array.isArray(p) ? p[1] : p;
  const rows = f.kind === 'newsletter' ? [] : fields(f, lang);
  const html = wrap(
    `<p>${esc(t.hi(first))}</p>` + paras.map(p => `<p>${htmlP(p)}</p>`).join('')
    + (rows.length ? `<p style="margin-top:20px;"><b>${esc(t.summary)}</b></p>` + table(rows) : '')
    + `<p style="margin-top:20px;">${esc(SHOP.name)}</p>` + footer(), origin);
  const text = [t.hi(first), '', ...paras.map(textP).flatMap(p => [p, '']), ...(rows.length ? [t.summary, ...rows.map(r => `${r[0]}: ${r[1]}`), ''] : []), SHOP.name,
    '', `${SHOP.name} · ${SHOP.street}, ${SHOP.postal} ${SHOP.city} · ${SHOP.email}`].join('\n');
  // nieuwsbrief: één welkomstmail per adres (Lettermint ziet dezelfde sleutel als dubbel)
  const key = f.kind === 'newsletter' ? 'nieuwsbrief-' + f.emailKey : `${f.id}-${keyPart}`;
  return { to: f.email, replyTo: SHOP.email, subject, html, text, key, tag: 'formulier-' + f.kind };
}

export function shopFormMail(f, env, extra = []) {
  const rows = [...fields(f, 'nl'), ['Taal', f.lang === 'en' ? 'Engels' : 'Nederlands'], ['Referentie', f.id], ...extra];
  const who = f.kind === 'horeca' ? f.data.venue : f.kind === 'withdraw' ? f.data.order : (f.data.name || f.email);
  const subject = `${KIND_NL[f.kind]}: ${who}`;
  const to = f.kind === 'horeca' ? (env.HORECA_EMAIL || 'info@lolovins.nl') : (env.SHOP_EMAIL || SHOP.email);
  const intro = f.kind === 'withdraw'
    ? 'Een klant heeft via de annuleerknop op de site een bestelling geannuleerd. De klant kreeg automatisch een ontvangstbevestiging.'
    : `Nieuw via het formulier "${KIND_NL[f.kind]}" op de site. De klant kreeg een bevestiging.`;
  const html = wrap(`<p>${esc(intro)}</p>` + table(rows) + '<p style="margin-top:20px;font-size:13px;color:#6b665e;">Beantwoorden gaat rechtstreeks naar de klant. Alles staat ook op /beheer onder Formulieren.</p>');
  const text = [intro, '', ...rows.map(r => `${r[0]}: ${r[1]}`), '', 'Beantwoorden gaat rechtstreeks naar de klant.'].join('\n');
  return { to, replyTo: f.email || SHOP.email, subject, html, text, key: `${f.id}-shop`, tag: 'formulier-' + f.kind };
}
