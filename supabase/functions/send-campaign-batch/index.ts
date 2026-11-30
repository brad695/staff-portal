// Edge Function: send-campaign-batch — marketing (campaign) email through SMTP2GO.
// History: Amazon SES until 2026-10-28, SendGrid until 2026-11-30, now SMTP2GO — the same provider as the
// class emails, the Cheese Club newsletter and every other portal email (send-mail).
//
// Secrets: SMTP2GO_API_KEY (required), POSTAL_ADDRESS (optional — fills {{POSTAL_ADDRESS}})
//
// POST { campaign_id }
//   -> claims the next batch (up to 200) and sends one email per person (each has their own unsubscribe link).
//      Returns { sent, skipped, failed, remaining }. The manager page and campaign-scheduler call this in a loop.
// POST { test_to, template_id? | html?, subject?, from_address? }
//   -> one test email ("[TEST] " subject). html lets the editor test unsaved work.
//
// Auth: verify_jwt stays ON, and the caller must also be an approved manager (is_app_admin) or the service role.
//
// SMTP2GO's email_id for each message is kept in em_sends.provider_id, so smtp2go-events can file
// opens, clicks, bounces, spam reports and unsubscribes against the right campaign.
import { createClient } from "jsr:@supabase/supabase-js@2";

const KEY = Deno.env.get("SMTP2GO_API_KEY") ?? "";
const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SRK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? SRK;
const POSTAL = Deno.env.get("POSTAL_ADDRESS") ?? "";
const db = createClient(SB_URL, SRK, { auth: { persistSession: false } });

const BATCH = 200;                  // rows claimed per call
const PARALLEL = 6;                 // SMTP2GO requests at once
const FROM_DEFAULT = "GREYS Fine Cheeses <hello@greyscheese.com>";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

async function isManager(req: Request): Promise<boolean> {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token || token === ANON) return false;
  if (token === SRK) return true;
  const user = createClient(SB_URL, ANON, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false },
  });
  const { data, error } = await user.rpc("is_app_admin");
  return !error && data === true;
}

// Only our own domain is verified for sending — anything else falls back to the default.
function fromHeader(s: string) {
  const m = (s || "").match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  const name = m ? m[1].replace(/^"|"$/g, "").trim() : "";
  const email = (m ? m[2] : s || "").trim().toLowerCase();
  if (!EMAIL_RE.test(email) || !email.endsWith("@greyscheese.com")) return FROM_DEFAULT;
  return name ? `${name} <${email}>` : email;
}

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " ",
  bull: "•", mdash: "—", ndash: "–", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", middot: "·", copy: "©" };
function htmlToText(html: string) {
  return String(html || "")
    .replace(/<head[\s\S]*?<\/head>/gi, "")
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, "")
    .replace(/<div[^>]*display:\s*none[^>]*>[\s\S]*?<\/div>/gi, "")
    .replace(/<a\b[^>]*href=(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi, (_m, _q, href, label) => {
      const t = label.replace(/<[^>]+>/g, "").trim();
      if (!href || href.startsWith("#") || href.startsWith("mailto:")) return t;
      return t && t !== href ? `${t} (${href})` : href;
    })
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|tr|li|table)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#?\w+);/g, (m, e) => ENT[e] ?? (e[0] === "#" ? String.fromCharCode(parseInt(e.slice(1), 10) || 32) : m))
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

type Row = { id: number; email: string; variant: string; contact_id: string; unsub_token: string | null };
type SendResult = { ok: boolean; status: number; emailId?: string; error?: string; fatal?: boolean };

const unsubBase = `${SB_URL}/functions/v1/unsubscribe`;

async function smtp2go(to: string, from: string, subject: string, html: string, unsubUrl: string): Promise<SendResult> {
  const h = html.replaceAll("{{POSTAL_ADDRESS}}", POSTAL).replaceAll("{{UNSUBSCRIBE_URL}}", unsubUrl);
  try {
    const r = await fetch("https://api.smtp2go.com/v3/email/send", {
      method: "POST",
      headers: { "X-Smtp2go-Api-Key": KEY, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        sender: from,
        to: [to],
        subject,
        html_body: h,
        text_body: htmlToText(h),
        custom_headers: [
          { header: "Reply-To", value: "info@greyscheese.com" },
          { header: "List-Unsubscribe", value: `<${unsubUrl}>` },
          { header: "List-Unsubscribe-Post", value: "List-Unsubscribe=One-Click" },
        ],
      }),
    });
    const j = await r.json().catch(() => null);
    const d = j?.data ?? {};
    if (r.ok && (d.succeeded ?? 0) > 0) return { ok: true, status: r.status, emailId: d.email_id };
    const msg = String(d.error ?? (d.failures ?? []).join("; ") ?? "") || JSON.stringify(j ?? {}).slice(0, 300) || `HTTP ${r.status}`;
    // a bad key, an over-quota account or rate limiting stops the run; anything else fails just this person
    const fatal = r.status === 401 || r.status === 403 || r.status === 429 || r.status >= 500 ||
      /api key|quota|limit|credit|suspend|not verified|sender/i.test(msg) && !/recipient|address/i.test(msg);
    return { ok: false, status: r.status, error: msg.slice(0, 300), fatal };
  } catch (e) {
    return { ok: false, status: 0, error: String(e).slice(0, 300), fatal: true };
  }
}

