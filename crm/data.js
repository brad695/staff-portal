/* GREYS CRM data layer. Reads the shop's existing Supabase tables with the signed-in manager's session
   (row security only lets approved managers in) and folds them into one record per email address.
   Every write in this app goes through a function in this file. */
'use strict';
const SB_URL = 'https://vdvtrevhqalmjwhjhjug.supabase.co';
const SB_KEY = 'sb_publishable_LnlevWReed7K8cFk_f_Mxg_UywktQ5_';   // public key: gives no access without a manager sign-in
const MANAGER_EMAIL = 'manager@greyscheese.com';
const PORTAL = 'https://staff.greyscheese.com';
const FROM = 'GREYS Fine Cheeses <hello@greyscheese.com>';
const sb = window.supabase.createClient(SB_URL, SB_KEY);

const STAGES = { new: 'New', replied: 'Replied', quoted: 'Quoting', contract_sent: 'Proposal sent', signed: 'Signed', invoiced: 'Invoiced', deposit_paid: 'Deposit paid', paid: 'Paid', lost: 'Closed' };
const OPEN = ['new', 'replied', 'quoted', 'contract_sent', 'signed', 'invoiced', 'deposit_paid'];
const INQ_STAGES = { new: 'New', replied: 'Replied', link_sent: 'Link sent', booked: 'Booked', lost: 'Closed' };
const KINDS = { catering: 'Catering', event: 'Private events', experience: 'Experiences', request: 'Requests' };
const SEGMENTS = [
  ['all', 'Everyone subscribed'],
  ['recent-buyers', 'Bought or booked in the last 90 days'],
  ['cheese-club', 'Cheese Club members'],
  ['class-guests', 'Class and event guests'],
  ['memphis', 'Memphis guests and shoppers'],
  ['nashville', 'Nashville guests and shoppers'],
  ['customers-12mo', 'Ticket buyers, last 12 months'],
  ['customers-older', 'Ticket buyers before that'],
  ['wix-standard', 'Website sign-ups'],
  ['wix-legacy', 'Website sign-ups on AOL, Hotmail and similar'],
];
const segName = (k) => (SEGMENTS.find((s) => s[0] === (k || 'all')) || [k, k])[1];

const D = { contacts: new Map(), list: [], leads: [], inquiries: [], sales: [], camps: [], stats: {}, templates: [], counts: {}, tasks: [], notes: [], extras: false, loadedAt: 0, problems: [] };
const key = (e) => String(e || '').trim().toLowerCase();
const shopOf = (s) => { s = String(s || '').toLowerCase(); return /nash|frank/.test(s) ? 'Nashville' : /memph/.test(s) ? 'Memphis' : ''; };

/* PostgREST hands back at most 1,000 rows at a time: ask for the count, then fetch the other pages together. */
async function rows(table, cols, filter, order) {
  const q = (from, count) => {
    let r = sb.from(table).select(cols, count ? { count: 'exact' } : undefined);
    if (filter) r = filter(r);
    return r.order(order || 'id').range(from, from + 999);
  };
  const a = await q(0, true);
  if (a.error) throw a.error;
  const more = [];
  for (let i = 1000; i < (a.count || 0); i += 1000) more.push(q(i));
  const rest = await Promise.all(more);
  rest.forEach((r) => { if (r.error) throw r.error; });
  return a.data.concat(...rest.map((r) => r.data));
}
/* One source failing must not blank the whole app, but it must be visible. */
async function soft(label, p) {
  try { return await p; } catch (e) { console.error(label, e); D.problems.push(label); return []; }
}

const leadKind = (r) => { const o = r.occasion || ''; return /^private event/i.test(o) ? 'event' : /^experience/i.test(o) ? 'experience' : /^(table request|donation|question\b)/i.test(o) ? 'request' : 'catering'; };

