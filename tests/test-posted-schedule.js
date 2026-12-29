/*
 * 📣 Staff pages show only the PUBLISHED schedule, 2026-12-29: schedule.html and the home Schedule tile read
 * portal_posted_shifts and never portal_shifts (the manager's working copy). Supabase is stubbed.
 * Run: NODE_PATH=$(npm root -g) node tests/test-posted-schedule.js   (PW_CHROME=path, SHOTS=dir)
 */
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const REPO = path.join(__dirname, ".."), HOST = "https://portal.test";
let ok = 0, bad = 0;
const t = (n, c, x) => { if (c) { ok++; console.log("  ✓ " + n); } else { bad++; console.log("  ✗ " + n + (x !== undefined ? "  -> " + JSON.stringify(x) : "")); } };
const STUB = (posted) => `(function(){
  var d=new Date(), p=function(n){ return String(n).padStart(2,'0'); }, today=d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());
  var sh=function(id,e,s,n){ return { id:id, employee_id:e, date:today, start_time:s, end_time:n, role:'', note:'', location:'memphis', kind:'shift' }; };
  var T={ portal_employees:[{id:1,name:'Posted Pat',login_id:'p1',location:'memphis',active:true},{id:2,name:'Draft Dana',login_id:'d1',location:'memphis',active:true}],
    portal_posted_shifts:${posted} ? [sh(1,1,'09:00:00','23:58:00'), sh(null,1,'06:00:00','07:00:00')] : [],
    portal_publishes:${posted} ? [{id:1}] : [],
    portal_shifts:[sh(1,1,'13:00:00','23:59:00'), sh(3,2,'13:00:00','23:59:00')] };
  window.READ=[];
  function from(n){ window.READ.push(n); var b=new Proxy({},{ get:function(_,k){
    if(k==='then') return function(a,r){ return Promise.resolve({data:T[n]||[],error:null,count:0}).then(a,r); };
    return function(){ return b; }; } }); return b; }
  var none=function(){ return Promise.resolve({data:null,error:null}); };
  var ch={ on:function(){ return ch; }, subscribe:function(){ return ch; } };
  var c={ auth:{ getSession:function(){ return Promise.resolve({data:{session:null}}); }, getUser:none, signOut:none, onAuthStateChange:function(){ return {data:{subscription:{unsubscribe:function(){}}}}; } },
    rpc:none, from:from, storage:{from:from}, functions:{invoke:none}, channel:function(){ return ch; }, removeChannel:function(){} };
  window.supabase={ createClient:function(){ return c; } };
  localStorage.setItem('greys_emp_id','p1');
})();`;
async function open(browser, file, posted) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.origin === HOST) return r.fulfill({ contentType: "text/html", body: fs.readFileSync(path.join(REPO, file)) });
    if (/supabase/.test(u.href) && /\.js|@supabase/.test(u.href)) return r.fulfill({ contentType: "text/javascript", body: STUB(posted) });
    return r.abort();
  });
  await page.goto(HOST + "/" + file); await page.waitForTimeout(1500);
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, file + "-" + posted + ".png"), fullPage: true });
  return page;
}
(async () => {
  const browser = await chromium.launch(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {});
  for (const posted of [true, false]) {
    console.log(posted ? "Published week, then edited by a manager" : "Week never published");
    const s = await open(browser, "schedule.html", posted);
    const my = await s.locator("#myWeek").innerText(), grid = await s.locator("#gridBody").innerText();
    t("schedule page never reads the working copy", !(await s.evaluate(() => READ)).includes("portal_shifts"));
    if (posted) {
      t("shows the posted time", /9/.test(my) && /9/.test(grid), my);
      t("hides the edited time and added shift", !/11:59/.test(my + grid), grid);
      t("Swap only on shifts that can be swapped", (await s.locator("#myWeek .sw-btn").count()) === 1);
    } else t("says it isn't posted yet", /hasn't been posted/.test(my) && /hasn't been posted/.test(grid), my + grid);
    const h = await open(browser, "index.html", posted);
    const tile = await h.locator("#tile-myshifts").textContent();
    t("home tile never reads the working copy", (await h.evaluate(() => READ)).includes("portal_posted_shifts") && !(await h.evaluate(() => READ)).includes("portal_shifts"));
    t(posted ? "home tile shows only the posted person" : "home tile says nothing is posted", posted ? /Pat|Posted/.test(tile) && !/Dana|Draft/.test(tile) : /No shifts posted yet/.test(tile), tile);
  }
  await browser.close();
  console.log(ok + " passed, " + bad + " failed"); process.exit(bad ? 1 : 0);
})();
