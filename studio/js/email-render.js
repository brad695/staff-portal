/* GREYS Studio — marketing emails: the email itself (HTML) drawn from a small block document, plus the GREYS
   email templates. Maverick, 2026-11-29: "add it to the studio, then i want to tie the marketing with the studio so
   you can pick these templates from there".

   Same look as the Cheese Club newsletter and class emails (supabase/functions/class-email): navy page, GREYS logo,
   the site's menu band, Barlow Condensed headings over Nunito Sans, pictures in brass frames, gold square buttons,
   the light footer with both shops. Marketing adds: hero button, product picks, promo code box, events, and a
   CAN-SPAM footer (unsubscribe + preferences + mailing address).

   An email is saved as a studio_designs row with kind 'email': pages[0] = { email: doc, html }. Each save also
   copies it into em_templates (manager → Email Campaigns), so a campaign can pick it and send-campaign-batch mails
   it through SendGrid to the em_contacts list. html keeps the two tags that sender fills for each person:
     {{UNSUBSCRIBE_URL}}  {{POSTAL_ADDRESS}}
   Email-safe: tables + inline styles, 600 px, one column under 620 px, Outlook (mso) wrappers. Pictures must be
   public https URLs (Studio uploads, the GREYS photos on this site, or a Studio design saved as a picture). */