async function loadAll() {
  D.problems = [];
  const [ems, regs, events, orders, resv, members, boxes, leads, inqs] = await Promise.all([
    soft('email list', rows('em_contacts', 'id,email,name,subscribed,source,created_at,consent_at')),
    soft('class tickets', rows('registrations', 'id,event_id,name,email,phone,qty,total,refunded,refunded_cents,payment_status,created_at')),
    soft('classes', rows('events', 'id,title,date,location')),
    soft('online orders', rows('online_orders', 'id,code,customer_name,email,phone,location,total_cents,paid_at,created_at,lines', (q) => q.eq('env', 'production').eq('status', 'paid'))),
    soft('experience bookings', rows('rb_reservations', 'id,guest_name,email,phone,location,option_label,starts_at,total_cents,paid_cents,refunded_cents,created_at', (q) => q.eq('kind', 'experience').eq('status', 'confirmed').eq('payment_status', 'paid'))),
    soft('Cheese Club', rows('club_members', 'id,first_name,last_name,email,phone,shop,status,start_date,created_at', (q) => q.eq('env', 'production'))),
    soft('Cheese Club boxes', rows('club_boxes', 'id,member_id,month,status,amount_cents,created_at', (q) => q.eq('status', 'paid'))),
    soft('catering leads', rows('catering_leads', '*,catering_messages(body,direction,created_at),catering_quotes(id,status,total_cents,amount_paid_cents,refunded_cents,created_at,paid_at,deposit_paid_at)')),
    soft('experience inquiries', rows('inquiries', '*,inquiry_messages(body,direction,created_at)')),
  ]);
  const map = new Map();
  const get = (email, name, phone, shop, at) => {
    const k = key(email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(k)) return null;
    let c = map.get(k);
    if (!c) map.set(k, c = { email: k, name: '', phone: '', shop: '', em: null, sales: [], leads: [], inquiries: [], member: null, ltv: 0, last: '', first: '', nameAt: '' });
    if (name && String(at || '') >= c.nameAt) { c.name = String(name).trim(); c.nameAt = String(at || ''); }
    if (phone && !c.phone) c.phone = phone;
    if (shopOf(shop) && String(at || '') >= (c.shopAt || '')) { c.shop = shopOf(shop); c.shopAt = String(at || ''); }
    if (at) { if (at > c.last) c.last = at; if (!c.first || at < c.first) c.first = at; }
    return c;
  };
  D.sales = [];
  const sale = (c, s) => { if (!c) return; s.email = c.email; c.sales.push(s); c.ltv += s.cents; D.sales.push(s); };
  ems.forEach((e) => { const c = get(e.email, e.name); if (c) { c.em = e; c.since = e.consent_at || ''; } });
  const ev = new Map(events.map((e) => [e.id, e]));
  regs.forEach((r) => {
    if (r.refunded || !['paid', 'legacy', 'comp'].includes(r.payment_status)) return;
    const e = ev.get(r.event_id) || {};
    sale(get(r.email, r.name, r.phone, e.location, r.created_at), { kind: 'class', title: e.title || 'Class', sub: (r.qty || 1) + (r.qty > 1 ? ' tickets' : ' ticket') + (e.date ? ' for ' + day(e.date) : ''), cents: Math.max(0, (r.total || 0) - (r.refunded_cents || 0)), at: r.created_at, shop: shopOf(e.location) });
  });
  orders.forEach((o) => {
    const at = o.paid_at || o.created_at, ln = Array.isArray(o.lines) ? o.lines : [];
    const names = ln.map((l) => l && (l.name || l.title)).filter(Boolean);
    sale(get(o.email, o.customer_name, o.phone, o.location, at), { kind: 'order', title: 'Online order ' + (o.code || ''), sub: names.slice(0, 3).join(', ') + (names.length > 3 ? ' and ' + (names.length - 3) + ' more' : ''), cents: o.total_cents || 0, at, shop: shopOf(o.location) });
  });
  resv.forEach((r) => sale(get(r.email, r.guest_name, r.phone, r.location, r.created_at), { kind: 'experience', title: 'Experience' + (r.option_label ? ': ' + r.option_label : ''), sub: r.starts_at ? 'Booked for ' + day(r.starts_at) : '', cents: Math.max(0, (r.paid_cents != null ? r.paid_cents : r.total_cents || 0) - (r.refunded_cents || 0)), at: r.created_at, shop: shopOf(r.location) }));
  const byMember = new Map();
  members.forEach((m) => {
    const c = get(m.email, [m.first_name, m.last_name].filter(Boolean).join(' '), m.phone, m.shop, m.created_at);
    if (!c) return;
    if (!c.member || m.status === 'active') c.member = m;
    byMember.set(m.id, c);
  });
  boxes.forEach((b) => { if (b.amount_cents && byMember.get(b.member_id)) { const c = byMember.get(b.member_id); sale(c, { kind: 'club', title: 'Cheese Club box', sub: day(b.month, { month: 'long', year: 'numeric' }), cents: b.amount_cents, at: b.created_at, shop: c.shop }); if (b.created_at > c.last) c.last = b.created_at; } });
  D.leads = leads.map((r) => {
    const q = (r.catering_quotes || []).filter((x) => x.status !== 'canceled').sort((a, b) => b.created_at.localeCompare(a.created_at))[0] || null;
    const l = Object.assign({}, r, { src: 'lead', kind: leadKind(r), quote: q, value: q ? q.total_cents || 0 : 0, shop: shopOf(r.location), msgs: r.catering_messages || [] });
    const c = get(r.email, r.name, r.phone, r.location, r.last_message_at || r.created_at);
    if (c) { c.leads.push(l); if (r.company) c.company = r.company; }
    (r.catering_quotes || []).forEach((x) => {
      const paid = (x.amount_paid_cents || 0) - (x.refunded_cents || 0);
      if (paid > 0) sale(c, { kind: 'catering', title: (KINDS[l.kind] || 'Catering').replace(/s$/, '') + ' payment', sub: r.occasion || '', cents: paid, at: x.paid_at || x.deposit_paid_at || x.created_at, shop: l.shop });
    });
    return l;
  }).sort((a, b) => String(b.last_message_at || b.created_at).localeCompare(String(a.last_message_at || a.created_at)));
  D.inquiries = inqs.map((r) => {
    const i = Object.assign({}, r, { src: 'inq', kind: 'experience', shop: shopOf(r.location), occasion: r.experience_name, event_date: r.preferred_date, guests: r.party_size, msgs: r.inquiry_messages || [] });
    const c = get(r.email, r.name, r.phone, r.location, r.last_message_at || r.created_at);
    if (c) c.inquiries.push(i);
    return i;
  });
  map.forEach((c) => {
    c.openLeads = c.leads.filter((l) => OPEN.includes(l.stage) && !l.archived);
    c.openValue = c.openLeads.reduce((a, l) => a + l.value, 0);
    c.club = !!(c.member && c.member.status === 'active');
    c.sub = c.em ? (c.em.subscribed ? 'subscribed' : 'unsubscribed') : 'none';
    c.stage = c.sales.length || c.club ? 'customer' : c.openLeads.length ? 'lead' : c.sub === 'subscribed' ? 'subscriber' : 'contact';
    c.label = c.name || c.email;
    c.hay = (c.name + ' ' + c.email + ' ' + (c.company || '') + ' ' + c.phone.replace(/\D/g, '')).toLowerCase();
    c.tags = [];
    c.sales.sort((a, b) => b.at.localeCompare(a.at));
  });
  D.contacts = map;
  D.list = [...map.values()].sort((a, b) => b.last.localeCompare(a.last));
  await Promise.all([loadExtras(), loadEmail()]);
  D.loadedAt = Date.now();
}

