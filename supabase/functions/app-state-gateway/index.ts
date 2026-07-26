// supabase/functions/app-state-gateway/index.ts
//
// Deploy:
//   supabase functions new app-state-gateway   (if not already created)
//   paste this file in
//   supabase secrets set APP_TOKEN=<generate a long random string, e.g. openssl rand -hex 32>
//   supabase functions deploy app-state-gateway
//
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are auto-injected by Supabase
// into every Edge Function's environment — you do not set those yourself.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const APP_TOKEN = Deno.env.get("APP_TOKEN")!;
const USER_INSTANCE_ID = "main_user";

// Tighten Access-Control-Allow-Origin to your actual deployed domain
// once you know it (e.g. "https://yourname.github.io") instead of "*".
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-app-token, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" }
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // Gate: every request must present the shared app token.
  const token = req.headers.get("x-app-token");
  if (token !== APP_TOKEN) {
    return json({ error: "Unauthorized" }, 401);
  }

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  try {
    if (req.method === "GET") {
      const { data, error } = await supabase
        .from("app_state")
        .select("*")
        .eq("id", USER_INSTANCE_ID);
      if (error) throw error;
      return json(data);
    }

    if (req.method === "POST") {
      const body = await req.json();
      if (!body || typeof body.data === "undefined") {
        return json({ error: "Missing 'data' in request body" }, 400);
      }
      const { data, error } = await supabase
        .from("app_state")
        .upsert(
          {
            id: USER_INSTANCE_ID,
            data: body.data,
            updated_at: new Date().toISOString()
          },
          { onConflict: "id" }
        );
      if (error) throw error;
      return json({ ok: true, data });
    }

    return json({ error: "Method not allowed" }, 405);
  } catch (e) {
    console.error("app-state-gateway error:", e);
    return json({ error: e.message || "Internal error" }, 500);
  }
});
