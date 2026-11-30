// Edge Function: smtp2go-events — SMTP2GO webhook receiver for marketing email (2026-11-30).
// verify_jwt OFF (SMTP2GO sends no JWT). The webhook URL carries ?k=<app_secrets.smtp2go_webhook_token>;
// anything without it is refused.
// POST { secret, action:'setup' } (cc_cron_secret) registers this webhook in SMTP2GO through its API.
//
// - Events for campaign mail (matched by SMTP2GO's email_id, kept in em_sends.provider_id) -> em_events,
//   in the same names the stats already use (Delivery, Open, Click, Bounce, Complaint, Unsubscribe).
// - Hard bounces, spam reports and unsubscribes -> mail_suppressions + em_contacts.subscribed = false.
import { createClient } from "jsr:@supabase/supabase-js@2";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const db = createClient(SB_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const KEY = Deno.env.get("SMTP2GO_API_KEY") ?? "";

async function secret(name: string) {
  const { data } = await db.from("app_secrets").select("value").eq("name", name).maybeSingle();
  return data?.value ? String(data.value) : "";
}
const TYPE: Record<string, string> = {
  delivered: "Delivery", open: "Open", opened: "Open", click: "Click", clicked: "Click", bounce: "Bounce",
  hard_bounce: "Bounce", soft_bounce: "Deferred", spam: "Complaint", spam_complaint: "Complaint",
  unsubscribe: "Unsubscribe", unsubscribed: "Unsubscribe", reject: "Dropped", rejected: "Dropped",
};
const clip = (v: unknown, n: number) => (v == null || v === "" ? null : String(v).slice(0, n));

async function readEvents(req: Request): Promise<Record<string, unknown>[]> {
  const ct = req.headers.get("content-type") ?? "";
  const raw = await req.text();
  if (/json/i.test(ct) || /^\s*[\[{]/.test(raw)) {
    try { const j = JSON.parse(raw); return Array.isArray(j) ? j : Array.isArray(j?.events) ? j.events : [j]; } catch { /* fall through */ }
  }
  return [Object.fromEntries(new URLSearchParams(raw))];
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("ok");
  const url = new URL(req.url);

  // one-time setup: register the webhook in SMTP2GO
  if (!url.searchParams.get("k")) {
    const body = await req.json().catch(() => ({}));
    if (body.action !== "setup" || !body.secret || body.secret !== (await secret("cc_cron_secret"))) return new Response("forbidden", { status: 403 });
    let tok = await secret("smtp2go_webhook_token");
    if (!tok) {
      tok = crypto.randomUUID().replace(/-/g, "");
      await db.from("app_secrets").insert({ name: "smtp2go_webhook_token", value: tok });
    }
    const hook = `${SB_URL}/functions/v1/smtp2go-events?k=${tok}`;
    const r = await fetch("https://api.smtp2go.com/v3/webhook/add", {
      method: "POST",
      headers: { "X-Smtp2go-Api-Key": KEY, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ url: hook, events: ["delivered", "open", "click", "bounce", "spam", "unsubscribe", "reject"], output_format: "json" }),
    });
    const j = await r.json().catch(() => null);
    return new Response(JSON.stringify({ ok: r.ok, status: r.status, smtp2go: j }), { headers: { "Content-Type": "application/json" } });
  }

  const tok = await secret("smtp2go_webhook_token");
  if (!tok || url.searchParams.get("k") !== tok) return new Response("forbidden", { status: 403 });

  const events = await readEvents(req);
  const ids = [...new Set(events.map((e) => String(e.email_id ?? e["email-id"] ?? "")).filter(Boolean))];
  const sends = new Map<string, { campaign_id: string; variant: string }>();
  if (ids.length) {
    const { data } = await db.from("em_sends").select("provider_id,campaign_id,variant").in("provider_id", ids);
    for (const s of data ?? []) sends.set(String(s.provider_id), { campaign_id: s.campaign_id, variant: s.variant });
  }
  const rows: Record<string, unknown>[] = [];
  const supp = new Map<string, { reason: string; detail: string | null }>();
  for (const e of events) {
    const ev = String(e.event ?? "").toLowerCase();
    const email = String(e.rcpt ?? e.recipient ?? e.email ?? "").trim().toLowerCase();
    let type = TYPE[ev];
    if (!email || !type) continue;
    const bounceKind = String(e.bounce ?? e.bounce_type ?? "").toLowerCase();
    const hard = ev === "hard_bounce" || (ev === "bounce" && bounceKind !== "soft");
    if (ev === "bounce" && bounceKind === "soft") type = "Deferred";
    const id = String(e.email_id ?? e["email-id"] ?? "");
    const s = sends.get(id);
    if (s) {
      const when = Number(e.time ?? e.timestamp ?? e.sendtime ?? 0);
      rows.push({
        campaign_id: s.campaign_id, variant: s.variant || null, email, event_type: type,
        sg_event_id: clip(`s2g:${id}:${ev}:${email}:${e.url ?? ""}:${when || ""}`, 120),
        url: clip(e.url, 1000), detail: clip(e.message ?? e.reason ?? e.context, 500),
        created_at: new Date(when ? (when > 1e12 ? when : when * 1000) : Date.now()).toISOString(),
      });
    }
    if (type === "Bounce" && hard) supp.set(email, { reason: "hard_bounce", detail: clip(e.message ?? e.reason, 300) });
    else if (type === "Complaint") supp.set(email, { reason: "spam", detail: null });
    else if (type === "Unsubscribe") supp.set(email, { reason: "unsubscribe", detail: null });
  }
  if (rows.length) {
    const { error } = await db.from("em_events").upsert(rows, { onConflict: "sg_event_id", ignoreDuplicates: true });
    if (error) console.error("em_events:", error.message);
  }
  if (supp.size) {
    const list = [...supp.entries()].map(([email, v]) => ({ email, reason: v.reason, detail: v.detail, source: "smtp2go" }));
    const a = await db.from("mail_suppressions").upsert(list, { onConflict: "email", ignoreDuplicates: true });
    if (a.error) console.error("mail_suppressions:", a.error.message);
    const b = await db.from("em_contacts").update({ subscribed: false }).in("email", [...supp.keys()]);
    if (b.error) console.error("em_contacts:", b.error.message);
  }
  return new Response("ok");
});
