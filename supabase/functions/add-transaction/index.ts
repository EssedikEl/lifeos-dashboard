// supabase/functions/add-transaction/index.ts
//
// Reçoit un montant/description/compte/catégorie depuis le Raccourci iOS
// (déclenché par "When I tap a Wallet Card or Pass"), et écrit directement
// la transaction dans app_state — sans passer par Telegram.
//
// Déploiement:
//   supabase functions new add-transaction   (si pas déjà créé)
//   coller ce fichier
//   PAS besoin de refaire un secret: réutilise le même APP_TOKEN déjà
//   configuré pour app-state-gateway (les secrets sont partagés au niveau
//   du projet, pas par fonction).
//   supabase functions deploy add-transaction

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const APP_TOKEN = Deno.env.get("APP_TOKEN")!;
const USER_INSTANCE_ID = "main_user";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-app-token, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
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

  const token = req.headers.get("x-app-token");
  if (token !== APP_TOKEN) {
    return json({ error: "Unauthorized" }, 401);
  }

  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  try {
    const body = await req.json();
    const amount = parseFloat(body.amount);
    const desc = (body.desc || "Paiement Apple Pay").toString().trim();
    const accountName = (body.accountName || "").toString().trim();
    const category = (body.category || "Other").toString().trim();

    if (isNaN(amount) || amount <= 0) {
      return json({ error: "Montant invalide" }, 400);
    }
    if (!accountName) {
      return json({ error: "accountName manquant" }, 400);
    }

    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    const { data: rows, error: readError } = await supabase
      .from("app_state")
      .select("data")
      .eq("id", USER_INSTANCE_ID)
      .single();

    if (readError) throw readError;
    const state = rows.data;

    const acct = (state.accounts || []).find(
      (a: any) => a.name.toLowerCase() === accountName.toLowerCase()
    );

    if (!acct) {
      const available = (state.accounts || []).map((a: any) => a.name).join(", ");
      return json({ error: `Compte "${accountName}" introuvable. Comptes disponibles: ${available}` }, 400);
    }

    acct.balance -= amount;

    if (!state.transactions) state.transactions = [];
    state.transactions.push({
      id: Date.now(),
      type: "expense",
      date: new Date().toISOString().slice(0, 10),
      desc,
      cat: category,
      amount,
      acct: acct.id,
      balanceAfter: acct.balance
    });

    const { error: writeError } = await supabase
      .from("app_state")
      .update({ data: state, updated_at: new Date().toISOString() })
      .eq("id", USER_INSTANCE_ID);

    if (writeError) throw writeError;

    return json({
      ok: true,
      account: acct.name,
      newBalance: acct.balance,
      transaction: { desc, category, amount }
    });
  } catch (e) {
    console.error("add-transaction error:", e);
    return json({ error: e.message || "Erreur interne" }, 500);
  }
});
