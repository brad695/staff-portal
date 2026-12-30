/*
 * 🗓️ Off vs Requested off, 2026-12-30: manager grid, shift box and printout, and the staff schedule. Supabase is stubbed.
 * Run: NODE_PATH=$(npm root -g) node tests/test-requested-off.js   (PW_CHROME=path, SHOTS=dir)
 */
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const REPO = path.join(__dirname, ".."), HOST = "https://portal.test";
let ok = 0, bad = 0;
const t = (n, c, x) => { if (c) { ok++; console.log("  ✓ " + n); } else { bad++; console.log("  ✗ " + n + (x !== undefined ? "  -> " + JSON.stringify(x) : "")); } };
const STUB = `(function(){
  var m=new Date(); m.setHours(12,0,0,0); m.setDate(m.getDate()-(m.getDay()+6)%7);
  var day=function(n){ var d=new Date(m); d.setDate(d.getDate()+n); var p=function(x){ return String(x).padStart(2,'0'); }; return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate()); };
  var id=1, sh=function(n,k,note){ return { id:id++, employee_id:1, date:day(n), start_time:k==='off'?'00:00:00':'10:00:00', end_time:k==='off'?'00:00:00':'18:00:00', role:'', note:note||'', location:'memphis', kind:k }; };
  // Mon Off · Tue hand-entered request · Wed request with a reason · Thu approved request + Off · Fri shift · Sat approved part of a day · Sun Off with a note
  var S=[sh(0,'off'), sh(1,'off','Requested off'), sh(2,'off','Requested off: wedding'), sh(3,'off'), sh(4,'shift'), sh(6,'off','thanks for Sat')];
  var T={ portal_employees:[{id:1,name:'Sam Rivera',login_id:'p1',location:'memphis',active:true}], portal_shifts:S, portal_posted_shifts:S, portal_publishes:[{id:1,location:'memphis',snapshot:S}],
    portal_time_off:[{id:1,name:'sam rivera',location:'memphis',status:'approved',start_date:day(3),end_date:null,start_time:null},{id:2,name:'Sam Rivera',location:'memphis',status:'approved',start_date:day(5),end_date:null,start_time:'14:00:00',end_time:'17:00:00'}] };
  function from(n){ var b=new Proxy({},{ get:function(_,k){ if(k==='then') return function(a,r){ return Promise.resolve({data:T[n]||[],error:null,count:0}).then(a,r); }; return function(){ return b; }; } }); return b; }
  var none=function(){ return Promise.resolve({data:null,error:null}); }, ses={access_token:'t',user:{email:'m@x.test'}}, ch={ on:function(){ return ch; }, subscribe:function(){ return ch; } };
  window.supabase={ createClient:function(){ return { auth:{ getSession:function(){ return Promise.resolve({data:{session:ses}}); }, getUser:function(){ return Promise.resolve({data:{user:ses.user}}); }, signOut:none, onAuthStateChange:function(){ return {data:{subscription:{unsubscribe:function(){}}}}; } },
    rpc:function(n){ return Promise.resolve({data:n==='is_app_admin'?true:null,error:null}); }, from:from, storage:{from:from}, functions:{invoke:none}, channel:function(){ return ch; }, removeChannel:function(){} }; } };
  localStorage.setItem('greys_emp_id','p1');
})();`;
async function open(browser, file, w) {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } });
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.origin === HOST && u.pathname === "/" + file) return r.fulfill({ contentType: "text/html", body: fs.readFileSync(path.join(REPO, file)) });
    if (/supabase/.test(u.href) && /\.js|@supabase/.test(u.href)) return r.fulfill({ contentType: "text/javascript", body: STUB });
    return r.abort();
  });
  await page.goto(HOST + "/" + file); await page.waitForTimeout(1500);
  return page;
}
const shot = (page, n, sel) => process.env.SHOTS ? page.locator(sel).first().screenshot({ path: path.join(process.env.SHOTS, n + ".png") }) : null;
const same = (n, got, want) => t(n, JSON.stringify(got) === JSON.stringify(want), got);
const cells = (page, sel) => page.locator(sel).evaluateAll((a) => a.map((c) => c.innerText.trim().replace(/\s+/g, " ").toLowerCase()));
(async () => {
  const browser = await chromium.launch(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {});
  console.log("Staff schedule");
  const s = await open(browser, "schedule.html", 1200);
  const g = await cells(s, "#gridBody tr:first-child td:not(.emp)");
  same("grid labels each day", [g[0], g[1], g[2], g[3], g[6]], ["off", "requested off", "requested off", "requested off", "off"]);
  t("part-day request keeps its hours", /^requested off 2/.test(g[5]), g[5]);
  t("the two have different colors", (await s.evaluate(() => { const c = (q) => getComputedStyle(document.querySelector(q)).backgroundColor; return c("#gridBody .cell-off.req") !== c("#gridBody .cell-off:not(.req)"); })));
  const my = await cells(s, "#myWeek .my-main");
  same("my week matches, reason without the marker", [my[0], my[1], my[2], my[3], my[6]], ["off", "requested off", "requested off wedding", "requested off", "off thanks for sat"]);
  await shot(s, "staff-grid", ".grid-wrap"); await shot(s, "staff-myweek", "#myWeek");

  console.log("Manager grid");
  const m = await open(browser, "manager.html", 1300);
  await m.evaluate(() => mtab("scheduling")); await m.waitForTimeout(500);
  const mg = await cells(m, "#sgAll .section-card:first-child tbody tr:first-child td.sg-cell");
  same("grid labels each day", [mg[0], mg[1], mg[2], mg[6]], ["off", "requested off", "requested off", "off"]);
  t("approved request says so", /requested off/.test(mg[3]) && /requested off 2/.test(mg[5]), mg);
  await shot(m, "manager-grid", "#sgAll .section-card");
  const res = await m.evaluate(async () => {
    const out = { calls: [] }, $ = (i) => document.getElementById(i), S = SG.memphis.shifts;
    fn = async (a, p) => { out.calls.push([a, p.kind, p.note, p.start_time]); return { ok: true, data: {} }; };
    openShift("memphis", 1, S[2].date, S[2].id); out.edit = [$("shKindSel").value, $("shNote").value, $("shTimesWrap").style.display];
    await shSave();
    openShift("memphis", 1, S[2].date, S[2].id); $("shKindSel").value = "off"; $("shNote").value = ""; await shSave();
    openShift("memphis", 1, S[0].date); $("shKindSel").value = "reqoff"; shKindUI(); await shSave();
    openShift("memphis", 1, S[1].date, S[1].id); $("shCopyDay").value = S[4].date; await shCopy(); shClose();
    let html = ""; window.open = () => ({ document: { write: (h) => { html += h; }, close() {} } }); printGrid("memphis");
    out.print = [...new DOMParser().parseFromString(html, "text/html").querySelectorAll("tbody tr:first-child td:not(.nm)")].map((c) => c.textContent);
    return out;
  });
  same("edit box opens on Requested off with only the reason", res.edit, ["reqoff", "wedding", "none"]);
  same("saves: keep request, switch to Off, new request, copy", res.calls, [["update-shift", "off", "Requested off: wedding", "00:00"], ["update-shift", "off", "", "00:00"], ["add-shift", "off", "Requested off", "00:00"], ["add-shift", "off", "Requested off", "00:00"]]);
  same("printout labels each day", [0, 1, 2, 3, 6].map((i) => res.print[i]), ["OFF", "REQUESTED OFF", "REQUESTED OFF", "REQUESTED OFF", "OFF"]);
  await browser.close();
  console.log(ok + " passed, " + bad + " failed"); process.exit(bad ? 1 : 0);
})();
