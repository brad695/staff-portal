/* CRM side: dashboard, contacts, contact record, pipelines, conversations, tasks, reports. */
'use strict';
const Pages = {};
const threads = () => D.leads.concat(D.inquiries).filter((x) => x.msgs.length || x.unread).sort((a, b) => String(b.last_message_at || '').localeCompare(String(a.last_message_at || '')));
const unread = () => threads().filter((x) => x.unread && !x.archived);
/* A calendar note is a crm_tasks row nobody has to tick off. It carries this fixed date in done_at, so it never counts as due or done. */
const NOTE_MARK = '1970-01-01T00:00:00Z';
const isNote = (t) => !!t.done_at && t.done_at < '1971';
const openTasks = () => D.tasks.filter((t) => !t.done_at).sort((a, b) => String(a.due || '9').localeCompare(String(b.due || '9')));
const dueTasks = () => openTasks().filter((t) => t.due && t.due <= today());
const openLeads = () => D.leads.filter((l) => OPEN.includes(l.stage) && !l.archived);
const sum = (a, f) => a.reduce((t, x) => t + f(x), 0);
const since = (days) => new Date(Date.now() - days * 864e5).toISOString();
const leadTitle = (l) => l.occasion || (l.src === 'inq' ? 'Experience inquiry' : 'Catering');
const stageName = (l) => (l.src === 'inq' ? INQ_STAGES : STAGES)[l.stage] || l.stage;
const lastMsg = (x) => x.msgs.filter((m) => m.direction !== 'note').sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
const portalLink = (l) => PORTAL + '/manager#' + (l.src === 'inq' ? 'inquiries/' : 'catering/') + encodeURIComponent(l.code);
const taskWho = (t) => { const c = D.contacts.get(key(t.contact_email)); return c ? '<a href="' + contactUrl(c.email) + '">' + esc(c.label) + '</a>' : ''; };
function dueText(t) {
  if (!t.due) return '<span class="muted">no date</span>';
  const d = Math.round((dt(today()) - dt(t.due)) / 864e5);
  return d > 0 ? '<span style="color:var(--red);font-weight:600">' + d + 'd overdue</span>' : d === 0 ? '<b>today</b>' : '<span class="muted">' + day(t.due) + '</span>';
}
const taskRow = (t) => '<div class="task' + (t.done_at ? ' done' : '') + '"><input type="checkbox" data-task="' + t.id + '"' + (t.done_at ? ' checked' : '') + ' aria-label="Done: ' + esc(t.title) + '"><div class="grow"><div class="ti b">' + esc(t.title) + '</div><div class="small">' + [taskWho(t), t.shop ? '<span class="muted">' + esc(t.shop) + '</span>' : ''].filter(Boolean).join(' <span class="muted">·</span> ') + '</div></div><div class="small">' + (t.done_at ? '<span class="muted">done ' + ago(t.done_at) + '</span>' : dueText(t)) + '</div><button class="linkb small" data-deltask="' + t.id + '" aria-label="Delete task: ' + esc(t.title) + '" style="text-decoration:none;color:var(--sub)">' + ic('x', 's') + '</button></div>';
function wireTasks(root, after) {
  $$('[data-task]', root).forEach((b) => { b.onchange = () => busy(b, async () => { const t = D.tasks.find((x) => x.id === b.dataset.task); try { await Act.doneTask(t, b.checked); } catch (e) { b.checked = !b.checked; throw e; } after(); }); });
  $$('[data-deltask]', root).forEach((b) => { b.onclick = () => busy(b, async () => { const t = D.tasks.find((x) => x.id === b.dataset.deltask); if (!(await ask('Delete this task?', esc(t.title), 'Delete', true))) return; await Act.delTask(t); after(); }); });
}
function activity(limit, onlyShop) {
  const a = [];
  D.sales.forEach((s) => { if (s.cents) a.push({ at: s.at, i: 'dollar', k: 'd', c: s.email, t: s.title, v: s.cents, s: s.sub }); });
  D.leads.forEach((l) => a.push({ at: l.created_at, i: 'board', k: 'o', c: key(l.email), t: 'New inquiry: ' + leadTitle(l), s: l.shop }));
  D.notes.forEach((n) => a.push({ at: n.created_at, i: 'note', k: '', c: n.contact_email, t: n.kind === 'call' ? 'Call logged' : 'Note', s: n.body }));
  return a.sort((x, y) => y.at.localeCompare(x.at)).slice(0, limit).map((e) => { const c = D.contacts.get(key(e.c)); return '<div class="ev"><i class="' + e.k + '">' + ic(e.i, 's') + '</i><div class="tx"><div>' + (c ? '<a href="' + contactUrl(c.email) + '">' + esc(c.label) + '</a>: ' : '') + esc(e.t) + (e.v ? ' · <b>' + usd(e.v) + '</b>' : '') + ' <span class="muted small">' + ago(e.at) + '</span></div>' + (e.s ? '<div class="small muted ell">' + esc(e.s) + '</div>' : '') + '</div></div>'; }).join('');
}

