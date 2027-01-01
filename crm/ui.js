/* Shared bits of interface: formatting, icons, people, drawers, modals, toasts. */
'use strict';
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
const n0 = (n) => Number(n || 0).toLocaleString('en-US');
const usd = (c) => '$' + Math.round((c || 0) / 100).toLocaleString('en-US');
const pct = (a, b) => (b ? (a / b * 100).toFixed(1).replace(/\.0$/, '') + '%' : '–');
const pl = (n, w, many) => n0(n) + ' ' + (n === 1 ? w : many || w + 's');
/* a bare date ('2026-12-31') is a calendar day, not midnight in London */
const dt = (s) => (s instanceof Date ? s : new Date(/^\d{4}-\d\d-\d\d$/.test(s) ? s + 'T12:00:00' : s));
function day(s, o) { const d = dt(s); return isNaN(d) ? '' : d.toLocaleDateString('en-US', o || Object.assign({ month: 'short', day: 'numeric' }, d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {})); }
const when = (s) => day(s) + ', ' + dt(s).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
function ago(s) {
  if (!s) return '–';
  const m = (Date.now() - dt(s)) / 6e4;
  return m < 1 ? 'just now' : m < 60 ? Math.floor(m) + 'm ago' : m < 1440 ? Math.floor(m / 60) + 'h ago' : m < 43200 ? Math.floor(m / 1440) + 'd ago' : day(s);
}
const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const today = () => iso(new Date());

