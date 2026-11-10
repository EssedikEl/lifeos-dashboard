// supabase/functions/widget-data/index.ts
//
// Read-only summary for the iPhone (Scriptable) widgets. Replaces the widgets reading
// app_state directly with the public key, which is now (rightly) blocked by RLS.
// Returns only what the widgets show: upcoming items + a few totals — never the raw database.
//
// Deploy:  supabase functions deploy widget-data --no-verify-jwt
// Secret:  supabase secrets set WIDGET_TOKEN=<long random string>   (a NEW one, not CRON_SECRET)
// Call:    GET /functions/v1/widget-data?days=7            (agenda widget)
//          GET /functions/v1/widget-data?view=trading      (trading widget)
//          both with header  x-widget-token: <token>

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildPayload, buildTrading } from "./lib.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const WIDGET_TOKEN = Deno.env.get("WIDGET_TOKEN");

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

// compare without leaking where the strings differ
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Live spot prices from Coinbase (same source as the app). A failed pair is simply left out.
async function fetchPrices(pairs: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  await Promise.all(pairs.map(async (pair) => {
    try {
      const clean = pair.includes("-") ? pair : pair.replace("USDC", "-USDC");
      const r = await fetch(`https://api.coinbase.com/v2/prices/${clean}/spot`, { signal: AbortSignal.timeout(6000) });
      if (!r.ok) return;
      const p = parseFloat((await r.json())?.data?.amount);
      if (p > 0) out[pair] = p;
    } catch { /* leave it out */ }
  }));
  return out;
}

const parisToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

Deno.serve(async (req) => {
  if (!WIDGET_TOKEN) return json({ error: "WIDGET_TOKEN is not configured" }, 500);
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);
  if (!safeEqual(req.headers.get("x-widget-token") ?? "", WIDGET_TOKEN)) return json({ error: "Unauthorized" }, 401);

  const params = new URL(req.url).searchParams;
  const days = Math.min(14, Math.max(1, parseInt(params.get("days") ?? "7") || 7));
  const view = params.get("view");

  try {
    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const { data, error } = await supabase.from("app_state").select("data").eq("id", "main_user").single();
    if (error || !data) throw error ?? new Error("No state");
    if (view === "trading") {
      const state = data.data;
      const pairs = [...new Set<string>((state.trades || []).filter((t: any) => t.side === "buy" && !t.soldBy).map((t: any) => t.pair))];
      return json(buildTrading(state, await fetchPrices(pairs)));
    }
    return json(buildPayload(data.data, parisToday(), days));
  } catch (e) {
    console.error("widget-data error:", e);
    return json({ error: "Internal error" }, 500);
  }
});