Pages.dashboard = () => {
  const ol = openLeads(), m = since(30), rec = D.sales.filter((s) => s.at >= m), due = dueTasks(), un = unread();
  const cust = D.list.filter((c) => c.stage === 'customer').length;
  const h = new Date().getHours();
  view('Good ' + (h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'), new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }),
    '<button class="btn" data-new="task">' + ic('plus', 's') + 'Task</button><button class="btn pri" data-new="lead">' + ic('plus', 's') + 'Lead</button>',
    '<div class="kpis">' + kpi('Open pipeline', usd(sum(ol, (l) => l.value)), pl(ol.length, 'open lead') + ', ' + ol.filter((l) => l.value).length + ' with a proposal', true)
    + kpi('Sales, last 30 days', usd(sum(rec, (s) => s.cents)), pl(rec.length, 'sale') + ' tracked here')
    + kpi('Contacts', n0(D.list.length), n0(cust) + ' have bought')
    + kpi('Tasks due', D.extras ? n0(due.length) : '–', D.extras ? 'today or overdue' : 'not switched on yet')
    + kpi('Unread messages', n0(un.length), 'from leads') + '</div>'
    + '<div class="grid2"><div class="card"><div class="ch"><h2>Pipeline</h2><span class="sub">Open value by stage</span><a href="#/crm/pipelines">Open board</a></div><div class="cb">'
    + bars(OPEN.map((s) => { const x = ol.filter((l) => l.stage === s); return { l: STAGES[s] + ' (' + x.length + ')', v: sum(x, (l) => l.value) }; }), usd) + '</div></div>'
    + '<div class="card"><div class="ch"><h2>Your tasks</h2><a href="#/crm/tasks">All tasks</a></div>' + (D.extras ? openTasks().slice(0, 6).map(taskRow).join('') || empty('Nothing on the list.') : empty('Tasks are not switched on yet.')) + '</div></div>'
    + '<div class="grid2 even"><div class="card"><div class="ch"><h2>Conversations</h2><a href="#/crm/conversations">Inbox</a></div>'
    + threads().filter((x) => !x.archived).slice(0, 6).map((x) => threadRow(x)).join('') + '</div>'
    + '<div class="card"><div class="ch"><h2>Recent activity</h2></div><div class="tl">' + (activity(9) || empty('Nothing yet.')) + '</div></div></div>');
  wireTasks(main(), Pages.dashboard);
};
const threadRow = (x, on) => { const m = lastMsg(x); return '<button class="th' + (on ? ' on' : '') + '" data-thread="' + x.src + ':' + x.id + '">' + av(x.name) + '<div class="grow"><div class="row"><span class="b ell grow">' + esc(x.name) + '</span><span class="small muted">' + ago(x.last_message_at) + '</span></div><div class="row" style="gap:7px;margin-top:2px"><span class="pill blue">' + esc((KINDS[x.kind] || '').replace(/s$/, '')) + '</span><span class="small muted ell grow">' + (m ? (m.direction === 'out' ? 'You: ' : '') + esc(m.body || '') : 'No messages yet') + '</span>' + (x.unread ? '<span class="dot b" style="margin:0" title="Unread"></span>' : '') + '</div></div></button>'; };

/* ---------- contacts ---------- */
const CF = { q: '', tab: 'all', shop: '', sort: 'last', dir: -1, page: 0 };
const SORT = { name: (c) => c.label.toLowerCase(), stage: (c) => c.stage, shop: (c) => c.shop || '~', open: (c) => c.openValue, ltv: (c) => c.ltv, sales: (c) => c.sales.length, last: (c) => c.last };
Pages.contacts = () => {
  const tabs = [['all', 'All'], ['lead', 'Leads'], ['customer', 'Customers'], ['club', 'Cheese Club'], ['subscriber', 'Subscribers']];
  view('Contacts', n0(D.list.length) + ' people, shared with Email', '<button class="btn pri" data-new="lead">' + ic('plus', 's') + 'Lead</button>',
    '<div class="tools"><div class="search">' + ic('search') + '<input class="in" id="q" type="search" placeholder="Search name, email, phone, company" aria-label="Search contacts" value="' + esc(CF.q) + '"></div>'
    + '<div class="seg" role="group" aria-label="Show" style="overflow-x:auto;max-width:100%">' + tabs.map(([k, l]) => '<button data-tab="' + k + '" class="' + (CF.tab === k ? 'on' : '') + '">' + l + '</button>').join('') + '</div>'
    + '<select class="in" id="shop" aria-label="Shop"><option value="">Both shops</option>' + ['Memphis', 'Nashville'].map((s) => '<option' + (CF.shop === s ? ' selected' : '') + '>' + s + '</option>').join('') + '</select></div><div class="card" id="res"></div>');
  $('#q').oninput = (e) => { CF.q = e.target.value; CF.page = 0; draw(); };
  $('#shop').onchange = (e) => { CF.shop = e.target.value; CF.page = 0; draw(); };
  $$('[data-tab]').forEach((b) => { b.onclick = () => { CF.tab = b.dataset.tab; CF.page = 0; $$('[data-tab]').forEach((x) => x.classList.toggle('on', x === b)); draw(); }; });
  function draw() {
    const words = CF.q.toLowerCase().split(/\s+/).filter(Boolean);
    const f = SORT[CF.sort];
    const r = D.list.filter((c) => (CF.tab === 'all' || (CF.tab === 'club' ? c.club : CF.tab === 'lead' ? c.openLeads.length : c.stage === CF.tab)) && (!CF.shop || c.shop === CF.shop) && words.every((w) => c.hay.includes(w)))
      .sort((a, b) => { const x = f(a), y = f(b); return (x < y ? -1 : x > y ? 1 : 0) * CF.dir || (b.last > a.last ? 1 : b.last < a.last ? -1 : 0); });
    const N = 50, pages = Math.max(1, Math.ceil(r.length / N)); CF.page = Math.min(CF.page, pages - 1);
    const th = (k, l, c) => '<th class="' + (c || '') + '"><button data-sort="' + k + '" class="' + (CF.sort === k ? 'on' : '') + '">' + l + (CF.sort === k ? (CF.dir < 0 ? ' ↓' : ' ↑') : '') + '</button></th>';
    $('#res').innerHTML = !r.length ? empty('Nobody matches that.') : '<div class="tw cl"><table class="t"><thead><tr>' + th('name', 'Contact') + th('stage', 'Stage') + th('shop', 'Shop') + th('open', 'Open leads', 'r') + th('ltv', 'Lifetime value', 'r') + th('sales', 'Purchases', 'r') + '<th>Email list</th>' + th('last', 'Last activity') + '</tr></thead><tbody>'
      + r.slice(CF.page * N, CF.page * N + N).map((c) => '<tr data-go="' + contactUrl(c.email) + '"><td><a href="' + contactUrl(c.email) + '" style="color:inherit;text-decoration:none">' + person(c) + '</a></td><td class="ph">' + stagePill(c) + '</td><td>' + (c.shop || '–') + '</td><td class="r">' + (c.openLeads.length ? (c.openValue ? usd(c.openValue) : c.openLeads.length) : '–') + '</td><td class="r">' + (c.ltv ? usd(c.ltv) : '–') + '</td><td class="r">' + (c.sales.length || '–') + '</td><td>' + subDot(c) + '</td><td class="muted">' + ago(c.last) + '</td></tr>').join('')
      + '</tbody></table></div><div class="pager"><span class="muted small grow">' + n0(CF.page * N + 1) + ' to ' + n0(Math.min(r.length, CF.page * N + N)) + ' of ' + n0(r.length) + '</span><button class="btn sm" data-pg="-1"' + (CF.page ? '' : ' disabled') + '>Previous</button><button class="btn sm" data-pg="1"' + (CF.page < pages - 1 ? '' : ' disabled') + '>Next</button></div>';
    $$('[data-sort]').forEach((b) => { b.onclick = () => { const k = b.dataset.sort; CF.dir = CF.sort === k ? -CF.dir : ['name', 'stage', 'shop'].includes(k) ? 1 : -1; CF.sort = k; draw(); }; });
    $$('[data-pg]').forEach((b) => { b.onclick = () => { CF.page += +b.dataset.pg; draw(); scrollTo(0, 0); }; });
  }
  draw();
};

/* ---------- one contact ---------- */
Pages.contact = async (email) => {
  const c = D.contacts.get(key(email));
  if (!c) return view('<a href="#/crm/contacts">Contacts</a> / Not found', '', '', empty('Nobody with that email address is in the CRM.'));
  const tasks = D.tasks.filter((t) => key(t.contact_email) === c.email).sort((a, b) => (a.done_at ? 1 : 0) - (b.done_at ? 1 : 0) || String(a.due || '9').localeCompare(String(b.due || '9')));
  const dd = (l, v) => '<dt>' + l + '</dt><dd>' + (v || '–') + '</dd>';
  const all = c.leads.concat(c.inquiries);
  const st = (c.shop || 'No shop yet');
  view('<a href="#/crm/contacts">Contacts</a> / ' + esc(c.label), '', '<button class="btn pri" data-new="lead" data-for="' + esc(c.email) + '">' + ic('plus', 's') + 'Lead</button>',
    '<div class="rec"><div class="stack"><div class="card hero">' + av(c.label, 'l') + '<div class="nm">' + esc(c.label) + '</div><div class="small muted" style="overflow-wrap:anywhere">' + esc(c.email) + '</div><div style="margin-top:9px">' + stagePill(c) + ' <span class="small">' + subDot(c) + '</span></div>'
    + '<div class="acts"><a href="mailto:' + esc(c.email) + '"><i>' + ic('mail') + '</i>Email</a>' + (c.phone ? '<a href="tel:' + esc(c.phone.replace(/[^\d+]/g, '')) + '"><i>' + ic('phone') + '</i>Call</a>' : '') + (D.extras ? '<button data-focus="note"><i>' + ic('note') + '</i>Note</button><button data-new="task" data-for="' + esc(c.email) + '"><i>' + ic('check') + '</i>Task</button>' : '') + '</div></div>'
    + '<div class="card"><div class="ch"><h2>About</h2></div><div class="cb"><dl class="dl">' + dd('Phone', esc(c.phone)) + dd('Company', esc(c.company)) + dd('Shop', esc(st)) + dd('First seen', c.first ? day(c.first) : '') + dd('Last activity', c.last ? ago(c.last) : '') + dd('Lifetime value', '<b>' + usd(c.ltv) + '</b>') + dd('Purchases', c.sales.length) + (c.member ? dd('Cheese Club', esc(c.member.status) + (c.member.start_date ? ', since ' + day(c.member.start_date, { month: 'short', year: 'numeric' }) : '')) : '') + '</dl></div></div>'
    + (D.extras ? '<div class="card"><div class="ch"><h2>Tags</h2></div><div class="cb"><div class="tags">' + c.tags.map((t) => '<span class="tag">' + esc(t) + '<button data-deltag="' + esc(t) + '" aria-label="Remove tag ' + esc(t) + '">×</button></span>').join('') + '</div><form id="tagf" style="margin-top:' + (c.tags.length ? 10 : 0) + 'px"><input class="in" id="tagi" placeholder="Add a tag, press Enter" aria-label="Add a tag" maxlength="40" list="alltags"><datalist id="alltags">' + allTags().map(([t]) => '<option>' + esc(t) + '</option>').join('') + '</datalist></form></div></div>' : '') + '</div>'
    + '<div class="stack">' + (D.extras ? '<div class="card"><div class="tabs" style="margin:0;padding:0 16px"><button class="on" data-k="note">Note</button><button data-k="call">Log call</button></div><form id="notef" class="cb"><textarea class="in" id="noteb" aria-label="Note" placeholder="Add a note about ' + esc(c.name.split(' ')[0] || 'them') + '"></textarea><div class="row" style="margin-top:10px"><span class="small muted grow">Only managers see notes.</span><button class="btn pri">Save</button></div></form></div>' : '')
    + '<div class="card"><div class="ch"><h2>Timeline</h2><div class="seg" style="margin-left:auto">' + [['all', 'All'], ['msg', 'Messages'], ['sale', 'Sales'], ['note', 'Notes']].map(([k, l], i) => '<button data-tl="' + k + '" class="' + (i ? '' : 'on') + '">' + l + '</button>').join('') + '</div></div><div class="tl" id="tl"></div></div></div>'
    + '<div class="stack"><div class="card"><div class="ch"><h2>Leads</h2></div>' + (all.length ? all.map((l) => '<div class="cb" style="border-bottom:1px solid var(--line2)"><div class="b">' + esc(leadTitle(l)) + '</div><div class="row" style="margin:4px 0"><span class="b" style="font-size:16px">' + (l.value ? usd(l.value) : 'No proposal') + '</span><span class="pill ' + (l.stage === 'paid' || l.stage === 'booked' ? 'ok' : '') + '">' + stageName(l) + '</span></div><div class="small muted">' + [l.event_date ? 'Event ' + day(l.event_date) : '', l.guests ? l.guests + ' guests' : '', l.shop].filter(Boolean).join(' · ') + '</div><div class="small" style="margin-top:5px"><button class="linkb" data-thread="' + l.src + ':' + l.id + '">Open conversation</button></div></div>').join('') : empty('No leads.')) + '</div>'
    + (D.extras ? '<div class="card"><div class="ch"><h2>Tasks</h2><button class="linkb" data-new="task" data-for="' + esc(c.email) + '">+ New</button></div>' + (tasks.map(taskRow).join('') || empty('No tasks.')) + '</div>' : '')
    + '<div class="card"><div class="ch"><h2>Email marketing</h2></div><div class="cb"><dl class="dl">' + dd('Status', subDot(c)) + dd('Came from', c.em ? ({ wix: 'Website sign-up', customers: 'Ticket purchase', website: 'Website form' }[c.em.source] || esc(c.em.source)) : 'Never added to the list') + '<dt>Emails</dt><dd id="ems">…</dd></dl>' + (c.em && c.em.subscribed ? '<button class="btn sm danger" id="unsub" style="margin-top:12px">Unsubscribe</button>' : '') + '</div></div></div></div>');
  const root = main();
  wireTasks(root, () => Pages.contact(email));
  const me = root.firstChild;
  let kind = 'note';
  $$('[data-k]', root).forEach((b) => { b.onclick = () => { kind = b.dataset.k; $$('[data-k]', root).forEach((x) => x.classList.toggle('on', x === b)); $('#noteb').placeholder = kind === 'call' ? 'What did you talk about?' : 'Add a note'; $('#noteb').focus(); }; });
  if ($('[data-focus]', root)) $('[data-focus]', root).onclick = () => $('#noteb').focus();
  if ($('#notef')) $('#notef').onsubmit = (e) => { e.preventDefault(); const body = $('#noteb').value.trim(); if (!body) return $('#noteb').focus(); busy($('#notef button'), async () => { await Act.addNote({ contact_email: c.email, kind, body }); toast('Saved'); Pages.contact(email); }); };
  if ($('#tagf')) $('#tagf').onsubmit = (e) => { e.preventDefault(); const t = $('#tagi').value.trim().toLowerCase(); if (t) busy(null, async () => { await Act.addTag(c, t); await Pages.contact(email); $('#tagi').focus(); }); };
  $$('[data-deltag]', root).forEach((b) => { b.onclick = () => busy(b, async () => { await Act.delTag(c, b.dataset.deltag); Pages.contact(email); }); });
  if ($('#unsub')) $('#unsub').onclick = (e) => unsubscribe(c, e.target, () => Pages.contact(email));

  const evs = [];
  c.sales.forEach((s) => evs.push({ g: 'sale', at: s.at, i: 'dollar', k: 'd', h: esc(s.title) + (s.cents ? ' · <b>' + usd(s.cents) + '</b>' : ' · no charge'), s: s.sub }));
  D.notes.filter((n) => key(n.contact_email) === c.email).forEach((n) => evs.push({ g: 'note', at: n.created_at, i: n.kind === 'call' ? 'phone' : 'note', k: 'o', h: n.kind === 'call' ? 'Call' : 'Note', b: n.body }));
  all.forEach((l) => evs.push({ g: 'sale', at: l.created_at, i: 'board', k: 'b', h: 'Asked about: ' + esc(leadTitle(l)), s: [l.event_date ? 'Event ' + day(l.event_date) : '', l.guests ? l.guests + ' guests' : ''].filter(Boolean).join(', ') }));
  if (c.em && c.since) evs.push({ g: 'note', at: c.since, i: 'user', k: '', h: 'Joined the email list' });
  let tf = 'all';
  const draw = () => { const x = evs.filter((e) => tf === 'all' || e.g === tf).sort((a, b) => b.at.localeCompare(a.at)); if ($('#tl')) $('#tl').innerHTML = x.slice(0, 150).map((e) => '<div class="ev"><i class="' + e.k + '">' + ic(e.i, 's') + '</i><div class="tx grow"><div>' + e.h + ' <span class="small muted">' + ago(e.at) + '</span></div>' + (e.s ? '<div class="small muted">' + esc(e.s) + '</div>' : '') + (e.b ? '<div class="bub">' + esc(e.b) + '</div>' : '') + '</div></div>').join('') || empty('Nothing here yet.'); };
  $$('[data-tl]', root).forEach((b) => { b.onclick = () => { tf = b.dataset.tl; $$('[data-tl]', root).forEach((x) => x.classList.toggle('on', x === b)); draw(); }; });
  draw();
  try {
    const [ms, em] = await Promise.all([Promise.all(all.map(Act.thread)), sb.from('em_events').select('campaign_id,event_type,created_at').eq('email', c.email).order('created_at', { ascending: false }).limit(200)]);
    if (me !== main().firstChild) return;
    ms.forEach((t) => t.forEach((m) => evs.push({ g: 'msg', at: m.created_at, i: m.direction === 'note' ? 'note' : 'mail', k: m.direction === 'in' ? 'b' : '', h: m.direction === 'in' ? esc(c.label) + ' wrote' : m.direction === 'out' ? 'You replied' : 'Lead note', b: m.body })));
    const E = must(em), nm = (id) => (D.camps.find((x) => x.id === id) || {}).name || 'an email';
    E.filter((e) => ['Open', 'Click', 'Unsubscribe', 'Bounce'].includes(e.event_type)).forEach((e) => evs.push({ g: 'msg', at: e.created_at, i: 'send', k: 'b', h: ({ Open: 'Opened ', Click: 'Clicked a link in ', Unsubscribe: 'Unsubscribed from ', Bounce: 'Bounced: ' })[e.event_type] + '“' + esc(nm(e.campaign_id)) + '”' }));
    const cnt = (t) => new Set(E.filter((e) => e.event_type === t).map((e) => e.campaign_id)).size;
    $('#ems').textContent = cnt('Delivery') ? cnt('Delivery') + ' received, ' + cnt('Open') + ' opened, ' + cnt('Click') + ' clicked' : 'None sent yet';
    draw();
  } catch (e) { console.error(e); if ($('#ems')) $('#ems').textContent = 'Could not load'; toast('Some messages could not load.', true); }
};
async function unsubscribe(c, btn, after) {
  if (!(await ask('Unsubscribe ' + c.label + '?', 'They will stop getting marketing emails. Only they can opt back in.', 'Unsubscribe', true))) return;
  await busy(btn, async () => { await Act.setSubscribed(c, false); await loadEmail(); toast('Unsubscribed'); after(); });
}
function allTags() { const m = new Map(); D.list.forEach((c) => c.tags.forEach((t) => m.set(t, (m.get(t) || 0) + 1))); return [...m].sort((a, b) => b[1] - a[1]); }

/* ---------- pipelines ---------- */
const PF = { kind: 'catering', shop: '', old: false, view: 'board', month: '', closed: false };
try { if (localStorage.getItem('crm.pipe') === 'cal') { PF.view = 'cal'; PF.kind = ''; } } catch (e) { /* private window */ }
Pages.pipelines = () => {
  const inKind = D.leads.filter((l) => (!PF.kind || l.kind === PF.kind) && !l.archived && (!PF.shop || l.shop === PF.shop));
  const op = inKind.filter((l) => OPEN.includes(l.stage)), won = inKind.filter((l) => l.stage === 'paid'), lost = inKind.filter((l) => l.stage === 'lost');
  const sent = op.filter((l) => ['contract_sent', 'signed', 'invoiced', 'deposit_paid'].includes(l.stage));
  const cut = since(60).slice(0, 10), fresh = (l) => PF.old || !['paid', 'lost'].includes(l.stage) || (l.event_date || l.created_at) >= cut;
  const cal = PF.view === 'cal' ? calendar(inKind) : null;
  view('Pipelines', 'Same leads as Catering Leads in the manager page', '<button class="btn pri" data-new="lead">' + ic('plus', 's') + 'Lead</button>',
    '<div class="tabs">' + [['', 'All']].concat(Object.entries(KINDS)).map(([k, l]) => '<button data-kind="' + k + '" class="' + (PF.kind === k ? 'on' : '') + '">' + l + '</button>').join('') + '</div>'
    + (cal ? cal.kpis : '<div class="kpis k4">' + kpi('Open', usd(sum(op, (l) => l.value)), pl(op.length, 'lead'), true) + kpi('Waiting on the customer', usd(sum(sent, (l) => l.value)), pl(sent.length, 'proposal') + ' sent or signed') + kpi('Paid', usd(sum(won, (l) => l.value)), pl(won.length, 'event')) + kpi('Win rate', won.length + lost.length ? pct(won.length, won.length + lost.length) : '–', 'paid out of paid and closed') + '</div>')
    + '<div class="tools"><div class="seg">' + [['board', 'Board'], ['cal', 'Calendar']].map(([k, l]) => '<button data-view="' + k + '" aria-pressed="' + (PF.view === k) + '" class="' + (PF.view === k ? 'on' : '') + '">' + l + '</button>').join('') + '</div><div class="seg">' + [['', 'Both shops'], ['Memphis', 'Memphis'], ['Nashville', 'Nashville']].map(([k, l]) => '<button data-shop="' + k + '" class="' + (PF.shop === k ? 'on' : '') + '">' + l + '</button>').join('') + '</div><label class="row small" style="gap:7px"><input type="checkbox" id="old"' + ((cal ? PF.closed : PF.old) ? ' checked' : '') + '> ' + (cal ? 'Show closed leads' : 'Show paid and closed older than 60 days') + '</label></div>'
    + (cal ? cal.body : '<div class="board">' + Object.keys(STAGES).map((s) => { const x = inKind.filter((l) => l.stage === s && fresh(l)); return '<div class="col" data-stage="' + s + '"><div class="colh"><div><span class="n">' + (s === 'paid' ? '<span class="dot g"></span>' : '') + STAGES[s] + '</span><span class="muted">' + x.length + '</span></div><div class="small muted num">' + usd(sum(x, (l) => l.value)) + '</div></div><div class="cards">' + x.map(dealCard).join('') + '</div></div>'; }).join('') + '</div><p class="hint">Drag a card to change its stage, or open it and pick one. Changing a stage does not email the customer.</p>'));
  $$('[data-kind]').forEach((b) => { b.onclick = () => { PF.kind = b.dataset.kind; Pages.pipelines(); }; });
  $$('[data-shop]').forEach((b) => { b.onclick = () => { PF.shop = b.dataset.shop; Pages.pipelines(); }; });
  $('#old').onchange = (e) => { PF[cal ? 'closed' : 'old'] = e.target.checked; Pages.pipelines(); };
  $$('[data-view]').forEach((b) => { b.onclick = () => {
    if (PF.view === b.dataset.view) return;
    PF.view = b.dataset.view; PF.kind = PF.view === 'cal' ? '' : 'catering';   // the calendar opens on everything booked, whatever its type
    try { localStorage.setItem('crm.pipe', PF.view); } catch (e) { /* private window */ }
    Pages.pipelines();
  }; });
  $$('[data-mon]').forEach((b) => { b.onclick = () => { const k = b.dataset.mon; PF.month = k === '0' ? '' : monthAdd(PF.month || today().slice(0, 7), +k); Pages.pipelines(); const f = $('[data-mon="' + k + '"]'); if (f) f.focus(); }; });
  $$('.cev').forEach((b) => { b.onclick = () => dealDrawer(b.dataset.id); });
  if (cal) {
    const again = () => { Pages.pipelines(); shell(); };
    $$('[data-entry]').forEach((b) => { b.onclick = () => entryForm(D.tasks.find((t) => t.id === b.dataset.entry), '', again); });
    $$('[data-add]').forEach((b) => { b.onclick = () => entryForm(null, b.dataset.add, again); });
    $$('.day').forEach((c) => { c.onclick = (e) => { if (!e.target.closest('button,input,.own')) entryForm(null, $('[data-add]', c).dataset.add, again); }; });
    wireTasks($('.cal'), again);
  }
  let drag = null;
  $$('.deal').forEach((d) => {
    d.onclick = () => dealDrawer(d.dataset.id);
    d.ondragstart = (e) => { drag = d.dataset.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', drag); d.classList.add('drag'); };
    d.ondragend = () => { drag = null; d.classList.remove('drag'); };
  });
  $$('.col').forEach((c) => {
    c.ondragover = (e) => { if (drag) { e.preventDefault(); c.classList.add('over'); } };
    c.ondragleave = (e) => { if (!c.contains(e.relatedTarget)) c.classList.remove('over'); };
    c.ondrop = (e) => { e.preventDefault(); c.classList.remove('over'); const l = D.leads.find((x) => x.id === drag); if (l && l.stage !== c.dataset.stage) move(l, c.dataset.stage, Pages.pipelines); };
  });
};
/* month view: every lead sits on its event date with what the shop needs to know that day */
const monthAdd = (m, n) => { const d = dt(m + '-01'); d.setMonth(d.getMonth() + n); return iso(d).slice(0, 7); };
const clock = (t) => { const m = /^(\d{1,2}):(\d\d)/.exec(t || ''); return m && !/[ap]m/i.test(t) ? (m[1] % 12 || 12) + (m[2] === '00' ? '' : ':' + m[2]) + (m[1] < 12 ? ' AM' : ' PM') : t || ''; };
const SERVICE = { pickup: 'Pick-up', delivery: 'Delivery', onsite: 'On-site' };
const BOOKED = ['signed', 'invoiced', 'deposit_paid', 'paid'];
const stageTone = (s) => (s === 'lost' ? '' : BOOKED.includes(s) ? 'ok' : s === 'contract_sent' ? 'warn' : 'blue');
const owed = (l) => (l.quote && BOOKED.includes(l.stage) && l.stage !== 'paid' ? Math.max(0, l.value - (l.quote.amount_paid_cents || 0) + (l.quote.refunded_cents || 0)) : 0);
const evCard = (l) => '<button class="cev ' + stageTone(l.stage) + '" data-id="' + l.id + '"><span class="et"><b>' + (esc(clock(l.event_time)) || 'Time not set') + '</b>' + (l.unread ? '<span class="dot b" title="Unread message"></span>' : '') + '</span><span class="h">' + esc(l.name) + '</span><span>' + esc(leadTitle(l)) + '</span><span class="muted">' + [l.guests ? pl(l.guests, 'guest') : '', SERVICE[l.fulfillment], PF.shop ? '' : l.shop].filter(Boolean).join(' · ') + '</span>' + (l.fulfillment !== 'pickup' && l.address ? '<span class="muted ad">' + esc(l.address) + '</span>' : '') + (l.value ? '<span class="num"><b>' + usd(l.value) + '</b>' + (owed(l) ? ', ' + usd(owed(l)) + ' due' : '') + '</span>' : '') + '<span><span class="pill ' + stageTone(l.stage) + '">' + STAGES[l.stage] + '</span></span></button>';
/* the shop's own entries: anything typed onto a day, plus tasks that have a due date */
/* Times live at the front of the entry's text ("2–4 PM cheese delivery"), so they read the same in Tasks and on the Dashboard. */
const AP = '(?:\\s*([ap])\\.?m\\.?|([ap]))(?![a-z])', HM = '(\\d{1,2})(?::([0-5]\\d))?';
const RANGE = HM + '(?:' + AP + ')?\\s*(?:-|–|to|until)\\s*' + HM + AP, SINGLE = HM + AP;
function readTime(s, lead) {
  const f = (src) => new RegExp((lead ? '^\\s*' : '(?:^|[^\\d:])') + src + (lead ? '[\\s,:–-]*' : ''), 'i').exec(s || '');
  const t24 = (h, m, ap) => (h >= 1 && h <= 12 ? String(h % 12 + (/p/i.test(ap) ? 12 : 0)).padStart(2, '0') + ':' + (m || '00') : '');
  let m = f(RANGE);
  if (m) {
    const ap = m[7] || m[8], own = m[3] || m[4], b = t24(m[5], m[6], ap);
    let a = t24(m[1], m[2], own || ap);
    if (!own && a >= b) a = t24(m[1], m[2], /p/i.test(ap) ? 'a' : 'p');   // "11-2pm" starts in the morning
    if (a && b) return { from: a, to: b, rest: s.slice(m.index + m[0].length) };
  }
  m = f(SINGLE); const a = m && t24(m[1], m[2], m[3] || m[4]);
  return a ? { from: a, to: '', rest: s.slice(m.index + m[0].length) } : null;
}
const typedTime = (s) => (readTime(s) || { from: '' }).from;
const span = (a, b) => (!b ? clock(a) : (a < '12') === (b < '12') ? clock(a).slice(0, -3) + '–' + clock(b) : clock(a) + '–' + clock(b));
const ownCard = (t) => { const w = readTime(t.title, true); return '<div class="own' + (t.done_at && !isNote(t) ? ' done' : '') + '">' + (isNote(t) ? '' : '<input type="checkbox" data-task="' + t.id + '"' + (t.done_at ? ' checked' : '') + ' aria-label="Done: ' + esc(t.title) + '">') + '<button data-entry="' + t.id + '">' + (w ? '<b>' + span(w.from, w.to) + '</b>' : '') + '<span class="tx">' + esc(w ? w.rest : t.title) + '</span>' + (t.shop && !PF.shop ? '<span class="muted">' + esc(t.shop) + '</span>' : '') + '</button></div>'; };
function entryForm(t, date, after) {
  if (!D.extras) return toast('Calendar notes are not switched on yet.', true);
  const w0 = (t && readTime(t.title, true)) || { from: '', to: '', rest: t ? t.title : '' };
  const o = openLayer('modal', t ? 'Edit entry' : 'Add to calendar', head(t ? 'Edit entry' : 'Add to calendar', 'Only managers see this. Customers never do.') + '<form class="db" id="ef"><div class="f"><label for="e_t">What is it?</label><textarea class="in" id="e_t" required autofocus maxlength="180" rows="3" placeholder="Cheese delivery">' + esc(w0.rest) + '</textarea></div><div class="two"><div class="f"><label for="e_a">From (optional)</label><input class="in" id="e_a" type="time" value="' + w0.from + '"></div><div class="f"><label for="e_b">To (optional)</label><input class="in" id="e_b" type="time" value="' + w0.to + '"></div></div><div class="two"><div class="f"><label for="e_d">Day</label><input class="in" id="e_d" type="date" required value="' + (t ? t.due : date) + '"></div><div class="f"><label for="e_s">Shop</label><select class="in" id="e_s">' + [['', 'Both'], ['Memphis', 'Memphis'], ['Nashville', 'Nashville']].map(([k, l]) => '<option value="' + k + '"' + (k === (t ? t.shop || '' : PF.shop) ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></div></div><label class="row" style="align-items:flex-start"><input type="checkbox" id="e_r"' + (t && !isNote(t) ? ' checked' : '') + ' style="margin-top:3px"><span>Remind me<span class="small muted" style="display:block">Shows on the Dashboard and in Tasks until you check it off.</span></span></label></form><div class="df">' + (t ? '<button class="btn" id="e_x" style="margin-right:auto">Delete</button>' : '') + '<button class="btn" data-close>Cancel</button><button class="btn pri" form="ef" id="e_ok">' + (t ? 'Save' : 'Add') + '</button></div>');
  const box = $('#e_t', o); box.setSelectionRange(box.value.length, box.value.length);
  box.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#ef', o).requestSubmit(); } };
  $('#ef', o).onsubmit = (e) => {
    e.preventDefault(); let title = box.value.trim(); if (!title) return box.focus();
    const typed = readTime(title, true), fa = $('#e_a', o).value, fb = $('#e_b', o).value;
    const useTyped = typed && fa === w0.from;   // a time just typed beats the boxes, unless the boxes were changed too
    const a = useTyped ? typed.from : fa, b = useTyped && (typed.to || fb === w0.to) ? typed.to : fb;
    if (b && !a) { toast('Add a start time too.', true); return $('#e_a', o).focus(); }
    if (b && b <= a) { toast('The end time has to be after the start time.', true); return $('#e_b', o).focus(); }
    if (typed) title = typed.rest.trim();
    if (!title) { toast('Type what it is, too.', true); return box.focus(); }
    if (a) title = span(a, b) + ' ' + title;
    busy($('#e_ok', o), async () => {
      const v = { title, due: $('#e_d', o).value, shop: $('#e_s', o).value || null, done_at: !$('#e_r', o).checked ? NOTE_MARK : t && !isNote(t) ? t.done_at : null };
      if (t) await Act.editTask(t, v); else await Act.addTask(v);
      closeLayer(); toast((t ? 'Saved for ' : 'Added to ') + day(v.due)); after();
    });
  };
  if (t) $('#e_x', o).onclick = async () => { if (await ask('Delete this entry?', esc(t.title), 'Delete', true)) busy(null, async () => { await Act.delTask(t); toast('Deleted'); after(); }); };
}
function calendar(leads) {
  const m = PF.month || today().slice(0, 7), t0 = today(), show = leads.filter((l) => PF.closed || l.stage !== 'lost');
  const mine = show.filter((l) => (l.event_date || '').slice(0, 7) === m), live = mine.filter((l) => l.stage !== 'lost');
  const bk = live.filter((l) => BOOKED.includes(l.stage)), pend = live.filter((l) => !BOOKED.includes(l.stage)), due = live.filter(owed);
  const none = show.filter((l) => !l.event_date), name = day(m + '-01', { month: 'long', year: 'numeric' });
  const by = {}; show.forEach((l) => { if (l.event_date) (by[l.event_date] = by[l.event_date] || []).push({ at: l.event_time || '99', h: evCard(l) }); });
  const own = D.tasks.filter((t) => t.due && (!PF.shop || !t.shop || t.shop === PF.shop));
  own.forEach((t) => { (by[t.due] = by[t.due] || []).push({ at: typedTime(t.title), h: ownCard(t) }); });
  const d = dt(m + '-01'); d.setDate(1 - d.getDay());
  let cells = '';
  do {
    for (let i = 0; i < 7; i++, d.setDate(d.getDate() + 1)) {
      const k = iso(d), x = (by[k] || []).sort((a, b) => a.at.localeCompare(b.at)), out = k.slice(0, 7) !== m;
      cells += '<div class="day' + (out ? ' out' : '') + (k === t0 ? ' now' : '') + (x.length ? '' : ' none') + '"><div class="dn"><span class="wd">' + day(k, { weekday: 'long', month: 'long', day: 'numeric' }) + '</span><span class="n" aria-hidden="true">' + d.getDate() + '</span><button class="add" data-add="' + k + '" aria-label="Add to ' + day(k, { weekday: 'long', month: 'long', day: 'numeric' }) + '">' + ic('plus', 's') + '</button></div>' + x.map((e) => e.h).join('') + '</div>';
    }
  } while (iso(d).slice(0, 7) === m);
  return {
    kpis: '<div class="kpis k4">' + kpi('Booked in ' + day(m + '-01', { month: 'long' }), usd(sum(bk, (l) => l.value)), pl(bk.length, 'event') + ' signed or paid', true) + kpi('Not booked yet', usd(sum(pend, (l) => l.value)), pl(pend.length, 'lead') + ' with a date') + kpi('Guests', n0(sum(bk, (l) => l.guests || 0)), 'at booked events') + kpi('Still to collect', usd(sum(due, owed)), 'from ' + pl(due.length, 'booked event')) + '</div>',
    body: '<div class="card cal"><div class="ch"><h2 aria-live="polite">' + name + '</h2><button class="btn sm pri" data-add="' + (m === t0.slice(0, 7) ? t0 : m + '-01') + '">' + ic('plus', 's') + 'Note</button><button class="btn sm" data-mon="0">Today</button><button class="btn sm" data-mon="-1" aria-label="Previous month">' + ic('back', 's') + '</button><button class="btn sm nx" data-mon="1" aria-label="Next month">' + ic('back', 's') + '</button></div><div class="wk">' + ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((w) => '<div>' + w + '</div>').join('') + '</div><div class="days">' + cells + '</div>' + (mine.length || own.some((t) => t.due.slice(0, 7) === m) ? '' : '<div class="calnone">' + empty('Nothing on the calendar for ' + name + '.') + '</div>') + '</div>'
      + (none.length ? '<h3 class="sec">No event date yet <span class="muted">' + none.length + '</span></h3><div class="nodate">' + none.map(evCard).join('') + '</div>' : '') + '<p class="hint">Click any day to type in a note or reminder. Add a time, or type one first, like 2-4 PM, and it sorts into the day. Click an event for the full details, to change its stage, or to open the conversation.</p>',
  };
}
async function move(l, stage, after) {
  const from = stageName(l), left = $('.board') ? $('.board').scrollLeft : 0;
  await busy(null, async () => { await Act.setStage(l, stage); toast(l.name + ': ' + from + ' to ' + stageName(l)); });
  after(); if ($('.board')) $('.board').scrollLeft = left;
}
const dealCard = (l) => '<button class="deal" draggable="true" data-id="' + l.id + '"><span class="h">' + esc(leadTitle(l)) + '</span><span class="row" style="gap:7px">' + av(l.name, 's') + '<span class="ell small grow">' + esc(l.name) + '</span>' + (l.unread ? '<span class="dot b" style="margin:0" title="Unread message"></span>' : '') + '</span><span class="row small"><b class="grow num">' + (l.value ? usd(l.value) : '–') + '</b><span class="muted">' + (l.event_date ? day(l.event_date) : 'no date') + '</span></span></button>';
function dealDrawer(id) {
  const l = D.leads.find((x) => x.id === id), dd = (a, b) => (b ? '<dt>' + a + '</dt><dd>' + b + '</dd>' : '');
  const o = openLayer('drawer', leadTitle(l), head(esc(leadTitle(l)), esc(l.name) + ' · ' + esc(l.code)) + '<div class="db"><div class="f"><label for="dst">Stage</label><select class="in" id="dst">' + Object.entries(STAGES).map(([k, v]) => '<option value="' + k + '"' + (k === l.stage ? ' selected' : '') + '>' + v + '</option>').join('') + '</select></div>'
    + '<dl class="dl">' + dd('Value', l.value ? '<b>' + usd(l.value) + '</b>' : 'No proposal yet') + dd('Paid so far', l.quote && l.quote.amount_paid_cents ? usd(l.quote.amount_paid_cents) : '') + dd('Contact', '<a href="' + contactUrl(key(l.email)) + '">' + esc(l.name) + '</a>') + dd('Email', esc(l.email)) + dd('Phone', esc(l.phone)) + dd('Company', esc(l.company)) + dd('Event', l.event_date ? day(l.event_date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) + (l.event_time ? ', ' + esc(clock(l.event_time)) : '') : '') + dd('Guests', l.guests) + dd('Shop', l.shop) + dd('Service', SERVICE[l.fulfillment]) + dd('Address', esc(l.address)) + dd('Budget', esc(l.budget)) + dd('Came in', when(l.created_at)) + '</dl></div>'
    + '<div class="df"><a class="btn" target="_blank" rel="noopener" href="' + portalLink(l) + '">Proposal and invoice in the portal</a><button class="btn pri" data-thread="lead:' + l.id + '">Open conversation</button></div>');
  $('#dst', o).onchange = (e) => { const v = e.target.value; closeLayer(); move(l, v, Pages.pipelines); };
}

/* ---------- conversations ---------- */
const QUICK = [['Thanks, on it', 'Thanks so much for thinking of us! I’m pulling some ideas together and will send a proposal shortly.'], ['Questions', 'Happy to help! A couple of quick questions so I can put the right spread together:\n\n• About how many guests?\n• Any allergies or dietary needs?\n• Pick-up, delivery, or would you like us on-site?'], ['Proposal coming', 'Great! I’ll put your proposal together and send it over today. You’ll be able to review and sign online, and a deposit holds your date.']];
const IB = { f: 'all', drafts: {} };
Pages.conversations = async (src, id) => {
  const list = threads().filter((x) => (IB.f === 'closed' ? x.archived || x.stage === 'lost' : IB.f === 'unread' ? x.unread && !x.archived : !x.archived && x.stage !== 'lost') || (x.id === id));
  const cur = id ? D.leads.concat(D.inquiries).find((x) => x.src === src && x.id === id) : null;
  view('Conversations', pl(unread().length, 'unread message'), '', '<div class="inbox' + (cur ? ' open' : '') + '"><div class="ib-l"><div class="hd"><div class="seg">' + [['all', 'Open'], ['unread', 'Unread'], ['closed', 'Closed']].map(([k, l]) => '<button data-f="' + k + '" class="' + (IB.f === k ? 'on' : '') + '">' + l + '</button>').join('') + '</div></div><div class="ib-list">' + (list.map((x) => threadRow(x, cur && x.id === cur.id)).join('') || empty(IB.f === 'unread' ? 'All caught up.' : 'No conversations.')) + '</div></div><div class="ib-m">' + (cur ? '' : empty('Pick a conversation to read it.')) + '</div><div class="ib-r"></div></div>', true);
  $$('[data-f]').forEach((b) => { b.onclick = () => { IB.f = b.dataset.f; if (cur) location.hash = '#/crm/conversations'; else Pages.conversations(); }; });
  const sel = $('.th.on'); if (sel) sel.scrollIntoView({ block: 'nearest' });
  if (!cur) return;
  const c = D.contacts.get(key(cur.email)), first = (cur.name || '').split(' ')[0];
  $('.ib-m').innerHTML = '<div class="hd"><a class="btn icon back-m" href="#/crm/conversations" aria-label="Back to the list">' + ic('back') + '</a>' + av(cur.name) + '<div class="grow"><div class="b ell">' + esc(cur.name) + '</div><div class="small muted ell">' + esc(leadTitle(cur)) + ' · ' + esc(cur.email) + '</div></div>' + (c ? '<a class="btn sm" href="' + contactUrl(c.email) + '">Open record</a>' : '') + '</div><div class="msgs"><div class="load"><div class="spin"></div></div></div>'
    + '<form class="comp"><div class="quick">' + QUICK.map((q, i) => '<button type="button" data-q="' + i + '">' + q[0] + '</button>').join('') + '</div><textarea class="in" id="rb" aria-label="Reply" placeholder="Reply by email to ' + esc(first) + '">' + esc(IB.drafts[cur.id] || '') + '</textarea><div class="row" style="margin-top:9px"><span class="small muted grow">Goes to ' + esc(cur.email) + '</span><button type="button" class="btn" id="nb">Save as note</button><button class="btn pri">' + ic('send', 's') + 'Send</button></div></form>';
  $('.ib-r').innerHTML = '<div style="text-align:center">' + av(cur.name, 'l') + '<div class="b" style="margin-top:9px">' + esc(cur.name) + '</div><div class="small muted">' + esc(cur.company || '') + '</div><div style="margin-top:7px">' + (c ? stagePill(c) : '') + '</div></div><h3 class="sec">This lead</h3><dl class="dl" style="grid-template-columns:70px 1fr"><dt>Stage</dt><dd>' + stageName(cur) + '</dd><dt>Value</dt><dd>' + (cur.value ? usd(cur.value) : '–') + '</dd><dt>Event</dt><dd>' + (cur.event_date ? day(cur.event_date) : '–') + '</dd><dt>Guests</dt><dd>' + (cur.guests || '–') + '</dd><dt>Shop</dt><dd>' + (cur.shop || '–') + '</dd><dt>Phone</dt><dd>' + esc(cur.phone || '–') + '</dd></dl>' + (c ? '<h3 class="sec">History</h3><dl class="dl" style="grid-template-columns:70px 1fr"><dt>Spent</dt><dd>' + usd(c.ltv) + '</dd><dt>Orders</dt><dd>' + c.sales.length + '</dd></dl>' : '') + '<a class="btn sm" style="margin-top:16px;width:100%" target="_blank" rel="noopener" href="' + portalLink(cur) + '">Open in the portal</a>';
  const box = $('#rb'), here = $('.ib-m');
  box.oninput = () => { IB.drafts[cur.id] = box.value; };
  $$('[data-q]').forEach((b) => { b.onclick = () => { const t = QUICK[b.dataset.q][1]; box.value = box.value.trim() ? box.value + '\n\n' + t : 'Hi ' + first + ',\n\n' + t; box.oninput(); box.focus(); }; });
  const act = (btn, fn, msg) => { const body = box.value.trim(); if (!body) return box.focus(); busy(btn, async () => { await fn(cur, body); delete IB.drafts[cur.id]; toast(msg); if (here.isConnected) { box.value = ''; draw(await Act.thread(cur)); } }); };
  $('.comp').onsubmit = (e) => { e.preventDefault(); act($('.comp .btn.pri'), Act.reply, 'Sent to ' + cur.email); };
  $('#nb').onclick = (e) => act(e.currentTarget, Act.leadNote, 'Note saved');
  const draw = (ms) => { if (!here.isConnected) return; const el = $('.msgs'); el.innerHTML = ms.map((m) => '<div class="m ' + (m.direction === 'in' ? '' : m.direction) + '">' + esc(m.body) + '<div class="w">' + (m.direction === 'note' ? (m.sent_by === 'system' ? 'Update · ' : 'Note · ') : '') + when(m.created_at) + (m.direction === 'out' && m.email_status && m.email_status !== 'sent' ? ' · <b>email failed</b>' : '') + '</div></div>').join('') || empty('No messages yet.'); el.scrollTop = el.scrollHeight; };
  try { draw(await Act.thread(cur)); if (cur.unread && here.isConnected) { await Act.markRead(cur); shell(); const d = $('.th.on .dot.b'); if (d) d.remove(); } } catch (e) { toast(e.message, true); }
};

/* ---------- tasks ---------- */
const TF = { shop: '' };
Pages.tasks = () => {
  if (!D.extras) return view('Tasks', '', '', extrasNote());
  const f = (t) => !TF.shop || t.shop === TF.shop, op = openTasks().filter(f), t0 = today();
  const g = [['Overdue', op.filter((t) => t.due && t.due < t0)], ['Today', op.filter((t) => t.due === t0), 'Nothing due today.'], ['Coming up', op.filter((t) => !t.due || t.due > t0)], ['Done', D.tasks.filter((t) => t.done_at && !isNote(t) && f(t)).sort((a, b) => b.done_at.localeCompare(a.done_at)).slice(0, 20)]];
  view('Tasks', dueTasks().length + ' due today or overdue', '<button class="btn pri" data-new="task">' + ic('plus', 's') + 'Task</button>', '<div class="seg" style="display:inline-flex">' + [['', 'Everyone'], ['Memphis', 'Memphis'], ['Nashville', 'Nashville']].map(([k, l]) => '<button data-shop="' + k + '" class="' + (TF.shop === k ? 'on' : '') + '">' + l + '</button>').join('') + '</div>'
    + g.filter((x) => x[1].length || x[2]).map(([l, x, e]) => '<div class="grp">' + l + ' <span class="muted">' + x.length + '</span></div><div class="card">' + (x.map(taskRow).join('') || empty(e)) + '</div>').join(''));
  $$('[data-shop]').forEach((b) => { b.onclick = () => { TF.shop = b.dataset.shop; Pages.tasks(); }; });
  wireTasks(main(), () => { Pages.tasks(); shell(); });
};
function newTask(email) {
  if (!D.extras) return toast('Tasks are not switched on yet.', true);
  const o = openLayer('modal', 'New task', head('New task') + '<form class="db" id="tf"><div class="f"><label for="tt">What needs doing</label><input class="in" id="tt" required autofocus maxlength="200"></div><div class="f"><label for="tc">Contact email (optional)</label><input class="in" id="tc" type="email" value="' + esc(email || '') + '"></div><div class="two"><div class="f"><label for="td">Due</label><input class="in" id="td" type="date" value="' + today() + '"></div><div class="f"><label for="ts">Shop</label><select class="in" id="ts"><option value="">Either</option><option>Memphis</option><option>Nashville</option></select></div></div></form><div class="df"><button class="btn" data-close>Cancel</button><button class="btn pri" form="tf" id="tsv">Add task</button></div>');
  $('#tf', o).onsubmit = (e) => { e.preventDefault(); busy($('#tsv'), async () => { await Act.addTask({ title: $('#tt').value.trim(), contact_email: key($('#tc').value) || null, due: $('#td').value || null, shop: $('#ts').value || null }); closeLayer(); toast('Task added'); route(); }); };
}
function newLead(email) {
  const c = D.contacts.get(key(email)), i = (id, l, t, v, x) => '<div class="f"><label for="' + id + '">' + l + '</label><input class="in" id="' + id + '" type="' + t + '" value="' + esc(v || '') + '" ' + (x || '') + '></div>';
  const o = openLayer('modal', 'New lead', head('New lead', 'Adds them to the pipeline here and in the manager page. It does not email them.') + '<form class="db" id="lf"><div class="two">' + i('l_name', 'Name', 'text', c && c.name, 'required autofocus') + i('l_email', 'Email', 'email', email, 'required') + i('l_phone', 'Phone', 'tel', c && c.phone) + i('l_company', 'Company', 'text', c && c.company) + i('l_date', 'Event date', 'date') + i('l_guests', 'Guests', 'number', '', 'min="1"') + '<div class="f"><label for="l_loc">Shop</label><select class="in" id="l_loc"><option>Memphis</option><option' + (c && c.shop === 'Nashville' ? ' selected' : '') + '>Nashville</option></select></div>' + i('l_occ', 'Occasion', 'text') + '</div><div class="f"><label for="l_msg">What they want</label><textarea class="in" id="l_msg"></textarea></div></form><div class="df"><button class="btn" data-close>Cancel</button><button class="btn pri" form="lf" id="lsv">Add lead</button></div>');
  const v = (k) => $('#l_' + k).value.trim();
  $('#lf', o).onsubmit = (e) => { e.preventDefault(); busy($('#lsv'), async () => { const l = await Act.newLead({ name: v('name'), email: v('email'), phone: v('phone'), company: v('company'), event_date: v('date'), event_time: '', guests: v('guests'), location: v('loc'), fulfillment: '', occasion: v('occ'), address: '', message: v('msg') }); closeLayer(); toast('Lead added'); await loadAll(); shell(); location.hash = '#/crm/conversations/lead/' + l.id; route(); }); };
}

/* ---------- reports ---------- */
Pages.reports = () => {
  const now = new Date(), mo = [];
  for (let i = 11; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); mo.push({ k: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'), l: d.toLocaleDateString('en-US', { month: 'short' }), y: d.getFullYear(), v: 0 }); }
  const at = new Map(mo.map((m) => [m.k, m]));
  const yr = D.sales.filter((s) => { const m = at.get(iso(dt(s.at)).slice(0, 7)); if (m) m.v += s.cents; return m; });
  const SRC = { class: 'Classes and tickets', order: 'Online orders', catering: 'Catering and events', experience: 'Experiences', club: 'Cheese Club' };
  const src = Object.entries(SRC).map(([k, l]) => ({ l, v: sum(yr.filter((s) => s.kind === k), (s) => s.cents) })).sort((a, b) => b.v - a.v);
  const max = Math.max(1, ...mo.map((m) => m.v)), paid = yr.filter((s) => s.cents), cust = new Set(paid.map((s) => s.email)), rep = new Map();
  paid.forEach((s) => rep.set(s.email, (rep.get(s.email) || 0) + 1));
  const back = [...rep.values()].filter((n) => n > 1).length, w = D.leads.filter((l) => l.stage === 'paid').length, x = D.leads.filter((l) => l.stage === 'lost').length, tot = sum(yr, (s) => s.cents);
  const W = 720, H = 210, bw = W / 12;
  view('Reports', 'The last 12 months, including this one', '', '<div class="kpis">' + kpi('Revenue', usd(tot), 'tracked in the CRM', true) + kpi('Customers', n0(cust.size), 'bought at least once') + kpi('Came back', pct(back, cust.size), n0(back) + ' bought more than once') + kpi('Average sale', usd(tot / Math.max(1, paid.length)), pl(paid.length, 'sale')) + kpi('Lead win rate', w + x ? pct(w, w + x) : '–', w + ' paid, ' + x + ' closed') + '</div>'
    + '<div class="note">' + ic('info') + '<div>This counts class tickets, online orders, catering, experiences and Cheese Club. Walk-in sales at the register are not tied to a customer here, so they are not included.</div></div>'
    + '<div class="card" style="margin-bottom:14px"><div class="ch"><h2>Revenue by month</h2></div><div class="cb" style="overflow-x:auto"><svg viewBox="0 0 ' + W + ' ' + (H + 26) + '" style="width:100%;min-width:520px;display:block" role="img" aria-label="Revenue by month: ' + mo.map((m) => m.l + ' ' + usd(m.v)).join(', ') + '">' + mo.map((m, i) => { const h = m.v / max * (H - 24); return '<g><title>' + m.l + ' ' + m.y + ': ' + usd(m.v) + '</title><rect x="' + (i * bw + 7) + '" y="' + (H - h) + '" width="' + (bw - 14) + '" height="' + h + '" rx="5" fill="' + (i === 11 ? '#4674b8' : '#bccfe9') + '"/><text x="' + (i * bw + bw / 2) + '" y="' + (H - h - 7) + '" text-anchor="middle" font-size="11.5" font-weight="600" fill="#1f2036">' + (m.v ? '$' + (m.v / 1e5).toFixed(1) + 'k' : '') + '</text><text x="' + (i * bw + bw / 2) + '" y="' + (H + 18) + '" text-anchor="middle" font-size="12" fill="#5d6475">' + m.l + '</text></g>'; }).join('') + '</svg></div></div>'
    + '<div class="grid2 even"><div class="card"><div class="ch"><h2>Where it came from</h2></div><div class="cb">' + bars(src, usd) + '</div></div><div class="card"><div class="ch"><h2>All leads by stage</h2></div><div class="cb">' + bars(Object.entries(STAGES).map(([k, l]) => ({ l, v: D.leads.filter((d) => d.stage === k).length, c: k === 'paid' ? 'g' : k === 'lost' ? 'x' : '' }))) + '</div></div></div>'
    + '<div class="card"><div class="ch"><h2>Top customers</h2><span class="sub">All time</span></div><div class="tw cl"><table class="t"><thead><tr><th>Customer</th><th>Shop</th><th class="r">Purchases</th><th class="r">Lifetime value</th><th>Last activity</th></tr></thead><tbody>' + D.list.filter((c) => c.ltv).sort((a, b) => b.ltv - a.ltv).slice(0, 15).map((c) => '<tr data-go="' + contactUrl(c.email) + '"><td>' + person(c) + '</td><td>' + (c.shop || '–') + '</td><td class="r">' + c.sales.length + '</td><td class="r ph b">' + usd(c.ltv) + '</td><td class="muted">' + ago(c.last) + '</td></tr>').join('') + '</tbody></table></div></div>');
};