function friendly(r: SendResult) {
  const e = r.error ?? "";
  if (/quota|limit|credit/i.test(e)) return "SMTP2GO says the account is over its sending limit. Raise the plan in SMTP2GO, then press Resume. (" + e + ")";
  if (r.status === 401 || r.status === 403 || /api key/i.test(e)) return "SMTP2GO refused the API key (" + e + "). Check SMTP2GO_API_KEY in Supabase, then press Resume.";
  if (r.status === 429) return "SMTP2GO is slowing us down. Wait a minute and press Resume.";
  return "SMTP2GO error: " + e;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  try {
    if (!(await isManager(req))) return json({ error: "Managers only — sign in again." }, 401);
    if (!KEY) return json({ error: "SMTP2GO isn't connected — set SMTP2GO_API_KEY in Supabase secrets." }, 503);
    const body = await req.json().catch(() => ({}));

    // ---------- test send ----------
    if (body.test_to) {
      const to = String(body.test_to).trim().toLowerCase();
      if (!EMAIL_RE.test(to)) return json({ error: "That test address doesn't look right." }, 400);
      let html = typeof body.html === "string" ? body.html : "";
      let subject = String(body.subject ?? "");
      if (!html) {
        const { data: tpl } = await db.from("em_templates").select("html,subject").eq("id", body.template_id).maybeSingle();
        if (!tpl) return json({ error: "template not found" }, 404);
        html = tpl.html;
        subject = subject || tpl.subject;
      }
      const r = await smtp2go(to, fromHeader(body.from_address || FROM_DEFAULT), `[TEST] ${subject || "(no subject)"}`, html, `${unsubBase}?t=test`);
      return r.ok ? json({ ok: true, provider: "smtp2go" }) : json({ error: friendly(r) }, 502);
    }

    // ---------- campaign batch ----------
    const { data: camp } = await db.from("em_campaigns").select("*").eq("id", body.campaign_id).maybeSingle();
    if (!camp || camp.status !== "sending") return json({ error: "campaign not sending" }, 400);

    const tplIds = [camp.template_a, camp.template_b].filter(Boolean);
    const { data: tpls } = await db.from("em_templates").select("id,html,subject").in("id", tplIds);
    const tplA = tpls?.find((t) => t.id === camp.template_a);
    const tplB = tpls?.find((t) => t.id === camp.template_b) || tplA;
    if (!tplA) return json({ error: "campaign template is missing" }, 400);

    const { data: claimed, error: claimErr } = await db.rpc("em_claim_sends", { p_campaign: camp.id, p_limit: BATCH });
    if (claimErr) return json({ error: claimErr.message }, 500);
    const rows = (claimed ?? []) as Row[];

    // Re-check at send time: unsubscribed or suppressed since launch -> skipped, never sent.
    const skipIds = new Set<number>();
    if (rows.length) {
      const emails = [...new Set(rows.map((r) => r.email.toLowerCase()))];
      const [{ data: sup }, { data: offs }] = await Promise.all([
        db.from("mail_suppressions").select("email").in("email", emails),
        db.from("em_contacts").select("id").in("id", rows.map((r) => r.contact_id)).eq("subscribed", false),
      ]);
      const supSet = new Set((sup ?? []).map((s) => s.email));
      const offSet = new Set((offs ?? []).map((c) => c.id));
      for (const r of rows) if (supSet.has(r.email.toLowerCase()) || offSet.has(r.contact_id)) skipIds.add(r.id);
    }
    if (skipIds.size) await db.from("em_sends").update({ status: "skipped", error: "unsubscribed or suppressed" }).in("id", [...skipIds]);
    const bad = rows.filter((r) => !skipIds.has(r.id) && !EMAIL_RE.test(r.email));
    if (bad.length) await db.from("em_sends").update({ status: "failed", error: "invalid address" }).in("id", bad.map((r) => r.id));

    const from = fromHeader(camp.from_address || FROM_DEFAULT);
    const todo = rows.filter((r) => !skipIds.has(r.id) && EMAIL_RE.test(r.email));
    let sent = 0, failed = bad.length;
    let fatal: SendResult | null = null;
    for (let i = 0; i < todo.length && !fatal; i += PARALLEL) {
      const chunk = todo.slice(i, i + PARALLEL);
      const res = await Promise.all(chunk.map((row) => {
        const B = (row.variant || "A") === "B";
        const tpl = B ? tplB! : tplA;
        const subject = B ? (camp.subject_b || tplB!.subject) : (camp.subject_a || tplA.subject);
        return smtp2go(row.email, from, subject, tpl.html, `${unsubBase}?t=${row.unsub_token ?? "test"}`);
      }));
      const now = new Date().toISOString();
      await Promise.all(chunk.map((row, k) => {
        const r = res[k];
        if (r.ok) { sent++; return db.from("em_sends").update({ status: "sent", sent_at: now, provider_id: r.emailId ?? null, error: null }).eq("id", row.id); }
        if (r.fatal) { fatal = fatal || r; return db.from("em_sends").update({ status: "queued", claimed_at: null }).eq("id", row.id); }
        failed++;
        return db.from("em_sends").update({ status: "failed", error: (r.error ?? "rejected").slice(0, 300) }).eq("id", row.id);
      }));
    }

    if (fatal) {
      // anything this call claimed but never sent goes straight back in the queue for Resume
      await db.from("em_sends").update({ status: "queued", claimed_at: null }).in("id", rows.map((r) => r.id)).eq("status", "sending");
    }
    const { count: remaining } = await db.from("em_sends")
      .select("id", { count: "exact", head: true })
      .eq("campaign_id", camp.id).in("status", ["queued", "sending"]);
    if (fatal) return json({ error: friendly(fatal), sent, skipped: skipIds.size, failed, remaining: remaining ?? 0 }, 502);
    if (!remaining) await db.from("em_campaigns").update({ status: "sent", completed_at: new Date().toISOString() }).eq("id", camp.id);
    return json({ sent, skipped: skipIds.size, failed, remaining: remaining ?? 0, provider: "smtp2go" });
  } catch (err) {
    return json({ error: String(err) }, 500);
  }
});
