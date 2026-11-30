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
  // Studio preview only (opts.edit): marks what can be typed on (data-ed), clicked to change (data-img) and the
  // blocks (data-blk). The email that is saved and sent never has these.
  let EDIT = false;
  const A = (path, rich, plain) => EDIT ? ` data-ed="${path}"${rich ? ' data-rich="1"' : ''}${plain ? ` data-plain="${plain}"` : ''}` : '';
  const AML = (path) => EDIT ? ` data-ed="${path}" data-ml="1"` : '';
  const tbl = (inner, attrs = '') => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"${attrs}>${inner}</table>`;
  const rule = `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="40" height="3" bgcolor="${BRASS}" style="width:40px;height:3px;background:${BRASS};font-size:0;line-height:0">&nbsp;</td></tr></table>`;
  const h2 = (t, path) => t ? rule + `<h2 class="h2"${path ? A(path) : ''} style="margin:12px 0 10px;font-family:${FH};font-size:30px;line-height:1.05;font-weight:700;letter-spacing:.01em;text-transform:uppercase;color:${INK}">${nice(t)}</h2>` : '';
  const h3 = (t, path, size = 21) => t ? `<div${path ? A(path) : ''} style="margin-top:4px;font-family:${FH};font-size:${size}px;line-height:1.1;font-weight:700;text-transform:uppercase;color:${INK}">${nice(t)}</div>` : '';
  // a picture: o = { frame (brass edge, default on), round (corner px), pad, path (Studio: click to change) }
  const pic = (src, w, alt, href, o = {}) => {
    const r = Math.max(0, +o.round || 0), frame = o.frame !== false, pad = o.pad == null ? 4 : o.pad;
    const ir = frame && r ? Math.max(0, r - pad) : r;
    const img = `<img src="${esc(src)}" width="${w}" alt="${esc(alt)}"${EDIT && o.path ? ` data-img="${o.path}"` : ''} style="display:block;width:100%;max-width:${w}px;height:auto;border:0;outline:none;text-decoration:none${ir ? `;border-radius:${ir}px` : ''}">`;
    const inner = href ? `<a href="${esc(url(href))}" target="_blank">${img}</a>` : img;
    if (!frame) return tbl(`<tr><td style="line-height:0;font-size:0">${inner}</td></tr>`);
    return tbl(`<tr><td bgcolor="${BRASS}" style="background:${BRASS};padding:${pad}px;line-height:0;font-size:0${r ? `;border-radius:${r}px` : ''}">${inner}</td></tr>`);
  };
  const framed = (src, w, alt, href, pad = 4, path) => pic(src, w, alt, href, { pad, path });
  // the button's words use a lower-case ink so a block's own heading colour never recolours them
  const BTN_INK = '#06273a';
  const button = (text, href, align = 'left', small, path) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0"${align === 'center' ? ' align="center"' : ''}><tr><td bgcolor="${GOLD}" style="background:${GOLD}"><a href="${esc(url(href, ORDER))}" target="_blank"${path ? A(path) : ''} style="display:inline-block;padding:${small ? '12px 22px' : '16px 32px'};font-family:${FB};font-size:${small ? 12 : 13}px;line-height:1.2;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:${BTN_INK};text-decoration:none">${nice(text || 'Shop now')}</a></td></tr></table>`;
  const eyebrow = (t, color, size = 11.5, path) => t ? `<div${path ? A(path) : ''} style="font-family:${FB};font-size:${size}px;line-height:1.3;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:${color}">${nice(t)}</div>` : '';
  const space = (n) => `<div style="height:${n}px;line-height:${n}px;font-size:0">&nbsp;</div>`;
  const prettyDate = (s, o) => { const d = s ? new Date(s + 'T12:00:00') : null; return d && !isNaN(d) ? d.toLocaleDateString('en-US', o || { weekday: 'long', month: 'long', day: 'numeric' }) : ''; };
  const ytId = (u) => { const m = String(u || '').match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/); return m ? m[1] : ''; };
  M.videoThumb = (u) => { const id = ytId(u); return id ? `https://img.youtube.com/vi/${id}/hqdefault.jpg` : ''; };
  const mapUrl = (q) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);
  M.SHOPS = { memphis: SHOPS[0], nashville: SHOPS[1] };
  const NETS = {
    instagram: ['Instagram', SOCIAL[0][1]], facebook: ['Facebook', SOCIAL[1][1]], tiktok: ['TikTok', 'https://www.tiktok.com/'],
    youtube: ['YouTube', 'https://www.youtube.com/'], google: ['Leave a review', 'https://www.google.com/maps/search/?api=1&query=GREYS+Fine+Cheeses'],
    web: ['greyscheese.com', WEB], tickets: ['Classes & events', TICKETS], order: ['Order online', ORDER],
  };
  M.NETS = NETS;

  // ---------- the blocks inside the white card ----------
  // each returns <tr><td …>…</td></tr> (or '' when there's nothing to show); p is the block's path, e.g. "blocks.3"
  const BLOCKS = {
    text: (b, p) => `<tr><td style="padding:0 0 ${b.html ? 22 : 12}px">${h2(b.title, p + '.title')}<div${A(p + '.html', 1, b.html ? '' : 'body')}>${b.html ? M.rich(b.html) : paras(b.body, P_BODY)}</div></td></tr>`,
    file: (b, p) => b.url ? `<tr><td style="padding:2px 0 26px">${tbl(`<tr><td width="58" valign="middle" style="padding:16px 0 16px 18px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="44" height="54" align="center" valign="middle" bgcolor="${INK}" style="width:44px;height:54px;background:${INK};font-family:${FB};font-size:12px;font-weight:800;letter-spacing:.08em;color:${GOLD}">${esc(b.kind || 'PDF')}</td></tr></table></td>` +
      `<td valign="middle" style="padding:16px 18px 16px 14px">${h3(b.title, p + '.title', 22).replace('margin-top:4px;', '')}${b.note ? `<div${A(p + '.note')} style="margin-top:4px;font-family:${FB};font-size:14px;line-height:1.5;color:${TEXT}">${nice(b.note)}</div>` : ''}` +
      `<div style="margin-top:10px">${button(b.label || 'Download the PDF', b.url, 'left', false, p + '.label')}</div></td></tr>`, ` bgcolor="${CREAM}" style="background:${CREAM};border:1px solid ${LINE}"`)}</td></tr>` : '',
    photo: (b, p) => {
      if (!b.img) return '';
      const w = b.width === 'half' ? 272 : b.width === 'mid' ? 408 : 544;
      const img = pic(b.img, w, b.caption || 'GREYS', b.href, { frame: b.frame, round: b.round, path: p + '.img' });
      return `<tr><td align="center" style="padding:2px 0 24px">${w < 544 ? `<table role="presentation" width="${w + (b.frame === false ? 0 : 8)}" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td>${img}</td></tr></table>` : img}` +
        `${b.caption ? `<div${A(p + '.caption')} style="margin:10px 0 0;font-family:${FB};font-size:14px;line-height:1.45;font-style:italic;color:${SUB};text-align:center">${nice(b.caption)}</div>` : ''}</td></tr>`;
    },
    gallery: (b, p) => {
      const items = (b.items || []).map((x, j) => [x, j]).filter(([x]) => x && x.img);
      if (!items.length) return '';
      const n = Math.min(3, Math.max(2, +b.n || 2)), w = Math.floor(100 / n), iw = n === 2 ? 266 : 174, gap = 8;
      let rows = '';
      for (let i = 0; i < items.length; i += n) {
        const cells = items.slice(i, i + n).map(([x, j], k) => `<td class="pcol" width="${w}%" valign="top" style="padding:0 ${k < n - 1 ? gap : 0}px ${gap * 2}px 0">${pic(x.img, iw, x.caption || 'GREYS', x.href, { frame: b.frame, round: b.round, pad: 3, path: `${p}.items.${j}.img` })}` +
          (x.caption ? `<div${A(`${p}.items.${j}.caption`)} style="margin-top:6px;font-family:${FB};font-size:13px;line-height:1.4;color:${SUB}">${nice(x.caption)}</div>` : '') + '</td>');
        while (cells.length < n) cells.push(`<td class="pcol" width="${w}%">&nbsp;</td>`);
        rows += '<tr>' + cells.join('') + '</tr>';
      }
      return `<tr><td style="padding:0 0 10px">${h2(b.title, p + '.title')}${tbl(rows)}</td></tr>`;
    },
    columns: (b, p) => {
      const cols = (b.cols || []).slice(0, 3);
      if (!cols.length) return '';
      const n = cols.length, w = Math.floor(100 / n), iw = n === 1 ? 544 : n === 2 ? 264 : 168;
      const cells = cols.map((c, j) => {
        const pad = n === 1 ? '0 0 18px' : j === 0 ? '0 10px 18px 0' : j === n - 1 ? '0 0 18px 10px' : '0 5px 18px';
        const q = `${p}.cols.${j}`;
        return `<td class="pcol" width="${w}%" valign="top" style="padding:${pad}">` +
          (c.img ? pic(c.img, iw, c.title || '', c.href, { frame: b.frame, round: b.round, pad: 3, path: q + '.img' }) + space(12) : '') +
          eyebrow(c.tag, BRASS, 11, q + '.tag') + h3(c.title, q + '.title') +
          (c.html ? `<div${A(q + '.html', 1)} style="margin-top:6px">${M.rich(c.html, { size: 15, margin: 8 })}</div>` : '') +
          (c.btnText ? `<div style="margin-top:12px">${button(c.btnText, c.href, 'left', true, q + '.btnText')}</div>` : '') + '</td>';
      }).join('');
      return `<tr><td style="padding:0 0 8px">${h2(b.title, p + '.title')}${tbl('<tr>' + cells + '</tr>')}</td></tr>`;
    },
    button: (b, p) => `<tr><td align="${b.align === 'center' ? 'center' : 'left'}" style="padding:4px 0 28px">${button(b.text, b.href, b.align, false, p + '.text')}</td></tr>`,
    products: (b, p) => {
      const items = (b.items || []).map((x, j) => [x, j]).filter(([x]) => x && (x.name || x.img)).slice(0, 3);
      if (!items.length) return '';
      const n = items.length, w = Math.floor(100 / n), iw = n === 1 ? 544 : n === 2 ? 264 : 168;
      const cells = items.map(([x, j], i) => {
        const pad = n === 1 ? '0 0 18px' : i === 0 ? '0 8px 18px 0' : i === n - 1 ? '0 0 18px 8px' : '0 4px 18px';
        const q = `${p}.items.${j}`;
        return `<td class="pcol" width="${w}%" valign="top" style="padding:${pad}">` +
          (x.img ? pic(x.img, iw, x.name || '', x.href || ORDER, { frame: b.frame, round: b.round, pad: 3, path: q + '.img' }) + space(10) : '') +
          eyebrow(x.tag, BRASS, 11, q + '.tag') + h3(x.name, q + '.name') +
          (x.descHtml ? `<div${A(q + '.descHtml', 1)} style="margin-top:6px">${M.rich(x.descHtml, { size: 14, margin: 6 })}</div>` : x.desc ? `<div${A(q + '.descHtml', 1, 'desc')} style="margin-top:6px;font-family:${FB};font-size:14px;line-height:1.5;color:${TEXT}">${nice(x.desc)}</div>` : '') +
          `<div style="margin-top:8px;font-family:${FB};font-size:14px;line-height:1.5;font-weight:800;color:${INK}">${x.price ? `<span${A(q + '.price')}>${nice(x.price)}</span> &nbsp;` : ''}<a href="${esc(url(x.href, ORDER))}" target="_blank"${A(q + '.link')} style="color:${BRASS};text-decoration:underline">${nice(x.link || 'Add to order')}</a></div></td>`;
      }).join('');
      return `<tr><td style="padding:0 0 8px">${h2(b.title, p + '.title')}${b.intro ? `<div${AML(p + '.intro')}>${paras(b.intro, P_BODY.replace('0 0 14px', '0 0 20px'))}</div>` : ''}${tbl('<tr>' + cells + '</tr>')}</td></tr>`;
    },
    promo: (b, p) => `<tr><td style="padding:4px 0 26px">${tbl(`<tr><td style="padding:20px 22px">${eyebrow(b.eyebrow, BRASS, 11.5, p + '.eyebrow')}` +
      (b.title ? `<div${A(p + '.title')} style="margin-top:6px;font-family:${FH};font-size:26px;line-height:1.05;font-weight:700;text-transform:uppercase;color:${INK}">${nice(b.title)}</div>` : '') +
      `<div style="margin-top:8px;font-family:${FB};font-size:15px;line-height:1.55;color:${TEXT}">${b.code ? `Use code <span${A(p + '.code')} style="display:inline-block;padding:2px 10px;border:2px dashed ${INK};font-weight:800;letter-spacing:.12em;color:${INK}">${esc(b.code)}</span> ` : ''}<span${A(p + '.text')}>${nice(b.text)}</span></div></td></tr>`,
      ` bgcolor="${CREAM}" style="background:${CREAM};border-left:6px solid ${GOLD}"`)}</td></tr>`,
    coupon: (b, p) => {
      const exp = prettyDate(b.expires);
      return `<tr><td style="padding:4px 0 28px">${tbl(`<tr><td align="center" style="padding:24px 22px 26px;text-align:center">` +
        eyebrow(b.eyebrow || 'Your coupon', BRASS, 11.5, p + '.eyebrow') +
        (b.deal ? `<div${A(p + '.deal')} style="margin-top:8px;font-family:${FH};font-size:44px;line-height:1;font-weight:800;text-transform:uppercase;color:${INK}">${nice(b.deal)}</div>` : '') +
        (b.text ? `<div${A(p + '.text')} style="margin-top:8px;font-family:${FB};font-size:15px;line-height:1.5;color:${TEXT}">${nice(b.text)}</div>` : '') +
        (b.code ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:16px auto 0"><tr><td bgcolor="${INK}" style="background:${INK};padding:10px 22px;font-family:'Courier New',Courier,monospace;font-size:24px;line-height:1.1;font-weight:700;letter-spacing:.18em;color:${GOLD}"${A(p + '.code')}>${esc(b.code)}</td></tr></table>` : '') +
        (exp ? `<div style="margin-top:14px;font-family:${FB};font-size:12.5px;line-height:1.4;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#B4472E">Good through ${esc(exp)}</div>` : '') +
        (b.btnText ? `<div style="margin-top:16px">${button(b.btnText, b.href, 'center', false, p + '.btnText')}</div>` : '') +
        (b.fine ? `<div${A(p + '.fine')} style="margin-top:12px;font-family:${FB};font-size:12px;line-height:1.5;color:${SUB}">${nice(b.fine)}</div>` : '') +
        '</td></tr>', ` bgcolor="${CREAM}" style="background:${CREAM};border:2px dashed ${BRASS}"`)}</td></tr>`;
    },
    events: (b, p) => {
      const items = (b.items || []).map((x, j) => [x, j]).filter(([x]) => x && x.title);
      if (!items.length) return '';
      const rows = items.map(([x, j]) => {
        const d = x.date ? new Date(x.date + 'T12:00:00') : null, ok = d && !isNaN(d);
        const mon = ok ? d.toLocaleDateString('en-US', { month: 'short' }) : '', day = ok ? d.getDate() : '';
        const q = `${p}.items.${j}`;
        return tbl(`<tr><td width="70" valign="top"><table role="presentation" width="62" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="width:62px;background:#FFFFFF;border:1px solid ${LINE}">` +
          `<tr><td align="center" bgcolor="${INK}" style="background:${INK};padding:5px 0;font-family:${FB};font-size:11px;line-height:1;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:#FFFFFF">${esc(mon) || '&nbsp;'}</td></tr>` +
          `<tr><td align="center" style="padding:5px 0 7px;font-family:${FH};font-size:30px;line-height:1.05;font-weight:800;color:${BTN_INK}">${esc(day) || '&nbsp;'}</td></tr></table></td>` +
          `<td valign="top" style="padding-left:14px">${h3(x.title, q + '.title').replace('margin-top:4px;', '')}` +
          `<div style="margin-top:4px;font-family:${FB};font-size:14px;line-height:1.5;color:${TEXT}"><span${A(q + '.line')}>${nice(x.line)}</span>${x.line ? ' ' : ''}<a href="${esc(url(x.href, TICKETS))}" target="_blank"${A(q + '.link')} style="color:${BRASS};font-weight:700;text-decoration:underline">${nice(x.link || 'Get tickets')}</a></div></td></tr>`,
          ' style="margin-bottom:14px"');
      }).join('');
      return `<tr><td style="padding:0 0 14px">${h2(b.title, p + '.title')}${space(6)}${rows}</td></tr>`;
    },
    divider: (b) => {
      const k = b.kind || 'line';
      if (k === 'space') return `<tr><td style="padding:0">${space(Math.max(8, Math.min(120, +b.size || 28)))}</td></tr>`;
      if (k === 'dots') return `<tr><td align="center" style="padding:4px 0 26px;font-family:Georgia,serif;font-size:20px;line-height:1;letter-spacing:.6em;color:${BRASS};text-align:center">&bull;&bull;&bull;</td></tr>`;
      if (k === 'brass') return `<tr><td align="center" style="padding:6px 0 30px"><table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td width="80" height="3" bgcolor="${BRASS}" style="width:80px;height:3px;background:${BRASS};font-size:0;line-height:0">&nbsp;</td></tr></table></td></tr>`;
      return `<tr><td style="padding:6px 0 28px"><div style="height:1px;line-height:1px;font-size:0;background:${LINE}">&nbsp;</div></td></tr>`;
    },
    quote: (b, p) => b.text ? `<tr><td align="center" style="padding:6px 10px 28px;text-align:center">` +
      `<div style="font-family:Georgia,'Times New Roman',serif;font-size:64px;line-height:.6;color:${GOLD};height:34px">&ldquo;</div>` +
      `<div${AML(p + '.text')} style="font-family:Georgia,'Times New Roman',serif;font-size:22px;line-height:1.45;font-style:italic;color:${INK}">${nice(b.text).replace(/\n/g, '<br>')}</div>` +
      (b.who ? `<div style="margin-top:14px">${eyebrow(b.who, BRASS, 11.5, p + '.who')}</div>` : '') + '</td></tr>' : '',
    video: (b, p) => {
      const thumb = b.img || M.videoThumb(b.url);
      if (!b.url && !thumb) return '';
      return `<tr><td style="padding:2px 0 26px">${h2(b.title, p + '.title')}` +
        (thumb ? pic(thumb, 544, b.title || 'Watch the video', b.url, { frame: b.frame, round: b.round, path: p + '.img' }) : '') +
        `<div style="margin-top:14px">${button(b.label || '▶  Watch the video', b.url, 'center', false, p + '.label')}</div>` +
        (b.caption ? `<div${A(p + '.caption')} style="margin:10px 0 0;font-family:${FB};font-size:14px;line-height:1.45;font-style:italic;color:${SUB};text-align:center">${nice(b.caption)}</div>` : '') + '</td></tr>';
    },
    social: (b, p) => {
      const items = (b.items || []).filter((x) => x && (x.net || x.label));
      if (!items.length) return '';
      const pills = items.map((x, j) => {
        const n = NETS[x.net] || [x.label || 'Link', x.url];
        return `<td style="padding:0 4px 8px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${INK}" style="background:${INK};border-radius:999px"><a href="${esc(url(x.url || n[1]))}" target="_blank"${A(`${p}.items.${j}.label`)} style="display:inline-block;padding:10px 18px;font-family:${FB};font-size:13px;line-height:1.2;font-weight:800;letter-spacing:.06em;color:#FFFFFF;text-decoration:none">${nice(x.label || n[0])}</a></td></tr></table></td>`;
      }).join('');
      return `<tr><td align="center" style="padding:4px 0 24px;text-align:center">${b.title ? `<div${A(p + '.title')} style="margin:0 0 12px;font-family:${FH};font-size:24px;line-height:1.1;font-weight:700;text-transform:uppercase;color:${INK}">${nice(b.title)}</div>` : ''}` +
        `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr>${pills}</tr></table></td></tr>`;
    },
    shops: (b, p) => {
      const keys = (b.shops && b.shops.length ? b.shops : ['memphis', 'nashville']).filter((k) => M.SHOPS[k]);
      if (!keys.length) return '';
      const n = keys.length, w = Math.floor(100 / n);
      const cells = keys.map((k, i) => {
        const [name, a, c, ph, tel] = M.SHOPS[k];
        const hours = (b.hours || {})[k];
        const pad = n === 1 ? '0 0 16px' : i === 0 ? '0 10px 16px 0' : '0 0 16px 10px';
        return `<td class="pcol" width="${w}%" valign="top" style="padding:${pad}">${tbl(`<tr><td style="padding:16px 18px">` +
          eyebrow(name, BRASS, 12) + `<div style="margin-top:6px;font-family:${FB};font-size:14.5px;line-height:1.55;color:${TEXT}">${a}<br>${c}<br><a href="tel:${tel}" style="color:${BTN_INK};font-weight:700;text-decoration:none">${ph}</a></div>` +
          (hours ? `<div${AML(`${p}.hours.${k}`)} style="margin-top:8px;font-family:${FB};font-size:13px;line-height:1.5;color:${SUB}">${nice(hours).replace(/\n/g, '<br>')}</div>` : '') +
          `<div style="margin-top:10px;font-family:${FB};font-size:13px;font-weight:800;letter-spacing:.08em;text-transform:uppercase"><a href="${esc(mapUrl('GREYS Fine Cheeses ' + a + ', ' + c))}" target="_blank" style="color:${BRASS};text-decoration:underline">Get directions</a></div>` +
          `</td></tr>`, ` bgcolor="${CREAM}" style="background:${CREAM};border:1px solid ${LINE}"`)}</td>`;
      }).join('');
      return `<tr><td style="padding:0 0 10px">${h2(b.title, p + '.title')}${tbl('<tr>' + cells + '</tr>')}</td></tr>`;
    },
  };

  // ---------- a block's own look: background, text and heading colours, fonts, centred ----------
  M.BG = { '': ['None', ''], cream: ['Cream', CREAM], mist: ['Mist', '#E8EEF2'], gold: ['Butter', '#FBEFCF'], navy: ['Navy', INK], white: ['White border', '#FFFFFF'] };
  M.TEXT_COLORS = { '': ['Auto', ''], navy: ['Navy', INK], brass: ['Brass', BRASS], coral: ['Coral', '#C4553A'], grey: ['Grey', SUB], white: ['White', '#FFFFFF'], gold: ['Gold', GOLD] };
  M.FONTS = {
    '': ['Standard', ''],
    nunito: ['Nunito Sans (GREYS body)', FB],
    barlow: ['Barlow Condensed (GREYS headings)', FH],
    georgia: ['Georgia (classic serif)', "Georgia,'Times New Roman',serif"],
    playfair: ['Playfair Display (fancy serif)', "'Playfair Display',Georgia,'Times New Roman',serif"],
    arial: ['Arial (plain)', 'Arial,Helvetica,sans-serif'],
    trebuchet: ['Trebuchet', "'Trebuchet MS',Helvetica,Arial,sans-serif"],
    courier: ['Courier (typewriter)', "'Courier New',Courier,monospace"],
  };
  function styled(html, s) {
    if (!html || !s) return html;
    const dark = s.bg === 'navy';
    const tc = (M.TEXT_COLORS[s.text] || [])[1] || (dark ? MIST : '');
    const hc = (M.TEXT_COLORS[s.head] || [])[1] || (dark ? PAPER : '');
    let out = html;
    if (tc) out = out.split(`color:${TEXT}`).join(`color:${tc}`).split(`color:${SUB}`).join(`color:${tc}`);
    if (hc) out = out.replace(/([;"])color:#06273A/g, `$1color:${hc}`);
    if (dark) out = out.split(`color:${BRASS}`).join(`color:${GOLD}`);
    const bf = (M.FONTS[s.font] || [])[1], hf = (M.FONTS[s.hfont] || [])[1];
    if (bf && bf !== FB) out = out.split(FB).join(bf);
    if (hf && hf !== FH) out = out.split(FH).join(hf);
    if (s.align === 'center') {
      out = out.replace(/<table role="presentation" cellpadding="0" cellspacing="0" border="0">/g, '<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center">')
        .replace(/^<tr><td([^>]*?)style="/, '<tr><td$1style="text-align:center;');
    }
    const bg = (M.BG[s.bg] || [])[1];
    if (bg) {
      const m = out.match(/^<tr><td([^>]*)>([\s\S]*)<\/td><\/tr>$/);
      if (m) {
        const border = s.bg === 'white' ? `;border:2px solid ${LINE}` : '';
        const r = +s.round || 0;
        out = `<tr><td style="padding:0 0 24px">${tbl(`<tr><td${m[1].replace(/padding:[^;"]*;?/, 'padding:22px 22px 8px;')}>${m[2]}</td></tr>`, ` bgcolor="${bg}" style="background:${bg}${border}${r ? `;border-radius:${r}px` : ''}"`)}</td></tr>`;
      }
    }
    return out;
  }
  M.styled = styled;

  // what the Studio shows for a block that has nothing in it yet
  const EMPTY = { photo: 'Photo: pick a picture', gallery: 'Gallery: add pictures', products: 'Products: add an item', events: 'Events: add an event', file: 'PDF: upload a file', video: 'Video: paste a YouTube link', social: 'Social: add a link', quote: 'Quote: type the words', columns: 'Columns: add a column', shops: 'Visit us' };
  M.BLOCK_TYPES = [
    { t: 'text', label: 'Text', hint: 'A heading and words', group: 'Words' },
    { t: 'quote', label: 'Quote', hint: 'A big quote from a customer or cheesemaker', group: 'Words' },
    { t: 'button', label: 'Button', hint: 'A gold button with a link', group: 'Words' },
    { t: 'columns', label: 'Columns', hint: '2 or 3 side-by-side, each with a picture, words and a button', group: 'Layout' },
    { t: 'divider', label: 'Divider or space', hint: 'A line, dots, a brass rule or just space', group: 'Layout' },
    { t: 'photo', label: 'Photo', hint: 'One picture, framed or not, linked or not', group: 'Pictures' },
    { t: 'gallery', label: 'Gallery', hint: 'A grid of 2 to 9 pictures', group: 'Pictures' },
    { t: 'video', label: 'Video', hint: 'A YouTube or Instagram video people tap to watch', group: 'Pictures' },
    { t: 'products', label: 'Products', hint: 'Up to 3 cheeses or items with prices', group: 'Selling' },
    { t: 'promo', label: 'Promo code', hint: 'A deal with a code to copy', group: 'Selling' },
    { t: 'coupon', label: 'Coupon', hint: 'A big coupon with a code and an end date', group: 'Selling' },
    { t: 'events', label: 'Events', hint: 'Classes and tastings with dates', group: 'Selling' },
    { t: 'file', label: 'PDF or file', hint: 'A menu, flyer or price list to download', group: 'Selling' },
    { t: 'shops', label: 'Visit us', hint: 'Shop addresses, hours and directions', group: 'GREYS' },
    { t: 'social', label: 'Social links', hint: 'Instagram, Facebook, reviews and more', group: 'GREYS' },
  ];
  const inAWeek = () => { const d = new Date(Date.now() + 7 * 864e5); return d.toISOString().slice(0, 10); };
  M.newBlock = (t) => ({
    text: { t, title: 'A new heading', html: '<p>Write a few friendly lines here.</p>' },
    quote: { t, text: 'The best cheese shop I\'ve ever walked into.', who: 'A happy customer' },
    columns: { t, title: '', cols: [
      { img: '', tag: '', title: 'First thing', html: '<p>A line or two about it.</p>', btnText: 'Learn more', href: ORDER },
      { img: '', tag: '', title: 'Second thing', html: '<p>A line or two about it.</p>', btnText: 'Learn more', href: ORDER },
    ] },
    divider: { t, kind: 'line', size: 28 },
    gallery: { t, title: '', n: 2, items: [{ img: '', href: '', caption: '' }, { img: '', href: '', caption: '' }] },
    video: { t, title: '', url: '', img: '', label: '▶  Watch the video', caption: '' },
    coupon: { t, eyebrow: 'Just for you', deal: '15% off', text: 'your next cheese board', code: 'GREYS15', expires: inAWeek(), btnText: 'Order online', href: ORDER, fine: 'One per customer. Online or at the counter.' },
    social: { t, title: 'Follow along', items: [{ net: 'instagram' }, { net: 'facebook' }, { net: 'google' }] },
    shops: { t, title: 'Come see us', shops: ['memphis', 'nashville'], hours: {} },
    products: { t, title: 'Cheesemonger picks', intro: '', items: [{ tag: 'Cow · France', name: 'Cheese name', desc: 'One line on how it tastes.', price: '$00/lb', href: ORDER }] },
    promo: { t, eyebrow: 'This week only', title: '10% off', code: 'GREYS10', text: 'online or at the counter.' },
    events: { t, title: 'Come taste with us', items: [{ date: '', title: 'Class name', line: 'Memphis · 6:30 PM', href: TICKETS }] },
    photo: { t, img: '', caption: '' },
    file: { t, title: 'Holiday menu', note: 'Everything we\'re making this season, with prices.', url: '', label: 'Download the PDF', kind: 'PDF' },
    button: { t, text: 'Shop now', href: ORDER, align: 'left' },
  })[t];

  M.block = function (b, i) {
    const fn = BLOCKS[b && b.t];
    if (!fn) return '';
    let html = styled(fn(b, 'blocks.' + i), b.style);
    if (EDIT) {
      if (!html) html = `<tr><td style="padding:0 0 20px"><div${b.t === 'photo' ? ` data-img="blocks.${i}.img"` : ''} style="border:2px dashed #C9D2DA;border-radius:8px;padding:26px 12px;text-align:center;font-family:${FB};font-size:14px;font-weight:700;color:${SUB};cursor:pointer">${esc(EMPTY[b.t] || 'Empty block')}</div></td></tr>`;
      html = html.replace(/^<tr/, `<tr data-blk="${i}"`);
    }
    return html;
  };

  // ---------- the whole email ----------
  // opts.sample: fill merge tags with sample values (for the Studio preview); otherwise tags stay for the sender
  M.render = function (doc, opts = {}) {
    const d = doc || {}, hero = d.hero || {};
    EDIT = !!opts.edit;
    const blocks = (d.blocks || []).map((b, i) => M.block(b, i)).join('');
    const navCells = NAV.map(([t, u], i) => `<td class="nav" align="center" width="${i === 1 ? 36 : 32}%" style="padding:11px 4px;font-family:${FH};font-size:17px;line-height:1.2;font-weight:700;letter-spacing:1.4px;text-transform:uppercase"><a href="${u}" target="_blank" style="color:#FAFAFA;text-decoration:none">${t}</a></td>`).join('');
    const navy = (pad, inner, cls = 'px') => `<tr><td class="${cls}" bgcolor="${INK}" style="background:${INK};padding:${pad}">${inner}</td></tr>`;
    const pre = d.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all">${esc(d.preheader)}${'&#847;&zwnj;&nbsp;'.repeat(40)}</div>` : '';
    const close = d.closing || {};
    let html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>${esc(d.subject || 'GREYS Fine Cheeses')}</title>
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700;800&family=Nunito+Sans:ital,wght@0,400;0,700;0,800;1,400${/playfair/.test(JSON.stringify(d.blocks || [])) ? '&family=Playfair+Display:ital,wght@0,700;1,400' : ''}&display=swap" rel="stylesheet">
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
${navy('34px 24px 24px', eyebrow(hero.eyebrow, GOLD, 12.5, 'hero.eyebrow') +
  (hero.headline ? `<h1 class="h1"${A('hero.headline')} style="margin:12px 0 0;font-family:${FH};font-size:50px;line-height:1;font-weight:700;letter-spacing:.01em;text-transform:uppercase;color:${PAPER}">${nice(hero.headline)}</h1>` : '') +
  (hero.introHtml ? `<div style="height:16px;line-height:16px;font-size:0">&nbsp;</div><div${A('hero.introHtml', 1)}>` + M.rich(hero.introHtml, { size: 17, color: MIST, link: GOLD }) + '</div>' : hero.intro ? `<div${A('hero.introHtml', 1, 'intro')}>` + paras(hero.intro, `margin:16px 0 0;font-family:${FB};font-size:17px;line-height:1.6;color:${MIST}`) + '</div>' : ''))}
${hero.img ? navy('0 24px 26px', pic(hero.img, 544, hero.headline || 'GREYS', hero.href, { frame: hero.frame, round: hero.round, path: 'hero.img' })) : ''}
${hero.btnText ? navy('0 24px 36px', button(hero.btnText, hero.href, 'left', false, 'hero.btnText') + (hero.note ? `<div${A('hero.note')} style="margin-top:12px;font-family:${FB};font-size:13px;line-height:1.5;color:${DIM}">${nice(hero.note)}</div>` : '')) : '<tr><td style="height:4px;line-height:4px;font-size:0">&nbsp;</td></tr>'}
${blocks ? navy('0 24px 28px', tbl(`<tr><td class="card" style="padding:32px 28px 10px">${tbl(blocks)}</td></tr>`, ' bgcolor="#FFFFFF" style="background:#FFFFFF"')) : ''}
${close.img || close.signoff ? navy('6px 24px 40px', (close.img ? pic(close.img, 544, 'GREYS', close.href, { frame: close.frame, round: close.round, path: 'closing.img' }) : '') + (close.signoff ? `<p${AML('closing.signoff')} style="margin:${close.img ? '20px' : '0'} 0 0;font-family:${FB};font-size:16px;line-height:1.6;color:${MIST}">${nice(close.signoff).replace(/\n/g, '<br>').replace(/<br>([^<]*)$/, `<br><span style="font-weight:800;color:${PAPER}">$1</span>`)}</p>` : '')) : ''}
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
    EDIT = false;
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
