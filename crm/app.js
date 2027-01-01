/* Shell, sign-in and routing. */
'use strict';
let leave = null;                                   // a page with unsaved typing sets this; it runs before the next page
const main = () => $('#main');
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem('greys-crm-' + k); localStorage.setItem('greys-crm-' + k, v); } catch (_) { /* storage blocked */ } };
const NAV = {
  crm: [['dashboard', 'home', 'Dashboard'], ['contacts', 'users', 'Contacts'], ['pipelines', 'board', 'Pipelines'], ['conversations', 'inbox', 'Conversations', () => unread().length], ['tasks', 'check', 'Tasks', () => dueTasks().length], ['reports', 'chart', 'Reports']],
  email: [['dashboard', 'home', 'Dashboard'], ['audience', 'users', 'Audience'], ['broadcasts', 'send', 'Broadcasts', () => D.camps.filter((c) => c.status === 'scheduled' || c.status === 'sending').length], ['templates', 'layout', 'Templates'], ['reports', 'chart', 'Reports']],
};
const PARENT = { contact: 'contacts', broadcast: 'broadcasts' };
const here = () => location.hash.replace(/^#\/?/, '').split('/').map((p) => { try { return decodeURIComponent(p); } catch (_) { return p; } });

function shell() {
  const [side, page] = here(), s = side === 'email' ? 'email' : side === 'settings' ? store('side') || 'crm' : 'crm', on = side === 'settings' ? '' : PARENT[page] || page || 'dashboard';
  if (!$('.shell')) {
    $('#app').innerHTML = '<div class="shell"><nav class="side" aria-label="Main"></nav><div class="scrim"></div><div class="main"><header class="top"></header><main id="main"></main></div></div>';
    $('.scrim').onclick = () => $('.shell').classList.remove('nav-open');
  }
  $('.side').innerHTML = '<div class="brand"><img src="icon.svg" alt="">GREYS</div><div class="seg"><button data-side="email" class="' + (s === 'email' ? 'on' : '') + '">Email</button><button data-side="crm" class="' + (s === 'crm' ? 'on' : '') + '">CRM</button></div><div class="nav">'
    + NAV[s].map(([k, i, l, n]) => { const c = n ? n() : 0; return '<a href="#/' + s + '/' + k + '" class="' + (on === k ? 'on' : '') + '"' + (on === k ? ' aria-current="page"' : '') + '>' + ic(i) + l + (c ? '<span class="badge">' + c + '</span>' : '') + '</a>'; }).join('')
    + '</div><div class="navh">System</div><div class="nav"><a href="#/settings" class="' + (side === 'settings' ? 'on' : '') + '">' + ic('gear') + 'Settings</a></div><div class="me">' + av('GREYS Manager') + '<div class="who grow"><div class="b">Manager</div><div class="small muted ell">GREYS Fine Cheeses</div></div><button class="btn icon" id="so" aria-label="Sign out" title="Sign out" style="border:0">' + ic('out') + '</button></div>';
  $$('[data-side]').forEach((b) => { b.onclick = () => { store('side', b.dataset.side); location.hash = '#/' + b.dataset.side + '/dashboard'; }; });
  $('#so').onclick = async () => { await sb.auth.signOut({ scope: 'local' }); location.hash = ''; location.reload(); };
}
/* title may hold links, so callers escape names before passing them in */
function view(title, sub, actions, body, flush) {
  $('.top').innerHTML = '<button class="btn icon menu" aria-label="Menu">' + ic('menu') + '</button><div class="grow"><h1 class="ell">' + title + '</h1>' + (sub ? '<div class="sub">' + sub + '</div>' : '') + '</div>' + actions;
  $('.top').classList.toggle('many', $$('.top > .btn').length > 3);
  $('.menu').onclick = () => $('.shell').classList.add('nav-open');
  const warn = D.problems.length ? '<div class="note warn"' + (flush ? ' style="margin:12px"' : '') + '>' + ic('info') + '<div>Could not load: ' + esc(D.problems.join(', ')) + '. Numbers on this page may be low. <button class="linkb" id="again">Try again</button></div></div>' : '';
  main().innerHTML = flush ? warn + body : '<div class="page">' + warn + body + '</div>';
  if ($('#again')) $('#again').onclick = () => start();
  document.title = $('.top h1').textContent + ' · GREYS CRM';
}
function settings() {
  const row = (l, n, p) => '<tr><td class="b">' + l + '</td><td class="muted" style="white-space:normal">' + n + '</td><td class="r">' + p + '</td></tr>', ok = '<span class="pill ok">Connected</span>';
  const has = (k) => (D.problems.includes(k) ? '<span class="pill bad">Not loading</span>' : ok);
  view('Settings', 'What this app is connected to', '<button class="btn" id="rl">' + ic('refresh', 's') + 'Reload data</button>', '<div class="card" style="margin-bottom:14px"><div class="ch"><h2>Connections</h2><span class="sub">Loaded ' + ago(D.loadedAt) + '</span></div><div class="tw"><table class="t"><tbody>'
    + row('Catering leads', 'The same leads, messages and stages as the manager page', has('catering leads')) + row('Classes and tickets', pl(D.sales.filter((s) => s.kind === 'class').length, 'booking'), has('class tickets')) + row('Online orders', pl(D.sales.filter((s) => s.kind === 'order').length, 'paid order'), has('online orders')) + row('Cheese Club', pl(D.list.filter((c) => c.club).length, 'active member'), has('Cheese Club')) + row('Email', 'Sends from hello@greyscheese.com through SMTP2GO', has('email campaigns')) + row('Tasks, notes and tags', D.extras ? 'Stored with the rest of your data' : 'Waiting on three new database tables', D.extras ? ok : '<span class="pill warn">Not on yet</span>') + row('Register sales', 'Walk-in sales in Square are not linked to contacts', '<span class="pill">Not connected</span>')
    + '</tbody></table></div></div><div class="card"><div class="ch"><h2>Blocked addresses</h2><span class="sub">Bounced, complained or unsubscribed</span></div>' + ((D.suppressed || []).length ? '<div class="tw"><table class="t"><tbody>' + D.suppressed.slice(0, 100).map((s) => row(esc(s.email), esc(s.reason || ''), day(s.created_at))).join('') + '</tbody></table></div>' : empty('None.')) + '</div>');
  $('#rl').onclick = () => start();
}
function route() {
  if (!$('.shell')) return;
  if (leave) { const f = leave; leave = null; f(); }
  closeLayer(); $('.shell').classList.remove('nav-open');
  let [side, page, a, b] = here();
  if (side !== 'settings' && side !== 'email' && side !== 'crm') { side = store('side') === 'email' ? 'email' : 'crm'; page = 'dashboard'; history.replaceState(null, '', '#/' + side + '/dashboard'); }
  if (side !== 'settings') store('side', side);
  shell();
  if (side === 'settings') settings(); else { const P = side === 'email' ? Mail : Pages; (Object.prototype.hasOwnProperty.call(P, page) ? P[page] : P.dashboard)(a, b); }
  scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
window.addEventListener('beforeunload', () => { if (leave) leave(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && layer) closeLayer(); });
document.addEventListener('click', (e) => {
  const n = e.target.closest('[data-new]'), t = e.target.closest('[data-thread]'), g = e.target.closest('[data-go]');
  if (n) { const k = n.dataset.new; if (k === 'task') newTask(n.dataset.for); else if (k === 'lead') newLead(n.dataset.for); else newBroadcast(n.dataset.seg); }
  else if (t) { closeLayer(); location.hash = '#/crm/conversations/' + t.dataset.thread.replace(':', '/'); }
  else if (g && !e.target.closest('a,button,input')) location.hash = g.dataset.go;
});

function login(msg) {
  let own = false;
  $('#app').innerHTML = '<div class="login"><form><img src="icon.svg" alt="" width="40" height="40"><h1>GREYS CRM</h1><p class="muted" style="margin-bottom:18px">Sign in with the manager password.</p><div class="f hide" id="ef"><label for="em">Email</label><input class="in" id="em" type="email" autocomplete="username"></div><div class="f" style="margin-bottom:4px"><label for="pw">Password</label><input class="in" id="pw" type="password" autocomplete="current-password" required></div><div class="err" role="alert">' + esc(msg || '') + '</div><button class="btn pri">Sign in</button><p class="small" style="text-align:center;margin-top:14px"><button type="button" class="linkb" id="ow">Use my own email instead</button></p></form></div>';
  $('#pw').focus();
  $('#ow').onclick = () => { own = !own; $('#ef').classList.toggle('hide', !own); $('#em').required = own; $('#ow').textContent = own ? 'Use the manager password instead' : 'Use my own email instead'; $(own ? '#em' : '#pw').focus(); };
  $('.login form').onsubmit = async (e) => {
    e.preventDefault(); const b = $('.login .btn.pri'), er = $('.err'); b.disabled = true; er.textContent = '';
    try { const { error } = await sb.auth.signInWithPassword({ email: own ? $('#em').value.trim() : MANAGER_EMAIL, password: $('#pw').value }); if (error) { er.textContent = /invalid/i.test(error.message) ? 'That password is not right.' : error.message; return; } await start(); } catch (x) { er.textContent = 'Could not reach the server. Check your connection.'; } finally { b.disabled = false; }
  };
}
async function start() {
  const { data } = await sb.auth.getSession();
  if (!data.session) return login();
  const { data: ok, error } = await sb.rpc('is_app_admin');
  if (error) return login('Could not check your access. Try again.');
  if (ok !== true) { await sb.auth.signOut({ scope: 'local' }); return login('That account is not an approved manager.'); }
  $('#app').innerHTML = '<div class="load" style="padding-top:38vh"><div class="spin"></div>Loading your customers…</div>';
  try { await loadAll(); } catch (e) { console.error(e); $('#app').innerHTML = '<div class="load" style="padding-top:38vh">Could not load your data.<br><br><button class="btn" onclick="location.reload()">Try again</button></div>'; return; }
  shell(); route();
}
start();
