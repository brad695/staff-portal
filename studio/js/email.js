/* GREYS Studio — marketing emails: the home screen's "Marketing emails" row and the email editor.
   Left: the words and pictures (subject, top of the email, blocks you can add / move / remove, sign-off).
   Right: the real email, live, at desktop or phone width. Saves itself like a design (studio_designs, kind 'email',
   pages[0] = { email: doc, html, emTemplateId }). Every save also copies the finished email into em_templates, so it
   shows up as a template in the manager's Email Campaigns, which sends it to the email list (send-campaign-batch,
   SendGrid). The Send button here sends a test and opens Email Campaigns.
   Drawing lives in email-render.js (GS.EMAIL). */
(function () {
  const GS = window.GS, h = GS.h, $ = GS.$, M = GS.EMAIL;
  const EM = (GS.EM = { cur: null });
  const KIND = 'email';
  const view = $('#email-ed');
  const home = $('#home');

  // ---------- home: templates + saved emails ----------
  function previewFrame(html) {
    const f = h('iframe', { class: 'em-mini', tabindex: '-1', 'aria-hidden': 'true', loading: 'lazy', sandbox: '' });
    f.srcdoc = html;
    return f;
  }
  function renderHome() {
    const g = $('#home-emails');
    if (!g) return;
    g.innerHTML = '';
    const S = GS.Store;
    const mine = (S.designs || []).filter((d) => d.kind === KIND);
    mine.forEach((d) => {
      const img = d.thumb ? h('img', { src: d.thumb, alt: '', class: 'em-thumb' }) : h('div', { class: 'muted' }, GS.iconEl('image', 28));
      const more = h('button', { class: 'ibtn sm', title: 'More', 'aria-label': 'More actions for ' + d.name, html: GS.icon('more', 18), onclick: (e) => { e.stopPropagation(); menu(more, d); } });
      g.append(h('div', { class: 'card', role: 'button', tabindex: '0', onclick: () => GS.UI.openById(d.id), onkeydown: (e) => { if (e.key === 'Enter') GS.UI.openById(d.id); } },
        h('div', { class: 'thumb em-th' }, img, h('span', { class: 'pill' }, 'Email')),
        h('div', { class: 'meta' }, h('div', null, h('div', { class: 't' }, d.name || 'Untitled email'), h('div', { class: 's' }, GS.fmtAgo(d.updatedAt) + ' · Email')), more)));
    });
    M.TEMPLATES.forEach((t) => {
      g.append(h('button', { class: 'card', onclick: () => EM.newFromTemplate(t) },
        h('div', { class: 'thumb em-th' }, previewFrame(M.render(M.resolve(t.doc), { sample: true })), h('span', { class: 'pill gold' }, 'Template')),
        h('div', { class: 'meta' }, h('div', null, h('div', { class: 't' }, t.name), h('div', { class: 's' }, t.note)))));
    });
    fitMinis();
  }
  // the template previews are the real email at 600 px, shrunk to the card
  function fitMinis() { document.querySelectorAll('#home-emails .em-mini').forEach((f) => { const w = f.parentNode.clientWidth; if (w) f.style.transform = `scale(${w / 600})`; }); }
  window.addEventListener('resize', GS.debounce(fitMinis, 100));
  function menu(anchor, d) {
    const m = h('div', { class: 'menu' },
      h('button', { onclick: () => { GS.pop.close(); GS.UI.openById(d.id); } }, GS.iconEl('edit', 18), 'Open'),
      h('button', { onclick: async () => { GS.pop.close(); const full = await GS.Store.getDesign(d.id); if (!full) return; const copy = Object.assign(full, { id: GS.uid('d'), name: (d.name || 'Email') + ' copy', createdAt: Date.now() }); if (copy.pages && copy.pages[0]) delete copy.pages[0].emTemplateId; /* the copy gets its own Email Campaigns template */ await GS.Store.saveDesign(copy, d.thumb).catch((e) => GS.toast(e.message || 'Could not duplicate', 'err')); GS.toast('Made a copy', 'ok'); } }, GS.iconEl('copy', 18), 'Make a copy'),
      h('hr'),
      h('button', { style: { color: 'var(--danger)' }, onclick: async () => { GS.pop.close(); if (await GS.confirmModal('Delete “' + (d.name || 'Untitled email') + '”? This can’t be undone.', 'Delete', true)) GS.Store.deleteDesign(d.id).catch(() => GS.toast('Could not delete it', 'err')); } }, GS.iconEl('trash', 18), 'Delete'));
    GS.pop.open(anchor, m, { alignRight: true });
  }
  GS.bus.on('designs', () => { if (view.hidden) renderHome(); });
  GS.bus.on('store', renderHome);
  EM.renderHome = renderHome;

  // ---------- open / close ----------
  EM.isEmail = (d) => d && d.kind === KIND;
  EM.newFromTemplate = function (t) {
    const doc = M.resolve(t.doc);
    open({ id: GS.uid('d'), name: t.name, w: 600, h: 1600, unit: 'px', kind: KIND, createdAt: Date.now(), pages: [{ email: doc, els: [] }] }, true);
  };
  EM.open = (d) => open(d, false);
  function open(d, isNew) {
    const page = (d.pages && d.pages[0]) || {};
    EM.cur = { id: d.id, name: d.name || 'Untitled email', createdAt: d.createdAt || Date.now(), doc: page.email || M.resolve(M.TEMPLATES[0].doc), emId: isNew ? null : page.emTemplateId || null };
    home.hidden = true; $('#editor').hidden = true; view.hidden = false;
    GS.pop.close();
    $('#em-name').value = EM.cur.name;
    setStatus('saved');
    buildForm();
    draw();
    const tag = 'd-' + d.id;
    if (location.hash.slice(1) !== tag) { try { history.replaceState(null, '', '#' + tag); } catch (e) { /* keep */ } }
    if (isNew || !EM.cur.emId) { dirty = true; saveNow(); } // a new email, or one not yet in Email Campaigns, saves (and copies over) right away
  }
  EM.close = async function () {
    if (dirty) await saveNow();
    EM.cur = null;
    view.hidden = true; home.hidden = false;
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* keep */ }
    renderHome();
    GS.bus.emit('designs');
  };
  EM.isOpen = () => !view.hidden;

  // ---------- saving ----------
  let dirty = false, saving = null, timer = 0;
  function setStatus(st) {
    const el = $('#em-status');
    el.classList.toggle('err', st === 'error');
    el.innerHTML = st === 'saving' ? GS.icon('cloud', 16) + '<span>Saving…</span>' : st === 'error' ? GS.icon('cloud', 16) + '<span>Not saved</span>' : st === 'dirty' ? GS.icon('cloud', 16) + '<span>Edited</span>' : GS.icon('cloudcheck', 16) + '<span>Saved</span>';
  }
  function changed() {
    dirty = true;
    setStatus('dirty');
    drawSoon();
    clearTimeout(timer);
    timer = setTimeout(saveNow, 900);
  }
  async function saveNow() {
    clearTimeout(timer);
    if (!EM.cur || !dirty) return;
    if (saving) { await saving; if (!dirty) return; }
    dirty = false;
    setStatus('saving');
    const c = EM.cur;
    const html = M.render(c.doc);
    saving = (async () => {
      const thumb = await makeThumb(c.doc);
      await syncTemplate(c, html);
      await GS.Store.saveDesign({ id: c.id, name: c.name, w: 600, h: 1600, unit: 'px', kind: KIND, createdAt: c.createdAt, pages: [{ email: c.doc, html, emTemplateId: c.emId, els: [] }] }, thumb);
    })();
    try { await saving; setStatus(dirty ? 'dirty' : 'saved'); }
    catch (e) { dirty = true; setStatus('error'); GS.toast(e.message || 'Could not save the email', 'err'); }
    saving = null;
  }
  // the same email as a template in Email Campaigns (em_templates); design.studio marks it as made here
  let syncWarned = false;
  async function syncTemplate(c, html) {
    const sb = GS.Store.sb;
    if (!sb) return;
    const row = { name: c.name, subject: c.doc.subject || '', preheader: c.doc.preheader || '', html, design: { studio: c.id }, updated_at: new Date().toISOString() };
    try {
      let id = null;
      if (c.emId) { const { data, error } = await sb.from('em_templates').update(row).eq('id', c.emId).select('id'); if (error) throw error; id = data && data[0] && data[0].id; }
      if (!id) { const { data, error } = await sb.from('em_templates').insert(row).select('id').single(); if (error) throw error; id = data.id; }
      c.emId = id;
      syncWarned = false;
    } catch (e) {
      console.warn('em_templates', e);
      if (!syncWarned) { syncWarned = true; GS.toast('Saved in Studio, but it couldn’t reach Email Campaigns yet. It will try again on the next change.', 'err'); }
    }
  }
  EM.flush = () => saveNow();

  window.addEventListener('beforeunload', (e) => { if (EM.isOpen() && dirty) { saveNow(); e.preventDefault(); e.returnValue = ''; } });

  // a small picture of the top of the email for the home screen: navy, GREYS, the eyebrow + headline, the hero photo
  function loadImg(src) {
    return new Promise((res) => { if (!src) return res(null); const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; setTimeout(() => res(null), 4000); });
  }
  async function makeThumb(doc) {
    const W = 280, H = 280, s = W / 600;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const x = cv.getContext('2d');
    x.fillStyle = '#06273A'; x.fillRect(0, 0, W, H);
    x.fillStyle = '#E6B33C'; x.font = `800 ${Math.round(46 * s)}px "League Spartan", "Arial Black", Arial`; x.fillText('GREYS', 24 * s, 70 * s);
    x.fillStyle = 'rgba(245,247,242,.9)'; x.fillRect(24 * s, 100 * s, 552 * s, 1); x.fillRect(24 * s, 140 * s, 552 * s, 1);
    const hero = doc.hero || {};
    x.fillStyle = '#E6B33C'; x.font = `800 ${Math.round(13 * s * 1.2)}px "Nunito Sans", Arial`; x.fillText(String(hero.eyebrow || '').toUpperCase().slice(0, 40), 24 * s, 190 * s);
    x.fillStyle = '#F5F7F2'; x.font = `700 ${Math.round(50 * s)}px "Barlow Condensed", "Arial Narrow", Arial`;
    const words = String(hero.headline || '').toUpperCase().split(/\s+/); let line = '', y = 240 * s, lines = 0;
    for (const w of words) { const t = line ? line + ' ' + w : w; if (x.measureText(t).width > 552 * s && line) { x.fillText(line, 24 * s, y); y += 50 * s; line = w; if (++lines >= 3) { line = ''; break; } } else line = t; }
    if (line) { x.fillText(line, 24 * s, y); y += 50 * s; }
    const img = await loadImg(hero.img);
    if (img) {
      const top = y + 6 * s, bw = 552 * s, bh = Math.min(H - top - 8, bw * img.naturalHeight / img.naturalWidth);
      if (bh > 20) {
        x.fillStyle = '#896D39'; x.fillRect(24 * s - 2, top - 2, bw + 4, bh + 4);
        const r = bw / bh, ir = img.naturalWidth / img.naturalHeight;
        let sw = img.naturalWidth, sh = img.naturalHeight, sx = 0, sy = 0;
        if (ir > r) { sw = sh * r; sx = (img.naturalWidth - sw) / 2; } else { sh = sw / r; sy = (img.naturalHeight - sh) / 2; }
        x.drawImage(img, sx, sy, sw, sh, 24 * s, top, bw, bh);
      }
    }
    try { return cv.toDataURL('image/jpeg', 0.78); } catch (e) { return ''; }
  }

  // ---------- preview ----------
  let drawT = 0;
  const drawSoon = () => { clearTimeout(drawT); drawT = setTimeout(draw, 160); };
  function draw() {
    if (!EM.cur) return;
    const f = $('#em-frame');
    const y = f.contentWindow && f.contentWindow.scrollY;
    f.onload = () => { try { if (y) f.contentWindow.scrollTo(0, y); } catch (e) { /* keep */ } };
    f.srcdoc = M.render(EM.cur.doc, { sample: true });
  }
  view.querySelectorAll('[data-w]').forEach((b) => (b.onclick = () => {
    view.querySelectorAll('[data-w]').forEach((x) => x.classList.toggle('on', x === b));
    $('#em-frame').style.width = b.dataset.w;
  }));

  // ---------- form helpers ----------
  const lab = (t, el, hint) => h('label', { class: 'em-f' }, h('span', { class: 'flabel' }, t), el, hint ? h('span', { class: 'em-hint' }, hint) : null);
  function field(obj, key, label, o = {}) {
    const el = o.area ? h('textarea', { class: 'input', rows: o.rows || 3 }) : h('input', { class: 'input', type: o.type || 'text' });
    el.value = obj[key] == null ? '' : obj[key];
    if (o.ph) el.placeholder = o.ph;
    el.addEventListener('input', () => { obj[key] = el.value; changed(); });
    el.addEventListener('keydown', (e) => e.stopPropagation());
    return lab(label, el, o.hint);
  }
  function picField(obj, key, label) {
    const box = h('div', { class: 'em-pic' });
    const paint = () => {
      box.innerHTML = '';
      if (obj[key]) box.append(h('img', { src: obj[key], alt: '' }));
      else box.append(h('div', { class: 'em-pic-empty' }, GS.iconEl('image', 22), h('span', null, 'No picture')));
      box.append(h('div', { class: 'em-pic-btns' },
        h('button', { class: 'btn sm', type: 'button', onclick: () => pickPhoto((u) => { obj[key] = u; paint(); changed(); }) }, obj[key] ? 'Change' : 'Choose'),
        obj[key] ? h('button', { class: 'btn sm', type: 'button', onclick: () => { obj[key] = ''; paint(); changed(); } }, 'Remove') : null));
    };
    paint();
    return h('div', { class: 'em-f' }, h('span', { class: 'flabel' }, label), box);
  }
  const sec = (title, ...kids) => h('section', { class: 'em-sec' }, h('h4', null, title), ...kids);

  // ---------- the form ----------
  const NAMES = { text: 'Text', products: 'Products', promo: 'Promo code', events: 'Events', photo: 'Photo', button: 'Button' };
  function buildForm() {
    const c = EM.cur, d = c.doc;
    d.hero = d.hero || {}; d.blocks = d.blocks || []; d.closing = d.closing || {};
    const box = $('#em-form');
    const keep = box.scrollTop;
    box.innerHTML = '';
    box.append(sec('Inbox',
      field(d, 'subject', 'Subject line', { hint: 'What people see in their inbox. Keep it under about 50 characters.' }),
      field(d, 'preheader', 'Preview text', { hint: 'The grey line after the subject in most inboxes.' })));
    box.append(sec('Top of the email',
      field(d.hero, 'eyebrow', 'Small gold line'),
      field(d.hero, 'headline', 'Headline'),
      field(d.hero, 'intro', 'Intro', { area: true }),
      picField(d.hero, 'img', 'Big picture'),
      h('div', { class: 'row2' }, field(d.hero, 'btnText', 'Button words', { ph: 'Leave empty for no button' }), field(d.hero, 'href', 'Button link', { ph: 'https://' })),
      field(d.hero, 'note', 'Small note under the button')));
    const list = h('div', { class: 'em-blocks' });
    d.blocks.forEach((b, i) => list.append(blockCard(b, i)));
    if (!d.blocks.length) list.append(h('div', { class: 'empty', style: { padding: '14px' } }, 'No blocks yet. Add text, products, a promo code or events.'));
    const add = h('button', { class: 'btn block', type: 'button', onclick: () => {
      const m = h('div', { class: 'menu' });
      M.BLOCK_TYPES.forEach((bt) => m.append(h('button', { onclick: () => { GS.pop.close(); d.blocks.push(M.newBlock(bt.t)); open1 = d.blocks.length - 1; buildForm(); changed(); } }, h('div', null, h('b', null, bt.label), h('div', { class: 'muted', style: { fontSize: '12px' } }, bt.hint)))));
      GS.pop.open(add, m, { title: 'Add a block' });
    } }, GS.iconEl('plus', 18), 'Add a block');
    box.append(sec('The white card', list, add));
    box.append(sec('Sign-off',
      picField(d.closing, 'img', 'Closing picture'),
      field(d.closing, 'signoff', 'Sign-off', { area: true, rows: 2, hint: 'The last line comes out in bold.' })));
    box.append(h('p', { class: 'em-hint', style: { padding: '0 4px 24px' } }, 'The footer with both shops, the unsubscribe link and the mailing address is added to every email for you.'));
    box.scrollTop = keep;
  }
  let open1 = -1; // the block card that starts open
  function blockCard(b, i) {
    const d = EM.cur.doc;
    const move = (k) => { const j = i + k; if (j < 0 || j >= d.blocks.length) return; [d.blocks[i], d.blocks[j]] = [d.blocks[j], d.blocks[i]]; open1 = j; buildForm(); changed(); };
    const title = b.title || b.text || b.caption || '';
    const body = h('div', { class: 'em-bbody' });
    const card = h('details', { class: 'em-block' }, h('summary', null,
      h('span', { class: 'em-btype' }, NAMES[b.t] || b.t), h('span', { class: 'em-btitle' }, title),
      h('span', { class: 'em-bact' },
        h('button', { class: 'ibtn sm', type: 'button', title: 'Move up', 'aria-label': 'Move up', disabled: i === 0 ? '' : null, onclick: (e) => { e.preventDefault(); move(-1); } }, '↑'),
        h('button', { class: 'ibtn sm', type: 'button', title: 'Move down', 'aria-label': 'Move down', disabled: i === d.blocks.length - 1 ? '' : null, onclick: (e) => { e.preventDefault(); move(1); } }, '↓'),
        h('button', { class: 'ibtn sm', type: 'button', title: 'Remove', 'aria-label': 'Remove block', html: GS.icon('trash', 16), onclick: async (e) => { e.preventDefault(); if (await GS.confirmModal('Remove this ' + (NAMES[b.t] || 'block').toLowerCase() + ' block?', 'Remove', true)) { d.blocks.splice(i, 1); buildForm(); changed(); } } }))),
    body);
    if (open1 === i) card.open = true;
    const F = (k, l, o) => field(b, k, l, o);
    if (b.t === 'text') body.append(F('title', 'Heading'), F('body', 'Words', { area: true, rows: 5, hint: 'Leave a blank line for a new paragraph. **Two stars** make words bold.' }));
    else if (b.t === 'photo') body.append(picField(b, 'img', 'Picture'), F('caption', 'Caption'), F('href', 'Link when clicked', { ph: 'Optional' }));
    else if (b.t === 'button') body.append(F('text', 'Button words'), F('href', 'Link'), alignPick(b));
    else if (b.t === 'promo') body.append(F('eyebrow', 'Small line'), F('title', 'Deal'), F('code', 'Code'), F('text', 'After the code', { hint: 'e.g. “online or at the counter through Sunday.”' }));
    else if (b.t === 'products') body.append(F('title', 'Heading'), F('intro', 'Intro', { area: true, rows: 2 }), itemsEditor(b, 'products'));
    else if (b.t === 'events') body.append(F('title', 'Heading'), itemsEditor(b, 'events'));
    return card;
  }
  function alignPick(b) {
    const s = h('select', { class: 'select' }, h('option', { value: 'left' }, 'Left'), h('option', { value: 'center' }, 'Center'));
    s.value = b.align || 'left';
    s.onchange = () => { b.align = s.value; changed(); };
    return lab('Position', s);
  }
  function itemsEditor(b, kind) {
    const wrap = h('div', { class: 'em-items' });
    b.items = b.items || [];
    const max = kind === 'products' ? 3 : 6;
    b.items.forEach((it, i) => {
      const head = h('div', { class: 'em-item-head' }, h('b', null, (kind === 'products' ? 'Item ' : 'Event ') + (i + 1)), h('div', { class: 'grow' }),
        kind === 'products' ? h('button', { class: 'btn sm', type: 'button', onclick: () => pickCheese((c) => { Object.assign(it, c); buildForm(); changed(); }) }, 'Pick a cheese') : null,
        h('button', { class: 'ibtn sm', type: 'button', title: 'Remove', 'aria-label': 'Remove', html: GS.icon('trash', 16), onclick: () => { b.items.splice(i, 1); buildForm(); changed(); } }));
      const f = (k, l, o) => field(it, k, l, o);
      if (kind === 'products') wrap.append(h('div', { class: 'em-item' }, head, picField(it, 'img', 'Picture'), f('tag', 'Small line', { ph: 'Cow · France' }), f('name', 'Name'), f('desc', 'Description', { area: true, rows: 2 }), h('div', { class: 'row2' }, f('price', 'Price', { ph: '$00/lb' }), f('href', 'Link', { ph: 'Order page' }))));
      else wrap.append(h('div', { class: 'em-item' }, head, h('div', { class: 'row2' }, f('date', 'Date', { type: 'date' }), f('title', 'Name')), f('line', 'Details', { ph: 'Memphis · 6:30 PM' }), f('href', 'Ticket link', { ph: 'Tickets page' })));
    });
    if (b.items.length < max) wrap.append(h('button', { class: 'btn sm', type: 'button', onclick: () => { b.items.push(kind === 'products' ? { tag: '', name: '', desc: '', price: '', href: M.LINKS.ORDER } : { date: '', title: '', line: '', href: M.LINKS.TICKETS }); open1 = EM.cur.doc.blocks.indexOf(b); buildForm(); changed(); } }, GS.iconEl('plus', 16), kind === 'products' ? 'Add an item' : 'Add an event'));
    return wrap;
  }

  // ---------- pick a cheese (from the Studio's cheese card list: name, milk, origin, description, price) ----------
  let cheeses = null;
  async function pickCheese(done) {
    if (!cheeses) {
      try { const r = await fetch('data/cheese-cards.json', { cache: 'no-cache' }); cheeses = ((await r.json()).cards || []).filter((c) => c.title || c.name); }
      catch (e) { GS.toast('Couldn’t load the cheese list', 'err'); return; }
    }
    const q = h('input', { class: 'input', type: 'search', placeholder: 'Search cheeses', autocomplete: 'off' });
    const list = h('div', { class: 'em-cheeses' });
    const paint = () => {
      const t = q.value.toLowerCase().trim();
      list.innerHTML = '';
      cheeses.filter((c) => !t || [c.title, c.sub, c.origin, c.milk, c.name].join(' ').toLowerCase().includes(t)).slice(0, 80).forEach((c) => {
        list.append(h('button', { type: 'button', onclick: () => {
          m.close();
          const price = String(c.price || '').replace(/\s*\/\s*/, '/').replace(/\$0+\.?0*\/?.*/, '').trim();
          done({ name: c.title || c.name, tag: [c.milk, c.origin].filter(Boolean).join(' · '), desc: c.desc || '', price });
        } }, h('b', null, c.title || c.name), h('span', { class: 'muted' }, [c.sub, c.milk, c.origin, c.price].filter(Boolean).join(' · '))));
      });
      if (!list.children.length) list.append(h('div', { class: 'muted', style: { padding: '12px' } }, 'No cheese matches.'));
    };
    q.addEventListener('input', paint);
    q.addEventListener('keydown', (e) => e.stopPropagation());
    paint();
    const m = GS.modal({ title: 'Pick a cheese', wide: true, body: h('div', { class: 'em-pickc' }, q, list), actions: [{ label: 'Cancel' }] });
    setTimeout(() => q.focus(), 50);
  }

  // ---------- pick a picture: GREYS photos, your uploads, a Studio design (saved as a picture), upload, or a link ----------
  function pickPhoto(done) {
    const S = GS.Store;
    const tabs = [['photos', 'GREYS photos'], ['uploads', 'Your uploads'], ['designs', 'Your designs'], ['link', 'Paste a link']];
    let tab = S.uploads && S.uploads.length ? 'uploads' : 'photos';
    const bar = h('div', { class: 'chips' });
    const body = h('div', { class: 'em-pickp' });
    const choose = (u) => { m.close(); done(u); };
    const tile = (src, label, onclick) => h('button', { type: 'button', class: 'em-ptile', title: label, onclick }, h('img', { src, alt: label, loading: 'lazy' }), label ? h('span', null, label) : null);
    function paint() {
      bar.innerHTML = '';
      tabs.forEach(([k, l]) => bar.append(h('button', { type: 'button', class: 'chip' + (tab === k ? ' on' : ''), onclick: () => { tab = k; paint(); } }, l)));
      body.innerHTML = '';
      if (tab === 'photos') {
        const g = h('div', { class: 'em-pgrid' });
        GS.PHOTOS.forEach((p) => { const u = M.photoBase() + p.ref.slice(2); g.append(tile(u, p.name, () => choose(u))); });
        body.append(g);
      } else if (tab === 'uploads') {
        const g = h('div', { class: 'em-pgrid' });
        g.append(h('button', { type: 'button', class: 'em-ptile em-up', onclick: () => upload() }, GS.iconEl('plus', 26), h('span', null, 'Upload a photo')));
        (S.uploads || []).filter((u) => /^https:/.test(u.ref)).forEach((u) => g.append(tile(u.ref, '', () => choose(u.ref))));
        body.append(g);
      } else if (tab === 'designs') {
        const ds = (S.designs || []).filter((d) => d.kind !== KIND && d.unit !== 'in' && d.thumb);
        body.append(h('p', { class: 'em-hint', style: { margin: '0 0 10px' } }, 'Any Studio design can go in the email. Email header and Email image sizes fit best. It’s saved as a picture when you pick it.'));
        const g = h('div', { class: 'em-pgrid' });
        ds.forEach((d) => g.append(tile(d.thumb, d.name, () => fromDesign(d))));
        if (!ds.length) g.append(h('div', { class: 'empty' }, 'No screen-size designs yet. Make one from the Email header or Email image size on the home screen.'));
        body.append(g);
      } else {
        const inp = h('input', { class: 'input', type: 'url', placeholder: 'https://…' });
        inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') go(); });
        const go = () => { const v = inp.value.trim(); if (!/^https:\/\//i.test(v)) { GS.toast('Use a link that starts with https://', 'err'); return; } choose(v); };
        body.append(lab('Picture link', inp, 'A public https link to a JPG, PNG or GIF.'), h('button', { class: 'btn primary', type: 'button', onclick: go, style: { marginTop: '10px' } }, 'Use this picture'));
        setTimeout(() => inp.focus(), 30);
      }
    }
    function upload() {
      const fi = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/gif,image/webp' });
      fi.onchange = async () => {
        const f = fi.files && fi.files[0];
        if (!f) return;
        try { GS.toast('Uploading ' + (f.name || 'photo') + '…'); const rec = await S.putImage(f); choose(rec.ref); }
        catch (e) { GS.toast(e.message || 'Upload failed', 'err'); }
      };
      fi.click();
    }
    async function fromDesign(meta) {
      try {
        GS.toast('Saving “' + (meta.name || 'design') + '” as a picture…');
        const d = await S.getDesign(meta.id);
        if (!d) throw new Error('That design couldn’t be opened.');
        const scale = Math.min(2, 1200 / d.w);
        const out = await GS.X.exportBlob({ design: d, pages: [0], type: 'jpg', scale });
        const up = await S.uploadBlob('studio-assets', 'email', out.blob);
        choose(up.url);
      } catch (e) { GS.toast(e.message || 'Couldn’t use that design', 'err'); }
    }
    paint();
    const m = GS.modal({ title: 'Choose a picture', wide: true, body: h('div', null, bar, body), actions: [{ label: 'Cancel' }] });
  }

  // ---------- top bar ----------
  $('#em-back').innerHTML = GS.icon('back', 22);
  $('#em-back').onclick = () => EM.close();
  $('#em-name').addEventListener('input', () => { if (!EM.cur) return; EM.cur.name = $('#em-name').value.trim() || 'Untitled email'; changed(); });
  $('#em-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); e.stopPropagation(); });
  $('#em-copy').innerHTML = GS.icon('copy', 16) + '<span>Copy HTML</span>';
  $('#em-copy').onclick = async () => {
    if (!EM.cur) return;
    try { await navigator.clipboard.writeText(M.render(EM.cur.doc)); GS.toast('Email HTML copied', 'ok'); }
    catch (e) { GS.toast('Couldn’t copy. Use Download instead.', 'err'); }
  };
  $('#em-download').innerHTML = GS.icon('download', 16) + '<span>Download</span>';
  $('#em-send').innerHTML = '<span>Send</span>';
  $('#em-send').onclick = () => sendPanel();
  $('#em-download').onclick = () => {
    if (!EM.cur) return;
    const blob = new Blob([M.render(EM.cur.doc)], { type: 'text/html' });
    GS.X.save((String(EM.cur.name).replace(/[\\/:*?"<>|#%]+/g, '').trim() || 'GREYS email') + '.html', blob);
  };

  // ---------- send: a test to yourself, then Email Campaigns sends it to the list ----------
  const TEST_KEY = 'gs_email_test_to';
  async function sendPanel() {
    if (!EM.cur) return;
    await saveNow();
    let to = '';
    try { to = localStorage.getItem(TEST_KEY) || ''; } catch (e) { /* keep */ }
    const inp = h('input', { class: 'input', type: 'email', placeholder: 'you@greyscheese.com', value: to, autocomplete: 'email' });
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') test(); });
    const go = h('button', { class: 'btn primary', type: 'button', onclick: () => test() }, 'Send test');
    async function test() {
      const addr = inp.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) { GS.toast('Type the email address to send the test to.', 'err'); return; }
      try { localStorage.setItem(TEST_KEY, addr); } catch (e) { /* keep */ }
      go.disabled = true; go.textContent = 'Sending…';
      try {
        const r = await fetch(GS.Store.SB_URL + '/functions/v1/send-campaign-batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: GS.Store.SB_KEY, Authorization: 'Bearer ' + (await GS.Store.auth.token()) },
          body: JSON.stringify({ test_to: addr, html: M.render(EM.cur.doc), subject: EM.cur.doc.subject || EM.cur.name }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || d.error) throw new Error(d.error || 'The test didn’t send (' + r.status + ').');
        GS.toast('Test sent to ' + addr, 'ok');
      } catch (e) { GS.toast(e.message || 'The test didn’t send', 'err'); }
      go.disabled = false; go.textContent = 'Send test';
    }
    const ready = !!EM.cur.emId;
    GS.modal({
      title: 'Send this email',
      body: h('div', { class: 'em-send' },
        h('h4', null, '1. Send yourself a test'),
        h('p', { class: 'muted' }, 'It arrives with “[TEST]” in front of the subject, exactly as customers will see it.'),
        h('div', { class: 'em-send-row' }, inp, go),
        h('h4', null, '2. Send it to your list'),
        h('p', { class: 'muted' }, ready
          ? 'This email is saved as a template in Email Campaigns, named “' + EM.cur.name + '”. Start a campaign there, pick it, choose who gets it and press Send.'
          : 'This email hasn’t reached Email Campaigns yet. Make a small change so it saves again, then try here.')),
      actions: [{ label: 'Close' }, { label: 'Open Email Campaigns', kind: 'gold', onClick: () => { if (!ready) return false; window.open('/manager.html#campaigns', '_blank'); } }],
    });
  }
})();
