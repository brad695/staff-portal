/* Email side: dashboard, audience, broadcasts, templates, reports. Shares contacts with the CRM side. */
'use strict';
const Mail = {};
const ST = { draft: ['', 'Draft'], scheduled: ['warn', 'Scheduled'], sending: ['blue', 'Sending'], launching: ['blue', 'Sending'], sent: ['ok', 'Sent'] };
const stPill = (c) => { const s = ST[c.status] || ['', c.status]; return '<span class="pill ' + s[0] + '">' + esc(s[1]) + '</span>'; };
const S0 = { sent: 0, opens: 0, clicks: 0, delivered: 0, bounces: 0, unsubscribes: 0, complaints: 0, failed: 0, skipped: 0, queued: 0 };
const stat = (c) => D.stats[c.id] || S0;
const went = () => D.camps.filter((c) => c.status === 'sent' && stat(c).sent);
const totals = (l) => l.reduce((t, c) => { Object.keys(S0).forEach((k) => { t[k] += stat(c)[k]; }); return t; }, Object.assign({}, S0));
const base = (s) => s.delivered || s.sent;
const campUrl = (c) => '#/email/broadcast/' + c.id;
const newB = '<button class="btn pri" data-new="broadcast">' + ic('plus', 's') + 'New broadcast</button>';

Mail.dashboard = () => {
  const last = went().slice(0, 5), t = totals(last), m = since(30), t30 = totals(went().filter((c) => c.launched_at >= m || c.scheduled_at >= m));
  const next = D.camps.filter((c) => ['draft', 'scheduled', 'sending', 'launching'].includes(c.status)).sort((a, b) => (a.status === 'draft' ? 1 : 0) - (b.status === 'draft' ? 1 : 0));
  const off = D.list.filter((c) => c.sub === 'none' && c.sales.length).length;
  view('Email', new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }), newB,
    '<div class="kpis">' + kpi('Active subscribers', n0(D.counts.all), 'can be emailed today', true) + kpi('Open rate', pct(t.opens, base(t)), last.length ? 'last ' + pl(last.length, 'broadcast') : 'nothing sent yet') + kpi('Click rate', pct(t.clicks, base(t)), 'the number to trust') + kpi('Emails sent', n0(t30.sent), 'last 30 days') + kpi('Unsubscribes', n0(t30.unsubscribes), 'last 30 days') + '</div>'
    + '<div class="grid2"><div class="card"><div class="ch"><h2>Who is on your list</h2><a href="#/email/audience/segments">Segments</a></div><div class="cb">' + bars(SEGMENTS.slice(1, 8).map(([k, l]) => ({ l, v: D.counts[k] || 0 })), n0, true) + (off ? '<p class="hint" style="margin-top:12px">' + pl(off, 'customer has', 'customers have') + ' bought from you but never joined the email list, so broadcasts do not reach them.</p>' : '') + '</div></div>'
    + '<div class="card"><div class="ch"><h2>Up next</h2></div><div class="cb stack" style="gap:9px">' + (next.slice(0, 4).map((c) => '<a href="' + campUrl(c) + '" class="card cb" style="text-decoration:none;color:inherit;padding:11px 13px"><div class="row small"><span class="grow">' + stPill(c) + (c.scheduled_at && c.status === 'scheduled' ? ' <span class="muted">' + when(c.scheduled_at) + '</span>' : '') + '</span><span class="muted">' + n0(D.counts[c.segment || 'all']) + ' people</span></div><div class="b" style="margin-top:5px">' + esc(c.name) + '</div></a>').join('') || '<span class="muted">Nothing planned.</span>') + '<button class="btn" data-new="broadcast">' + ic('plus', 's') + 'New broadcast</button></div></div></div>'
    + '<div class="grid2"><div class="card"><div class="ch"><h2>Recent broadcasts</h2><a href="#/email/broadcasts">View all</a></div>' + campTable(went().slice(0, 6), 'Nothing has gone out yet. Your first broadcast will show up here with its opens and clicks.') + '</div>'
    + '<div class="card"><div class="ch"><h2>Sending health</h2></div><div class="cb"><div class="row" style="margin-bottom:12px"><span class="grow">SMTP2GO</span><span class="pill">hello@greyscheese.com</span></div>' + health('Bounce rate', t.bounces, t.sent, 2, 'Keep under 2%') + health('Spam reports', t.complaints, t.sent, 0.3, 'Gmail’s limit is 0.3%') + '<div class="row" style="margin-top:12px"><span class="grow">Blocked addresses</span><b>' + n0((D.suppressed || []).length) + '</b></div></div></div></div>');
};
const health = (l, a, b, max, n) => { const v = b ? a / b * 100 : 0; return '<div style="margin-bottom:13px"><div class="row"><span class="grow">' + l + '</span><b>' + (b ? v.toFixed(1) + '%' : '–') + '</b></div><div class="bar" style="display:block;padding:5px 0 2px"><span class="t" style="display:block;height:6px"><i class="g" style="width:' + Math.min(100, v / max * 100) + '%;' + (v > max ? 'background:var(--red)' : '') + '"></i></span></div><span class="hint">' + n + '</span></div>'; };
const campTable = (l, e) => (l.length ? '<div class="tw cl"><table class="t"><thead><tr><th>Broadcast</th><th>Status</th><th>When</th><th class="r">Sent</th><th class="r">Opens</th><th class="r">Clicks</th></tr></thead><tbody>' + l.map((c) => { const s = stat(c), at = c.status === 'scheduled' ? c.scheduled_at : c.launched_at || c.completed_at || c.created_at; return '<tr data-go="' + campUrl(c) + '"><td><a href="' + campUrl(c) + '" class="b" style="color:inherit;text-decoration:none">' + esc(c.name) + '</a><div class="small muted">' + esc(segName(c.segment)) + '</div></td><td class="ph">' + stPill(c) + '</td><td class="muted">' + day(at) + '</td><td class="r">' + (s.sent ? n0(s.sent) : '–') + '</td><td class="r">' + (s.sent ? pct(s.opens, base(s)) : '–') + '</td><td class="r">' + (s.sent ? pct(s.clicks, base(s)) : '–') + '</td></tr>'; }).join('') + '</tbody></table></div>' : empty(e || 'Nothing here.'));

