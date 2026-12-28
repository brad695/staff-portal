// wine-orders: the wine order spreadsheet for the dine-in wine list.
//
// HOW IT WORKS
//   Square sales are pulled into wine_daily_sales (glasses + bottles per wine per
//   day) and wine_daily_days (wine flights by colour per day). The page shows
//   them week by week (Sun-Sat) and over any date range.
//   Every Sunday a pg_cron job calls {action:"weekly"}: it pulls the last two
//   weeks of sales (so late edits are caught) and texts the manager a link.
//   The page also pulls any missing days, and today, whenever it opens.
//
//   Inventory: each count is its own row in wine_counts (stamped counted_at).
//     on hand now = latest count
//                 + bottles in orders sent since the count
//                 - bottles used since the count
//     bottles used = bottles + glasses / pours_per_bottle + this wine's share of
//                    the flights (flights x flight_oz / 25.4, split evenly across
//                    the wines picked for that colour that week, wine_weeks)
//   The count's own day only loses the sales rung up after the count.
//   Target = max(min_par, ceil(bottles used per week in the chosen range x buffer)),
//   order  = whole cases to get back to target. The page does this math.
//
//   Sending: the page posts the order lines (cases); each rep is texted only
//   their own lines, or it's marked ordered without texts. A sent order is a
//   wine_runs row (status 'sent') + wine_run_lines (final_cases, final_qty).
//
// AUTH
//   cron: { secret: app_secrets.cc_cron_secret } -> action "weekly" only.
//   everything else: a signed-in portal admin (is_app_admin), same as the console.
//
// Actions: state, sync, sync-catalog, save-count, save-flights, order,
//          resend, delete-order, save-rep, delete-rep, save-item, save-settings, weekly
//
// Secrets used: SQUARE_ACCESS_TOKEN, TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json" } });

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const SQUARE_VERSION = "2025-01-23";
const SQUARE_BASE = "https://connect.squareup.com";
const PAGE_URL = "https://staff.greyscheese.com/wine.html";
const TZ = "America/Chicago";

// Square categories that make up the dine-in wine list (Retail Wine is excluded on purpose).
const WINE_CATEGORY_IDS = [
  "AMOCXSALVCYH6N52ZDPVZWTQ", // Wine
  "EXP6VEBKROIUFJ6ZEOS3KQSQ", // Wine GLS
  "K3ZHA4M5HMDXVB6BCKEEP3F4", // Wine BTL
];
const LOCATIONS = ["memphis", "nashville", "franklin"];

// ---------- Square ----------
async function square(path: string, body?: unknown) {
  const token = Deno.env.get("SQUARE_ACCESS_TOKEN");
  if (!token) throw new Error("SQUARE_ACCESS_TOKEN not set");
  const res = await fetch(SQUARE_BASE + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Square-Version": SQUARE_VERSION },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errs = (data as any)?.errors;
    throw new Error(Array.isArray(errs) ? errs.map((e: any) => e.detail || e.code).join("; ") : `Square ${res.status}`);
  }
  return data as any;
}

async function squareLocationId(slug: string): Promise<string> {
  const data = await square("/v2/locations");
  const loc = (data.locations ?? []).find((l: any) => l.status === "ACTIVE" && String(l.name).toLowerCase().includes(slug));
  if (!loc) throw new Error(`No Square location matches "${slug}"`);
  return loc.id;
}

const GLASS_RE = /\b(glass|gls|pour)\b/i;
const BOTTLE_RE = /\b(bottle|btl|btb)\b/i;
// Mixed drinks and fees that live in the Wine category but aren't bottles we stock by count.
const NOT_WINE_RE = /corkage|sangria|mimosa|bellini|spritz|drink special|flight|gift/i;
type VarInfo = { itemId: string; variantKey: string; unit: "glass" | "bottle" };
// Wine flights ("Wine Flights", "Wine and Cheese Flights"): the variation says the colour.
const FLIGHT_RE = /flight/i;
const FLIGHT_COLORS = ["white", "rose", "red"] as const;
type FlightColor = typeof FLIGHT_COLORS[number];
function flightColor(vn: string): FlightColor | null {
  if (/ros[eé]/i.test(vn)) return "rose";
  if (/\bred\b/i.test(vn)) return "red";
  if (/white/i.test(vn)) return "white";
  return null;
}

