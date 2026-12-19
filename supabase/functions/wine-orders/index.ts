// wine-orders: weekly wine order sheet for the dine-in wine list.
//
// HOW IT WORKS (running inventory — no weekly count)
//   Every Tuesday a pg_cron job calls {action:"weekly"}. For each location that
//   has wines set up it:
//     1. syncs the Square "Wine" category (Wine / Wine GLS / Wine BTL — never
//        Retail Wine) into wine_items,
//     2. sums last week's sales (Tue 00:00 -> Mon 23:59, Central) from completed
//        Square orders, minus returns: glasses and bottles per wine, plus wine
//        flights by colour (white / rosé / red),
//     3. carries inventory forward from the previous week:
//          start   = last week's on hand (count if one was entered, else the
//                    estimate) + what last week's order brought in (final_qty)
//          on hand = start - bottles used, where bottles used =
//                    bottles + glasses / pours_per_bottle + this wine's share of
//                    the flights (flights x oz_per_flight / bottle_oz, split
//                    evenly across the wines the manager says were poured)
//          target  = max(min_par, ceil(bottles used * buffer))
//          order   = whole cases: ceil((target - on hand) / case_size), 0 if nothing short
//   A count is stamped (counted_at). When a week starts from a count taken partway
//   through it, only the sales after the count come off (the full week still sets
//   the target), so a mid-week count isn't double-counted.
//     4. saves it as a draft run and texts the location's notify_phone a link.
//   A wine with no history yet (first week, or newly added) needs one count to
//   start; after that counting is optional and only corrects drift.
//   The manager reviews on wine.html, can override any order qty, then texts the
//   reps (each rep gets ONLY their own lines) or marks it ordered without texts.
//
// AUTH
//   cron: { secret: app_secrets.cc_cron_secret } -> action "weekly" only.
//   everything else: a signed-in portal admin (is_app_admin), same as the console.
//
// Actions: state, sync-catalog, build-run, save-lines, save-flights, approve,
//          mark-ordered, save-rep, delete-rep, save-item, save-settings, weekly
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