/* Tasks, notes and tags (crm_* tables). If they have not been added to the database, the app runs without them. */
async function loadExtras() {
  try {
    const [t, n, g] = await Promise.all([rows('crm_tasks', '*'), rows('crm_notes', '*'), rows('crm_tags', 'email,tag', null, 'email')]);
    D.tasks = t; D.notes = n; D.extras = true;
    g.forEach((x) => { const c = D.contacts.get(key(x.email)); if (c) c.tags.push(x.tag); });
  } catch (e) {
    if (!/PGRST205|42P01/.test(e.code || '')) { console.error('crm tables', e); D.problems.push('tasks and notes'); }
    D.extras = false; D.tasks = []; D.notes = [];
  }
}
async function loadEmail() {
  const ok = (r) => { if (r.error) throw r.error; return r.data || []; };
  try {
    const [c, t, s, n, sup] = await Promise.all([
      sb.from('em_campaigns').select('*').order('created_at', { ascending: false }),
      sb.from('em_templates').select('*').order('updated_at', { ascending: false }),
      sb.from('em_campaign_stats').select('*'),
      sb.rpc('em_audience_counts'),
      sb.from('mail_suppressions').select('email,reason,created_at').order('created_at', { ascending: false }).limit(1000),
    ]);
    D.camps = ok(c); D.templates = ok(t); D.suppressed = ok(sup);
    D.stats = {};
    ok(s).forEach((r) => {
      const o = D.stats[r.campaign_id] = D.stats[r.campaign_id] || { sent: 0, failed: 0, queued: 0, opens: 0, clicks: 0, bounces: 0, skipped: 0, delivered: 0, unsubscribes: 0, complaints: 0 };
      Object.keys(o).forEach((k) => { o[k] += Number(r[k]) || 0; });
    });
    D.counts = {};
    SEGMENTS.forEach(([k]) => { D.counts[k] = 0; });
    ok(n).forEach((r) => { D.counts[r.audience] = Number(r.n) || 0; });
  } catch (e) { console.error('email', e); if (!D.problems.includes('email campaigns')) D.problems.push('email campaigns'); D.suppressed = D.suppressed || []; }
}