// Wine items at a location, with each variation mapped to (item, variant_key, glass|bottle).
async function squareWines(locId: string) {
  const items: any[] = [];
  let cursor: string | undefined;
  do {
    const data = await square("/v2/catalog/search-catalog-items", {
      category_ids: WINE_CATEGORY_IDS,
      enabled_location_ids: [locId],
      limit: 100,
      ...(cursor ? { cursor } : {}),
    });
    items.push(...(data.items ?? []));
    cursor = data.cursor;
  } while (cursor);

  const varMap: Record<string, VarInfo> = {};
  const flightMap: Record<string, FlightColor> = {};
  const wines: { square_item_id: string; variant_key: string; square_name: string }[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    if (it.is_deleted) continue;
    const name = String(it.item_data?.name ?? "").trim();
    if (FLIGHT_RE.test(name)) {
      for (const v of it.item_data?.variations ?? []) {
        const c = flightColor(String(v.item_variation_data?.name ?? ""));
        if (c) flightMap[v.id] = c;
      }
      continue;
    }
    if (NOT_WINE_RE.test(name)) continue;
    const vars: any[] = it.item_data?.variations ?? [];
    for (const v of vars) {
      const vn = String(v.item_variation_data?.name ?? "").trim();
      if (/per lb/i.test(vn)) continue;
      // "Glass"/"Bottle"/"Regular" = the item itself. Anything else names its own wine,
      // e.g. Quadrum: "White" (glass) + "White Bottle" (bottle) -> one wine "Quadrum - White".
      const key = /^regular$/i.test(vn) ? "" : vn.replace(/\b(glass|gls|pour|bottle|btl|btb)\b/gi, "").replace(/\s+/g, " ").trim();
      const unit: "glass" | "bottle" = BOTTLE_RE.test(vn) || (!GLASS_RE.test(vn) && vars.length === 1 && BOTTLE_RE.test(name)) ? "bottle" : "glass";
      varMap[v.id] = { itemId: it.id, variantKey: key, unit };
      const k = it.id + "|" + key;
      if (!seen.has(k)) {
        seen.add(k);
        wines.push({ square_item_id: it.id, variant_key: key, square_name: key ? `${name} - ${key}` : name });
      }
    }
  }
  return { wines, varMap, flightMap };
}

function guessKind(n: string): string {
  const s = n.toLowerCase();
  if (/quadrum|house/.test(s)) return "house";
  if (/sparkl|bubbl|brut|cava|prosecco|champagne|cr[eé]mant|blanc de noir|petit royal|p[eé]t-?nat/.test(s)) return "bubbles";
  if (/ros[eé]/.test(s)) return "rose";
  if (/chardonnay|sauvignon blanc|aligot|malvasia|grillo|riesling|pinot gri|white|blanc|muscadet|vermentino|chenin|albari/.test(s)) return "white";
  if (/pinot noir|cabernet|syrah|merlot|mondeuse|montepulciano|red|rosso|tempranillo|malbec|zin|gamay|sangiovese|nebbiolo|grenache/.test(s)) return "red";
  return "other";
}

async function syncCatalog(slug: string, wines: { square_item_id: string; variant_key: string; square_name: string }[]) {
  const { data: existing } = await admin.from("wine_items").select("id,square_item_id,variant_key,square_name").eq("location", slug);
  const nameOf = new Map<any, any>((existing ?? []).map((r: any) => [r.square_item_id + "|" + r.variant_key, r.square_name]));
  const have = new Set(nameOf.keys());
  let added = 0;
  for (const w of wines) {
    const key = w.square_item_id + "|" + w.variant_key;
    if (have.has(key)) {
      if (nameOf.get(key) === w.square_name) continue;
      await admin.from("wine_items").update({ square_name: w.square_name })
        .eq("location", slug).eq("square_item_id", w.square_item_id).eq("variant_key", w.variant_key);
    } else {
      // new wines start off the sheet; a sale (or the manager) switches them on
      await admin.from("wine_items").insert({ location: slug, ...w, name: w.square_name, kind: guessKind(w.square_name), active: false });
      added++;
    }
  }
  return { found: wines.length, added };
}