async function syncCatalog(slug: string) {
  const locId = await squareLocationId(slug);
  const { wines } = await squareWines(locId);
  const { data: existing } = await admin.from("wine_items").select("id,square_item_id,variant_key").eq("location", slug);
  const have = new Set((existing ?? []).map((r: any) => r.square_item_id + "|" + r.variant_key));
  let added = 0;
  for (const w of wines) {
    const key = w.square_item_id + "|" + w.variant_key;
    if (have.has(key)) {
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
function chicagoToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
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
// The Tue-Mon week that ended before the most recent Tuesday (today included).
function lastWeek(): { start: string; end: string } {
  const today = chicagoToday();
  const dow = new Date(today + "T12:00:00Z").getUTCDay(); // 0 Sun .. 2 Tue
  const thisTue = addDays(today, -((dow - 2 + 7) % 7));
  return { start: addDays(thisTue, -7), end: addDays(thisTue, -1) };
}

// ---------- sales ----------
async function salesFor(slug: string, start: string, end: string, cutoff?: string | null) {
  const locId = await squareLocationId(slug);
  const { varMap, flightMap } = await squareWines(locId);
  const tally: Record<string, { glasses: number; bottles: number }> = {};
  const flights: Record<FlightColor, number> = { white: 0, rose: 0, red: 0 };
  // the same, only for orders closed after the count (cutoff)
  const tallySince: Record<string, { glasses: number; bottles: number }> = {};
  const flightsSince: Record<FlightColor, number> = { white: 0, rose: 0, red: 0 };
  const cut = cutoff ? Date.parse(cutoff) : NaN;
  const add1 = (T: typeof tally, F: typeof flights, catId: string | undefined, qty: number) => {
    if (catId && flightMap[catId]) { F[flightMap[catId]] += qty; return; }
    const v = catId ? varMap[catId] : undefined;
    if (!v || !qty) return;
    const k = v.itemId + "|" + v.variantKey;
    T[k] ??= { glasses: 0, bottles: 0 };
    if (v.unit === "bottle") T[k].bottles += qty; else T[k].glasses += qty;
  };
  let closedAt = 0;
  const add = (catId: string | undefined, qty: number) => {
    add1(tally, flights, catId, qty);
    if (!isNaN(cut) && closedAt >= cut) add1(tallySince, flightsSince, catId, qty);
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
      orders++;
      closedAt = Date.parse(o.closed_at ?? o.created_at ?? "") || 0;
      for (const li of o.line_items ?? []) add(li.catalog_object_id, Number(li.quantity) || 0);
      for (const r of o.returns ?? []) for (const li of r.return_line_items ?? []) add(li.catalog_object_id, -(Number(li.quantity) || 0));
    }
    cursor = data.cursor;
  } while (cursor);
  return { tally, flights, tallySince, flightsSince, orders };
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const num = (v: any) => (v === "" || v == null || isNaN(Number(v)) ? null : Number(v));
const BOTTLE_OZ = 25.4;

async function buildRun(slug: string, period?: { start: string; end: string }) {
  const p = period ?? lastWeek();
  await syncCatalog(slug);
  // If last week's sheet was counted partway through this week, only sales after that count come off.
  const { data: prevRun0 } = await admin.from("wine_runs").select("id").eq("location", slug)
    .lt("period_start", p.start).order("period_start", { ascending: false }).limit(1).maybeSingle();
  let cutoff: string | null = null;
  if (prevRun0) {
    const { data: c } = await admin.from("wine_run_lines").select("counted_at").eq("run_id", prevRun0.id)
      .not("on_hand", "is", null).not("counted_at", "is", null).order("counted_at", { ascending: false }).limit(1).maybeSingle();
    const t = c?.counted_at ? Date.parse(c.counted_at) : NaN;
    if (!isNaN(t) && t > Date.parse(chicagoMidnight(p.start)) && t < Date.parse(chicagoMidnight(addDays(p.end, 1)))) cutoff = new Date(t).toISOString();
  }
  const { tally, flights, tallySince, flightsSince, orders } = await salesFor(slug, p.start, p.end, cutoff);
  // anything that sold last week belongs on the sheet
  const { data: all } = await admin.from("wine_items").select("id,square_item_id,variant_key,active,auto_off").eq("location", slug);
  const wake = (all ?? []).filter((w: any) => !w.active && !w.auto_off && (tally[w.square_item_id + "|" + w.variant_key]?.glasses || tally[w.square_item_id + "|" + w.variant_key]?.bottles));
  if (wake.length) await admin.from("wine_items").update({ active: true }).in("id", wake.map((w: any) => w.id));
  const { data: items } = await admin.from("wine_items").select("*").eq("location", slug).eq("active", true);

  const { data: run, error } = await admin.from("wine_runs")
    .upsert({ location: slug, period_start: p.start, period_end: p.end, refreshed_at: new Date().toISOString() }, { onConflict: "location,period_start" })
    .select().single();
  if (error) throw new Error(error.message);
  if (run.status === "sent") return { run, orders, note: "Already ordered — not recalculated." };

  // flights: this week's counts; which wines were poured carries over from last week until changed
  const upd: any = { flights_sold: flights, start_cutoff: cutoff, flights_since: cutoff ? flightsSince : {} };
  if (!run.flight_wines || !Object.keys(run.flight_wines).length) {
    const { data: prevRun } = await admin.from("wine_runs").select("flight_wines").eq("location", slug)
      .lt("period_start", p.start).order("period_start", { ascending: false }).limit(1).maybeSingle();
    upd.flight_wines = prevRun?.flight_wines ?? {};
  }
  await admin.from("wine_runs").update(upd).eq("id", run.id);

  const rows = (items ?? []).map((w: any) => {
    const t = tally[w.square_item_id + "|" + w.variant_key] ?? { glasses: 0, bottles: 0 };
    const ts = tallySince[w.square_item_id + "|" + w.variant_key] ?? { glasses: 0, bottles: 0 };
    return { run_id: run.id, wine_id: w.id, glasses_sold: r2(t.glasses), bottles_sold: r2(t.bottles),
      glasses_since: cutoff ? r2(ts.glasses) : null, bottles_since: cutoff ? r2(ts.bottles) : null };
  });
  if (rows.length) {
    const { error: e2 } = await admin.from("wine_run_lines").upsert(rows, { onConflict: "run_id,wine_id" });
    if (e2) throw new Error(e2.message);
  }
  await recalc(run.id);
  return { run: { ...run, ...upd }, orders, wines: rows.length };
}

// Everything derived from the stored sales: flight shares, bottles used, target,
// and the running inventory carried from the previous week. No Square calls.
async function recalc(runId: number) {
  const { data: run } = await admin.from("wine_runs").select("*").eq("id", runId).maybeSingle();
  if (!run || run.status === "sent") return;
  const [{ data: items }, { data: settings }, { data: lines }, { data: prevRun }] = await Promise.all([
    admin.from("wine_items").select("*").eq("location", run.location),
    admin.from("wine_settings").select("*").eq("location", run.location).maybeSingle(),
    admin.from("wine_run_lines").select("*").eq("run_id", runId),
    admin.from("wine_runs").select("*").eq("location", run.location).lt("period_start", run.period_start)
      .order("period_start", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const buffer = Number(settings?.buffer ?? 1.25);
  const perFlight = Number(settings?.flight_oz ?? 6) / BOTTLE_OZ;
  const prevLines = prevRun ? ((await admin.from("wine_run_lines").select("*").eq("run_id", prevRun.id)).data ?? []) : [];
  const prevBy = new Map(prevLines.map((l: any) => [l.wine_id, l]));
  const wineById = new Map((items ?? []).map((w: any) => [w.id, w]));
  const fs = run.flights_sold ?? {}, fw = run.flight_wines ?? {}, fsSince = run.flights_since ?? {};
  const flightShare = (wid: number, counts: any) => {
    let f = 0;
    for (const c of FLIGHT_COLORS) {
      const ids: number[] = Array.isArray(fw[c]) ? fw[c].map(Number) : [];
      if (ids.includes(wid)) f += (Number(counts[c]) || 0) * perFlight / ids.length;
    }
    return f;
  };

  for (const l of lines ?? []) {
    const w: any = wineById.get(l.wine_id);
    if (!w) continue;
    const ppb = Math.max(1, Number(w.pours_per_bottle) || 5);
    const flight = flightShare(w.id, fs);
    const used = Math.max(0, Number(l.bottles_sold) + Number(l.glasses_sold) / ppb + flight);
    const target = Math.max(Number(w.min_par) || 0, Math.ceil(used * buffer - 1e-9));
    const pl: any = prevBy.get(w.id);
    let start: number | null = null, fromCount = false;
    if (pl) {
      fromCount = pl.on_hand != null;
      const end = pl.on_hand != null ? Number(pl.on_hand) : pl.est_on_hand != null ? Number(pl.est_on_hand) : null;
      if (end != null) start = end + (prevRun.status === "sent" ? Number(pl.final_qty) || 0 : 0);
    }
    // counted partway through this week -> only what sold after the count comes off
    const usedSince = fromCount && run.start_cutoff && l.glasses_since != null
      ? Math.max(0, Number(l.bottles_since) + Number(l.glasses_since) / ppb + flightShare(w.id, fsSince))
      : used;
    const est = start == null ? null : Math.max(0, Math.round((start - usedSince) * 10) / 10);
    await admin.from("wine_run_lines").update({
      flight_equiv: r2(flight), sold_equiv: r2(used), target, start_qty: start == null ? null : r2(start), est_on_hand: est,
    }).eq("id", l.id);
  }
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

// on hand = the count if one was entered, else the running estimate (none yet -> order the full target)
const onHand = (l: any) => (l.on_hand != null ? Number(l.on_hand) : l.est_on_hand != null ? Number(l.est_on_hand) : 0);
// Orders go out in whole cases. order_qty is a manager override, in cases.
const caseSize = (w: any) => Math.max(1, Number(w?.case_size) || 12);
const finalCases = (l: any, w: any) => {
  if (l.order_qty != null) return Math.max(0, Math.round(Number(l.order_qty)));
  const need = Number(l.target) - onHand(l);
  return need > 1e-9 ? Math.ceil(need / caseSize(w) - 1e-9) : 0;
};
const finalQty = (l: any, w: any) => finalCases(l, w) * caseSize(w); // bottles coming in

async function markOrdered(runId: number, by: string) {
  const { data: run } = await admin.from("wine_runs").select("*").eq("id", runId).maybeSingle();
  if (!run) throw new Error("Run not found");
  if (run.status === "sent") throw new Error("This order was already marked ordered.");
  const [{ data: lines }, { data: items }] = await Promise.all([
    admin.from("wine_run_lines").select("*").eq("run_id", runId),
    admin.from("wine_items").select("id,rep_id,case_size").eq("location", run.location),
  ]);
  const wOf = new Map((items ?? []).map((w: any) => [w.id, w]));
  for (const l of lines ?? []) {
    const w: any = wOf.get(l.wine_id);
    await admin.from("wine_run_lines").update({ final_cases: finalCases(l, w), final_qty: finalQty(l, w), rep_id: w?.rep_id ?? null }).eq("id", l.id);
  }
  await admin.from("wine_runs").update({ status: "sent", approved_at: new Date().toISOString(), approved_by: by }).eq("id", runId);
  return { ok: true };
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const mdy = (iso: string) => { const [, m, d] = iso.split("-"); return `${Number(m)}/${Number(d)}`; };

async function approve(runId: number, by: string, dryRun: boolean) {
  const { data: run } = await admin.from("wine_runs").select("*").eq("id", runId).maybeSingle();
  if (!run) throw new Error("Run not found");
  if (run.status === "sent" && !dryRun) throw new Error("This order was already sent.");
  const [{ data: lines }, { data: items }, { data: reps }, { data: settings }] = await Promise.all([
    admin.from("wine_run_lines").select("*").eq("run_id", runId),
    admin.from("wine_items").select("*").eq("location", run.location),
    admin.from("wine_reps").select("*"),
    admin.from("wine_settings").select("*").eq("location", run.location).maybeSingle(),
  ]);
  const wineById = new Map((items ?? []).map((w: any) => [w.id, w]));
  const repById = new Map((reps ?? []).map((r: any) => [r.id, r]));
  const byRep = new Map<number, { line: any; wine: any; qty: number }[]>();
  const unassigned: string[] = [];
  for (const l of lines ?? []) {
    const w = wineById.get(l.wine_id);
    if (!w) continue;
    const qty = finalCases(l, w);
    if (!qty) continue;
    if (!w.rep_id || !repById.get(w.rep_id)?.active) { unassigned.push(w.name); continue; }
    if (!byRep.has(w.rep_id)) byRep.set(w.rep_id, []);
    byRep.get(w.rep_id)!.push({ line: l, wine: w, qty });
  }
  const shop = `GREYS ${cap(run.location)}`;
  const messages = [...byRep.entries()].map(([repId, rows]) => {
    const rep = repById.get(repId);
    const list = rows.map((r) => {
      const cs = caseSize(r.wine);
      return cs === 1 ? `• ${r.qty} btl ${r.wine.name}` : `• ${r.qty} cs ${r.wine.name} (${r.qty * cs} btl)`;
    }).join("\n");
    const body = `Hi ${String(rep.name).split(" ")[0]}, wine order for ${shop}:\n${list}\nPlease confirm & let me know delivery day. Thanks! – ${settings?.sign_off || "GREYS"}`;
    return { rep_id: repId, rep: rep.name, phone: rep.phone, body, lines: rows.length };
  });
  if (dryRun) return { preview: messages, unassigned };

  const results = [];
  for (const m of messages) {
    const r = await sendSMS(m.phone, m.body);
    await admin.from("wine_sms").insert({ run_id: runId, rep_id: m.rep_id, to_phone: r.phone, body: m.body, ok: r.ok, error: r.error });
    results.push({ rep: m.rep, ok: r.ok, error: r.error });
  }
  for (const l of lines ?? []) {
    const w = wineById.get(l.wine_id);
    await admin.from("wine_run_lines").update({ final_cases: finalCases(l, w), final_qty: finalQty(l, w), rep_id: w?.rep_id ?? null }).eq("id", l.id);
  }
  const allOk = results.every((r) => r.ok);
  if (allOk) await admin.from("wine_runs").update({ status: "sent", approved_at: new Date().toISOString(), approved_by: by }).eq("id", runId);
  return { sent: results, unassigned, status: allOk ? "sent" : "draft" };
}

// ---------- state ----------
async function state(slug: string, runId?: number) {
  const [{ data: settings }, { data: reps }, { data: items }, { data: runs }] = await Promise.all([
    admin.from("wine_settings").select("*").eq("location", slug).maybeSingle(),
    admin.from("wine_reps").select("*").order("name"),
    admin.from("wine_items").select("*").eq("location", slug).order("sort").order("name"),
    admin.from("wine_runs").select("*").eq("location", slug).order("period_start", { ascending: false }).limit(12),
  ]);
  const run = runId ? (runs ?? []).find((r: any) => r.id === runId) : (runs ?? [])[0];
  let lines: any[] = [], sms: any[] = [];
  if (run) {
    if (run.status !== "sent") await recalc(run.id); // picks up count/order changes in the week before
    lines = (await admin.from("wine_run_lines").select("*").eq("run_id", run.id)).data ?? [];
    sms = (await admin.from("wine_sms").select("*").eq("run_id", run.id).order("sent_at")).data ?? [];
  }
  return { settings, reps, items, runs, run: run ?? null, lines, sms, next_week: lastWeek() };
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
      const out: any[] = [];
      for (const slug of LOCATIONS) {
        const { count } = await admin.from("wine_items").select("id", { count: "exact", head: true }).eq("location", slug);
        if (!count && slug !== "memphis") continue; // Memphis always runs; others once set up
        try {
          const r = await buildRun(slug);
          const { data: s } = await admin.from("wine_settings").select("notify_phone").eq("location", slug).maybeSingle();
          let texted = false;
          if (s?.notify_phone && r.run.status !== "sent") {
            const t = await sendSMS(s.notify_phone,
              `🍷 Wine order is ready for GREYS ${cap(slug)} (sales ${mdy(r.run.period_start)}–${mdy(r.run.period_end)}). Check flights & send: ${PAGE_URL}?loc=${slug}`);
            texted = t.ok;
          }
          out.push({ slug, run: r.run.id, orders: r.orders, texted });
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
        return json(await state(loc, b.run_id ? Number(b.run_id) : undefined));
      case "sync-catalog":
        return json(await syncCatalog(loc));
      case "build-run": {
        const period = b.period_start ? { start: String(b.period_start), end: addDays(String(b.period_start), 6) } : undefined;
        const r = await buildRun(loc, period);
        return json({ ...r, state: await state(loc, r.run.id) });
      }
      case "save-lines": {
        const runId = Number(b.run_id);
        const { data: run } = await admin.from("wine_runs").select("status").eq("id", runId).maybeSingle();
        if (!run) return json({ error: "Run not found" }, 404);
        if (run.status === "sent") return json({ error: "Already ordered — this week is locked." }, 409);
        const { data: cur } = await admin.from("wine_run_lines").select("wine_id,on_hand").eq("run_id", runId);
        const was = new Map((cur ?? []).map((x: any) => [x.wine_id, x.on_hand == null ? null : Number(x.on_hand)]));
        for (const l of (b.lines ?? []) as any[]) {
          const oh = num(l.on_hand), wid = Number(l.wine_id);
          const patch: any = { on_hand: oh, order_qty: num(l.order_qty) };
          if (oh !== was.get(wid)) patch.counted_at = oh == null ? null : new Date().toISOString(); // when the shelf was counted
          await admin.from("wine_run_lines").update(patch).eq("run_id", runId).eq("wine_id", wid);
        }
        return json({ ok: true });
      }
      case "save-flights": {
        const runId = Number(b.run_id);
        const { data: run } = await admin.from("wine_runs").select("status").eq("id", runId).maybeSingle();
        if (!run) return json({ error: "Run not found" }, 404);
        if (run.status === "sent") return json({ error: "Already ordered — this week is locked." }, 409);
        const fw: Record<string, number[]> = {};
        for (const c of FLIGHT_COLORS) fw[c] = (Array.isArray(b.flight_wines?.[c]) ? b.flight_wines[c] : []).map(Number).filter(Boolean).slice(0, 6);
        await admin.from("wine_runs").update({ flight_wines: fw }).eq("id", runId);
        return json(await state(loc, runId));
      }
      case "approve":
        return json(await approve(Number(b.run_id), who, b.dry_run === true));
      case "mark-ordered":
        return json(await markOrdered(Number(b.run_id), who));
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