(function () {
  const GS = (window.GS = window.GS || {});
  const M = (GS.EMAIL = {});

  const INK = '#06273A', PAPER = '#F5F7F2', CREAM = '#F7F4EC', GOLD = '#E6B33C', BRASS = '#896D39';
  const LINE = '#E2DACA', TEXT = '#2E3A46', SUB = '#5E6773', MIST = '#C9D6DF', DIM = '#9FB1BE';
  const FH = "'Barlow Condensed','HelveticaNeue-CondensedBold','Arial Narrow',Arial,Helvetica,sans-serif";
  const FB = "'Nunito Sans',Helvetica,Arial,sans-serif";
  const LOGO = 'https://cheeseclub.greyscheese.com/email-logo.png'; // 900x276, light on navy
  const LOGO_INK = 'https://cheeseclub.greyscheese.com/email-logo-ink.png'; // 900x276, navy on the footer colour
  const WEB = 'https://www.greyscheese.com', ORDER = 'https://orderonline.greyscheese.com/', TICKETS = 'https://tickets.greyscheese.com/';
  M.LINKS = { WEB, ORDER, TICKETS };
  // the mailing address CAN-SPAM wants is written out (the sender's {{POSTAL_ADDRESS}} secret may be empty)
  const POSTAL = '709 S Mendenhall Rd, Memphis, TN 38117';
  const NAV = [['Order &amp; Shop', ORDER], ['Book &amp; Reserve', TICKETS], ['Info &amp; FAQ', WEB + '/faq']];
  const SHOPS = [
    ['MEMPHIS', '709 S Mendenhall Rd', 'Memphis, TN 38117', '901-440-GREY (4739)', '+19014404739'],
    ['NASHVILLE', '4101 Charlotte Ave Ste D130', 'Nashville, TN 37209', '615-900-GREY (4739)', '+16159004739'],
  ];
  const SOCIAL = [['Instagram', 'https://www.instagram.com/greysfinecheeses/'], ['Facebook', 'https://www.facebook.com/901cheese/']];

  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  // plain text → HTML: blank line = new paragraph, line break kept, **bold**, curly apostrophes
  const nice = (s) => esc(s).replace(/'/g, '&rsquo;').replace(/\*\*([^*]+)\*\*/g, '<b style="font-weight:800;color:' + INK + '">$1</b>');
  const url = (u, fb) => { const v = String(u || '').trim(); return /^(https?:|mailto:|tel:|\{\{)/i.test(v) ? v : v ? 'https://' + v.replace(/^\/+/, '') : (fb || WEB); };
  const paras = (s, style) => String(s || '').trim().split(/\n\s*\n/).filter(Boolean).map((p) => `<p style="${style}">${nice(p).replace(/\n/g, '<br>')}</p>`).join('');

  // ---------- rich text (the Studio's text editor): only p / br / b / i / u / a / ul / ol / li / colored span survive ----------
  const SAFE_HREF = /^(https?:|mailto:|tel:)/i;
  const COLOR_RE = /^#[0-9a-f]{3,8}$|^rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\)$/i;
  M.clean = function (html) {
    if (typeof DOMParser === 'undefined') return esc(String(html || '').replace(/<[^>]+>/g, ''));
    const doc = new DOMParser().parseFromString('<div>' + String(html || '') + '</div>', 'text/html');
    const MAP = { STRONG: 'b', B: 'b', EM: 'i', I: 'i', U: 'u', A: 'a', UL: 'ul', OL: 'ol', LI: 'li', P: 'p', DIV: 'p', H1: 'p', H2: 'p', H3: 'p', BR: 'br', SPAN: 'span', FONT: 'span' };
    const walk = (node) => {
      let out = '';
      node.childNodes.forEach((n) => {
        if (n.nodeType === 3) { out += esc(n.nodeValue).replace(/'/g, '&rsquo;'); return; }
        if (n.nodeType !== 1) return;
        const tag = MAP[n.tagName];
        const inner = walk(n);
        if (!tag) { out += inner; return; }
        if (tag === 'br') { out += '<br>'; return; }
        if (tag === 'a') { const href = (n.getAttribute('href') || '').trim(); out += SAFE_HREF.test(href) ? `<a href="${esc(href)}">${inner}</a>` : inner; return; }
        if (tag === 'span') {
          const c = (n.style && n.style.color) || n.getAttribute('color') || '';
          const bold = n.style && /^(bold|[6-9]00)$/.test(n.style.fontWeight), ital = n.style && n.style.fontStyle === 'italic';
          let v = inner;
          if (bold) v = '<b>' + v + '</b>';
          if (ital) v = '<i>' + v + '</i>';
          out += c && COLOR_RE.test(c.trim()) ? `<span style="color:${c.trim()}">${v}</span>` : v;
          return;
        }
        if (tag === 'p' && !inner.replace(/<br>/g, '').trim()) { out += '<p><br></p>'; return; }
        out += `<${tag}>${inner}</${tag}>`;
      });
      return out;
    };
    let h = walk(doc.body.firstChild);
    if (h && !/^<(p|ul|ol)>/.test(h)) h = '<p>' + h.replace(/(<\/(?:p|ul|ol)>)\s*([^<])/g, '$1<p>$2') + '</p>';
    return h.replace(/<p><\/p>/g, '').replace(/^(<p><br><\/p>)+|(<p><br><\/p>)+$/g, '').replace(/<p><br><\/p>(?=<(ul|ol)>)|(?<=<\/(ul|ol)>)<p><br><\/p>/g, '');
  };
  // inline styles for the email (clients drop <style>); o: { size, color, link, margin }
  M.rich = function (html, o = {}) {
    const size = o.size || 16, color = o.color || TEXT, link = o.link || BRASS, mb = o.margin == null ? 14 : o.margin;
    const base = `font-family:${FB};font-size:${size}px;line-height:1.6;color:${color}`;
    return String(html || '')
      .replace(/<p>/g, `<p style="margin:0 0 ${mb}px;${base}">`)
      .replace(/<(ul|ol)>/g, `<$1 style="margin:0 0 ${mb}px;padding:0 0 0 22px;${base}">`)
      .replace(/<li>/g, `<li style="margin:0 0 6px;${base}">`)
      .replace(/<b>/g, `<b style="font-weight:800">`)
      .replace(/<a href="([^"]*)">/g, `<a href="$1" target="_blank" style="color:${link};text-decoration:underline;font-weight:700">`)
      .replace(/<p style="margin:0 0 \d+px;([^"]*)">((?:(?!<p).)*)<\/p>$/s, `<p style="margin:0;$1">$2</p>`);
  };
  // plain text (older emails) → the same markup the editor makes
  M.plainToRich = (s) => String(s || '').trim().split(/\n\s*\n/).filter(Boolean).map((p) => '<p>' + esc(p).replace(/\n/g, '<br>') + '</p>').join('');

  const P_BODY = `margin:0 0 14px;font-family:${FB};font-size:16px;line-height:1.6;color:${TEXT}`;
  const tbl = (inner, attrs = '') => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"${attrs}>${inner}</table>`;
  const rule = `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="40" height="3" bgcolor="${BRASS}" style="width:40px;height:3px;background:${BRASS};font-size:0;line-height:0">&nbsp;</td></tr></table>`;
  const h2 = (t) => t ? rule + `<h2 class="h2" style="margin:12px 0 10px;font-family:${FH};font-size:30px;line-height:1.05;font-weight:700;letter-spacing:.01em;text-transform:uppercase;color:${INK}">${nice(t)}</h2>` : '';
  const framed = (src, w, alt, href, pad = 4) => {
    const img = `<img src="${esc(src)}" width="${w}" alt="${esc(alt)}" style="display:block;width:100%;max-width:${w}px;height:auto;border:0;outline:none;text-decoration:none">`;
    return tbl(`<tr><td bgcolor="${BRASS}" style="background:${BRASS};padding:${pad}px;line-height:0;font-size:0">${href ? `<a href="${esc(url(href))}" target="_blank">${img}</a>` : img}</td></tr>`);
  };
  const button = (text, href, align = 'left') => `<table role="presentation" cellpadding="0" cellspacing="0" border="0"${align === 'center' ? ' align="center"' : ''}><tr><td bgcolor="${GOLD}" style="background:${GOLD}"><a href="${esc(url(href, ORDER))}" target="_blank" style="display:inline-block;padding:16px 32px;font-family:${FB};font-size:13px;line-height:1.2;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:${INK};text-decoration:none">${nice(text || 'Shop now')}</a></td></tr></table>`;
  const eyebrow = (t, color, size = 11.5) => t ? `<div style="font-family:${FB};font-size:${size}px;line-height:1.3;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:${color}">${nice(t)}</div>` : '';

  // ---------- the blocks inside the white card ----------
  const BLOCKS = {
    text: (b) => `<tr><td style="padding:0 0 ${b.html ? 22 : 12}px">${h2(b.title)}${b.html ? M.rich(b.html) : paras(b.body, P_BODY)}</td></tr>`,
    file: (b) => b.url ? `<tr><td style="padding:2px 0 26px">${tbl(`<tr><td width="58" valign="middle" style="padding:16px 0 16px 18px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="44" height="54" align="center" valign="middle" bgcolor="${INK}" style="width:44px;height:54px;background:${INK};font-family:${FB};font-size:12px;font-weight:800;letter-spacing:.08em;color:${GOLD}">${esc(b.kind || 'PDF')}</td></tr></table></td>` +
      `<td valign="middle" style="padding:16px 18px 16px 14px">${b.title ? `<div style="font-family:${FH};font-size:22px;line-height:1.1;font-weight:700;text-transform:uppercase;color:${INK}">${nice(b.title)}</div>` : ''}${b.note ? `<div style="margin-top:4px;font-family:${FB};font-size:14px;line-height:1.5;color:${TEXT}">${nice(b.note)}</div>` : ''}` +
      `<div style="margin-top:10px">${button(b.label || 'Download the PDF', b.url)}</div></td></tr>`, ` bgcolor="${CREAM}" style="background:${CREAM};border:1px solid ${LINE}"`)}</td></tr>` : '',
    photo: (b) => b.img ? `<tr><td style="padding:2px 0 24px">${framed(b.img, 544, b.caption || 'GREYS', b.href)}${b.caption ? `<div style="margin:10px 0 0;font-family:${FB};font-size:14px;line-height:1.45;font-style:italic;color:${SUB};text-align:center">${nice(b.caption)}</div>` : ''}</td></tr>` : '',
    button: (b) => `<tr><td align="${b.align === 'center' ? 'center' : 'left'}" style="padding:4px 0 28px">${button(b.text, b.href, b.align)}</td></tr>`,
    products: (b) => {
      const items = (b.items || []).filter((x) => x && (x.name || x.img)).slice(0, 3);
      if (!items.length) return '';
      const n = items.length, w = Math.floor(100 / n), iw = n === 1 ? 544 : n === 2 ? 264 : 168;
      const cells = items.map((x, i) => {
        const pad = n === 1 ? '0 0 18px' : i === 0 ? '0 8px 18px 0' : i === n - 1 ? '0 0 18px 8px' : '0 4px 18px';
        return `<td class="pcol" width="${w}%" valign="top" style="padding:${pad}">` +
          (x.img ? framed(x.img, iw, x.name || '', x.href || ORDER, 3) + '<div style="height:10px;line-height:10px;font-size:0">&nbsp;</div>' : '') +
          eyebrow(x.tag, BRASS, 11) +
          (x.name ? `<div style="margin-top:4px;font-family:${FH};font-size:21px;line-height:1.1;font-weight:700;text-transform:uppercase;color:${INK}">${nice(x.name)}</div>` : '') +
          (x.descHtml ? `<div style="margin-top:6px">${M.rich(x.descHtml, { size: 14, margin: 6 })}</div>` : x.desc ? `<div style="margin-top:6px;font-family:${FB};font-size:14px;line-height:1.5;color:${TEXT}">${nice(x.desc)}</div>` : '') +
          `<div style="margin-top:8px;font-family:${FB};font-size:14px;line-height:1.5;font-weight:800;color:${INK}">${x.price ? nice(x.price) + ' &nbsp;' : ''}<a href="${esc(url(x.href, ORDER))}" target="_blank" style="color:${BRASS};text-decoration:underline">${nice(x.link || 'Add to order')}</a></div></td>`;
      }).join('');
      return `<tr><td style="padding:0 0 8px">${h2(b.title)}${b.intro ? paras(b.intro, P_BODY.replace('0 0 14px', '0 0 20px')) : ''}${tbl('<tr>' + cells + '</tr>')}</td></tr>`;
    },
    promo: (b) => `<tr><td style="padding:4px 0 26px">${tbl(`<tr><td style="padding:20px 22px">${eyebrow(b.eyebrow, BRASS)}` +
      (b.title ? `<div style="margin-top:6px;font-family:${FH};font-size:26px;line-height:1.05;font-weight:700;text-transform:uppercase;color:${INK}">${nice(b.title)}</div>` : '') +
      `<div style="margin-top:8px;font-family:${FB};font-size:15px;line-height:1.55;color:${TEXT}">${b.code ? `Use code <span style="display:inline-block;padding:2px 10px;border:2px dashed ${INK};font-weight:800;letter-spacing:.12em;color:${INK}">${esc(b.code)}</span> ` : ''}${nice(b.text)}</div></td></tr>`,
      ` bgcolor="${CREAM}" style="background:${CREAM};border-left:6px solid ${GOLD}"`)}</td></tr>`,
    events: (b) => {
      const items = (b.items || []).filter((x) => x && x.title);
      if (!items.length) return '';
      const rows = items.map((x) => {
        const d = x.date ? new Date(x.date + 'T12:00:00') : null, ok = d && !isNaN(d);
        const mon = ok ? d.toLocaleDateString('en-US', { month: 'short' }) : '', day = ok ? d.getDate() : '';
        return tbl(`<tr><td width="70" valign="top"><table role="presentation" width="62" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="width:62px;background:#FFFFFF;border:1px solid ${LINE}">` +
          `<tr><td align="center" bgcolor="${INK}" style="background:${INK};padding:5px 0;font-family:${FB};font-size:11px;line-height:1;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:#FFFFFF">${esc(mon) || '&nbsp;'}</td></tr>` +
          `<tr><td align="center" style="padding:5px 0 7px;font-family:${FH};font-size:30px;line-height:1.05;font-weight:800;color:${INK}">${esc(day) || '&nbsp;'}</td></tr></table></td>` +
          `<td valign="top" style="padding-left:14px"><div style="font-family:${FH};font-size:21px;line-height:1.1;font-weight:700;text-transform:uppercase;color:${INK}">${nice(x.title)}</div>` +
          `<div style="margin-top:4px;font-family:${FB};font-size:14px;line-height:1.5;color:${TEXT}">${nice(x.line)}${x.line ? ' ' : ''}<a href="${esc(url(x.href, TICKETS))}" target="_blank" style="color:${BRASS};font-weight:700;text-decoration:underline">${nice(x.link || 'Get tickets')}</a></div></td></tr>`,
          ' style="margin-bottom:14px"');
      }).join('');
      return `<tr><td style="padding:0 0 14px">${h2(b.title)}<div style="height:6px;line-height:6px;font-size:0">&nbsp;</div>${rows}</td></tr>`;
    },
  };
  M.BLOCK_TYPES = [
    { t: 'text', label: 'Text', hint: 'A heading and words' },
    { t: 'products', label: 'Products', hint: 'Up to 3 cheeses or items with prices' },
    { t: 'promo', label: 'Promo code', hint: 'A deal with a code to copy' },
    { t: 'events', label: 'Events', hint: 'Classes and tastings with dates' },
    { t: 'photo', label: 'Photo', hint: 'A framed picture' },
    { t: 'file', label: 'PDF or file', hint: 'A menu, flyer or price list to download' },
    { t: 'button', label: 'Button', hint: 'A gold button with a link' },
  ];
  M.newBlock = (t) => ({
    text: { t, title: 'A new heading', html: '<p>Write a few friendly lines here.</p>' },
    products: { t, title: 'Cheesemonger picks', intro: '', items: [{ tag: 'Cow · France', name: 'Cheese name', desc: 'One line on how it tastes.', price: '$00/lb', href: ORDER }] },
    promo: { t, eyebrow: 'This week only', title: '10% off', code: 'GREYS10', text: 'online or at the counter.' },
    events: { t, title: 'Come taste with us', items: [{ date: '', title: 'Class name', line: 'Memphis · 6:30 PM', href: TICKETS }] },
    photo: { t, img: '', caption: '' },
    file: { t, title: 'Holiday menu', note: 'Everything we\'re making this season, with prices.', url: '', label: 'Download the PDF', kind: 'PDF' },
    button: { t, text: 'Shop now', href: ORDER, align: 'left' },
  })[t];

  // ---------- the whole email ----------
  // opts.sample: fill merge tags with sample values (for the Studio preview); otherwise tags stay for the sender
  M.render = function (doc, opts = {}) {
    const d = doc || {}, hero = d.hero || {};
    const blocks = (d.blocks || []).map((b) => (BLOCKS[b.t] ? BLOCKS[b.t](b) : '')).join('');
    const navCells = NAV.map(([t, u], i) => `<td class="nav" align="center" width="${i === 1 ? 36 : 32}%" style="padding:11px 4px;font-family:${FH};font-size:17px;line-height:1.2;font-weight:700;letter-spacing:1.4px;text-transform:uppercase"><a href="${u}" target="_blank" style="color:#FAFAFA;text-decoration:none">${t}</a></td>`).join('');
    const navy = (pad, inner, cls = 'px') => `<tr><td class="${cls}" bgcolor="${INK}" style="background:${INK};padding:${pad}">${inner}</td></tr>`;
    const pre = d.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all">${esc(d.preheader)}${'&#847;&zwnj;&nbsp;'.repeat(40)}</div>` : '';
    const close = d.closing || {};
    let html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>${esc(d.subject || 'GREYS Fine Cheeses')}</title>
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700;800&family=Nunito+Sans:ital,wght@0,400;0,700;0,800;1,400&display=swap" rel="stylesheet">
<style>
body{margin:0;padding:0;-webkit-text-size-adjust:100%}
a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}
@media screen and (max-width:620px){
.px{padding-left:16px!important;padding-right:16px!important}
.card{padding-left:20px!important;padding-right:20px!important}
.h1{font-size:38px!important}
.h2{font-size:25px!important}
.nav{font-size:14px!important;letter-spacing:1px!important;padding-left:2px!important;padding-right:2px!important}
.logo{width:240px!important}
.col{display:block!important;width:100%!important;padding-right:0!important}
.pcol{display:block!important;width:100%!important;padding:0 0 18px!important}
}
</style></head>
<body style="margin:0;padding:0;background:${INK}">
${pre}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${INK}" style="background:${INK}"><tr><td align="center" style="padding:0">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;margin:0 auto">
${navy('26px 24px 22px', `<a href="${WEB}" target="_blank" style="text-decoration:none"><img class="logo" src="${LOGO}" width="300" height="92" alt="GREYS Fine Cheeses" style="display:block;width:300px;max-width:100%;height:auto;border:0;font-family:Arial,Helvetica,sans-serif;font-size:26px;line-height:1.2;font-weight:800;color:${PAPER}"></a>`)}
${navy('0 24px', tbl(`<tr>${navCells}</tr>`, ` style="border-top:1px solid ${PAPER};border-bottom:1px solid ${PAPER}"`))}
${navy('34px 24px 24px', eyebrow(hero.eyebrow, GOLD, 12.5) +
  (hero.headline ? `<h1 class="h1" style="margin:12px 0 0;font-family:${FH};font-size:50px;line-height:1;font-weight:700;letter-spacing:.01em;text-transform:uppercase;color:${PAPER}">${nice(hero.headline)}</h1>` : '') +
  (hero.introHtml ? `<div style="height:16px;line-height:16px;font-size:0">&nbsp;</div>` + M.rich(hero.introHtml, { size: 17, color: MIST, link: GOLD }) : hero.intro ? paras(hero.intro, `margin:16px 0 0;font-family:${FB};font-size:17px;line-height:1.6;color:${MIST}`) : ''))}
${hero.img ? navy('0 24px 26px', framed(hero.img, 544, hero.headline || 'GREYS', hero.href)) : ''}
${hero.btnText ? navy('0 24px 36px', button(hero.btnText, hero.href) + (hero.note ? `<div style="margin-top:12px;font-family:${FB};font-size:13px;line-height:1.5;color:${DIM}">${nice(hero.note)}</div>` : '')) : '<tr><td style="height:4px;line-height:4px;font-size:0">&nbsp;</td></tr>'}
${blocks ? navy('0 24px 28px', tbl(`<tr><td class="card" style="padding:32px 28px 10px">${tbl(blocks)}</td></tr>`, ' bgcolor="#FFFFFF" style="background:#FFFFFF"')) : ''}
${close.img || close.signoff ? navy('6px 24px 40px', (close.img ? framed(close.img, 544, 'GREYS') : '') + (close.signoff ? `<p style="margin:${close.img ? '20px' : '0'} 0 0;font-family:${FB};font-size:16px;line-height:1.6;color:${MIST}">${nice(close.signoff).replace(/\n/g, '<br>').replace(/<br>([^<]*)$/, `<br><span style="font-weight:800;color:${PAPER}">$1</span>`)}</p>` : '')) : ''}
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
<tr><td align="center" bgcolor="${PAPER}" style="background:${PAPER};padding:0;border-top:1px solid #E3E6DE">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;margin:0 auto">
<tr><td class="px" bgcolor="${PAPER}" style="background:${PAPER};padding:28px 24px 26px">
<a href="${WEB}" target="_blank" style="text-decoration:none"><img src="${LOGO_INK}" width="170" height="52" alt="GREYS Fine Cheeses" style="display:block;width:170px;height:auto;border:0;font-family:Arial,Helvetica,sans-serif;font-size:20px;font-weight:800;color:${INK}"></a>
${tbl('<tr>' + SHOPS.map(([n, a, c, ph, tel]) => `<td class="col" width="50%" valign="top" style="padding:0 16px 16px 0;font-family:${FB};font-size:13px;line-height:1.6;color:${INK}"><div style="font-weight:800;letter-spacing:.08em">${n}</div>${a}<br>${c}<br><a href="tel:${tel}" style="color:${INK};text-decoration:none">${ph}</a></td>`).join('') + '</tr>', ' style="margin-top:20px"')}
${tbl(`<tr><td style="padding:14px 0 0;border-top:1px solid ${LINE};font-family:${FB};font-size:12px;line-height:1.7;color:${SUB}">
${SOCIAL.concat([['Classes &amp; events', TICKETS]]).map(([t, u]) => `<a href="${u}" target="_blank" style="color:${INK};font-weight:800;text-decoration:underline">${t}</a>`).join(' &nbsp;&middot;&nbsp; ')}<br>
You&rsquo;re getting this because you signed up for GREYS emails or shopped with us. <a href="{{UNSUBSCRIBE_URL}}" target="_blank" style="color:${SUB};text-decoration:underline">Unsubscribe</a><br>
GREYS Fine Cheeses &middot; ${POSTAL}<br>
&copy; ${new Date().getFullYear()} GREYS Fine Cheeses
</td></tr>`)}
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body></html>`;
    if (opts.sample) html = html.replace(/\{\{UNSUBSCRIBE_URL\}\}/g, '#');
    return html;
  };

  // ---------- GREYS email templates ----------
  // photo: a GREYS photo on this site (studio/photos), made absolute when the email is drawn
  const ph = (f) => ({ photo: f });
  M.TEMPLATES = [
    {
      id: 'holiday', name: 'Holiday boards & gifts', note: 'Hero, cheese picks, promo code, events',
      doc: {
        subject: 'Holiday boards, gift boxes & a little something for you',
        preheader: 'Order holiday boards by Dec 20, plus 10% off gift boxes this week only.',
        hero: { eyebrow: 'The holidays at GREYS', headline: 'Boards built for the table you\'re setting', intro: 'Our cheesemongers are cutting to order all month. Tell us how many you\'re feeding and we\'ll do the rest.', img: ph('board.jpg'), btnText: 'Order a board', href: ORDER, note: 'Order by Friday, Dec 20 for pickup before Christmas in Memphis or Nashville.' },
        blocks: [
          { t: 'products', title: 'Cheesemonger picks for December', intro: 'Three wheels we can\'t stop tasting. Ask for a sample at the counter.', items: [
            { img: ph('slate.jpg'), tag: 'Cow · France', name: 'Beaufort d\'Été', desc: 'The prince of Alpine cheeses. Summer milk makes it fruity, floral and nutty.', price: '$38/lb', href: ORDER },
            { img: ph('closeup.jpg'), tag: 'Cow · Vermont', name: 'Bayley Hazen Blue', desc: 'Dense and fudgy, with notes of dark chocolate and toasted nuts.', price: '$34/lb', href: ORDER },
            { img: ph('spread.jpg'), tag: 'Cow · Netherlands', name: 'Artikaas Gouda', desc: 'Aged five years. Butterscotch, toasted nuts and crunchy crystals.', price: '$29/lb', href: ORDER },
          ] },
          { t: 'promo', eyebrow: 'This week only', title: '10% off gift boxes', code: 'CHEERS10', text: 'online or at the counter through Sunday, Dec 7.' },
          { t: 'events', title: 'Come taste with us', items: [
            { date: '2026-12-11', title: 'Cheese & Champagne', line: 'Memphis · 6:30 PM · Six pairings for the season.', href: TICKETS },
            { date: '2026-12-14', title: 'Build-a-Board Workshop', line: 'Nashville · 2:00 PM · Take home the board you make.', href: TICKETS },
          ] },
        ],
        closing: { img: ph('class.jpg'), signoff: 'See you at the counter,\nThe GREYS cheesemongers' },
      },
    },
    {
      id: 'news', name: 'Shop news', note: 'Headline, photo, a few stories, button',
      doc: {
        subject: 'What\'s new at GREYS',
        preheader: 'New cheeses on the counter, and what we\'re pouring this month.',
        hero: { eyebrow: 'News from the counter', headline: 'Fresh wheels just landed', intro: 'Here\'s what\'s new at GREYS this month.', img: ph('spread.jpg'), btnText: '', href: ORDER, note: '' },
        blocks: [
          { t: 'text', title: 'New on the counter', body: 'Tell your customers about the newest cheeses, where they come from and how they taste.\n\nKeep it short and friendly. Two or three lines is plenty.' },
          { t: 'photo', img: ph('shop.jpg'), caption: 'Our Nashville shop on Charlotte Ave.' },
          { t: 'text', title: 'What we\'re pouring', body: 'A few lines about the wines, beers or ciders that pair with this month\'s picks.' },
          { t: 'button', text: 'Shop online', href: ORDER, align: 'center' },
        ],
        closing: { img: '', signoff: 'Cheers,\nThe GREYS cheesemongers' },
      },
    },
    {
      id: 'event', name: 'Event invite', note: 'Big invite, details, ticket button',
      doc: {
        subject: 'You\'re invited: an evening of cheese at GREYS',
        preheader: 'Seats are limited. Grab yours before they\'re gone.',
        hero: { eyebrow: 'You\'re invited', headline: 'An evening of cheese & wine', intro: 'Join our cheesemongers for a guided tasting of six cheeses, each paired with a pour picked to match.', img: ph('class.jpg'), btnText: 'Get tickets', href: TICKETS, note: 'Seats are limited, and these classes usually sell out.' },
        blocks: [
          { t: 'events', title: 'Pick your night', items: [
            { date: '', title: 'Memphis tasting', line: '709 S Mendenhall Rd · 6:30 PM', href: TICKETS },
            { date: '', title: 'Nashville tasting', line: '4101 Charlotte Ave · 6:30 PM', href: TICKETS },
          ] },
          { t: 'text', title: 'What to expect', body: 'About 90 minutes, six cheeses, six pairings and plenty of stories about where each one comes from.\n\nGreat for a date night or a night out with friends.' },
        ],
        closing: { img: ph('guests.jpg'), signoff: 'See you there,\nThe GREYS cheesemongers' },
      },
    },
  ];

  // GREYS photos ({photo:'x.jpg'}) → absolute URLs on this site, so the saved email works in any inbox
  M.photoBase = () => (location.origin && /^https?:/.test(location.origin) ? location.origin : 'https://staff.greyscheese.com') + '/studio/photos/';
  M.resolve = function (doc) {
    const base = M.photoBase();
    const walk = (v) => Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? (v.photo && Object.keys(v).length === 1 ? base + v.photo : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))) : v;
    return walk(JSON.parse(JSON.stringify(doc)));
  };
})();