// ---------- dates (Central) ----------
const addDays = (iso: string, n: number) => {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
function chicagoMidnight(iso: string): string {
  // offset at noon that day ("GMT-6" / "GMT-5")
  const part = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "shortOffset" })
    .formatToParts(new Date(iso + "T18:00:00Z")).find((p) => p.type === "timeZoneName")?.value ?? "GMT-6";
  const m = part.match(/GMT([+-])(\d+)/);
  const off = m ? `${m[1]}${m[2].padStart(2, "0")}:00` : "-06:00";
  return `${iso}T00:00:00${off}`;
}
const chicagoDay = (t: number | string | Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
const sundayOf = (iso: string) => addDays(iso, -new Date(iso + "T12:00:00Z").getUTCDay());
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);
const isISO = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

// ---------- sales: pull Square into daily rows ----------
const r2 = (v: number) => Math.round(v * 100) / 100;
const num = (v: any) => (v === "" || v == null || isNaN(Number(v)) ? null : Number(v));
const MAX_SYNC_DAYS = 120;

type Tally = Record<string, { glasses: number; bottles: number }>;
type Flights = Record<FlightColor, number>;
const noFlights = (): Flights => ({ white: 0, rose: 0, red: 0 });

async function syncSales(slug: string, start: string, end: string) {
  const today = chicagoDay(Date.now());
  if (end > today) end = today;
  if (start > end) return { days: 0, orders: 0 };
  if (daysBetween(start, end) > MAX_SYNC_DAYS) start = addDays(end, -MAX_SYNC_DAYS);

  const locId = await squareLocationId(slug);
  const sq = await squareWines(locId);
  await syncCatalog(slug, sq.wines);
  const { varMap, flightMap } = sq;
  const { data: items } = await admin.from("wine_items").select("id,square_item_id,variant_key,active,auto_off").eq("location", slug);
  const idOf = new Map<any, any>((items ?? []).map((w: any) => [w.square_item_id + "|" + w.variant_key, w]));

  // every day in the range gets a row, even with no sales, so it counts as pulled
  const perDay: Record<string, { tally: Tally; flights: Flights; orders: number; lines: { at: number; cat: string; qty: number }[] }> = {};
  for (let d = start; d <= end; d = addDays(d, 1)) perDay[d] = { tally: {}, flights: noFlights(), orders: 0, lines: [] };
  const add1 = (T: Tally, F: Flights, cat: string | undefined, qty: number) => {
    if (!cat || !qty) return;
    if (flightMap[cat]) { F[flightMap[cat]] += qty; return; }
    const v = varMap[cat];
    if (!v) return;
    const k = v.itemId + "|" + v.variantKey;
    T[k] ??= { glasses: 0, bottles: 0 };
    if (v.unit === "bottle") T[k].bottles += qty; else T[k].glasses += qty;
  };

  let cursor: string | undefined, orders = 0;
  do {
    const data = await square("/v2/orders/search", {
      location_ids: [locId],
      limit: 500,
      ...(cursor ? { cursor } : {}),
      query: {
        filter: {
          state_filter: { states: ["COMPLETED"] },
          date_time_filter: { closed_at: { start_at: chicagoMidnight(start), end_at: chicagoMidnight(addDays(end, 1)) } },
        },
        sort: { sort_field: "CLOSED_AT", sort_order: "ASC" },
      },
    });
    for (const o of data.orders ?? []) {
      const at = Date.parse(o.closed_at ?? o.created_at ?? "") || 0;
      const day = perDay[chicagoDay(at)];
      if (!day) continue;
      orders++; day.orders++;
      const push = (cat: string | undefined, qty: number) => {
        add1(day.tally, day.flights, cat, qty);
        if (cat && qty && (flightMap[cat] || varMap[cat])) day.lines.push({ at, cat, qty });
      };
      for (const li of o.line_items ?? []) push(li.catalog_object_id, Number(li.quantity) || 0);
      for (const r of o.returns ?? []) for (const li of r.return_line_items ?? []) push(li.catalog_object_id, -(Number(li.quantity) || 0));
    }
    cursor = data.cursor;
  } while (cursor);

  // write: replace the range
  await admin.from("wine_daily_sales").delete().eq("location", slug).gte("day", start).lte("day", end);
  const rows: any[] = [], wake = new Set<number>();
  for (const [day, v] of Object.entries(perDay)) {
    for (const [k, t] of Object.entries(v.tally)) {
      const w: any = idOf.get(k);
      if (!w || (!t.glasses && !t.bottles)) continue;
      rows.push({ location: slug, day, wine_id: w.id, glasses: r2(t.glasses), bottles: r2(t.bottles) });
      if (!w.active && !w.auto_off && (t.glasses > 0 || t.bottles > 0)) wake.add(w.id); // sold -> belongs on the sheet
    }
  }
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await admin.from("wine_daily_sales").upsert(rows.slice(i, i + 500), { onConflict: "location,day,wine_id" });
    if (error) throw new Error(error.message);
  }
  const dayRows = Object.entries(perDay).map(([day, v]) => ({ location: slug, day, flights: v.flights, orders: v.orders, synced_at: new Date().toISOString() }));
  const { error: e2 } = await admin.from("wine_daily_days").upsert(dayRows, { onConflict: "location,day" });
  if (e2) throw new Error(e2.message);
  if (wake.size) await admin.from("wine_items").update({ active: true }).in("id", [...wake]);

  // counts taken on a pulled day: what sold that day after the count
  const { data: counts } = await admin.from("wine_counts").select("id,wine_id,counted_at").eq("location", slug)
    .gte("counted_at", chicagoMidnight(start)).lt("counted_at", chicagoMidnight(addDays(end, 1)));
  const wineKey = new Map<any, any>((items ?? []).map((w: any) => [w.id, w.square_item_id + "|" + w.variant_key]));
  for (const c of counts ?? []) {
    const day = perDay[chicagoDay(c.counted_at)];
    if (!day) continue;
    const cut = Date.parse(c.counted_at), T: Tally = {}, F = noFlights();
    for (const l of day.lines) if (l.at > cut) add1(T, F, l.cat, l.qty);
    const t = T[wineKey.get(c.wine_id) ?? ""] ?? { glasses: 0, bottles: 0 };
    await admin.from("wine_counts").update({ after_glasses: r2(t.glasses), after_bottles: r2(t.bottles), after_flights: F }).eq("id", c.id);
  }
  return { start, end, days: dayRows.length, orders, woke: wake.size };
}

