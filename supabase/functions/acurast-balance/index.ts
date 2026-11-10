// supabase/functions/acurast-balance/index.ts
//
// Reads the ACU balance of every active wallet in `acurast_wallets` and stores
// one row per wallet in `acurast_balance_history`. Triggered by pg_cron twice a day.
// Replaces the Python script + Excel file, and runs even when your PC is off.
//
// Deploy:  supabase functions deploy acurast-balance --no-verify-jwt
// Secrets: CRON_SECRET (already set for telegram-bot, shared across functions)
//          ACURAST_RPC_URL (optional, default wss://public-rpc.mainnet.acurast.com)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected automatically.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { blake2b } from "https://esm.sh/@noble/hashes@1.5.0/blake2b";
import { decodeFreeBalance, formatPlanck, storageKeyFor } from "./lib.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CRON_SECRET = Deno.env.get("CRON_SECRET");
const RPC_URL = Deno.env.get("ACURAST_RPC_URL") ?? "wss://public-rpc.mainnet.acurast.com";

const blake128 = (d: Uint8Array) => blake2b(d, { dkLen: 16 });

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function connect(url: string, timeoutMs = 15000): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const t = setTimeout(() => { ws.close(); reject(new Error("RPC connection timeout")); }, timeoutMs);
    ws.onopen = () => { clearTimeout(t); resolve(ws); };
    ws.onerror = () => { clearTimeout(t); reject(new Error("RPC connection error")); };
  });
}

function makeRpc(ws: WebSocket, timeoutMs = 15000) {
  let nextId = 0;
  const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data as string);
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    m.error ? p.reject(new Error(m.error.message || "RPC error")) : p.resolve(m.result);
  };
  return (method: string, params: unknown[]) =>
    new Promise<any>((resolve, reject) => {
      const id = ++nextId;
      const t = setTimeout(() => { pending.delete(id); reject(new Error("RPC timeout")); }, timeoutMs);
      pending.set(id, {
        resolve: (v) => { clearTimeout(t); resolve(v); },
        reject: (e) => { clearTimeout(t); reject(e); },
      });
      ws.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
    });
}

Deno.serve(async (req) => {
  if (!CRON_SECRET) return json({ error: "CRON_SECRET is not configured" }, 500);
  if (req.headers.get("x-cron-secret") !== CRON_SECRET) return json({ error: "Unauthorized" }, 401);

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  const { data: wallets, error: wErr } = await supabase
    .from("acurast_wallets").select("address,label").eq("active", true).eq("is_manual", false);
  if (wErr) { console.error(wErr); return json({ error: "Cannot read wallets" }, 500); }
  if (!wallets || wallets.length === 0) return json({ ok: true, note: "No active wallets" });

  let ws: WebSocket;
  try { ws = await connect(RPC_URL); }
  catch (e) { console.error(e); return json({ error: "Acurast RPC unreachable" }, 502); }

  const rpc = makeRpc(ws);
  const results: any[] = [];

  try {
    for (const w of wallets) {
      try {
        const raw = await rpc("state_getStorage", [storageKeyFor(w.address, blake128)]);
        const balance = formatPlanck(raw ? decodeFreeBalance(raw) : 0n); // null = account never funded
        const { error } = await supabase.from("acurast_balance_history")
          .insert({ wallet: w.address, label: w.label, balance_acu: balance });
        if (error) throw error;
        results.push({ label: w.label, balance, ok: true });
      } catch (e: any) {
        console.error("wallet failed:", w.label, e);
        results.push({ label: w.label, ok: false, error: String(e?.message ?? e) });
      }
    }
  } finally {
    ws.close();
  }

  return json({ ok: results.every((r) => r.ok), results }, results.every((r) => r.ok) ? 200 : 207);
});
