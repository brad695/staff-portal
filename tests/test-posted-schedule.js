/*
 * Staff see only the POSTED schedule (2026-12-30). Managers' unpublished edits must not reach the schedule page, the
 * portal home tile, the day-before reminders or swap offers. The real portal-api, shift-reminder, schedule.html and
 * index.html run against one in-memory database; the portal_posted_shifts view is worked out the way the SQL does.
 * The pages run in jsdom, so this checks what they say, not how they look.
 * Run: NODE_PATH=<where jsdom is installed>/node_modules node tests/test-posted-schedule.js   (Node 22.18+)
 */
const fs = require("fs"), os = require("os"), path = require("path");
const { pathToFileURL } = require("url");
const { JSDOM, VirtualConsole } = require("jsdom");
const ROOT = path.join(__dirname, ".."), HOST = "https://staff.test", wait = (ms) => new Promise((f) => setTimeout(f, ms));
let ok = 0, bad = 0;
const t = (n, c, x) => { if (c) { ok++; console.log("  ✓ " + n); } else { bad++; console.log("  ✗ " + n + (x !== undefined ? "  -> " + JSON.stringify(x).slice(0, 600) : "")); } };

const pad = (n) => String(n).padStart(2, "0"), iso = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const add = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
// Both the pages and the functions think in Central time
process.env.TZ = "America/Chicago";
const NOW = new Date(), TODAY = iso(NOW), TOMORROW = iso(add(NOW, 1));
const monday = (d) => add(d, -((d.getDay() + 6) % 7)), WEEK = iso(monday(NOW)), WEEK_T = iso(monday(add(NOW, 1))), NEXT = iso(add(monday(NOW), 7));

function world() {
  const D = { portal_employees: [
      { id: 1, name: "Ana Kitchen", login_id: "ana", role: "Kitchen", location: "memphis", active: true, on_schedule: true },
      { id: 2, name: "Ben Server", login_id: "ben", role: "Server", location: "memphis", active: true, on_schedule: true },
      { id: 3, name: "Cy Counter", login_id: "cy", role: "Server", location: "memphis", active: true, on_schedule: true },
      { id: 4, name: "Nia Nash", login_id: "nia", role: "Lead", location: "nashville", active: true, on_schedule: true }],
    portal_employee_contacts: [1, 2, 3, 4].map((i) => ({ employee_id: i, email: "e" + i + "@example.com", phone: "+1901555000" + i, sms_opt_in: true })),
    portal_shifts: [], portal_publishes: [], portal_swaps: [], app_users: [{ email: "manager@example.com", status: "approved" }] };
  let id = 100;
  const sh = (employee_id, date, start_time, end_time, location = "memphis", role = "") => D.portal_shifts.push({ id: id++, employee_id, date, start_time, end_time, role, note: "", kind: "shift", location });
  sh(1, TODAY, "09:00:00", "17:00:00"); sh(2, TODAY, "10:00:00", "18:00:00"); // 100, 101
  sh(1, TOMORROW, "09:00:00", "17:00:00"); sh(2, TOMORROW, "10:00:00", "18:00:00"); // 102, 103
  sh(4, TODAY, "11:00:00", "19:00:00", "nashville"); // 104 — Nashville never published here
  return D;
}
const posted = (D) => {
  const newest = {};
  D.portal_publishes.forEach((p) => { const k = p.location + p.week_start, o = newest[k]; if (!o || [p.published_at, p.id] > [o.published_at, o.id]) newest[k] = p; });
  return Object.values(newest).flatMap((p) => p.snapshot.map((e) => ({ id: e.id ?? null, employee_id: e.employee_id, date: e.date, start_time: e.start_time + ":00", end_time: e.end_time + ":00",
    role: e.role || "", note: e.note || "", kind: e.kind || "shift", location: p.location, week_start: p.week_start, published_at: p.published_at, publish_id: p.id })));
};
// one query = a list of steps, so the page can send it here and the functions can call it directly
const READS = []; // tables read by the pages (public key)
function run(D, table, steps) {
  const all = table === "portal_posted_shifts" ? posted(D) : (D[table] ||= []);
  const has = (n) => steps.find((s) => s[0] === n), like = (p) => new RegExp("^" + String(p).replace(/\\([%_\\])/g, "$1").replace(/[.*+?^${}()|[\]]/g, "\\$&").replace(/%/g, ".*") + "$", "i");
  let rows = all.filter((r) => steps.every(([k, a, b]) => k === "eq" ? r[a] === b : k === "in" ? b.includes(r[a]) : k === "gte" ? r[a] >= b : k === "lte" ? r[a] <= b : k === "ilike" || k === "like" ? like(b).test(r[a]) : k === "or" ? String(a).split(",").some((c) => { const [f, , v] = c.split("."); return String(r[f]) === v; }) : true));
  const ins = has("insert") || has("upsert"), upd = has("update");
  if (ins) { [].concat(ins[1]).forEach((r) => all.push({ id: 1000 + all.length, status: "pending_peer", published_at: new Date(Date.now() + all.length).toISOString(), ...JSON.parse(JSON.stringify(r)) })); return { data: null, error: null }; }
  if (upd) rows.forEach((r) => Object.assign(r, JSON.parse(JSON.stringify(upd[1]))));
  if (has("delete")) D[table] = all.filter((r) => !rows.includes(r));
  steps.filter((s) => s[0] === "order").reverse().forEach(([, k, o]) => { const s = o && o.ascending === false ? -1 : 1; rows = [...rows].sort((a, b) => (a[k] > b[k] ? s : a[k] < b[k] ? -s : 0)); });
  if (has("limit")) rows = rows.slice(0, has("limit")[1]);
  rows = JSON.parse(JSON.stringify(rows));
  return { data: has("maybeSingle") || has("single") ? rows[0] ?? null : rows, error: null };
}
const CLIENT = `function(exec){ return function(table){ var steps=[]; var b=new Proxy({}, { get:function(_, k){
  if(k==='then') return function(a,r){ return Promise.resolve(exec(table, steps)).then(a,r); };
  return function(){ steps.push([k].concat([].slice.call(arguments))); return b; }; } }); return b; }; }`;