// Days in [start, end] that have never been pulled (today always counts as missing).
async function missingDays(slug: string, start: string, end: string) {
  const { data } = await admin.from("wine_daily_days").select("day").eq("location", slug).gte("day", start).lte("day", end);
  const have = new Set((data ?? []).map((r: any) => r.day));
  const today = chicagoDay(Date.now());
  const out: string[] = [];
  for (let d = start; d <= end && d <= today; d = addDays(d, 1)) if (!have.has(d) || d === today) out.push(d);
  return out;
}

// ---------- SMS ----------
function e164(p: unknown): string {
  const raw = String(p ?? "").trim();
  const d = raw.replace(/\D/g, "");
  if (raw.startsWith("+")) return /^\d{8,15}$/.test(d) ? "+" + d : "";
  if (d.length === 10) return "+1" + d;
  if (d.length === 11 && d.startsWith("1")) return "+" + d;
  return "";
}
async function sendSMS(to: string, body: string): Promise<{ ok: boolean; error: string; phone: string }> {
  const sid = Deno.env.get("TWILIO_ACCOUNT_SID") ?? "", tok = Deno.env.get("TWILIO_AUTH_TOKEN") ?? "", from = Deno.env.get("TWILIO_FROM") ?? "";
  const phone = e164(to);
  if (!phone) return { ok: false, error: "bad phone number", phone: to };
  if (!sid || !tok || !from) return { ok: false, error: "Twilio not configured", phone };
  const params = new URLSearchParams({ To: phone, Body: body.slice(0, 1500) });
  if (/^MG[0-9a-fA-F]{32}$/.test(from)) params.set("MessagingServiceSid", from); else params.set("From", from);
  try {
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: { Authorization: "Basic " + btoa(`${sid}:${tok}`), "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    if (r.ok) return { ok: true, error: "", phone };
    const d = await r.json().catch(() => ({}));
    return { ok: false, error: String((d as any).message || r.status), phone };
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message ?? e), phone };
  }
}