/* ---------- audience ---------- */
const AF = { q: '', st: 'subscribed', tag: '', page: 0 };
Mail.audience = (tab) => {
  tab = tab || 'contacts';
  const tabs = [['contacts', 'Contacts'], ['segments', 'Segments']].concat(D.extras ? [['tags', 'Tags']] : []);
  view('Audience', n0(D.list.length) + ' contacts, ' + n0(D.counts.all) + ' can be emailed', newB, '<div class="tabs">' + tabs.map(([k, l]) => '<button data-at="' + k + '" class="' + (k === tab ? 'on' : '') + '">' + l + '</button>').join('') + '</div><div id="ab"></div>');
  $$('[data-at]').forEach((b) => { b.onclick = () => { location.hash = '#/email/audience/' + b.dataset.at; }; });
  const box = $('#ab');
  if (tab === 'segments') { box.innerHTML = '<div class="card"><div class="tw"><table class="t"><thead><tr><th>Segment</th><th class="r">Can be emailed</th><th></th></tr></thead><tbody>' + SEGMENTS.map(([k, l]) => '<tr><td class="b">' + l + '</td><td class="r">' + n0(D.counts[k]) + '</td><td class="r"><button class="btn sm" data-new="broadcast" data-seg="' + k + '">Email them</button></td></tr>').join('') + '</tbody></table></div></div><p class="hint" style="margin-top:12px">Segments update by themselves as people buy, book and join.</p>'; return; }
  if (tab === 'tags') { const t = allTags(); box.innerHTML = '<div class="card">' + (t.length ? '<div class="tw"><table class="t"><thead><tr><th>Tag</th><th class="r">People</th></tr></thead><tbody>' + t.map(([k, n]) => '<tr data-tagrow="' + esc(k) + '" style="cursor:pointer"><td><button class="tag" style="border:0">' + esc(k) + '</button></td><td class="r">' + n + '</td></tr>').join('') + '</tbody></table></div>' : empty('No tags yet. Add one from any contact.')) + '</div>'; $$('[data-tagrow]').forEach((r) => { r.onclick = () => { AF.tag = r.dataset.tagrow; AF.st = ''; AF.page = 0; location.hash = '#/email/audience/contacts'; }; }); return; }
  box.innerHTML = '<div class="tools"><div class="search">' + ic('search') + '<input class="in" id="q" type="search" placeholder="Search name or email" aria-label="Search" value="' + esc(AF.q) + '"></div><select class="in" id="st" aria-label="Status">' + [['subscribed', 'Subscribed'], ['unsubscribed', 'Unsubscribed'], ['none', 'Not on the list'], ['', 'Any status']].map(([k, l]) => '<option value="' + k + '"' + (k === AF.st ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>' + (D.extras && allTags().length ? '<select class="in" id="tg" aria-label="Tag"><option value="">Any tag</option>' + allTags().map(([t]) => '<option' + (t === AF.tag ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select>' : '') + '</div><div class="card" id="res"></div>';
  const draw = () => {
    const w = AF.q.toLowerCase().split(/\s+/).filter(Boolean), r = D.list.filter((c) => (!AF.st || c.sub === AF.st) && (!AF.tag || c.tags.includes(AF.tag)) && w.every((x) => c.hay.includes(x))), N = 50, last = Math.max(0, Math.ceil(r.length / N) - 1);
    AF.page = Math.min(AF.page, last);
    $('#res').innerHTML = !r.length ? empty('Nobody matches that.') : '<div class="tw cl"><table class="t"><thead><tr><th>Contact</th><th>Status</th>' + (D.extras ? '<th>Tags</th>' : '') + '<th>Shop</th><th class="r">Lifetime value</th><th>Last activity</th></tr></thead><tbody>' + r.slice(AF.page * N, AF.page * N + N).map((c) => '<tr data-peek="' + esc(c.email) + '" style="cursor:pointer" tabindex="0"><td>' + person(c) + '</td><td class="ph small">' + subDot(c) + '</td>' + (D.extras ? '<td><div class="tags" style="flex-wrap:nowrap">' + c.tags.slice(0, 3).map((t) => '<span class="tag">' + esc(t) + '</span>').join('') + '</div></td>' : '') + '<td>' + (c.shop || '–') + '</td><td class="r">' + (c.ltv ? usd(c.ltv) : '–') + '</td><td class="muted">' + ago(c.last) + '</td></tr>').join('') + '</tbody></table></div><div class="pager"><span class="muted small grow">' + n0(r.length) + ' people</span><button class="btn sm" data-pg="-1"' + (AF.page ? '' : ' disabled') + '>Previous</button><button class="btn sm" data-pg="1"' + (AF.page < last ? '' : ' disabled') + '>Next</button></div>';
    $$('[data-peek]').forEach((t) => { t.onclick = () => peek(t.dataset.peek); t.onkeydown = (e) => { if (e.key === 'Enter') peek(t.dataset.peek); }; });
    $$('[data-pg]').forEach((b) => { b.onclick = () => { AF.page += +b.dataset.pg; draw(); scrollTo(0, 0); }; });
  };
  $('#q').oninput = (e) => { AF.q = e.target.value; AF.page = 0; draw(); };
  $('#st').onchange = (e) => { AF.st = e.target.value; AF.page = 0; draw(); };
  if ($('#tg')) $('#tg').onchange = (e) => { AF.tag = e.target.value; AF.page = 0; draw(); }; else AF.tag = '';
  draw();
};
function peek(email) {
  const c = D.contacts.get(email), dd = (l, v) => '<dt>' + l + '</dt><dd>' + (v || '–') + '</dd>';
  const o = openLayer('drawer', c.label, '<div class="dh">' + av(c.label) + '<div class="grow"><div class="b ell">' + esc(c.label) + '</div><div class="small muted ell">' + esc(c.email) + '</div></div><button class="btn icon" data-close aria-label="Close">' + ic('x') + '</button></div><div class="db"><div class="row" style="margin-bottom:18px"><span class="grow">' + subDot(c) + ' &nbsp;' + stagePill(c) + '</span>' + (c.sub === 'subscribed' ? '<button class="btn sm danger" id="pu">Unsubscribe</button>' : '') + '<a class="btn sm navy" href="' + contactUrl(c.email) + '">Open in CRM</a></div><dl class="dl">' + dd('Phone', esc(c.phone)) + dd('Shop', c.shop) + dd('On the list since', c.since ? day(c.since) : '') + dd('Lifetime value', usd(c.ltv)) + dd('Purchases', c.sales.length) + dd('Tags', c.tags.map((t) => '<span class="tag">' + esc(t) + '</span>').join(' ')) + '</dl>' + (c.sales.length ? '<h3 class="sec">Latest purchases</h3>' + c.sales.slice(0, 6).map((s) => '<div class="row" style="padding:7px 0;border-bottom:1px solid var(--line2)"><span class="grow ell">' + esc(s.title) + '</span><b>' + usd(s.cents) + '</b><span class="small muted">' + day(s.at) + '</span></div>').join('') : '') + '</div>');
  if ($('#pu', o)) $('#pu', o).onclick = (e) => unsubscribe(c, e.target, route);
}

/* ---------- broadcasts ---------- */
let BF = 'all';
Mail.broadcasts = () => {
  const f = { all: () => true, sent: (c) => c.status === 'sent', scheduled: (c) => ['scheduled', 'sending', 'launching'].includes(c.status), draft: (c) => c.status === 'draft' };
  view('Broadcasts', 'One-off emails to a group of people', newB, '<div class="tools"><div class="seg">' + [['all', 'All'], ['sent', 'Sent'], ['scheduled', 'Scheduled'], ['draft', 'Drafts']].map(([k, l]) => '<button data-bf="' + k + '" class="' + (BF === k ? 'on' : '') + '">' + l + '</button>').join('') + '</div></div><div class="card">' + campTable(D.camps.filter(f[BF])) + '</div>');
  $$('[data-bf]').forEach((b) => { b.onclick = () => { BF = b.dataset.bf; Mail.broadcasts(); }; });
};
const thumbs = (r) => requestAnimationFrame(() => EmailBuilder.fitThumbs(r));
function newBroadcast(seg) {
  const o = openLayer('modal wide', 'New broadcast', head('New broadcast', 'Pick a starting point. You can change everything.') + '<div class="db"><h3 class="sec" style="margin-top:0">Start fresh</h3><div class="tpls">' + EmailBuilder.starters.map((s) => '<button class="tpl" data-st="' + s.key + '">' + EmailBuilder.thumb(EmailBuilder.compile(EmailBuilder.starterDesign(s.key), { subject: s.label })) + '<div class="n">' + esc(s.label) + '</div><div class="small muted">' + esc(s.desc) + '</div></button>').join('') + '</div>' + (D.templates.length ? '<h3 class="sec">Or copy one of your templates</h3><div class="tpls">' + D.templates.map((t) => '<button class="tpl" data-tp="' + t.id + '">' + EmailBuilder.thumb(t.html || '') + '<div class="n">' + esc(t.name) + '</div></button>').join('') + '</div>' : '') + '</div>');
  thumbs(o);
  const go = (b, src) => busy(b, async () => {
    const name = src.name + ', ' + day(new Date());
    const t = await Act.saveTemplate({ name: name, subject: src.subject || '', preheader: src.preheader || '', design: src.design, html: src.html });
    const c = await Act.newCampaign({ name, template_a: t.id, subject_a: src.subject || '', segment: seg || 'all' });
    await loadEmail(); closeLayer(); shell(); location.hash = campUrl(c);
  });
  $$('[data-st]', o).forEach((b) => { b.onclick = () => { const s = EmailBuilder.starters.find((x) => x.key === b.dataset.st), d = EmailBuilder.starterDesign(s.key); go(b, { name: s.label, subject: s.subject, design: d, html: EmailBuilder.compile(d, { subject: s.subject }) }); }; });
  $$('[data-tp]', o).forEach((b) => { b.onclick = () => { const t = D.templates.find((x) => x.id === b.dataset.tp); go(b, Object.assign({}, t, { design: t.design && !t.design.studio ? t.design : null })); }; });
}
function editTemplate(t, done) {
  if (t && !(t.design && !t.design.studio)) return toast(t.design ? 'This one was made in GREYS Studio. Edit it there.' : 'This one was written as raw code. Edit it in the manager page, or start a new one here.', true);
  EmailBuilder.open({
    id: t && t.id, name: t && t.name, subject: t && t.subject, preheader: t && t.preheader, design: t && t.design, starter: 'weekly', userEmail: '',
    onSave: async (r) => { const x = await Act.saveTemplate(r); if (t) { const c = D.camps.find((k) => k.template_a === t.id && k.status === 'draft'); if (c && r.subject !== c.subject_a) await Act.saveCampaign(c.id, { subject_a: r.subject }); } return x; },
    onClose: async () => { await loadEmail(); done(); },
    uploadImage: async (blob) => { const ty = blob.type || 'image/jpeg', ext = /png/.test(ty) ? 'png' : /gif/.test(ty) ? 'gif' : /webp/.test(ty) ? 'webp' : 'jpg', p = 'eb/' + today() + '-' + Math.random().toString(36).slice(2, 10) + '.' + ext, B = sb.storage.from('email-assets'); must(await B.upload(p, blob, { contentType: ty, upsert: false, cacheControl: '31536000' })); return B.getPublicUrl(p).data.publicUrl; },
    listImages: async () => { const B = sb.storage.from('email-assets'), out = []; const walk = async (pre, n) => { for (const it of must(await B.list(pre, { limit: 200, sortBy: { column: 'created_at', order: 'desc' } }))) { const p = pre ? pre + '/' + it.name : it.name; if (!it.id) { if (n < 2) await walk(p, n + 1); } else if (/\.(jpe?g|png|gif|webp)$/i.test(it.name)) out.push({ url: B.getPublicUrl(p).data.publicUrl, name: it.name, at: it.created_at || '' }); } }; await walk('', 0); return out.sort((a, b) => b.at.localeCompare(a.at)); },
    sendTest: (m) => Act.test({ test_to: m.to, html: m.html, subject: m.subject }),
  });
}
Mail.broadcast = (id) => {
  const c = D.camps.find((x) => x.id === id), bread = '<a href="#/email/broadcasts">Broadcasts</a> / ';
  if (!c) return view(bread + 'Not found', '', '', empty('That broadcast is not here any more.'));
  const t = D.templates.find((x) => x.id === c.template_a) || {}, again = () => { shell(); Mail.broadcast(id); };
  if (c.status !== 'draft') {
    const s = stat(c), b = base(s), live = c.status !== 'sent', row = (l, v) => '<dt>' + l + '</dt><dd class="num"><b>' + v + '</b></dd>';
    view(bread + esc(c.name), stPill(c) + ' ' + esc(segName(c.segment)), (c.status === 'scheduled' ? '<button class="btn danger" id="un">Cancel the send</button>' : '') + '<button class="btn" id="rf">' + ic('refresh', 's') + 'Refresh</button>',
      (c.status === 'scheduled' ? '<div class="note">' + ic('cal') + '<div>Goes out <b>' + when(c.scheduled_at) + '</b> to ' + esc(segName(c.segment).toLowerCase()) + '. It sends by itself, so you can close this page.</div></div>' : '') + (c.status === 'sending' ? '<div class="note">' + ic('send') + '<div>' + n0(s.sent) + ' sent, ' + n0(s.queued) + ' to go.' + (c.scheduled_at ? ' It keeps going by itself.' : ' This one was started from the manager page, so keep that page open.') + '</div></div>' : '')
      + (live && !s.sent ? '' : '<div class="kpis">' + kpi('Delivered', n0(s.delivered), 'of ' + n0(s.sent) + ' sent', true) + kpi('Opened', pct(s.opens, b), n0(s.opens) + ' people') + kpi('Clicked', pct(s.clicks, b), n0(s.clicks) + ' people') + kpi('Unsubscribed', n0(s.unsubscribes), pct(s.unsubscribes, b)) + kpi('Bounced', n0(s.bounces), pct(s.bounces, s.sent)) + '</div>')
      + '<div class="grid2"><div class="card"><div class="ch"><h2>' + esc(c.subject_a || t.subject || '(no subject)') + '</h2></div><iframe title="The email" sandbox="" style="width:100%;height:640px;border:0;border-radius:0 0 12px 12px"></iframe></div><div class="card"><div class="ch"><h2>Details</h2></div><div class="cb"><dl class="dl">' + row('From', esc(c.from_address || FROM)) + row('Skipped', n0(s.skipped)) + row('Failed', n0(s.failed)) + row('Spam reports', n0(s.complaints)) + '</dl><p class="hint" style="margin-top:14px">Opens run high because Apple Mail opens emails by itself. Trust the clicks.</p></div></div></div>');
    $('iframe', main()).srcdoc = t.html || '';
    $('#rf').onclick = (e) => busy(e.currentTarget, async () => { await loadEmail(); again(); });
    if ($('#un')) $('#un').onclick = (e) => busy(e.currentTarget, async () => { await Act.unschedule(c.id); await loadEmail(); toast('Cancelled. It is a draft again.'); again(); });
    return;
  }
  const ab = c.mode === 'ab';
  view(bread + '<span id="bt">' + esc(c.name) + '</span>', '<span id="sv">Draft, saves as you type</span>', '<button class="btn" id="bx" aria-label="Delete draft">' + ic('x', 's') + '<span class="opt">Delete</span></button><button class="btn" id="bs">' + ic('cal', 's') + 'Schedule</button><button class="btn pri" id="bn">' + ic('send', 's') + 'Send now</button>',
    '<div class="bc"><aside><div class="f"><label for="b_n">Name, only you see this</label><input class="in" id="b_n" value="' + esc(c.name) + '" maxlength="120"></div><div class="f"><label for="b_s">Subject line</label><input class="in" id="b_s" value="' + esc(c.subject_a || t.subject || '') + '" maxlength="200" placeholder="What will make them open?"><div class="hint" id="cnt" style="margin-top:5px"></div></div><button class="btn navy" id="be" style="width:100%">' + ic('layout', 's') + 'Edit the email</button><h3 class="sec">Send yourself a test</h3><form id="tform"><input class="in" id="b_t" type="email" required placeholder="you@greyscheese.com" aria-label="Test address" value="' + esc(store('test') || '') + '"><button class="btn" style="width:100%;margin-top:8px">' + ic('mail', 's') + 'Send test</button></form>' + (ab ? '<div class="note warn" style="margin:16px 0 0">' + ic('info') + '<div>This is an A/B test set up in the manager page. This screen shows version A.</div></div>' : '') + '</aside>'
    + '<div class="mid"><div class="mailtop row"><div class="grow"><div class="b">GREYS Fine Cheeses</div><div class="small ell" id="sl"></div></div><div class="seg"><button class="on" data-w="" aria-label="Computer">' + ic('desk', 's') + '</button><button data-w="ph" aria-label="Phone">' + ic('mob', 's') + '</button></div></div><iframe title="Email preview" sandbox=""></iframe></div>'
    + '<aside><div class="b" style="margin-bottom:8px">Send to</div><div role="radiogroup" aria-label="Send to">' + SEGMENTS.map(([k, l]) => '<label class="aud' + ((c.segment || 'all') === k ? ' on' : '') + '"><input type="radio" name="seg" value="' + k + '"' + ((c.segment || 'all') === k ? ' checked' : '') + '><span>' + l + '</span><span class="c">' + n0(D.counts[k]) + '</span></label>').join('') + '</div><div class="recip"><div class="v"></div><p>Anyone who unsubscribed or bounced is left out automatically.</p></div><p class="hint">From ' + esc(c.from_address || FROM) + '. Replies go to info@greyscheese.com.</p></aside></div>', true);
  $('.mid iframe').srcdoc = t.html || '';
  const paint = () => { const s = $('#b_s').value; $('#sl').textContent = s || '(no subject)'; $('#cnt').textContent = s.length + ' characters' + (s.length > 60 ? ', may get cut off on phones' : ''); $('.recip .v').textContent = pl(D.counts[c.segment || 'all'], 'recipient'); $('#bt').textContent = c.name; };
  let timer = null, pend = null;
  const flush = async () => { clearTimeout(timer); if (!pend) return; const p = pend; pend = null; if ($('#sv')) $('#sv').textContent = 'Saving…'; try { Object.assign(c, await Act.saveCampaign(c.id, p)); if ($('#sv')) $('#sv').textContent = 'Saved'; } catch (e) { pend = Object.assign(p, pend || {}); if ($('#sv')) $('#sv').textContent = 'Not saved'; throw e; } };
  const save = (p) => { Object.assign(c, p); pend = Object.assign(pend || {}, p); paint(); clearTimeout(timer); timer = setTimeout(() => flush().catch((e) => toast(e.message, true)), 600); };
  $('#b_n').oninput = (e) => save({ name: e.target.value.trim() || 'Untitled broadcast' });
  $('#b_s').oninput = (e) => save({ subject_a: e.target.value });
  $$('[name=seg]').forEach((r) => { r.onchange = () => { $$('.aud').forEach((a) => a.classList.toggle('on', a.contains(r))); save({ segment: r.value }); }; });
  $$('[data-w]').forEach((b) => { b.onclick = () => { $$('[data-w]').forEach((x) => x.classList.toggle('on', x === b)); $('.mid iframe').className = b.dataset.w; }; });
  $('#be').onclick = (e) => busy(e.currentTarget, async () => { await flush(); editTemplate(Object.assign({}, t, { subject: c.subject_a || t.subject }), again); });
  $('#tform').onsubmit = (e) => { e.preventDefault(); const to = $('#b_t').value.trim(); store('test', to); busy($('#tform button'), async () => { await Act.test({ test_to: to, html: t.html, subject: c.subject_a || t.subject }); toast('Test sent to ' + to); }); };
  $('#bx').onclick = (e) => busy(e.currentTarget, async () => { if (!(await ask('Delete this draft?', esc(c.name) + ' will be removed. The email design stays in Templates.', 'Delete', true))) return; pend = null; await Act.delCampaign(c.id); await loadEmail(); toast('Draft deleted'); location.hash = '#/email/broadcasts'; });
  const ready = async () => { await flush(); await loadEmail(); const n = D.counts[c.segment || 'all']; if (!(c.subject_a || t.subject || '').trim()) { $('#b_s').focus(); throw new Error('Write a subject line first.'); } if (!t.html) throw new Error('The email is empty.'); if (!n) throw new Error('Nobody in that group can be emailed.'); return n; };
  const sure = (n, line) => '<p style="font-size:16px;margin-bottom:10px"><b>' + n0(n) + ' real people</b> will get “' + esc(c.subject_a || t.subject) + '”.</p><p class="muted">' + esc(segName(c.segment)) + (ab ? ', split between versions A and B' : '') + '. ' + line + '</p>';
  $('#bn').onclick = (e) => busy(e.currentTarget, async () => { const n = await ready(); if (!(await ask('Send this now?', sure(n, 'It starts in about 3 minutes, so you have a moment to cancel. After that it can’t be stopped.'), 'Send to ' + n0(n)))) return; await Act.schedule(c.id, new Date(Date.now() + 18e4)); await loadEmail(); toast('On its way in about 3 minutes'); again(); });
  $('#bs').onclick = (e) => busy(e.currentTarget, async () => {
    const n = await ready(), d = new Date(Date.now() + 864e5); d.setHours(10, 0, 0, 0);
    const o = openLayer('modal', 'Schedule', head('Schedule broadcast') + '<form class="db" id="sf"><div class="f"><label for="sa">Send at, your time</label><input class="in" type="datetime-local" id="sa" required value="' + iso(d) + 'T10:00"></div>' + sure(n, 'It sends by itself. You can cancel any time before then.') + '</form><div class="df"><button class="btn" data-close>Cancel</button><button class="btn pri" form="sf" id="sgo">Schedule</button></div>');
    $('#sf', o).onsubmit = (ev) => { ev.preventDefault(); const at = new Date($('#sa').value); if (!(at > Date.now())) return toast('Pick a time in the future.', true); busy($('#sgo'), async () => { await Act.schedule(c.id, at); await loadEmail(); closeLayer(); toast('Scheduled for ' + when(at)); again(); }); };
  });
  leave = () => flush().catch((e) => toast('Your last change was not saved: ' + e.message, true));
  paint();
};

/* ---------- templates ---------- */
Mail.templates = () => {
  view('Templates', 'Designs you can reuse', '<button class="btn pri" id="nt">' + ic('plus', 's') + 'Template</button>', D.templates.length ? '<div class="tpls">' + D.templates.map((t) => { const vis = t.design && !t.design.studio; return '<div class="tpl">' + EmailBuilder.thumb(t.html || '') + '<div class="n ell">' + esc(t.name) + '</div><div class="small muted ell" style="margin:0 2px">' + esc(t.subject || 'No subject') + '</div><div class="a">' + (vis ? '<button class="btn sm" data-ed="' + t.id + '">Edit</button>' : '<span class="pill">' + (t.design ? 'GREYS Studio' : 'HTML code') + '</span>') + '<button class="btn sm" data-dl="' + t.id + '">Delete</button></div></div>'; }).join('') + '</div>' : empty('No templates yet.'));
  thumbs(main());
  const back = () => { if (location.hash.startsWith('#/email/templates')) Mail.templates(); };
  $('#nt').onclick = (e) => busy(e.currentTarget, async () => { const k = await EmailBuilder.pickStarter(); if (!k) return; const s = EmailBuilder.starters.find((x) => x.key === k), d = EmailBuilder.starterDesign(k); const r = await Act.saveTemplate({ name: s.label, subject: s.subject, preheader: '', design: d, html: EmailBuilder.compile(d, { subject: s.subject }) }); await loadEmail(); editTemplate(D.templates.find((x) => x.id === r.id), back); });
  $$('[data-ed]').forEach((b) => { b.onclick = () => editTemplate(D.templates.find((x) => x.id === b.dataset.ed), back); });
  $$('[data-dl]').forEach((b) => { b.onclick = () => busy(b, async () => { const t = D.templates.find((x) => x.id === b.dataset.dl), used = D.camps.filter((c) => c.template_a === t.id || c.template_b === t.id); if (used.length) return toast('“' + used[0].name + '” uses this one, so it has to stay.', true); if (!(await ask('Delete this template?', esc(t.name) + ' will be removed for good.', 'Delete', true))) return; await Act.delTemplate(t.id); await loadEmail(); back(); }); });
};

/* ---------- reports ---------- */
Mail.reports = () => {
  const l = went(), t = totals(l), b = base(t);
  view('Email reports', 'Every broadcast that has gone out', '', '<div class="kpis">' + kpi('Delivery rate', pct(t.delivered, t.sent), n0(t.sent) + ' sent', true) + kpi('Open rate', pct(t.opens, b), n0(t.opens) + ' opens') + kpi('Click rate', pct(t.clicks, b), n0(t.clicks) + ' clicks') + kpi('Unsubscribe rate', pct(t.unsubscribes, b), n0(t.unsubscribes) + ' people') + kpi('Bounce rate', pct(t.bounces, t.sent), n0(t.bounces) + ' addresses') + '</div><div class="card" style="margin-bottom:14px">' + campTable(l, 'Nothing has gone out yet, so there is nothing to measure.') + '</div>'
    + '<div class="grid2 even"><div class="card"><div class="ch"><h2>Where subscribers came from</h2></div><div class="cb">' + bars([['wix', 'Website sign-ups'], ['customers', 'Ticket purchases'], ['website', 'Website form']].map(([k, n]) => ({ l: n, v: D.list.filter((c) => c.sub === 'subscribed' && c.em.source === k).length }))) + '</div></div><div class="card"><div class="ch"><h2>Are subscribers buying?</h2></div><div class="cb">' + (() => { const s = D.list.filter((c) => c.sub === 'subscribed'), q = since(365); return bars([{ l: 'Bought this year', v: s.filter((c) => c.sales[0] && c.sales[0].at >= q).length, c: 'g' }, { l: 'Bought before that', v: s.filter((c) => c.sales[0] && c.sales[0].at < q).length }, { l: 'Never bought', v: s.filter((c) => !c.sales.length).length, c: 'x' }]); })() + '<p class="hint" style="margin-top:10px">Based on tickets, online orders, catering, experiences and the Cheese Club. Register sales are not counted.</p></div></div></div>');
};