(async () => {
  // ---- edge functions ----
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "posted-")); const env = { SUPABASE_URL: "https://proj.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "svc", TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "x", TWILIO_FROM: "+19015550100", PORTAL_CRON_KEY: "cron", NOTES_PASS: "pw" };
  let D = world(), sent = [];
  fs.writeFileSync(path.join(tmp, "package.json"), '{"type":"module"}');
  global.__client = () => ({ from: eval("(" + CLIENT + ")")((tb, st) => run(D, tb, st)), auth: { getUser: async () => ({ data: {}, error: 1 }) }, storage: {} });
  global.fetch = async (u, o) => { const body = String(o?.body || ""); sent.push(/twilio/.test(u) ? { sms: new URLSearchParams(body).get("To"), text: new URLSearchParams(body).get("Body") } : { mail: JSON.parse(body).to, text: JSON.parse(body).html }); return new Response('{"ok":true,"sid":"SM1"}', { status: 200 }); };
  const load = async (name) => {
    const src = fs.readFileSync(path.join(process.env.FN_ROOT || path.join(ROOT, "supabase/functions"), name, "index.ts"), "utf8").replace(/import "jsr:[^\n]*\n/, "").replace(/import \{ createClient \}[^\n]*\n/, "const createClient = globalThis.__client;\n");
    let handler; global.Deno = { env: { get: (k) => env[k] }, serve: (h) => { handler = h; } };
    const f = path.join(tmp, name + ".ts"); fs.writeFileSync(f, src); await import(pathToFileURL(f)); return handler;
  };
  const apiH = await load("portal-api"), remH = await load("shift-reminder");
  const call = async (h, q, b) => { sent = []; const r = await h(new Request("https://x/f" + q, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) })); return { status: r.status, body: await r.json(), sent }; };
  const api = (a, b) => call(apiH, "?action=" + a, b), mgr = (a, b) => api(a, { pass: "pw", password: "pw", ...b });
  const publish = async () => { let r; for (const w of new Set([WEEK, WEEK_T])) r = await mgr("publish-week", { location: "memphis", week_start: w }); return r; };
  const cron = () => api("remind-shifts", { cron_key: "cron" });
  const txt = (r) => r.sent.map((s) => s.text).join("\n");

  console.log("\nReminders");
  let r = await call(remH, "", {}); t("nothing published: no reminder email", r.status === 200 && r.sent.length === 0, r);
  r = await cron(); t("nothing published: no reminder text", r.status === 200 && r.sent.length === 0, r);
  D.portal_reminder_log = [];
  r = await publish(); t("publishing works and the snapshot keeps shift ids", r.status === 200 && D.portal_publishes.at(-1).snapshot.every((s) => s.id >= 100), r);
  D.portal_shifts.find((s) => s.id === 102).end_time = "23:00:00";                       // unpublished edit
  D.portal_shifts.find((s) => s.id === 103).employee_id = 3;                              // unpublished reassignment
  r = await call(remH, "", {}); t("email reminder has the posted hours and people", r.sent.length === 2 && /5pm/.test(txt(r)) && !/11pm/.test(txt(r)) && r.sent.some((s) => s.mail === "e2@example.com") && !r.sent.some((s) => s.mail === "e3@example.com"), r);
  r = await cron(); t("text reminder has the posted hours and people", r.sent.length === 2 && !/11pm/.test(txt(r)) && r.sent.some((s) => /0002$/.test(s.sms)), r);

  console.log("\nSwaps");
  r = await api("request-swap", { shift_id: 102, to_employee_id: 2, login_id: "ana" }); t("a swap offer quotes the posted hours, not the edit", r.status === 200 && /5pm/.test(txt(r)) && !/11pm/.test(txt(r)), r);
  D.portal_shifts.push({ id: 150, employee_id: 1, date: NEXT, start_time: "08:00:00", end_time: "12:00:00", role: "", note: "", kind: "shift", location: "memphis" });
  r = await api("request-swap", { shift_id: 150, to_employee_id: 2, login_id: "ana" }); t("a shift that isn't posted can't be offered", r.status === 404 && !r.sent.length, r);
  r = await api("request-swap", { shift_id: 103, to_employee_id: 1, login_id: "ana" }); t("someone else's posted shift can't be offered", r.status === 403, r);
  const swap = D.portal_swaps[0]; r = await api("respond-swap", { swap_id: swap.id, login_id: "ben", accept: true }); t("the coworker can accept", r.status === 200 && swap.status === "accepted", r);
  r = await mgr("set-swap", { id: swap.id, status: "approved" });
  const p102 = posted(D).find((s) => s.id === 102), p103 = posted(D).find((s) => s.id === 103);
  t("an approved swap moves the shift for managers and on the posted schedule", r.status === 200 && D.portal_shifts.find((s) => s.id === 102).employee_id === 2 && p102.employee_id === 2, { r, p102 });
  t("...and gives away no other unpublished edit", p102.end_time === "17:00:00" && p103.employee_id === 2 && !/11pm/.test(txt(r)), { p102, p103 });

  console.log("\nPublishing again");
  r = await publish(); t("the edits show once published", posted(D).find((s) => s.id === 102).end_time === "23:00:00" && posted(D).find((s) => s.id === 103).employee_id === 3, r);
  r = await publish(); t("publishing with no change notifies nobody", r.body.changed === 0 && !r.sent.length, r);

  // ---- pages ----
  const open = async (file, ls) => {
    const vc = new VirtualConsole(), errs = []; vc.on("jsdomError", (e) => { if (e.type !== "not-implemented" && !/Not implemented|Could not load/.test(e.message)) errs.push(e.message + " " + (e.detail?.stack || "").slice(0, 200)); });
    const html = fs.readFileSync(path.join(process.env.PAGE_ROOT || ROOT, file), "utf8");
    const dom = new JSDOM(html, { url: HOST + "/" + file, runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) {
      for (const k in ls || {}) w.localStorage.setItem(k, ls[k]);
      w.matchMedia = () => ({ matches: true, addEventListener() {}, addListener() {} }); w.open = () => null; w.scrollTo = () => {};
      w.ResizeObserver = w.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
      w.fetch = async () => ({ ok: true, status: 200, json: async () => ({}), text: async () => "" });
      const chan = { on: () => chan, subscribe: () => chan };
      w.supabase = { createClient: () => ({ from: eval("(" + CLIENT + ")")((tb, st) => { READS.push(tb); return run(D, tb, st); }), rpc: async () => ({ data: null, error: null }), storage: { from: () => ({}) }, channel: () => chan, removeChannel() {},
        auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } }) };
    } });
    await wait(700); return { errs, js: async (c) => { dom.window.eval(c); await wait(150); }, text: (q) => dom.window.document.querySelector(q).textContent, count: (q) => dom.window.document.querySelectorAll(q).length, close: () => dom.window.close() };
  };

  console.log("\nSchedule page");
  D = world(); let p = await open("schedule.html", { greys_emp_id: "ana" });
  t("week not published: says so, shows no hours", /isn't posted yet/.test(p.text("#myWeek")) && /isn't posted yet/.test(p.text("#gridBody")) && !/9a|10a/.test(p.text("#gridBody")), p.text("#gridBody"));
  await publish(); await p.js("loadWeek()");
  t("published: the hours show", /9a – 5p/.test(p.text("#myWeek")) && /10a–6p/.test(p.text("#gridBody")) && !/posted yet/.test(p.text("#gridBody")), p.text("#gridBody"));
  t("published: Swap is offered on the shift", p.count("#myWeek .sw-btn") > 0);
  D.portal_shifts.find((s) => s.id === 100).end_time = "23:00:00"; D.portal_shifts.splice(1, 1);
  await p.js("loadWeek()");
  t("unpublished edits don't show", /9a – 5p/.test(p.text("#myWeek")) && !/11p/.test(p.text("#schedView")) && /10a–6p/.test(p.text("#gridBody")), p.text("#myWeek"));
  await p.js("moveWeek(2)");
  t("a later week with nothing published says so", /isn't posted yet/.test(p.text("#myWeek")));
  await p.js("moveWeek(-5)");
  t("a past week that never was says that", /No schedule was posted/.test(p.text("#myWeek")));
  t("no page errors", !p.errs.length, p.errs); p.close();

  console.log("\nPortal home tile");
  p = await open("index.html", { greys_loc: "memphis", greys_emp_id: "ana" });
  t("shows the posted hours", /9a–5p/.test(p.text("#wgSchWho")) && !/11p/.test(p.text("#tile-myshifts")), p.text("#tile-myshifts"));
  p.close(); D = world();
  p = await open("index.html", { greys_loc: "memphis", greys_emp_id: "ana" });
  t("week not published: says so", /isn’t posted yet/.test(p.text("#wgSchWho")), p.text("#tile-myshifts")); p.close();
  t("staff pages never read the managers' working copy", !READS.includes("portal_shifts") && READS.includes("portal_posted_shifts"), [...new Set(READS)]);
  console.log("\n" + ok + " passed, " + bad + " failed"); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