// ---------- orders ----------
// Orders go out in whole cases (per-wine case_size).
const caseSize = (w: any) => Math.max(1, Number(w?.case_size) || 12);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const mdy = (iso: string) => { const [, m, d] = iso.split("-"); return `${Number(m)}/${Number(d)}`; };

// The rep text. Manager can change it in Settings (wine_settings.sms_template / sms_line);
// blank = these defaults. {placeholders} are filled per rep / per wine.
const DEFAULT_SMS = "Hi {rep}, wine order for {shop}:\n{order}\nPlease confirm & let me know delivery day. Thanks! – {sign}";
const fill = (t: string, v: Record<string, unknown>) => t.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m));

// lines: [{wine_id, cases, used_wk?, target?, on_hand?}] from the page
async function orderMessages(slug: string, lines: any[]) {
  const [{ data: items }, { data: reps }, { data: settings }] = await Promise.all([
    admin.from("wine_items").select("*").eq("location", slug),
    admin.from("wine_reps").select("*"),
    admin.from("wine_settings").select("*").eq("location", slug).maybeSingle(),
  ]);
  const wineById = new Map<any, any>((items ?? []).map((w: any) => [w.id, w]));
  const repById = new Map<any, any>((reps ?? []).map((r: any) => [r.id, r]));
  const byRep = new Map<number, { wine: any; qty: number }[]>();
  const unassigned: string[] = [];
  const clean: { wine: any; cases: number; l: any }[] = [];
  for (const l of lines) {
    const w = wineById.get(Number(l.wine_id));
    const cases = Math.max(0, Math.round(Number(l.cases) || 0));
    if (!w || !cases) continue;
    clean.push({ wine: w, cases, l });
    if (!w.rep_id || !repById.get(w.rep_id)?.active) { unassigned.push(w.name); continue; }
    if (!byRep.has(w.rep_id)) byRep.set(w.rep_id, []);
    byRep.get(w.rep_id)!.push({ wine: w, qty: cases });
  }
  const shop = `GREYS ${cap(slug)}`;
  const tpl = String(settings?.sms_template || "").trim() || DEFAULT_SMS;
  const lineTpl = String(settings?.sms_line || "").trim();
  const messages = [...byRep.entries()].map(([repId, rows]) => {
    const rep = repById.get(repId);
    const list = rows.map((r) => {
      const cs = caseSize(r.wine);
      if (!lineTpl) return cs === 1 ? `• ${r.qty} btl ${r.wine.name}` : `• ${r.qty} cs ${r.wine.name} (${r.qty * cs} btl)`;
      return fill(lineTpl, { wine: r.wine.name, cases: r.qty, bottles: r.qty * cs, case_size: cs });
    }).join("\n");
    const body = fill(tpl, {
      rep: String(rep.name).split(" ")[0], rep_full: rep.name, company: rep.company || "", shop, order: list,
      cases: rows.reduce((t, r) => t + r.qty, 0), sign: settings?.sign_off || "GREYS",
    }).trim();
    return { rep_id: repId, rep: rep.name, phone: rep.phone, body, lines: rows.length };
  });
  return { messages, unassigned, clean };
}

