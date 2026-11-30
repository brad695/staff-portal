/* GREYS Studio — marketing emails: the home screen's "Marketing emails" row and the email editor.
   Left: the words and pictures (subject, top of the email, blocks you can add / move / remove, sign-off).
   Right: the real email, live, at desktop or phone width. Saves itself like a design (studio_designs, kind 'email',
   pages[0] = { email: doc, html, emTemplateId }). Every save also copies the finished email into em_templates, so it
   shows up as a template in the manager's Email Campaigns, which sends it to the email list (send-campaign-batch,
   SendGrid). Send: a test, then pick who gets it (audiences) and send now or schedule it (campaign-scheduler).
   Part 2 (2026-11-30, "it just needs to be more robust"): type and click right on the preview, drag blocks,
   columns and more blocks, per-block colors and fonts, saved blocks (kind 'email-block'), photo crop / corners /
   frame, undo / redo, version history (pages[0].history), and results per email.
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
      h('button', { onclick: async () => { GS.pop.close(); const full = await GS.Store.getDesign(d.id); if (!full) return; const copy = Object.assign(full, { id: GS.uid('d'), name: (d.name || 'Email') + ' copy', createdAt: Date.now() }); if (copy.pages && copy.pages[0]) { delete copy.pages[0].emTemplateId; delete copy.pages[0].history; } /* the copy gets its own Email Campaigns template */ await GS.Store.saveDesign(copy, d.thumb).catch((e) => GS.toast(e.message || 'Could not duplicate', 'err')); GS.toast('Made a copy', 'ok'); } }, GS.iconEl('copy', 18), 'Make a copy'),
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
    EM.cur = { id: d.id, name: d.name || 'Untitled email', createdAt: d.createdAt || Date.now(), doc: page.email || M.resolve(M.TEMPLATES[0].doc), emId: isNew ? null : page.emTemplateId || null, history: isNew ? [] : (page.history || []).slice(0, KEEP_VERSIONS) };
    undoReset();
    sel = -1;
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
  function changed(o = {}) {
    dirty = true;
    setStatus('dirty');
    if (!o.noDraw) drawSoon();
    if (!o.noUndo) snapSoon();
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
    // version history: a copy every 10 minutes while someone edits (plus "Save a version" and before a restore)
    if (!c.history.length || Date.now() - c.history[0].at > VERSION_EVERY) addVersion('auto');
    saving = (async () => {
      const thumb = await makeThumb(c.doc);
      await syncTemplate(c, html);
      await GS.Store.saveDesign({ id: c.id, name: c.name, w: 600, h: 1600, unit: 'px', kind: KIND, createdAt: c.createdAt, pages: [{ email: c.doc, html, emTemplateId: c.emId, history: c.history, els: [] }] }, thumb);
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
    f.onload = () => { try { if (y) f.contentWindow.scrollTo(0, y); wire(f.contentDocument); } catch (e) { console.warn(e); } };
    f.srcdoc = M.render(EM.cur.doc, { sample: true, edit: true });
  }
  view.querySelectorAll('[data-w]').forEach((b) => (b.onclick = () => {
    view.querySelectorAll('[data-w]').forEach((x) => x.classList.toggle('on', x === b));
    $('#em-frame').style.width = b.dataset.w;
  }));

  // ---------- paths into the email ("blocks.2.items.0.name") ----------
  const getP = (o, path) => String(path).split('.').reduce((a, k) => (a == null ? a : a[k]), o);
  const setP = (o, path, v) => { const ks = String(path).split('.'), last = ks.pop(); let a = o; ks.forEach((k, i) => { if (a[k] == null) a[k] = /^\d+$/.test(ks[i + 1] || last) ? [] : {}; a = a[k]; }); a[last] = v; };
  const parentOf = (path) => { const ks = String(path).split('.'); ks.pop(); return ks.length ? getP(EM.cur.doc, ks.join('.')) : EM.cur.doc; };
  const clone = (x) => JSON.parse(JSON.stringify(x));

  // ---------- undo / redo (while the email is open) ----------
  let hist = [], hi = -1, snapT = 0;
  function undoReset() { hist = [JSON.stringify(EM.cur.doc)]; hi = 0; paintUndo(); }
  function snapNow() {
    clearTimeout(snapT);
    if (!EM.cur) return;
    const s = JSON.stringify(EM.cur.doc);
    if (hist[hi] === s) return;
    hist = hist.slice(0, hi + 1); hist.push(s);
    if (hist.length > 120) hist.shift();
    hi = hist.length - 1;
    paintUndo();
  }
  const snapSoon = () => { clearTimeout(snapT); snapT = setTimeout(snapNow, 450); };
  function stepUndo(k) {
    snapNow();
    const j = hi + k;
    if (j < 0 || j >= hist.length) return;
    hi = j;
    EM.cur.doc = JSON.parse(hist[hi]);
    buildForm(); draw();
    changed({ noUndo: true, noDraw: true });
    paintUndo();
  }
  EM.undo = () => stepUndo(-1);
  EM.redo = () => stepUndo(1);
  function paintUndo() {
    const u = $('#em-undo'), r = $('#em-redo');
    if (u) u.disabled = hi <= 0;
    if (r) r.disabled = hi >= hist.length - 1;
  }
  const typing = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  function undoKeys(e) {
    if (!EM.isOpen() || !(e.metaKey || e.ctrlKey) || typing(e.target)) return;
    const k = e.key.toLowerCase();
    if (k === 'z') { e.preventDefault(); e.shiftKey ? EM.redo() : EM.undo(); }
    else if (k === 'y') { e.preventDefault(); EM.redo(); }
  }
  document.addEventListener('keydown', undoKeys);

  // ---------- version history (kept with the email: the newest KEEP_VERSIONS copies) ----------
  const KEEP_VERSIONS = 30, VERSION_EVERY = 10 * 60 * 1000;
  function addVersion(reason, label) {
    const c = EM.cur;
    c.history.unshift({ at: Date.now(), reason, label: label || '', name: c.name, doc: clone(c.doc) });
    c.history = c.history.slice(0, KEEP_VERSIONS);
  }
  const REASONS = { auto: 'Saved while editing', saved: 'Saved by you', restore: 'Before a restore', open: 'Opened' };
  function versionsPanel() {
    if (!EM.cur) return;
    const c = EM.cur;
    const list = h('div', { class: 'em-vlist' });
    const prev = h('iframe', { class: 'em-vprev', title: 'Version preview', sandbox: 'allow-same-origin' });
    let pick = null;
    const restoreBtn = h('button', { class: 'btn primary', type: 'button', disabled: '', onclick: () => {
      if (!pick) return;
      addVersion('restore');
      c.doc = clone(pick.doc);
      m.close(); buildForm(); draw(); changed(); GS.toast('Restored the version from ' + when(pick.at), 'ok');
    } }, 'Restore this version');
    const when = (at) => new Date(at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const paint = () => {
      list.innerHTML = '';
      if (!c.history.length) list.append(h('p', { class: 'muted' }, 'No versions yet. One is kept every 10 minutes while you edit, or press Save a version.'));
      c.history.forEach((v) => list.append(h('button', { type: 'button', class: 'em-vrow' + (pick === v ? ' on' : ''), onclick: () => { pick = v; prev.srcdoc = M.render(v.doc, { sample: true }); restoreBtn.disabled = false; paint(); } },
        h('b', null, when(v.at)), h('span', { class: 'muted' }, v.label || REASONS[v.reason] || ''))));
    };
    paint();
    const label = h('input', { class: 'input', type: 'text', placeholder: 'Name it (optional), e.g. "Before Jackie\'s edits"' });
    label.addEventListener('keydown', (e) => e.stopPropagation());
    const m = GS.modal({
      title: 'Version history', wide: true,
      body: h('div', { class: 'em-versions' },
        h('div', { class: 'em-vside' }, h('div', { class: 'em-send-row' }, label, h('button', { class: 'btn', type: 'button', onclick: () => { addVersion('saved', label.value.trim()); label.value = ''; changed({ noUndo: true, noDraw: true }); paint(); GS.toast('Version saved', 'ok'); } }, 'Save a version')), list),
        h('div', { class: 'em-vmain' }, prev, restoreBtn)),
      actions: [{ label: 'Close' }],
    });
  }

  // ---------- typing and clicking right on the email ----------
  // The preview is the real email with data-ed (type here), data-img (click to change) and data-blk (a block).
  const LIVE_CSS = `
[data-ed]{outline:none;cursor:text;border-radius:2px;transition:box-shadow .12s}
[data-ed]:hover{box-shadow:0 0 0 1px rgba(230,179,60,.9)}
[data-ed]:focus{box-shadow:0 0 0 2px #E6B33C}
[data-img]{cursor:pointer}
[data-img]:hover{outline:3px solid #E6B33C;outline-offset:-3px}
tr[data-blk]>td{position:relative}
tr[data-blk].gs-sel>td{box-shadow:0 0 0 2px #1A8CFF}
tr[data-blk].gs-hov>td{box-shadow:0 0 0 1px rgba(26,140,255,.55)}
.gs-bar{position:absolute;z-index:50;display:flex;gap:2px;padding:3px;background:#06273A;border-radius:8px;box-shadow:0 4px 14px rgba(0,0,0,.25);font:600 12px/1 'Nunito Sans',Arial,sans-serif}
.gs-bar button{all:unset;cursor:pointer;color:#fff;min-width:26px;height:26px;display:flex;align-items:center;justify-content:center;border-radius:6px;padding:0 6px;font:inherit}
.gs-bar button:hover{background:rgba(255,255,255,.16)}
.gs-bar .gs-grip{cursor:grab;touch-action:none}
.gs-bar .gs-name{color:#E6B33C;padding:0 6px;display:flex;align-items:center;letter-spacing:.06em;text-transform:uppercase;font-size:10.5px}
.gs-rt{position:absolute;z-index:60;display:flex;gap:2px;padding:3px;background:#fff;border-radius:8px;box-shadow:0 4px 14px rgba(0,0,0,.25);font:700 13px/1 Arial,sans-serif}
.gs-rt button{all:unset;cursor:pointer;color:#06273A;min-width:28px;height:28px;display:flex;align-items:center;justify-content:center;border-radius:6px;padding:0 6px}
.gs-rt button:hover{background:#EEF1F5}
.gs-drop{position:absolute;z-index:40;height:4px;background:#1A8CFF;border-radius:2px;pointer-events:none}
a{cursor:text}`;
  const NAMES = { text: 'Text', products: 'Products', promo: 'Promo code', events: 'Events', photo: 'Photo', button: 'Button', file: 'PDF', columns: 'Columns', divider: 'Divider', gallery: 'Gallery', video: 'Video', quote: 'Quote', coupon: 'Coupon', social: 'Social', shops: 'Visit us' };
  let sel = -1, formT = 0, liveDoc = null;
  const formSoon = () => { clearTimeout(formT); formT = setTimeout(() => { if (EM.cur) buildForm(); }, 700); };
  // what was typed, back to the plain text the email keeps (bold stays **bold**, lines stay lines)
  function readPlain(el, ml) {
    const c = el.cloneNode(true);
    c.querySelectorAll('b,strong').forEach((b) => b.replaceWith('**' + b.textContent + '**'));
    c.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
    c.querySelectorAll('div,p').forEach((d, i) => { if (i || d.previousSibling) d.before('\n'); d.replaceWith(...d.childNodes); });
    let v = c.textContent.replace(/ /g, ' ').replace(/’/g, "'");
    if (!ml) v = v.replace(/\s*\n\s*/g, ' ');
    return v.replace(/\n{3,}/g, '\n\n').replace(/[ \t]+$/gm, '').trim();
  }
  function wire(doc) {
    if (!doc || !doc.body) return;
    liveDoc = doc;
    const win = doc.defaultView;
    doc.head.append(Object.assign(doc.createElement('style'), { textContent: LIVE_CSS }));
    // links never open from the editor; images and blocks are picked on click
    doc.addEventListener('click', (e) => {
      const a = e.target.closest('a');
      if (a) e.preventDefault();
      if (e.target.closest('.gs-bar,.gs-rt')) return;
      const im = e.target.closest('[data-img]');
      if (im) { e.preventDefault(); photoMenu(im.dataset.img); return; }
      const row = e.target.closest('tr[data-blk]');
      if (row && !e.target.closest('[data-ed]')) selectBlock(+row.dataset.blk, true);
      else if (!row) selectBlock(-1);
    }, true);
    doc.addEventListener('keydown', undoKeys);
    doc.querySelectorAll('[data-ed]').forEach((el) => {
      el.contentEditable = 'true';
      el.spellcheck = true;
      const rich = el.dataset.rich === '1', ml = el.dataset.ml === '1', path = el.dataset.ed;
      el.addEventListener('input', () => {
        const v = rich ? M.clean(el.innerHTML) : readPlain(el, ml);
        setP(EM.cur.doc, path, v);
        if (el.dataset.plain) { const par = parentOf(path); if (par) delete par[el.dataset.plain]; }
        changed({ noDraw: true });
        formSoon();
      });
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !rich) { e.preventDefault(); if (ml) doc.execCommand('insertLineBreak'); else el.blur(); }
        if (e.key === 'Escape') el.blur();
        if (rich && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); richLink(el); }
      });
      el.addEventListener('paste', (e) => { e.preventDefault(); doc.execCommand('insertText', false, (e.clipboardData || win.clipboardData).getData('text/plain')); });
      el.addEventListener('focus', () => { const row = el.closest('tr[data-blk]'); if (row) selectBlock(+row.dataset.blk, false); if (rich) showRT(el); });
      el.addEventListener('blur', () => { setTimeout(() => { if (rt && rt.owner === el && doc.activeElement !== el) hideRT(); }, 150); });
    });
    // the small dark bar on the block under the mouse: drag, move, copy, save for reuse, settings, remove
    const bar = doc.createElement('div');
    bar.className = 'gs-bar';
    bar.hidden = true;
    doc.body.append(bar);
    let barFor = -1, dragFrom = -1, dropAt = -1;
    const B = (label, title, fn, cls) => { const b = doc.createElement('button'); b.type = 'button'; b.textContent = label; b.title = title; b.setAttribute('aria-label', title); if (cls) b.className = cls; b.addEventListener('mousedown', (e) => e.preventDefault()); b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); fn(e, b); }); return b; };
    const showBar = (row) => {
      const i = +row.dataset.blk, blk = EM.cur.doc.blocks[i];
      doc.querySelectorAll('tr.gs-hov').forEach((r) => r.classList.remove('gs-hov'));
      row.classList.add('gs-hov');
      if (barFor === i && !bar.hidden) return;
      barFor = i;
      bar.innerHTML = '';
      const grip = B('⠿', 'Drag to move', () => {}, 'gs-grip');
      grip.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        dragFrom = i; dropAt = -1;
        try { grip.setPointerCapture(e.pointerId); } catch (x) { /* keep */ }
        row.style.opacity = '.45';
      });
      grip.addEventListener('pointermove', (e) => { if (dragFrom >= 0) dragTo(e.clientY); });
      const end = (ok) => { if (dragFrom < 0) return; const f = dragFrom; dragFrom = -1; drop.hidden = true; row.style.opacity = ''; if (ok && dropAt >= 0) moveBlock(f, dropAt); };
      grip.addEventListener('pointerup', () => end(true));
      grip.addEventListener('pointercancel', () => end(false));
      const nm = doc.createElement('span'); nm.className = 'gs-name'; nm.textContent = NAMES[blk.t] || blk.t;
      bar.append(grip, nm,
        B('↑', 'Move up', () => moveBlock(i, i - 1)),
        B('↓', 'Move down', () => moveBlock(i, i + 2)),
        B('＋', 'Add a block below', (e, b) => addBlockMenu($('#em-frame'), i + 1)),
        B('⧉', 'Duplicate', () => { EM.cur.doc.blocks.splice(i + 1, 0, clone(blk)); sel = i + 1; buildForm(); changed(); }),
        B('☆', 'Save this block to reuse in other emails', () => saveBlockForReuse(blk)),
        B('✎', 'Settings, colors and fonts', () => selectBlock(i, true, true)),
        B('🗑', 'Remove', async () => { if (await GS.confirmModal('Remove this ' + (NAMES[blk.t] || 'block').toLowerCase() + ' block?', 'Remove', true)) { EM.cur.doc.blocks.splice(i, 1); sel = -1; buildForm(); changed(); } }));
      const r = row.getBoundingClientRect();
      bar.hidden = false;
      bar.style.top = Math.max(0, r.top + win.scrollY - 34) + 'px';
      bar.style.left = Math.max(4, r.right + win.scrollX - bar.offsetWidth) + 'px';
    };
    doc.addEventListener('mouseover', (e) => {
      if (dragFrom >= 0 || e.target.closest('.gs-bar')) return;
      const row = e.target.closest('tr[data-blk]');
      if (row) showBar(row);
    });
    doc.documentElement.addEventListener('mouseleave', () => { bar.hidden = true; barFor = -1; doc.querySelectorAll('tr.gs-hov').forEach((r) => r.classList.remove('gs-hov')); });
    // drag a block to a new spot: a blue line shows where it lands
    const drop = doc.createElement('div'); drop.className = 'gs-drop'; drop.hidden = true; doc.body.append(drop);
    function dragTo(y) {
      const rows = [...doc.querySelectorAll('tr[data-blk]')];
      if (!rows.length) return;
      let at = rows.length, ref = rows[rows.length - 1], below = true;
      for (let k = 0; k < rows.length; k++) { const r = rows[k].getBoundingClientRect(); if (y < r.top + r.height / 2) { at = k; ref = rows[k]; below = false; break; } }
      dropAt = at;
      const r = ref.getBoundingClientRect();
      drop.hidden = false;
      drop.style.left = r.left + win.scrollX + 'px'; drop.style.width = r.width + 'px';
      drop.style.top = (below ? r.bottom : r.top) + win.scrollY - 2 + 'px';
      // scroll the email while dragging near the top or bottom
      if (y < 40) win.scrollBy(0, -18); else if (y > win.innerHeight - 40) win.scrollBy(0, 18);
    }
    if (sel >= 0) { const row = doc.querySelector(`tr[data-blk="${sel}"]`); if (row) row.classList.add('gs-sel'); }
  }
  // move block `from` so it lands before the block now at `to` (to = length puts it last)
  function moveBlock(from, to) {
    const bl = EM.cur.doc.blocks;
    if (from < 0 || from >= bl.length) return;
    to = Math.max(0, Math.min(bl.length, to));
    if (to === from || to === from + 1) return;
    const [b] = bl.splice(from, 1);
    const at = to > from ? to - 1 : to;
    bl.splice(at, 0, b);
    sel = at; open1 = at;
    buildForm(); changed();
  }
  EM.moveBlock = moveBlock;
  // pick a block: outline it in the preview and open its card in the form
  function selectBlock(i, scroll, look) {
    sel = i;
    if (liveDoc) { liveDoc.querySelectorAll('tr.gs-sel').forEach((r) => r.classList.remove('gs-sel')); if (i >= 0) { const r = liveDoc.querySelector(`tr[data-blk="${i}"]`); if (r) r.classList.add('gs-sel'); } }
    if (i < 0) return;
    const cards = document.querySelectorAll('#em-form .em-block');
    cards.forEach((c, k) => { if (k === i) c.open = true; });
    const card = cards[i];
    if (card && scroll) {
      open1 = i;
      card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      if (look) { const lk = card.querySelector('.em-look'); if (lk) { lk.open = true; lk.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } }
    }
  }
  // the little formatting bar for text you type on the email
  let rt = null;
  function showRT(el) {
    const doc = el.ownerDocument, win = doc.defaultView;
    hideRT();
    rt = doc.createElement('div');
    rt.className = 'gs-rt';
    rt.owner = el;
    const cmd = (c, v) => { doc.execCommand(c, false, v); el.dispatchEvent(new win.Event('input')); };
    [['B', 'Bold', () => cmd('bold')], ['I', 'Italic', () => cmd('italic')], ['U', 'Underline', () => cmd('underline')], ['🔗', 'Link', () => richLink(el)], ['•', 'Bulleted list', () => cmd('insertUnorderedList')], ['1.', 'Numbered list', () => cmd('insertOrderedList')], ['⌫', 'Clear formatting', () => cmd('removeFormat')]].forEach(([l, t, fn]) => {
      const b = doc.createElement('button'); b.type = 'button'; b.textContent = l; b.title = t; b.setAttribute('aria-label', t);
      if (l === 'B') b.style.fontWeight = '900'; if (l === 'I') b.style.fontStyle = 'italic'; if (l === 'U') b.style.textDecoration = 'underline';
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); fn(); });
      rt.append(b);
    });
    doc.body.append(rt);
    const r = el.getBoundingClientRect();
    rt.style.top = Math.max(0, r.top + win.scrollY - 40) + 'px';
    rt.style.left = Math.max(4, r.left + win.scrollX) + 'px';
  }
  function hideRT() { if (rt) { rt.remove(); rt = null; } }
  function richLink(el) {
    const doc = el.ownerDocument, win = doc.defaultView;
    const s = win.getSelection();
    const range = s.rangeCount && el.contains(s.anchorNode) ? s.getRangeAt(0).cloneRange() : null;
    const words = range ? range.toString() : '';
    const node = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement);
    const a0 = node && node.closest && node.closest('a');
    linkDialog({ href: a0 ? a0.getAttribute('href') : '', words, hasWords: !!words || !!a0 }, (r) => {
      el.focus();
      if (range) { s.removeAllRanges(); s.addRange(range); }
      if (r.remove) { if (a0) { const rg = doc.createRange(); rg.selectNodeContents(a0); s.removeAllRanges(); s.addRange(rg); } doc.execCommand('unlink'); }
      else if (a0) a0.setAttribute('href', r.href);
      else if (words) doc.execCommand('createLink', false, r.href);
      else doc.execCommand('insertHTML', false, `<a href="${r.href.replace(/"/g, '&quot;')}">${(r.text || r.href).replace(/[<>&]/g, '')}</a>&nbsp;`);
      el.dispatchEvent(new win.Event('input'));
    });
  }
  // click a picture on the email: change it, crop it, round its corners, link it or take it out
  function photoMenu(path) {
    const cur = getP(EM.cur.doc, path);
    if (!cur) { pickPhoto((u) => { setP(EM.cur.doc, path, u); buildForm(); changed(); }); return; }
    const owner = parentOf(path);
    const m = GS.modal({
      title: 'This picture',
      body: h('div', { class: 'em-pmenu' }, h('img', { src: cur, alt: '' }),
        h('div', { class: 'em-pmenu-btns' },
          h('button', { class: 'btn', type: 'button', onclick: () => { m.close(); pickPhoto((u) => { setP(EM.cur.doc, path, u); buildForm(); changed(); }); } }, 'Change picture'),
          h('button', { class: 'btn', type: 'button', onclick: () => { m.close(); cropDialog(cur, (u) => { setP(EM.cur.doc, path, u); buildForm(); changed(); }); } }, 'Crop'),
          owner ? h('button', { class: 'btn', type: 'button', onclick: () => { m.close(); linkDialog({ href: owner.href || '', words: 'x', hasWords: true }, (r) => { owner.href = r.remove ? '' : r.href; buildForm(); changed(); }); } }, owner.href ? 'Change the link' : 'Link it') : null,
          h('button', { class: 'btn', type: 'button', style: { color: 'var(--danger)' }, onclick: () => { m.close(); setP(EM.cur.doc, path, ''); buildForm(); changed(); } }, 'Remove'))),
      actions: [{ label: 'Close' }],
    });
  }

  // ---------- crop a picture (saved as a new picture, so every inbox shows the crop) ----------
  const RATIOS = [['Original', 0], ['Wide 16:9', 16 / 9], ['3:2', 3 / 2], ['4:3', 4 / 3], ['Square', 1], ['Tall 4:5', 4 / 5]];
  function cropDialog(src, done) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const cv = h('canvas', { class: 'em-crop-cv', width: 520, height: 340 });
    const ctx = cv.getContext('2d');
    let ratio = 0, zoom = 1, cx = 0.5, cy = 0.5;
    const chips = h('div', { class: 'chips' });
    const zr = h('input', { type: 'range', min: '1', max: '4', step: '0.01', value: '1', class: 'em-crop-zoom', 'aria-label': 'Zoom' });
    const r0 = () => ratio || img.naturalWidth / img.naturalHeight;
    // the crop box in image pixels
    function box() {
      const iw = img.naturalWidth, ih = img.naturalHeight, r = r0();
      let w = iw, hh = iw / r;
      if (hh > ih) { hh = ih; w = ih * r; }
      w /= zoom; hh /= zoom;
      const x = Math.max(0, Math.min(iw - w, cx * iw - w / 2)), y = Math.max(0, Math.min(ih - hh, cy * ih - hh / 2));
      return { x, y, w, h: hh };
    }
    function paint() {
      chips.innerHTML = '';
      RATIOS.forEach(([l, r]) => chips.append(h('button', { type: 'button', class: 'chip' + (ratio === r ? ' on' : ''), onclick: () => { ratio = r; paint(); } }, l)));
      if (!img.naturalWidth) return;
      const b = box(), W = 520, H = Math.round(W / r0());
      cv.width = W; cv.height = Math.min(H, 520);
      ctx.drawImage(img, b.x, b.y, b.w, b.h, 0, 0, cv.width, cv.height);
    }
    let drag = null;
    cv.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, cx, cy }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const b = box(), k = b.w / cv.width;
      cx = drag.cx - (e.clientX - drag.x) * k / img.naturalWidth;
      cy = drag.cy - (e.clientY - drag.y) * k / img.naturalHeight;
      const hw = b.w / 2 / img.naturalWidth, hh = b.h / 2 / img.naturalHeight;
      cx = Math.max(hw, Math.min(1 - hw, cx)); cy = Math.max(hh, Math.min(1 - hh, cy));
      paint();
    });
    cv.addEventListener('pointerup', () => { drag = null; });
    zr.addEventListener('input', () => { zoom = +zr.value; paint(); });
    img.onload = paint;
    img.onerror = () => { m.close(); GS.toast('That picture can’t be cropped here. Upload it in the picture picker first, then crop.', 'err'); };
    img.src = src + (/\?/.test(src) ? '&' : '?') + 'cors=1';
    const m = GS.modal({
      title: 'Crop the picture', wide: true,
      body: h('div', { class: 'em-crop' }, chips, h('div', { class: 'em-crop-stage' }, cv), h('label', { class: 'em-f' }, h('span', { class: 'flabel' }, 'Zoom'), zr), h('span', { class: 'em-hint' }, 'Drag the picture to choose what shows.')),
      actions: [{ label: 'Cancel' }, { label: 'Use this crop', kind: 'primary', onClick: () => {
        const b = box(), outW = Math.round(Math.min(1200, b.w)), outH = Math.round(outW * b.h / b.w);
        const oc = document.createElement('canvas'); oc.width = outW; oc.height = outH;
        oc.getContext('2d').drawImage(img, b.x, b.y, b.w, b.h, 0, 0, outW, outH);
        GS.toast('Saving the crop…');
        try {
          oc.toBlob(async (blob) => {
            if (!blob) { GS.toast('Couldn’t crop that picture.', 'err'); return; }
            try { const up = await GS.Store.uploadBlob('studio-assets', 'email', blob); done(up.url); GS.toast('Cropped', 'ok'); }
            catch (e) { GS.toast(e.message || 'Couldn’t save the crop', 'err'); }
          }, 'image/jpeg', 0.88);
        } catch (e) { GS.toast('That picture can’t be cropped here. Upload it in the picture picker first, then crop.', 'err'); }
      } }],
    });
  }

  // ---------- saved blocks: a footer, a promo box… kept to drop into any email ----------
  const BLOCK_KIND = 'email-block';
  EM.BLOCK_KIND = BLOCK_KIND;
  const savedBlocks = () => (GS.Store.designs || []).filter((d) => d.kind === BLOCK_KIND);
  function saveBlockForReuse(b) {
    const inp = h('input', { class: 'input', type: 'text', value: (NAMES[b.t] || 'Block') + (b.title ? ': ' + b.title : '') });
    inp.addEventListener('keydown', (e) => e.stopPropagation());
    GS.modal({
      title: 'Save this block to reuse',
      body: h('div', null, lab('Name', inp, 'It shows under “Your saved blocks” when you add a block to any email.')),
      actions: [{ label: 'Cancel' }, { label: 'Save block', kind: 'primary', onClick: async () => {
        const name = inp.value.trim() || NAMES[b.t] || 'Block';
        try { await GS.Store.saveDesign({ id: GS.uid('d'), name, w: 600, h: 200, unit: 'px', kind: BLOCK_KIND, createdAt: Date.now(), pages: [{ block: clone(b), els: [] }] }, ''); GS.toast('Saved “' + name + '”', 'ok'); }
        catch (e) { GS.toast(e.message || 'Couldn’t save the block', 'err'); }
      } }],
    });
    setTimeout(() => { inp.focus(); inp.select(); }, 40);
  }
  // the "Add a block" picker; at = where it goes (default: the end)
  function addBlockMenu(anchor, at) {
    const d = EM.cur.doc;
    if (at == null) at = d.blocks.length;
    const put = (b) => { GS.pop.close(); d.blocks.splice(at, 0, b); open1 = at; sel = at; buildForm(); changed(); };
    const m = h('div', { class: 'menu em-addmenu' });
    let group = '';
    M.BLOCK_TYPES.forEach((bt) => {
      if (bt.group !== group) { group = bt.group; m.append(h('div', { class: 'em-mgroup' }, group)); }
      m.append(h('button', { onclick: () => put(M.newBlock(bt.t)) }, h('div', null, h('b', null, bt.label), h('div', { class: 'muted', style: { fontSize: '12px' } }, bt.hint))));
    });
    const mine = savedBlocks();
    if (mine.length) {
      m.append(h('div', { class: 'em-mgroup' }, 'Your saved blocks'));
      mine.forEach((sb) => m.append(h('div', { class: 'em-saved' },
        h('button', { onclick: async () => { const full = await GS.Store.getDesign(sb.id).catch(() => null); const b = full && full.pages && full.pages[0] && full.pages[0].block; if (!b) { GS.toast('That saved block couldn’t be opened.', 'err'); return; } put(clone(b)); } }, h('div', null, h('b', null, sb.name), h('div', { class: 'muted', style: { fontSize: '12px' } }, 'Saved ' + GS.fmtAgo(sb.updatedAt)))),
        h('button', { class: 'ibtn sm', title: 'Delete saved block', 'aria-label': 'Delete saved block ' + sb.name, html: GS.icon('trash', 16), onclick: async (e) => { e.stopPropagation(); GS.pop.close(); if (await GS.confirmModal('Delete the saved block “' + sb.name + '”? Emails that already use it keep their copy.', 'Delete', true)) GS.Store.deleteDesign(sb.id).catch(() => GS.toast('Couldn’t delete it', 'err')); } }))));
    } else m.append(h('div', { class: 'em-mgroup muted', style: { textTransform: 'none', letterSpacing: 0, fontWeight: 600 } }, 'Tip: press ☆ on any block in the email to save it for reuse.'));
    GS.pop.open(anchor, m, { title: 'Add a block' });
  }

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
        obj[key] ? h('button', { class: 'btn sm', type: 'button', onclick: () => cropDialog(obj[key], (u) => { obj[key] = u; paint(); changed(); }) }, 'Crop') : null,
        obj[key] ? h('button', { class: 'btn sm', type: 'button', onclick: () => { obj[key] = ''; paint(); changed(); } }, 'Remove') : null));
    };
    paint();
    return h('div', { class: 'em-f' }, h('span', { class: 'flabel' }, label), box);
  }
  // ---------- the text editor: select words, then bold / italic / underline / link / list / color ----------
  // Saves cleaned HTML to obj[key] (M.clean); older plain text in obj[plainKey] is converted the first time.
  const SWATCHES = [['Default', ''], ['Navy', '#06273A'], ['Gold', '#E6B33C'], ['Brass', '#896D39'], ['Coral', '#EF7D62'], ['Grey', '#5E6773']];
  function richField(obj, key, plainKey, label, o = {}) {
    const ed = h('div', { class: 'em-rich' + (o.dark ? ' dark' : ''), contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': label, spellcheck: 'true' });
    ed.innerHTML = obj[key] || M.plainToRich(obj[plainKey]) || '<p><br></p>';
    try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (e) { /* keep */ }
    const commit = () => {
      obj[key] = M.clean(ed.innerHTML);
      if (plainKey) delete obj[plainKey];
      changed();
    };
    ed.addEventListener('input', commit);
    ed.addEventListener('keydown', (e) => {
      e.stopPropagation();
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); addLink(); }
    });
    ed.addEventListener('paste', (e) => { // paste as clean text so Word / web styles don't come along
      e.preventDefault();
      const t = (e.clipboardData || window.clipboardData).getData('text/plain');
      document.execCommand('insertText', false, t);
    });
    let saved = null;
    const keep = () => { const sel = window.getSelection(); if (sel.rangeCount && ed.contains(sel.anchorNode)) saved = sel.getRangeAt(0).cloneRange(); };
    const restore = () => { ed.focus(); if (saved) { const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(saved); } };
    ed.addEventListener('keyup', keep); ed.addEventListener('mouseup', keep); ed.addEventListener('blur', keep);
    const cmd = (c, v) => { restore(); document.execCommand(c, false, v); commit(); keep(); };
    function addLink() {
      keep();
      const sel = window.getSelection();
      const words = saved ? saved.toString() : '';
      const cur = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
      const a0 = cur && cur.closest && cur.closest('a');
      linkDialog({ href: a0 ? a0.getAttribute('href') : '', words, hasWords: !!words || !!a0 }, (r) => {
        restore();
        if (r.remove) { if (a0) { const s2 = document.createRange(); s2.selectNodeContents(a0); const ss = window.getSelection(); ss.removeAllRanges(); ss.addRange(s2); } document.execCommand('unlink'); commit(); return; }
        if (a0) { a0.setAttribute('href', r.href); commit(); return; }
        if (words) document.execCommand('createLink', false, r.href);
        else document.execCommand('insertHTML', false, `<a href="${r.href.replace(/"/g, '&quot;')}">${(r.text || r.href).replace(/[<>&]/g, '')}</a>&nbsp;`);
        commit();
      });
    }
    const tb = (lbl, title, fn, cls) => h('button', { type: 'button', class: 'em-tb' + (cls ? ' ' + cls : ''), title, 'aria-label': title, onmousedown: (e) => e.preventDefault(), onclick: fn }, lbl);
    const colorBtn = h('button', { type: 'button', class: 'em-tb', title: 'Text color', 'aria-label': 'Text color', onmousedown: (e) => e.preventDefault(), onclick: () => {
      const m = h('div', { class: 'em-swatches' });
      SWATCHES.forEach(([n, c]) => m.append(h('button', { type: 'button', title: n, 'aria-label': n, style: { background: c || (o.dark ? '#C9D6DF' : '#2E3A46') }, onmousedown: (e) => e.preventDefault(), onclick: () => { GS.pop.close(); if (c) cmd('foreColor', c); else cmd('removeFormat'); } })));
      GS.pop.open(colorBtn, m, { title: 'Text color' });
    } }, h('span', { class: 'em-tb-color' }, 'A'));
    const bar = h('div', { class: 'em-tbar', role: 'toolbar', 'aria-label': label + ' formatting' },
      tb(h('b', null, 'B'), 'Bold (Ctrl+B)', () => cmd('bold')),
      tb(h('i', null, 'I'), 'Italic (Ctrl+I)', () => cmd('italic')),
      tb(h('u', null, 'U'), 'Underline (Ctrl+U)', () => cmd('underline')),
      h('span', { class: 'em-tsep' }),
      tb('🔗 Link', 'Add a link to the words you selected (Ctrl+K)', addLink, 'wide'),
      h('span', { class: 'em-tsep' }),
      tb('• List', 'Bulleted list', () => cmd('insertUnorderedList'), 'wide'),
      tb('1. List', 'Numbered list', () => cmd('insertOrderedList'), 'wide'),
      colorBtn,
      tb('⌫', 'Clear formatting', () => cmd('removeFormat')));
    return h('div', { class: 'em-f' }, h('span', { class: 'flabel' }, label), h('div', { class: 'em-richwrap' }, bar, ed), o.hint ? h('span', { class: 'em-hint' }, o.hint) : null);
  }

  // where a link goes: a web page, an email address, a phone number, or a PDF you upload
  function linkDialog(cur, done) {
    let kind = /^mailto:/i.test(cur.href) ? 'email' : /^tel:/i.test(cur.href) ? 'phone' : 'web';
    const val = cur.href.replace(/^(mailto:|tel:)/i, '');
    const inp = h('input', { class: 'input', type: 'text', value: val });
    const txt = h('input', { class: 'input', type: 'text', placeholder: 'Words to show' });
    const tabs = h('div', { class: 'chips' });
    const extra = h('div');
    let fileUrl = '';
    const paint = () => {
      tabs.innerHTML = '';
      [['web', 'Web page'], ['pdf', 'PDF or file'], ['email', 'Email'], ['phone', 'Phone']].forEach(([k, l]) => tabs.append(h('button', { type: 'button', class: 'chip' + (kind === k ? ' on' : ''), onclick: () => { kind = k; paint(); } }, l)));
      extra.innerHTML = '';
      if (kind === 'pdf') {
        const st = h('span', { class: 'em-hint' }, fileUrl ? 'Uploaded. People who click it get the file.' : 'Up to 10 MB.');
        extra.append(h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', marginTop: '10px' } },
          h('button', { class: 'btn sm', type: 'button', onclick: () => pickFile((u) => { fileUrl = u; inp.value = u; paint(); }) }, fileUrl ? 'Choose another file' : 'Upload a PDF'), st));
      }
      inp.placeholder = kind === 'email' ? 'info@greyscheese.com' : kind === 'phone' ? '901-440-4739' : kind === 'pdf' ? 'Or paste a link to a PDF' : 'https://';
    };
    inp.addEventListener('keydown', (e) => e.stopPropagation()); txt.addEventListener('keydown', (e) => e.stopPropagation());
    paint();
    GS.modal({
      title: cur.href ? 'Edit link' : 'Add a link',
      body: h('div', null, tabs, extra, lab('Link to', inp), cur.hasWords ? null : lab('Words to show', txt, 'Tip: select words in the text first and they become the link.')),
      actions: (cur.href ? [{ label: 'Remove link', onClick: () => done({ remove: true }) }] : []).concat([{ label: 'Cancel' }, { label: 'Save link', kind: 'primary', onClick: () => {
        let v = inp.value.trim();
        if (!v) { GS.toast('Type where the link should go.', 'err'); return false; }
        if (kind === 'email') v = 'mailto:' + v.replace(/^mailto:/i, '');
        else if (kind === 'phone') v = 'tel:' + v.replace(/^tel:/i, '').replace(/[^\d+]/g, '');
        else if (!/^https?:\/\//i.test(v)) v = 'https://' + v.replace(/^\/+/, '');
        done({ href: v, text: txt.value.trim() });
      } }]),
    });
  }

  // a PDF (or other document) for people to download: stored in the public club-newsletter bucket under marketing/
  const FILE_TYPES = 'application/pdf';
  function pickFile(done) {
    const fi = h('input', { type: 'file', accept: '.pdf,' + FILE_TYPES });
    fi.onchange = async () => {
      const f = fi.files && fi.files[0];
      if (!f) return;
      if (!/pdf$/i.test(f.type) && !/\.pdf$/i.test(f.name)) { GS.toast('Pick a PDF file.', 'err'); return; }
      if (f.size > 10 * 1024 * 1024) { GS.toast('That PDF is over 10 MB. Shrink it first.', 'err'); return; }
      try {
        GS.toast('Uploading ' + f.name + '…');
        const sb = GS.Store.sb;
        const nice = String(f.name).replace(/\.pdf$/i, '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 50) || 'file';
        const path = `marketing/${new Date().toISOString().slice(0, 10)}/${nice}-${Math.random().toString(36).slice(2, 7)}.pdf`;
        const { error } = await sb.storage.from('club-newsletter').upload(path, f, { contentType: 'application/pdf', upsert: false, cacheControl: '31536000' });
        if (error) throw new Error('Upload failed: ' + error.message);
        done(sb.storage.from('club-newsletter').getPublicUrl(path).data.publicUrl, f.name);
        GS.toast('PDF uploaded', 'ok');
      } catch (e) { GS.toast(e.message || 'Upload failed', 'err'); }
    };
    fi.click();
  }
  function fileField(b) {
    const box = h('div', { class: 'em-fileline' });
    const paint = () => {
      box.innerHTML = '';
      box.append(h('span', { class: 'em-filebadge' }, b.url ? 'PDF' : '—'),
        h('span', { class: 'em-filename' }, b.url ? decodeURIComponent(b.url.split('/').pop()) : 'No file yet'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => pickFile((u) => { b.url = u; paint(); changed(); }) }, b.url ? 'Replace' : 'Upload a PDF'));
    };
    paint();
    return h('div', { class: 'em-f' }, h('span', { class: 'flabel' }, 'The file'), box, h('span', { class: 'em-hint' }, 'Or paste a link to a file below.'));
  }
  const sec = (title, ...kids) => h('section', { class: 'em-sec' }, h('h4', null, title), ...kids);

  // ---------- the form ----------
  function buildForm() {
    const c = EM.cur, d = c.doc;
    d.hero = d.hero || {}; d.blocks = d.blocks || []; d.closing = d.closing || {};
    const box = $('#em-form');
    const keep = box.scrollTop;
    box.innerHTML = '';
    box.append(h('p', { class: 'em-tip' }, 'Tip: click any words on the email to type right there. Hover a block for its bar: drag ⠿ to move it, ☆ to save it for other emails, ✎ for colors and fonts.'));
    box.append(sec('Inbox',
      field(d, 'subject', 'Subject line', { hint: 'What people see in their inbox. Keep it under about 50 characters.' }),
      field(d, 'preheader', 'Preview text', { hint: 'The grey line after the subject in most inboxes.' })));
    box.append(sec('Top of the email',
      field(d.hero, 'eyebrow', 'Small gold line'),
      field(d.hero, 'headline', 'Headline'),
      richField(d.hero, 'introHtml', 'intro', 'Intro', { dark: true }),
      picField(d.hero, 'img', 'Big picture'),
      d.hero.img ? photoOpts(d.hero) : null,
      h('div', { class: 'row2' }, field(d.hero, 'btnText', 'Button words', { ph: 'Leave empty for no button' }), field(d.hero, 'href', 'Button link', { ph: 'https://' })),
      field(d.hero, 'note', 'Small note under the button')));
    const list = h('div', { class: 'em-blocks' });
    d.blocks.forEach((b, i) => list.append(blockCard(b, i)));
    if (!d.blocks.length) list.append(h('div', { class: 'empty', style: { padding: '14px' } }, 'No blocks yet. Add text, columns, products, a coupon or events.'));
    formDrag(list);
    const add = h('button', { class: 'btn block', type: 'button', onclick: () => addBlockMenu(add) }, GS.iconEl('plus', 18), 'Add a block');
    box.append(sec('The white card', list, add));
    box.append(sec('Sign-off',
      picField(d.closing, 'img', 'Closing picture'),
      d.closing.img ? photoOpts(d.closing) : null,
      field(d.closing, 'signoff', 'Sign-off', { area: true, rows: 2, hint: 'The last line comes out in bold.' })));
    box.append(h('p', { class: 'em-hint', style: { padding: '0 4px 24px' } }, 'The footer with both shops, the unsubscribe link and the mailing address is added to every email for you.'));
    box.scrollTop = keep;
  }
  // drag the cards in the list by their ⠿ handle (the same as dragging on the email)
  function formDrag(list) {
    let from = -1, at = -1, grip = null;
    const line = h('div', { class: 'em-dropline', hidden: '' });
    list.append(line);
    list.addEventListener('pointerdown', (e) => {
      const g = e.target.closest && e.target.closest('.em-grip');
      if (!g) return;
      e.preventDefault(); e.stopPropagation();
      from = +g.dataset.i; grip = g;
      try { g.setPointerCapture(e.pointerId); } catch (x) { /* keep */ }
      g.closest('.em-block').style.opacity = '.5';
    });
    list.addEventListener('pointermove', (e) => {
      if (from < 0) return;
      const cards = [...list.querySelectorAll(':scope > .em-block')];
      at = cards.length;
      for (let k = 0; k < cards.length; k++) { const r = cards[k].getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { at = k; break; } }
      const ref = cards[at] || cards[cards.length - 1];
      if (!ref) return;
      const lr = list.getBoundingClientRect(), rr = ref.getBoundingClientRect();
      line.hidden = false;
      line.style.top = ((cards[at] ? rr.top : rr.bottom) - lr.top - 5) + 'px';
    });
    const end = (ok) => { if (from < 0) return; const f = from; from = -1; line.hidden = true; if (grip) grip.closest('.em-block').style.opacity = ''; if (ok && at >= 0) moveBlock(f, at); };
    list.addEventListener('pointerup', () => end(true));
    list.addEventListener('pointercancel', () => end(false));
  }
  let open1 = -1; // the block card that starts open
  function blockCard(b, i) {
    const d = EM.cur.doc;
    const title = b.title || b.text || b.caption || b.deal || b.eyebrow || '';
    const body = h('div', { class: 'em-bbody' });
    const card = h('details', { class: 'em-block' }, h('summary', null,
      h('span', { class: 'em-grip', title: 'Drag to move', 'aria-hidden': 'true', 'data-i': i, onclick: (e) => e.preventDefault() }, '⠿'),
      h('span', { class: 'em-btype' }, NAMES[b.t] || b.t), h('span', { class: 'em-btitle' }, title),
      h('span', { class: 'em-bact' },
        h('button', { class: 'ibtn sm', type: 'button', title: 'Move up', 'aria-label': 'Move up', disabled: i === 0 ? '' : null, onclick: (e) => { e.preventDefault(); moveBlock(i, i - 1); } }, '↑'),
        h('button', { class: 'ibtn sm', type: 'button', title: 'Move down', 'aria-label': 'Move down', disabled: i === d.blocks.length - 1 ? '' : null, onclick: (e) => { e.preventDefault(); moveBlock(i, i + 2); } }, '↓'),
        h('button', { class: 'ibtn sm', type: 'button', title: 'Duplicate', 'aria-label': 'Duplicate block', onclick: (e) => { e.preventDefault(); d.blocks.splice(i + 1, 0, clone(b)); open1 = i + 1; buildForm(); changed(); } }, '⧉'),
        h('button', { class: 'ibtn sm', type: 'button', title: 'Save to reuse in other emails', 'aria-label': 'Save block to reuse', onclick: (e) => { e.preventDefault(); saveBlockForReuse(b); } }, '☆'),
        h('button', { class: 'ibtn sm', type: 'button', title: 'Remove', 'aria-label': 'Remove block', html: GS.icon('trash', 16), onclick: async (e) => { e.preventDefault(); if (await GS.confirmModal('Remove this ' + (NAMES[b.t] || 'block').toLowerCase() + ' block?', 'Remove', true)) { d.blocks.splice(i, 1); buildForm(); changed(); } } }))),
    body);
    if (open1 === i) card.open = true;
    card.addEventListener('toggle', () => { if (card.open) { open1 = i; selectBlock(i, false); } });
    const F = (k, l, o) => field(b, k, l, o);
    const T = b.t;
    if (T === 'text') body.append(F('title', 'Heading'), richField(b, 'html', 'body', 'Words', { hint: 'Select words, then use the buttons above to bold them, link them (to a web page, email, phone or a PDF) or make a list.' }));
    else if (T === 'file') body.append(fileField(b), F('url', 'File link', { ph: 'https://…' }), F('title', 'Title'), F('note', 'A line about it', { area: true, rows: 2 }), h('div', { class: 'row2' }, F('label', 'Button words'), F('kind', 'Badge', { ph: 'PDF' })));
    else if (T === 'photo') body.append(picField(b, 'img', 'Picture'), F('caption', 'Caption'), F('href', 'Link when clicked', { ph: 'Optional' }), sizePick(b), photoOpts(b));
    else if (T === 'button') body.append(F('text', 'Button words'), F('href', 'Link'), alignPick(b));
    else if (T === 'promo') body.append(F('eyebrow', 'Small line'), F('title', 'Deal'), F('code', 'Code'), F('text', 'After the code', { hint: 'e.g. “online or at the counter through Sunday.”' }));
    else if (T === 'products') body.append(F('title', 'Heading'), F('intro', 'Intro', { area: true, rows: 2 }), itemsEditor(b, 'products'), photoOpts(b));
    else if (T === 'events') body.append(F('title', 'Heading'), itemsEditor(b, 'events'));
    else if (T === 'columns') body.append(F('title', 'Heading over the columns', { ph: 'Optional' }), colsEditor(b), photoOpts(b));
    else if (T === 'gallery') body.append(F('title', 'Heading', { ph: 'Optional' }), choice(b, 'n', 'Pictures per row', [[2, '2'], [3, '3']], 2), galleryEditor(b), photoOpts(b));
    else if (T === 'divider') body.append(choice(b, 'kind', 'Kind', [['line', 'Thin line'], ['brass', 'Brass rule'], ['dots', 'Three dots'], ['space', 'Just space']], 'line', () => reopen(b)), b.kind === 'space' ? F('size', 'Height in pixels', { type: 'number' }) : null);
    else if (T === 'quote') body.append(F('text', 'The quote', { area: true, rows: 3 }), F('who', 'Who said it', { ph: 'e.g. Sarah, Memphis' }));
    else if (T === 'video') {
      body.append(F('url', 'Video link', { ph: 'https://www.youtube.com/watch?v=…', hint: 'Email can’t play video, so people see the cover picture and tap to watch. YouTube links get their cover picture by themselves.' }),
        F('title', 'Heading', { ph: 'Optional' }), picField(b, 'img', 'Cover picture (optional)'), h('div', { class: 'row2' }, F('label', 'Button words'), F('caption', 'Caption')), photoOpts(b));
    } else if (T === 'coupon') {
      body.append(F('eyebrow', 'Small line'), F('deal', 'Deal', { ph: '15% off' }), F('text', 'What it’s for', { ph: 'your next cheese board' }), h('div', { class: 'row2' }, F('code', 'Code'), F('expires', 'Good through', { type: 'date' })),
        h('div', { class: 'row2' }, F('btnText', 'Button words', { ph: 'Leave empty for no button' }), F('href', 'Button link')), F('fine', 'Fine print'));
    } else if (T === 'social') body.append(F('title', 'Heading', { ph: 'Optional' }), socialEditor(b));
    else if (T === 'shops') body.append(F('title', 'Heading'), shopsEditor(b));
    body.append(lookEditor(b));
    return card;
  }
  function alignPick(b) {
    const s = h('select', { class: 'select' }, h('option', { value: 'left' }, 'Left'), h('option', { value: 'center' }, 'Center'));
    s.value = b.align || 'left';
    s.onchange = () => { b.align = s.value; changed(); };
    return lab('Position', s);
  }
  // a row of chips for a small choice
  function choice(obj, key, label, opts, def, after) {
    const row = h('div', { class: 'chips' });
    const paint = () => {
      row.innerHTML = '';
      opts.forEach(([v, l]) => row.append(h('button', { type: 'button', class: 'chip' + (String(obj[key] == null ? def : obj[key]) === String(v) ? ' on' : ''), onclick: () => { obj[key] = v; paint(); changed(); if (after) after(); } }, l)));
    };
    paint();
    return h('div', { class: 'em-f' }, h('span', { class: 'flabel' }, label), row);
  }
  function sizePick(b) { return choice(b, 'width', 'Size', [['full', 'Full width'], ['mid', 'Three quarters'], ['half', 'Half']], 'full'); }
  // the brass frame and the corners of a block's pictures
  function photoOpts(b) {
    return h('div', { class: 'row2' },
      choice(b, 'frame', 'Brass frame', [[true, 'On'], [false, 'Off']], true),
      choice(b, 'round', 'Corners', [[0, 'Square'], [8, 'Soft'], [18, 'Round']], 0));
  }
  // a block's own look: background, colors, fonts, centred
  function lookEditor(b) {
    const s = (b.style = b.style || {});
    const sel = (key, label, map) => {
      const el = h('select', { class: 'select' });
      Object.entries(map).forEach(([k, [l]]) => el.append(h('option', { value: k }, l)));
      el.value = s[key] || '';
      el.onchange = () => { if (el.value) s[key] = el.value; else delete s[key]; changed(); };
      return lab(label, el);
    };
    const bgRow = h('div', { class: 'em-bgrow' });
    const paintBg = () => {
      bgRow.innerHTML = '';
      Object.entries(M.BG).forEach(([k, [l, c]]) => bgRow.append(h('button', { type: 'button', class: 'em-bgsw' + ((s.bg || '') === k ? ' on' : ''), title: l, 'aria-label': 'Background ' + l, style: { background: c || 'repeating-linear-gradient(45deg,#fff 0 6px,#EEF1F5 6px 12px)' }, onclick: () => { if (k) s.bg = k; else delete s.bg; paintBg(); changed(); } })));
    };
    paintBg();
    const set = Object.keys(s).length;
    return h('details', { class: 'em-look', open: set ? '' : null },
      h('summary', null, '🎨 Colors and fonts', set ? h('span', { class: 'em-lookon' }, 'custom') : null),
      h('div', { class: 'em-f' }, h('span', { class: 'flabel' }, 'Background'), bgRow),
      h('div', { class: 'row2' }, sel('text', 'Text color', M.TEXT_COLORS), sel('head', 'Heading color', M.TEXT_COLORS)),
      h('div', { class: 'row2' }, sel('font', 'Text font', M.FONTS), sel('hfont', 'Heading font', M.FONTS)),
      h('div', { class: 'row2' }, choice(s, 'align', 'Line up', [['', 'Left'], ['center', 'Center']], ''), s.bg ? choice(s, 'round', 'Box corners', [[0, 'Square'], [10, 'Round']], 0) : h('span')),
      h('button', { class: 'btn sm', type: 'button', onclick: () => { b.style = {}; buildForm(); changed(); } }, 'Back to the GREYS look'));
  }
  // small list editors: move / remove rows, add more
  function rowHead(label, arr, i, onChange, extra) {
    return h('div', { class: 'em-item-head' }, h('b', null, label), h('div', { class: 'grow' }), extra || null,
      h('button', { class: 'ibtn sm', type: 'button', title: 'Move up', 'aria-label': 'Move up', disabled: i === 0 ? '' : null, onclick: () => { [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; onChange(); } }, '↑'),
      h('button', { class: 'ibtn sm', type: 'button', title: 'Remove', 'aria-label': 'Remove', html: GS.icon('trash', 16), onclick: () => { arr.splice(i, 1); onChange(); } }));
  }
  const reopen = (b) => { open1 = EM.cur.doc.blocks.indexOf(b); buildForm(); changed(); };
  function colsEditor(b) {
    b.cols = b.cols || [];
    const wrap = h('div', { class: 'em-items' });
    b.cols.forEach((c, i) => {
      const f = (k, l, o) => field(c, k, l, o);
      wrap.append(h('div', { class: 'em-item' }, rowHead('Column ' + (i + 1), b.cols, i, () => reopen(b)),
        picField(c, 'img', 'Picture'), f('tag', 'Small line', { ph: 'Optional' }), f('title', 'Heading'), richField(c, 'html', null, 'Words'),
        h('div', { class: 'row2' }, f('btnText', 'Button words', { ph: 'Optional' }), f('href', 'Link'))));
    });
    if (b.cols.length < 3) wrap.append(h('button', { class: 'btn sm', type: 'button', onclick: () => { b.cols.push({ img: '', tag: '', title: 'Another thing', html: '<p>A line or two about it.</p>', btnText: '', href: M.LINKS.ORDER }); reopen(b); } }, GS.iconEl('plus', 16), 'Add a column'));
    wrap.append(h('span', { class: 'em-hint' }, 'Side by side on a computer, one under the other on a phone.'));
    return wrap;
  }
  function galleryEditor(b) {
    b.items = b.items || [];
    const wrap = h('div', { class: 'em-items' });
    b.items.forEach((x, i) => wrap.append(h('div', { class: 'em-item' }, rowHead('Picture ' + (i + 1), b.items, i, () => reopen(b)),
      picField(x, 'img', 'Picture'), h('div', { class: 'row2' }, field(x, 'caption', 'Caption', { ph: 'Optional' }), field(x, 'href', 'Link', { ph: 'Optional' })))));
    if (b.items.length < 9) wrap.append(h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
      h('button', { class: 'btn sm', type: 'button', onclick: () => { b.items.push({ img: '', href: '', caption: '' }); reopen(b); } }, GS.iconEl('plus', 16), 'Add a picture'),
      h('button', { class: 'btn sm', type: 'button', onclick: () => pickPhoto((u) => { b.items.push({ img: u, href: '', caption: '' }); reopen(b); }) }, 'Pick a picture to add')));
    return wrap;
  }
  function socialEditor(b) {
    b.items = b.items || [];
    const wrap = h('div', { class: 'em-items' });
    b.items.forEach((x, i) => {
      const s = h('select', { class: 'select' });
      Object.entries(M.NETS).forEach(([k, [l]]) => s.append(h('option', { value: k }, l)));
      s.append(h('option', { value: '' }, 'Other link'));
      s.value = x.net || '';
      s.onchange = () => { x.net = s.value; changed(); reopen(b); };
      wrap.append(h('div', { class: 'em-item' }, rowHead('Link ' + (i + 1), b.items, i, () => reopen(b)), lab('Where to', s),
        h('div', { class: 'row2' }, field(x, 'label', 'Words', { ph: (M.NETS[x.net] || ['Link'])[0] }), field(x, 'url', 'Link', { ph: (M.NETS[x.net] || ['', 'https://'])[1] }))));
    });
    wrap.append(h('button', { class: 'btn sm', type: 'button', onclick: () => { b.items.push({ net: 'web' }); reopen(b); } }, GS.iconEl('plus', 16), 'Add a link'));
    return wrap;
  }
  function shopsEditor(b) {
    b.shops = b.shops || ['memphis', 'nashville'];
    b.hours = b.hours || {};
    const wrap = h('div', { class: 'em-items' });
    Object.entries(M.SHOPS).forEach(([k, s]) => {
      const cb = h('input', { type: 'checkbox' });
      cb.checked = b.shops.includes(k);
      cb.onchange = () => { b.shops = Object.keys(M.SHOPS).filter((x) => (x === k ? cb.checked : b.shops.includes(x))); reopen(b); };
      wrap.append(h('div', { class: 'em-item' }, h('label', { class: 'em-check' }, cb, h('b', null, s[0][0] + s[0].slice(1).toLowerCase())),
        b.shops.includes(k) ? field(b.hours, k, 'Hours (optional)', { area: true, rows: 2, ph: 'Tue–Sat 11–7\nSun 11–5' }) : null));
    });
    wrap.append(h('span', { class: 'em-hint' }, 'Each shop gets its address, phone and a Get directions link to Google Maps.'));
    return wrap;
  }
  function itemsEditor(b, kind) {
    const wrap = h('div', { class: 'em-items' });
    b.items = b.items || [];
    const max = kind === 'products' ? 3 : 6;
    b.items.forEach((it, i) => {
      const head = h('div', { class: 'em-item-head' }, h('b', null, (kind === 'products' ? 'Item ' : 'Event ') + (i + 1)), h('div', { class: 'grow' }),
        kind === 'products' ? h('button', { class: 'btn sm', type: 'button', onclick: () => pickCheese((c) => { Object.assign(it, c); delete it.descHtml; buildForm(); changed(); }) }, 'Pick a cheese') : null,
        h('button', { class: 'ibtn sm', type: 'button', title: 'Remove', 'aria-label': 'Remove', html: GS.icon('trash', 16), onclick: () => { b.items.splice(i, 1); buildForm(); changed(); } }));
      const f = (k, l, o) => field(it, k, l, o);
      if (kind === 'products') wrap.append(h('div', { class: 'em-item' }, head, picField(it, 'img', 'Picture'), f('tag', 'Small line', { ph: 'Cow · France' }), f('name', 'Name'), richField(it, 'descHtml', 'desc', 'Description'), h('div', { class: 'row2' }, f('price', 'Price', { ph: '$00/lb' }), f('href', 'Link', { ph: 'Order page' }))));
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
  $('#em-undo').innerHTML = GS.icon('undo', 20); $('#em-undo').onclick = () => EM.undo();
  $('#em-redo').innerHTML = GS.icon('redo', 20); $('#em-redo').onclick = () => EM.redo();
  $('#em-history').innerHTML = '<span>Versions</span>'; $('#em-history').onclick = () => versionsPanel();
  $('#em-stats').innerHTML = '<span>Results</span>'; $('#em-stats').onclick = () => statsPanel();
  $('#em-download').onclick = () => {
    if (!EM.cur) return;
    const blob = new Blob([M.render(EM.cur.doc)], { type: 'text/html' });
    GS.X.save((String(EM.cur.name).replace(/[\\/:*?"<>|#%]+/g, '').trim() || 'GREYS email') + '.html', blob);
  };

  // ---------- send: a test to yourself, then pick who gets it and send now or later ----------
  // A send is an Email Campaigns campaign (em_campaigns) for this email's template. Scheduled ones (and "Send now",
  // which is scheduled for right now) are launched and sent by the campaign-scheduler job, so no tab needs to stay open.
  const TEST_KEY = 'gs_email_test_to';
  const FROM_DEF = 'GREYS Fine Cheeses <hello@greyscheese.com>';
  const AUDIENCES = [
    ['all', 'Everyone on the list'],
    ['memphis', 'Memphis guests and shoppers'],
    ['nashville', 'Nashville guests and shoppers'],
    ['cheese-club', 'Cheese Club members'],
    ['class-guests', 'Class and event guests'],
    ['recent-buyers', 'Bought or booked in the last 90 days'],
    ['customers-12mo', 'Ticket buyers from the last 12 months'],
    ['customers-older', 'Ticket buyers from before that'],
    ['wix-standard', 'Website sign-ups'],
    ['wix-legacy', 'Website sign-ups at AOL, Hotmail and other older providers'],
  ];
  EM.AUDIENCES = AUDIENCES;
  const audLabel = (k) => (AUDIENCES.find((a) => a[0] === (k || 'all')) || AUDIENCES[0])[1];
  let audCounts = null;
  async function loadAudCounts() {
    if (audCounts) return audCounts;
    const { data, error } = await GS.Store.sb.rpc('em_audience_counts');
    if (error) return null;
    audCounts = {};
    (data || []).forEach((r) => { audCounts[r.audience] = Number(r.n) || 0; });
    setTimeout(() => { audCounts = null; }, 5 * 60 * 1000);
    return audCounts;
  }
  const fmtWhen = (iso) => new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const localInput = (d) => { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
  async function campaignsFor(emId) {
    if (!emId) return [];
    const { data, error } = await GS.Store.sb.from('em_campaigns').select('*').or(`template_a.eq.${emId},template_b.eq.${emId}`).order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return data || [];
  }
  async function sendPanel() {
    if (!EM.cur) return;
    await saveNow();
    const c = EM.cur;
    let to = '';
    try { to = localStorage.getItem(TEST_KEY) || ''; } catch (e) { /* keep */ }
    const inp = h('input', { class: 'input', type: 'email', placeholder: 'you@greyscheese.com', value: to, autocomplete: 'email' });
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') test(); });
    const go = h('button', { class: 'btn', type: 'button', onclick: () => test() }, 'Send test');
    async function test() {
      const addr = inp.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) { GS.toast('Type the email address to send the test to.', 'err'); return; }
      try { localStorage.setItem(TEST_KEY, addr); } catch (e) { /* keep */ }
      go.disabled = true; go.textContent = 'Sending…';
      try {
        const r = await fetch(GS.Store.SB_URL + '/functions/v1/send-campaign-batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: GS.Store.SB_KEY, Authorization: 'Bearer ' + (await GS.Store.auth.token()) },
          body: JSON.stringify({ test_to: addr, html: M.render(c.doc), subject: c.doc.subject || c.name }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || d.error) throw new Error(d.error || 'The test didn’t send (' + r.status + ').');
        GS.toast('Test sent to ' + addr, 'ok');
      } catch (e) { GS.toast(e.message || 'The test didn’t send', 'err'); }
      go.disabled = false; go.textContent = 'Send test';
    }
    // who gets it
    const aud = h('select', { class: 'select em-aud' });
    const paintAud = (counts) => {
      const v = aud.value || 'all';
      aud.innerHTML = '';
      AUDIENCES.forEach(([k, l]) => aud.append(h('option', { value: k }, l + (counts && counts[k] != null ? ` (${counts[k].toLocaleString()})` : ''))));
      aud.value = v;
    };
    paintAud(null);
    loadAudCounts().then((n) => n && paintAud(n));
    // when
    let when = 'later';
    const dt = h('input', { class: 'input', type: 'datetime-local', style: { maxWidth: '230px' } });
    const tmr = new Date(); tmr.setDate(tmr.getDate() + 1); tmr.setHours(10, 0, 0, 0);
    dt.value = localInput(tmr);
    dt.min = localInput(new Date());
    dt.addEventListener('keydown', (e) => e.stopPropagation());
    const whenRow = h('div', { class: 'em-when' });
    const paintWhen = () => {
      whenRow.innerHTML = '';
      [['later', 'Schedule it'], ['now', 'Send now']].forEach(([k, l]) => whenRow.append(h('button', { type: 'button', class: 'chip' + (when === k ? ' on' : ''), onclick: () => { when = k; paintWhen(); } }, l)));
      if (when === 'later') whenRow.append(dt);
      sendBtn.textContent = when === 'now' ? 'Send it now' : 'Schedule it';
    };
    const sendBtn = h('button', { class: 'btn gold', type: 'button', onclick: () => schedule() }, 'Schedule it');
    paintWhen();
    const camps = h('div', { class: 'em-camps' });
    async function paintCamps() {
      camps.innerHTML = '';
      let list = [];
      try { list = await campaignsFor(c.emId); } catch (e) { camps.append(h('p', { class: 'muted' }, 'Couldn’t load the sends for this email.')); return; }
      if (!list.length) { camps.append(h('p', { class: 'muted' }, 'Not sent yet.')); return; }
      list.forEach((cp) => camps.append(h('div', { class: 'em-camp' },
        h('span', { class: 'em-st ' + cp.status }, cp.status === 'launching' ? 'starting' : cp.status),
        h('div', { class: 'grow' }, h('b', null, cp.name), h('span', { class: 'muted' }, audLabel(cp.segment) + ' · ' + (cp.status === 'scheduled' && cp.scheduled_at ? 'goes out ' + fmtWhen(cp.scheduled_at) : cp.launched_at ? 'sent ' + fmtWhen(cp.launched_at) : 'made ' + fmtWhen(cp.created_at)))),
        cp.status === 'scheduled' ? h('button', { class: 'btn sm', type: 'button', onclick: async () => {
          if (!(await GS.confirmModal('Cancel the send “' + cp.name + '”? Nobody gets it. You can schedule it again.', 'Cancel the send', true))) return;
          const { data, error } = await GS.Store.sb.from('em_campaigns').update({ status: 'draft', scheduled_at: null }).eq('id', cp.id).eq('status', 'scheduled').select('id');
          if (error || !data || !data.length) GS.toast(error ? error.message : 'Too late, it has already started.', 'err'); else GS.toast('Cancelled', 'ok');
          paintCamps();
        } }, 'Cancel') : null)));
    }
    async function schedule() {
      if (!c.emId) { GS.toast('This email hasn’t reached Email Campaigns yet. Make a small change so it saves, then try again.', 'err'); return; }
      if (!(c.doc.subject || '').trim()) { GS.toast('Give the email a subject line first.', 'err'); return; }
      const at = when === 'now' ? new Date() : new Date(dt.value);
      if (isNaN(at)) { GS.toast('Pick a day and time.', 'err'); return; }
      if (when === 'later' && at.getTime() < Date.now() + 60 * 1000) { GS.toast('Pick a time in the future, or choose Send now.', 'err'); return; }
      const seg = aud.value || 'all';
      const counts = await loadAudCounts();
      const n = counts ? counts[seg] : null;
      if (n === 0) { GS.toast('Nobody in that list is subscribed.', 'err'); return; }
      const who = audLabel(seg) + (n != null ? ` (${n.toLocaleString()} people)` : '');
      const msg = when === 'now'
        ? `Send “${c.doc.subject}” to ${who} now? It starts within about 2 minutes and can’t be undone once it starts.`
        : `Schedule “${c.doc.subject}” for ${fmtWhen(at.toISOString())} to ${who}? You can cancel it here until then.`;
      if (!(await GS.confirmModal(msg, when === 'now' ? 'Send it now' : 'Schedule it', when === 'now'))) return;
      await saveNow();
      sendBtn.disabled = true;
      try {
        const row = { name: c.name + ' · ' + at.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), status: 'scheduled', mode: 'single', template_a: c.emId, subject_a: c.doc.subject, from_address: FROM_DEF, segment: seg, scheduled_at: at.toISOString() };
        const { error } = await GS.Store.sb.from('em_campaigns').insert(row);
        if (error) throw new Error(error.message);
        GS.toast(when === 'now' ? 'On its way. It starts within about 2 minutes.' : 'Scheduled for ' + fmtWhen(at.toISOString()), 'ok');
      } catch (e) { GS.toast(e.message || 'Couldn’t schedule it', 'err'); }
      sendBtn.disabled = false;
      paintCamps();
    }
    paintCamps();
    GS.modal({
      title: 'Send this email',
      body: h('div', { class: 'em-send' },
        h('h4', null, '1. Send yourself a test'),
        h('p', { class: 'muted' }, 'It arrives with “[TEST]” in front of the subject, exactly as customers will see it.'),
        h('div', { class: 'em-send-row' }, inp, go),
        h('h4', null, '2. Who gets it'),
        aud,
        h('p', { class: 'muted', style: { marginTop: '6px' } }, 'Only people who are subscribed get it. Anyone who unsubscribed or bounced is skipped.'),
        h('h4', null, '3. When'),
        whenRow,
        h('div', { class: 'em-send-row' }, sendBtn),
        h('h4', null, 'Sends of this email'),
        camps),
      actions: [{ label: 'Close' }, { label: 'Open Email Campaigns', onClick: () => { window.open('/manager.html#campaigns', '_blank'); } }],
    });
  }

  // ---------- results: opens, clicks and unsubscribes for every send of this email ----------
  const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '—');
  async function statsPanel() {
    if (!EM.cur) return;
    await saveNow();
    const body = h('div', { class: 'em-send' }, h('p', { class: 'muted' }, 'Loading…'));
    GS.modal({ title: 'Results for “' + EM.cur.name + '”', wide: true, body, actions: [{ label: 'Close' }] });
    const sb = GS.Store.sb;
    let list = [];
    try { list = (await campaignsFor(EM.cur.emId)).filter((cp) => cp.launched_at); } catch (e) { body.innerHTML = ''; body.append(h('p', { class: 'muted' }, 'Couldn’t load the results.')); return; }
    body.innerHTML = '';
    if (!list.length) { body.append(h('p', { class: 'muted' }, 'No results yet. They show up here once this email has been sent to a list.')); return; }
    const ids = list.map((cp) => cp.id);
    const [{ data: st }, { data: clicks }] = await Promise.all([
      sb.from('em_campaign_stats').select('*').in('campaign_id', ids),
      sb.from('em_events').select('campaign_id,url,email').in('campaign_id', ids).eq('event_type', 'Click').limit(10000),
    ]);
    const sum = (rows, k) => (rows || []).reduce((a, r) => a + Number(r[k] || 0), 0);
    const kpi = (n, l, sub) => h('div', { class: 'em-kpi' }, h('b', null, n), h('span', null, l + (sub ? ' · ' + sub : '')));
    const block = (title, rows, cl) => {
      const sent = sum(rows, 'sent'), del = sum(rows, 'delivered') || sent, base = del || sent;
      const links = {};
      (cl || []).forEach((e) => { if (!e.url) return; const k = e.url; (links[k] = links[k] || new Set()).add(e.email); });
      const top = Object.entries(links).map(([u, s]) => [u, s.size]).sort((a, b) => b[1] - a[1]).slice(0, 10);
      return h('section', { class: 'em-sec' }, h('h4', null, title),
        h('div', { class: 'em-kpis' },
          kpi(sent.toLocaleString(), 'sent'), kpi(sum(rows, 'delivered').toLocaleString(), 'delivered', pct(sum(rows, 'delivered'), sent)),
          kpi(pct(sum(rows, 'opens'), base), 'opened', sum(rows, 'opens').toLocaleString() + ' people'),
          kpi(pct(sum(rows, 'clicks'), base), 'clicked', sum(rows, 'clicks').toLocaleString() + ' people'),
          kpi(sum(rows, 'unsubscribes').toLocaleString(), 'unsubscribed'), kpi(sum(rows, 'bounces').toLocaleString(), 'bounced'),
          kpi(sum(rows, 'complaints').toLocaleString(), 'spam reports'), kpi(sum(rows, 'queued').toLocaleString(), 'still sending')),
        top.length ? h('div', null, h('b', null, 'Most clicked links'), h('table', { class: 'em-links' }, h('tbody', null, ...top.map(([u, n]) => h('tr', null, h('td', null, u), h('td', null, n + (n === 1 ? ' person' : ' people'))))))) : null);
    };
    if (list.length > 1) body.append(block('All sends together', st, clicks));
    list.forEach((cp) => body.append(block(cp.name + ' · ' + audLabel(cp.segment) + ' · ' + fmtWhen(cp.launched_at), (st || []).filter((r) => r.campaign_id === cp.id), (clicks || []).filter((e) => e.campaign_id === cp.id))));
    body.append(h('p', { class: 'em-hint' }, 'Opens are a rough guide (Apple Mail counts every email as opened). Clicks and unsubscribes are exact.'));
  }
})();
