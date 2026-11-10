import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { ApiPromise, WsProvider } from "https://esm.sh/@polkadot/api@12.9.1";

const WALLET   = "5FnmVKR3weZ6nqyAcrV6fHVq9JgfYdRt8nWbF6CFovSP9njX";
const RPC_WSS  = "wss://public-rpc.mainnet.acurast.com";
const DECIMALS = 12;

Deno.serve(async (req) => {
  // Auth: shared secret (pg_cron sends it via header)
  const provided = req.headers.get("x-cron-secret") ?? "";
  const expected = Deno.env.get("CRON_SECRET") ?? "";
  if (!expected || provided !== expected) {
    return json({ ok: false, error: "unauthorized" }, 401);
  }

  let api: ApiPromise | null = null;
  try {
    api = await ApiPromise.create({
      provider: new WsProvider(RPC_WSS),
      noInitWarn: true,
    });

    const account = await api.query.system.account(WALLET);
    const raw = BigInt(account.data.free.toString());   // planck
    const acu = Number(raw) / 10 ** DECIMALS;

    // Service role client is auto-injected by Supabase runtime
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { error } = await supabase.from("balance_history").insert({
      wallet_address: WALLET,
      raw_balance:    raw.toString(),      // string to preserve precision
      balance_acu:    acu,
    });
    if (error) throw error;

    return json({ ok: true, raw: raw.toString(), acu });
  } catch (e) {
    console.error("fetch-balance failed:", e);
    return json({ ok: false, error: String(e) }, 500);
  } finally {
    if (api) await api.disconnect();
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}