async function placeOrder(slug: string, b: any, by: string) {
  const mode = String(b.mode ?? "preview"); // preview | send | mark
  const { messages, unassigned, clean } = await orderMessages(slug, Array.isArray(b.lines) ? b.lines : []);
  if (mode === "preview") return { preview: messages, unassigned };
  if (!clean.length) throw new Error("Nothing to order.");
  const today = chicagoDay(Date.now());
  const ps = isISO(b.range?.start) ? b.range.start : today, pe = isISO(b.range?.end) ? b.range.end : today;
  const { data: run, error } = await admin.from("wine_runs").insert({
    location: slug, period_start: ps, period_end: pe, status: "sent",
    approved_at: new Date().toISOString(), approved_by: by, refreshed_at: new Date().toISOString(),
  }).select().single();
  if (error) throw new Error(error.message);
  const rows = clean.map(({ wine, cases, l }) => ({
    run_id: run.id, wine_id: wine.id, order_qty: cases, final_cases: cases, final_qty: cases * caseSize(wine), rep_id: wine.rep_id ?? null,
    sold_equiv: r2(Number(l.used_wk) || 0), target: Math.round(Number(l.target) || 0), est_on_hand: num(l.on_hand),
  }));
  const { error: e2 } = await admin.from("wine_run_lines").insert(rows);
  if (e2) { await admin.from("wine_runs").delete().eq("id", run.id); throw new Error(e2.message); }
  if (mode !== "send") return { run_id: run.id, sent: [], unassigned };
  const results = [];
  for (const m of messages) {
    const r = await sendSMS(m.phone, m.body);
    await admin.from("wine_sms").insert({ run_id: run.id, rep_id: m.rep_id, to_phone: r.phone, body: m.body, ok: r.ok, error: r.error });
    results.push({ rep: m.rep, ok: r.ok, error: r.error });
  }
  return { run_id: run.id, sent: results, unassigned };
}

// Send again any rep texts of an order that failed.
async function resend(runId: number) {
  const { data: sms } = await admin.from("wine_sms").select("*").eq("run_id", runId).order("sent_at");
  const last = new Map<number, any>();
  for (const m of sms ?? []) last.set(m.rep_id, m);
  const { data: reps } = await admin.from("wine_reps").select("*");
  const repById = new Map<any, any>((reps ?? []).map((r: any) => [r.id, r]));
  const out = [];
  for (const m of last.values()) {
    if (m.ok) continue;
    const rep = repById.get(m.rep_id);
    const r = await sendSMS(rep?.phone ?? m.to_phone, m.body);
    await admin.from("wine_sms").insert({ run_id: runId, rep_id: m.rep_id, to_phone: r.phone, body: m.body, ok: r.ok, error: r.error });
    out.push({ rep: rep?.name ?? m.to_phone, ok: r.ok, error: r.error });
  }
  return { sent: out };
}

// ---------- state ----------
async function all(q: () => any) {
  const out: any[] = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await q().range(i, i + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

async function state(slug: string, from?: string) {
  const today = chicagoDay(Date.now());
  const [{ data: settings }, { data: reps }, { data: items }, counts, { data: weeks }] = await Promise.all([
    admin.from("wine_settings").select("*").eq("location", slug).maybeSingle(),
    admin.from("wine_reps").select("*").order("name"),
    admin.from("wine_items").select("*").eq("location", slug).order("sort").order("name"),
    all(() => admin.from("wine_counts").select("*").eq("location", slug).order("counted_at", { ascending: false })),
    admin.from("wine_weeks").select("*").eq("location", slug).order("week_start"),
  ]);
  // latest count per wine (plus the one before, to show what changed)
  const latest: Record<number, any> = {}, prev: Record<number, any> = {};
  for (const c of counts) { if (!latest[c.wine_id]) latest[c.wine_id] = c; else if (!prev[c.wine_id]) prev[c.wine_id] = c; }
  // daily sales back far enough for the week columns, the range, and every count
  let since = isISO(from) ? from! : addDays(sundayOf(today), -7 * 8);
  for (const c of Object.values(latest)) { const d = chicagoDay(c.counted_at); if (d < since) since = d; }
  const [daily, days, { data: runs }] = await Promise.all([
    all(() => admin.from("wine_daily_sales").select("day,wine_id,glasses,bottles").eq("location", slug).gte("day", since).order("day")),
    all(() => admin.from("wine_daily_days").select("day,flights,orders,synced_at").eq("location", slug).gte("day", since).order("day")),
    admin.from("wine_runs").select("*").eq("location", slug).eq("status", "sent").order("approved_at", { ascending: false }).limit(30),
  ]);
  const runIds = (runs ?? []).map((r: any) => r.id);
  const [{ data: orderLines }, { data: sms }] = runIds.length
    ? await Promise.all([
      admin.from("wine_run_lines").select("run_id,wine_id,final_cases,final_qty,rep_id").in("run_id", runIds),
      admin.from("wine_sms").select("run_id,rep_id,to_phone,ok,error,sent_at").in("run_id", runIds).order("sent_at"),
    ])
    : [{ data: [] }, { data: [] }];
  return {
    today, since, settings, reps, items, weeks: weeks ?? [],
    counts: Object.values(latest), prev_counts: Object.values(prev),
    daily, days, orders: runs ?? [], order_lines: orderLines ?? [], sms: sms ?? [],
  };
}

// ---------- auth ----------
async function adminEmail(req: Request): Promise<string | null> {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!jwt || jwt.startsWith("sb_publishable_")) return null;
  const asUser = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: `Bearer ${jwt}` } } });
  const { data: u } = await asUser.auth.getUser();
  if (!u?.user) return null;
  const { data: ok } = await asUser.rpc("is_app_admin");
  return ok ? (u.user.email ?? "admin") : null;
}
async function cronOk(secret: unknown): Promise<boolean> {
  if (!secret) return false;
  const { data } = await admin.from("app_secrets").select("value").eq("name", "cc_cron_secret").maybeSingle();
  return !!data?.value && data.value === String(secret);
}