const must = (r) => { if (r.error) throw new Error(r.error.message); return r.data; };
const mustRow = (r, msg) => { const d = must(r); if (!d || !d.length) throw new Error(msg || 'Nothing was changed. Refresh and try again.'); return d[0]; };
async function edge(fn, payload, action) {
  const { data } = await sb.auth.getSession();
  if (!data || !data.session) throw new Error('Your sign-in has ended. Sign in again.');
  const r = await fetch(SB_URL + '/functions/v1/' + fn + (action ? '?action=' + action : ''), { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: 'Bearer ' + data.session.access_token }, body: JSON.stringify(payload) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false || j.error) throw new Error(j.error || 'The server said no (' + r.status + ').');
  return j;
}
const tableOf = (x) => (x.src === 'inq' ? 'inquiries' : 'catering_leads');
const Act = {
  async thread(x) { return must(x.src === 'inq' ? await sb.from('inquiry_messages').select('id,body,direction,created_at,sent_by,email_status').eq('inquiry_id', x.id).order('created_at') : await sb.from('catering_messages').select('id,body,direction,created_at,sent_by,email_status').eq('lead_id', x.id).order('created_at')); },
  async setStage(x, stage) { mustRow(await sb.from(tableOf(x)).update({ stage }).eq('id', x.id).select('id')); x.stage = stage; },
  async markRead(x) { if (!x.unread) return; must(await sb.from(tableOf(x)).update({ unread: false }).eq('id', x.id)); x.unread = false; },
  async reply(x, body) { const r = await edge(x.src === 'inq' ? 'inquiries' : 'catering', x.src === 'inq' ? { inquiry_id: x.id, body } : { lead_id: x.id, body }, 'reply'); if (r.stage) x.stage = r.stage; },
  async leadNote(x, body) { await edge(x.src === 'inq' ? 'inquiries' : 'catering', x.src === 'inq' ? { inquiry_id: x.id, body, note: true } : { lead_id: x.id, body, note: true }, 'log'); },
  async newLead(p) { return (await edge('catering', p, 'new_lead')).lead; },
  async setSubscribed(c, on) { mustRow(await sb.from('em_contacts').update({ subscribed: on }).eq('id', c.em.id).select('id')); c.em.subscribed = on; c.sub = on ? 'subscribed' : 'unsubscribed'; },
  async addTask(t) { D.tasks.push(mustRow(await sb.from('crm_tasks').insert(t).select())); },
  async doneTask(t, on) { Object.assign(t, mustRow(await sb.from('crm_tasks').update({ done_at: on ? new Date().toISOString() : null }).eq('id', t.id).select())); },
  async editTask(t, v) { Object.assign(t, mustRow(await sb.from('crm_tasks').update(v).eq('id', t.id).select())); },
  async delTask(t) { mustRow(await sb.from('crm_tasks').delete().eq('id', t.id).select('id')); D.tasks = D.tasks.filter((x) => x !== t); },
  async addNote(n) { D.notes.push(mustRow(await sb.from('crm_notes').insert(n).select())); },
  async addTag(c, tag) { if (c.tags.includes(tag)) return; must(await sb.from('crm_tags').insert({ email: c.email, tag })); c.tags.push(tag); },
  async delTag(c, tag) { must(await sb.from('crm_tags').delete().eq('email', c.email).eq('tag', tag)); c.tags = c.tags.filter((t) => t !== tag); },
  async saveTemplate(r) {
    const row = { name: r.name, subject: r.subject, preheader: r.preheader, design: r.design, html: r.html, updated_at: new Date().toISOString() };
    return mustRow(r.id ? await sb.from('em_templates').update(row).eq('id', r.id).select('id') : await sb.from('em_templates').insert(row).select('id'));
  },
  async delTemplate(id) { mustRow(await sb.from('em_templates').delete().eq('id', id).select('id')); },
  async newCampaign(r) { return mustRow(await sb.from('em_campaigns').insert(Object.assign({ mode: 'single', from_address: FROM, segment: 'all' }, r)).select()); },
  /* only ever touches a campaign that is still a draft */
  async saveCampaign(id, r) { return mustRow(await sb.from('em_campaigns').update(r).eq('id', id).eq('status', 'draft').select(), 'This one is no longer a draft, so it can’t be changed.'); },
  async delCampaign(id) { mustRow(await sb.from('em_campaigns').delete().eq('id', id).eq('status', 'draft').select('id'), 'Only drafts can be deleted.'); },
  /* the server picks up anything scheduled, so nobody has to keep a browser tab open */
  async schedule(id, at) { return mustRow(await sb.from('em_campaigns').update({ status: 'scheduled', scheduled_at: at.toISOString() }).eq('id', id).eq('status', 'draft').select(), 'This one is no longer a draft.'); },
  async unschedule(id) { return mustRow(await sb.from('em_campaigns').update({ status: 'draft', scheduled_at: null }).eq('id', id).eq('status', 'scheduled').select(), 'Too late to stop it: it has already started sending.'); },
  async test(m) { await edge('send-campaign-batch', Object.assign({ from_address: FROM }, m)); },
};