const IC = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.900 1.900 6.500 5.500M16 4.800a3.500 3.500 0 0 1 0 6.400M18 14.800c2 .7 3.200 2.500 3.500 5.200"/>',
  board: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 7v9M12 7v5M16 7v7"/>',
  inbox: '<path d="M3 13l3-8.200A1.200 1.200 0 0 1 7.100 4h9.800A1.200 1.200 0 0 1 18 4.800L21 13v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM3 13h5l1.500 3h5L16 13h5"/>',
  check: '<rect x="3.500" y="3.500" width="17" height="17" rx="2.500"/><path d="m8 12 3 3 5-6"/>',
  chart: '<path d="M3 3v17a1 1 0 0 0 1 1h17M7 15l4-5 3.500 3L20 7"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M5.300 18.700l2.100-2.100M16.600 7.400l2.100-2.100"/>',
  send: '<path d="M21 3 10 14M21 3l-7 18-4-7-7-4z"/>',
  layout: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 9v12"/>',
  mail: '<rect x="2.500" y="4.500" width="19" height="15" rx="2"/><path d="m3.500 6.500 8.500 6.500 8.500-6.500"/>',
  phone: '<path d="M21 16.500v3a1.500 1.500 0 0 1-1.700 1.500A17 17 0 0 1 3 4.700 1.500 1.500 0 0 1 4.500 3h3L9.300 7.500 7.400 9.200a13 13 0 0 0 7.400 7.400l1.700-1.900z"/>',
  note: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M9 13h6M9 17h4"/>',
  dollar: '<path d="M12 2.500v19M16.500 6.500C15.800 5.200 14.200 4.500 12 4.500c-2.700 0-4.500 1.300-4.500 3.500 0 4.800 9.500 2.500 9.500 7.500 0 2.400-2 4-5 4-2.600 0-4.400-1-5-2.800"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20.500 20.500-4.500-4.500"/>', plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  cal: '<rect x="3" y="4.500" width="18" height="16.500" rx="2"/><path d="M3 10h18M8 2.500v4M16 2.500v4"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4.200 4-6.500 8-6.500s7.200 2.300 8 6.500"/>', out: '<path d="M14 4h5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-5M10 16l-4-4 4-4M6 12h10"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.800v.2"/>', desk: '<rect x="3" y="4" width="18" height="12" rx="1.500"/><path d="M9 20h6M12 16v4"/>', mob: '<rect x="7" y="2.500" width="10" height="19" rx="2"/><path d="M11 18.500h2"/>', back: '<path d="M15 5l-7 7 7 7"/>', refresh: '<path d="M20 11a8 8 0 1 0-.6 4M20 5v6h-6"/>',
};
const ic = (n, c) => '<svg class="ic ' + (c || '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (IC[n] || '') + '</svg>';

const HUES = ['#4674b8', '#6f57c9', '#b3234f', '#1f8a55', '#b0591b', '#c96a48', '#13758a', '#8b3f8f'];
function av(name, size) {
  const s = String(name || '?'), p = s.split('@')[0].split(/[\s._-]+/).filter((w) => /[a-z]/i.test(w));
  const t = ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
  let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return '<span class="av ' + (size || '') + '" style="background:' + HUES[h % HUES.length] + '" aria-hidden="true">' + esc(t) + '</span>';
}
const STAGE_PILL = { customer: 'customer', lead: 'lead', subscriber: '', contact: '' };
const stagePill = (c) => '<span class="pill ' + STAGE_PILL[c.stage] + '">' + c.stage + '</span>' + (c.club ? ' <span class="pill club">club</span>' : '');
const subDot = (c) => (c.sub === 'subscribed' ? '<span class="dot g"></span>subscribed' : c.sub === 'unsubscribed' ? '<span class="dot r"></span>unsubscribed' : '<span class="dot"></span>not on the list');
const person = (c) => '<div class="who2">' + av(c.label) + '<div><div class="n ell">' + esc(c.label) + '</div><div class="e ell">' + esc(c.name ? c.email : 'No name on file') + '</div></div></div>';
const contactUrl = (e) => '#/crm/contact/' + encodeURIComponent(e);
const empty = (t) => '<div class="empty">' + t + '</div>';
const kpi = (l, v, n, dark) => '<div class="kpi' + (dark ? ' dark' : '') + '"><div class="l">' + l + '</div><div class="v">' + v + '</div><div class="n">' + n + '</div></div>';
function bars(list, fmt, wide) {
  const max = Math.max(1, ...list.map((r) => r.v));
  return list.map((r) => '<div class="bar' + (wide ? ' wide' : '') + '"><span class="ell" title="' + esc(r.l) + '">' + esc(r.l) + '</span><span class="t"><i class="' + (r.c || '') + '" style="width:' + (r.v / max * 100) + '%"></i></span><span class="r">' + (r.t || (fmt || n0)(r.v)) + '</span></div>').join('');
}

function toast(msg, bad) {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.className = 'toast on' + (bad ? ' bad' : '');
  clearTimeout(t._t); t._t = setTimeout(() => { t.className = 'toast'; }, bad ? 6000 : 3200);
}
/* run an action from a button: no double clicks, and a failure is always shown */
async function busy(btn, fn) {
  if (btn && btn.disabled) return;
  if (btn) btn.disabled = true;
  try { return await fn(); } catch (e) { toast((e && e.message) || 'Something went wrong.', true); } finally { if (btn) btn.disabled = false; }
}
let layer = null;
function closeLayer() { if (layer) { layer.remove(); const b = layer._back; layer = null; if (b && b.isConnected) b.focus(); } }
function openLayer(cls, label, html) {
  closeLayer();
  layer = document.createElement('div'); layer.className = 'ov'; layer._back = document.activeElement;
  layer.innerHTML = '<div class="' + cls + '" role="dialog" aria-modal="true" aria-label="' + esc(label) + '" tabindex="-1">' + html + '</div>';
  layer.addEventListener('mousedown', (e) => { if (e.target === layer) closeLayer(); });
  document.body.appendChild(layer);
  $$('[data-close]', layer).forEach((b) => { b.onclick = closeLayer; });
  (($('[autofocus]', layer)) || layer.firstChild).focus();
  return layer;
}
const head = (title, sub) => '<div class="dh"><div class="grow"><div class="b" style="font-size:16px">' + title + '</div>' + (sub ? '<div class="small muted">' + sub + '</div>' : '') + '</div><button class="btn icon" data-close aria-label="Close">' + ic('x') + '</button></div>';
function ask(title, text, yes, danger) {
  return new Promise((ok) => {
    const l = openLayer('modal', title, head(esc(title)) + '<div class="db">' + text + '</div><div class="df"><button class="btn" data-close>Cancel</button><button class="btn ' + (danger ? 'danger' : 'pri') + '" data-yes>' + esc(yes) + '</button></div>');
    const obs = new MutationObserver(() => { if (!l.isConnected) { obs.disconnect(); ok(false); } });
    obs.observe(document.body, { childList: true });
    $('[data-yes]', l).onclick = () => { obs.disconnect(); closeLayer(); ok(true); };
  });
}
const extrasNote = () => '<div class="note">' + ic('info') + '<div>Tasks, notes and tags need their own tables in the database. They switch on by themselves once those are added.</div></div>';