const pick = (o: any, keys: string[]) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let b: any;
  try { b = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const action = String(b.action ?? "");
  const loc = LOCATIONS.includes(String(b.location)) ? String(b.location) : "memphis";

  try {
    if (action === "weekly") {
      if (!(await cronOk(b.secret))) return json({ error: "Forbidden" }, 403);
      // Sunday: pull the last two full weeks (Sun-Sat) so late edits and refunds are caught.
      const today = chicagoDay(Date.now());
      const end = addDays(sundayOf(today), -1), start = addDays(end, -13);
      const out: any[] = [];
      for (const slug of LOCATIONS) {
        const { count } = await admin.from("wine_items").select("id", { count: "exact", head: true }).eq("location", slug);
        if (!count && slug !== "memphis") continue; // Memphis always runs; others once set up
        try {
          const r = await syncSales(slug, start, end);
          const { data: s } = await admin.from("wine_settings").select("notify_phone").eq("location", slug).maybeSingle();
          let texted = false;
          if (s?.notify_phone) {
            const t = await sendSMS(s.notify_phone,
              `🍷 Wine sales are in for GREYS ${cap(slug)} (week of ${mdy(addDays(end, -6))}–${mdy(end)}). Check the order: ${PAGE_URL}?loc=${slug}`);
            texted = t.ok;
          }
          out.push({ slug, ...r, texted });
        } catch (e) {
          out.push({ slug, error: String((e as Error)?.message ?? e) });
        }
      }
      return json({ ok: true, out });
    }

    const who = await adminEmail(req);
    if (!who) return json({ error: "Not authorized — sign in on the manager console first." }, 403);

    switch (action) {
      case "state":
        return json(await state(loc, b.from));
      case "sync": {
        // {start, end}: pull those days; {missing:true}: only days never pulled (+ today)
        const today = chicagoDay(Date.now());
        let start = isISO(b.start) ? String(b.start) : today, end = isISO(b.end) ? String(b.end) : today;
        if (start > end) [start, end] = [end, start];
        if (b.missing) {
          const miss = await missingDays(loc, start, end);
          if (!miss.length) return json({ days: 0, orders: 0 });
          start = miss[0]; end = miss[miss.length - 1];
        }
        return json(await syncSales(loc, start, end));
      }
      case "sync-catalog": {
        const locId = await squareLocationId(loc);
        return json(await syncCatalog(loc, (await squareWines(locId)).wines));
      }
      case "save-count": {
        const wid = Number(b.wine_id), qty = num(b.qty);
        if (!wid || qty == null || qty < 0) return json({ error: "Type a count (0 or more)." }, 400);
        // a fix within 30 minutes replaces the last count instead of adding another
        const { data: last } = await admin.from("wine_counts").select("id,counted_at").eq("location", loc).eq("wine_id", wid)
          .order("counted_at", { ascending: false }).limit(1).maybeSingle();
        if (last && Date.now() - Date.parse(last.counted_at) < 30 * 60000) {
          await admin.from("wine_counts").update({ qty, counted_by: who }).eq("id", last.id);
        } else {
          const { error } = await admin.from("wine_counts").insert({ location: loc, wine_id: wid, qty, counted_by: who });
          if (error) return json({ error: error.message }, 500);
        }
        const { data: c } = await admin.from("wine_counts").select("*").eq("location", loc).eq("wine_id", wid)
          .order("counted_at", { ascending: false }).limit(1).maybeSingle();
        return json({ ok: true, count: c });
      }
      case "save-flights": {
        const ws = isISO(b.week_start) ? sundayOf(String(b.week_start)) : sundayOf(chicagoDay(Date.now()));
        const fw: Record<string, number[]> = {};
        for (const c of FLIGHT_COLORS) fw[c] = (Array.isArray(b.flight_wines?.[c]) ? b.flight_wines[c] : []).map(Number).filter(Boolean).slice(0, 8);
        const { error } = await admin.from("wine_weeks").upsert({ location: loc, week_start: ws, flight_wines: fw }, { onConflict: "location,week_start" });
        if (error) return json({ error: error.message }, 500);
        return json({ ok: true, week_start: ws });
      }
      case "order":
        return json(await placeOrder(loc, b, who));
      case "resend":
        return json(await resend(Number(b.run_id)));
      case "delete-order": {
        await admin.from("wine_runs").delete().eq("id", Number(b.run_id)).eq("location", loc).eq("status", "sent");
        return json({ ok: true });
      }
      case "save-rep": {
        const row = { name: String(b.rep?.name ?? "").trim(), company: String(b.rep?.company ?? "").trim(), phone: e164(b.rep?.phone) || String(b.rep?.phone ?? "").trim(), active: b.rep?.active !== false };
        if (!row.name) return json({ error: "Rep needs a name" }, 400);
        if (!e164(row.phone)) return json({ error: "That phone number doesn't look right — use 10 digits." }, 400);
        const q = b.rep?.id ? admin.from("wine_reps").update(row).eq("id", Number(b.rep.id)) : admin.from("wine_reps").insert(row);
        const { error } = await q;
        if (error) return json({ error: error.message }, 500);
        return json({ ok: true });
      }
      case "delete-rep": {
        await admin.from("wine_reps").delete().eq("id", Number(b.id));
        return json({ ok: true });
      }
      case "save-item": {
        const patch = pick(b.item ?? {}, ["name", "kind", "rep_id", "pours_per_bottle", "min_par", "case_size", "unit_cost", "active", "sort"]);
        if ("active" in patch) { patch.active = patch.active === true; patch.auto_off = !patch.active; }
        if ("rep_id" in patch) patch.rep_id = patch.rep_id ? Number(patch.rep_id) : null;
        for (const k of ["pours_per_bottle", "min_par", "case_size", "sort"]) if (k in patch) patch[k] = Number(patch[k]) || (k === "pours_per_bottle" ? 5 : k === "case_size" ? 12 : 0);
        if ("unit_cost" in patch) patch.unit_cost = patch.unit_cost === "" || patch.unit_cost == null ? null : Number(patch.unit_cost);
        const { error } = await admin.from("wine_items").update(patch).eq("id", Number(b.item?.id));
        if (error) return json({ error: error.message }, 500);
        return json({ ok: true });
      }
      case "save-settings": {
        const s = b.settings ?? {};
        const row: any = { location: loc, updated_at: new Date().toISOString() };
        if ("buffer" in s) row.buffer = Math.min(4, Math.max(0.5, Number(s.buffer) || 1.25));
        if ("notify_phone" in s) row.notify_phone = s.notify_phone ? (e164(s.notify_phone) || "") : "";
        if ("sign_off" in s) row.sign_off = String(s.sign_off ?? "").slice(0, 60);
        if ("flight_oz" in s) row.flight_oz = Math.min(12, Math.max(1, Number(s.flight_oz) || 6));
        if ("sms_template" in s) row.sms_template = String(s.sms_template ?? "").slice(0, 1000);
        if ("sms_line" in s) row.sms_line = String(s.sms_line ?? "").replace(/[\r\n]+/g, " ").slice(0, 200);
        const { error } = await admin.from("wine_settings").upsert(row);
        if (error) return json({ error: error.message }, 500);
        return json({ ok: true });
      }
      default:
        return json({ error: `Unknown action "${action}"` }, 400);
    }
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
