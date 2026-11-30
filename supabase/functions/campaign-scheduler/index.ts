// Edge Function: campaign-scheduler — scheduled email campaigns (GREYS Studio, 2026-11-30).
// Called by pg_cron (job email-campaign-scheduler) every 2 minutes, only when something is due.
//   POST { secret }  (cc_cron_secret from app_secrets)
// 1. Campaigns with status 'scheduled' and scheduled_at <= now() are launched (em_launch_campaign queues
//    everyone in the chosen audience who is still subscribed).
// 2. Scheduled campaigns that are 'sending' get their batches sent through send-campaign-batch, the same
//    function the manager page uses, so unsubscribes, suppressions and tracking all work the same way.
// verify_jwt is off; the shared cron secret is the auth.
import { createClient } from "jsr:@supabase/supabase-js@2";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SRK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(SB_URL, SRK, { auth: { persistSession: false } });
const BUDGET_MS = 110_000;

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const body = await req.json().catch(() => ({}));
  const { data: sec } = await db.from("app_secrets").select("value").eq("name", "cc_cron_secret").maybeSingle();
  if (!sec?.value || body.secret !== sec.value) return json({ error: "unauthorized" }, 401);

  const started = Date.now();
  const out: Record<string, unknown>[] = [];

  // 1. launch what is due
  const { data: due } = await db.from("em_campaigns").select("id,name")
    .eq("status", "scheduled").lte("scheduled_at", new Date().toISOString());
  for (const c of due ?? []) {
    // claim it first so two runs never launch the same campaign
    const { data: claimed } = await db.from("em_campaigns").update({ status: "launching" })
      .eq("id", c.id).eq("status", "scheduled").select("id");
    if (!claimed?.length) continue;
    const { data: n, error } = await db.rpc("em_launch_campaign", { p_campaign: c.id });
    if (error) {
      await db.from("em_campaigns").update({ status: "scheduled" }).eq("id", c.id);
      out.push({ id: c.id, launch_error: error.message });
    } else out.push({ id: c.id, queued: n });
  }

  // 2. send batches for scheduled campaigns that are sending
  const { data: sending } = await db.from("em_campaigns").select("id").eq("status", "sending").not("scheduled_at", "is", null);
  for (const c of sending ?? []) {
    let remaining = 1;
    while (remaining > 0 && Date.now() - started < BUDGET_MS) {
      const r = await fetch(`${SB_URL}/functions/v1/send-campaign-batch`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${SRK}`, apikey: SRK },
        body: JSON.stringify({ campaign_id: c.id }),
      });
      const j = await r.json().catch(() => ({}));
      if (j.error) { out.push({ id: c.id, error: j.error }); break; } // tries again on the next run
      remaining = j.remaining ?? 0;
      out.push({ id: c.id, sent: j.sent, remaining });
    }
  }
  return json({ ok: true, ran: out });
});
