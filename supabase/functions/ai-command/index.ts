import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY")!;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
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
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  const authHeader = req.headers.get("Authorization");
  const jwt = authHeader?.replace("Bearer ", "");
  if (!jwt) return json({ error: "Unauthorized" }, 401);

  // Use the authenticated client so RLS policies apply
  const supabaseAuth = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${jwt}` } }
  });
  
  const { data: userData, error: userError } = await supabaseAuth.auth.getUser(jwt);
  if (userError || !userData?.user) return json({ error: "Unauthorized" }, 401);

  try {
    const { text } = await req.json();
    if (!text || typeof text !== "string") {
      return json({ error: "Texte manquant" }, 400);
    }

    if (!GEMINI_API_KEY) {
      return json({ action: "unknown", reason: "Clé GEMINI_API_KEY non configurée dans Supabase Secrets." });
    }

    const today = new Date().toISOString().slice(0, 10);

    // 1. Fetch data for context (Q&A mode)
    const [accounts, txs, trades, todos] = await Promise.all([
      supabaseAuth.from("accounts").select("name, balance"),
      supabaseAuth.from("transactions").select("type, amount, category, description, date").order("date", { ascending: false }).limit(30),
      supabaseAuth.from("trades").select("side, pair, amount, price, total, sold_by_id"),
      supabaseAuth.from("todos").select("title, type, date, done").eq("done", false).limit(10)
    ]);

    const contextStr = `
    DONNÉES ACTUELLES DE L'UTILISATEUR:
    - Comptes: ${JSON.stringify(accounts.data)}
    - Dernières 30 transactions: ${JSON.stringify(txs.data)}
    - Trades Crypto (positions ouvertes = sold_by_id null): ${JSON.stringify(trades.data)}
    - Tâches à venir: ${JSON.stringify(todos.data)}
    `;

    const systemPrompt = `Tu es LifeOS AI, un assistant personnel et financier. Date d'aujourd'hui: ${today}.
    
    ${contextStr}

    Tu dois choisir entre 2 modes:
    MODE 1: Répondre à une question de l'utilisateur (ex: "Combien j'ai dépensé en Dining ?", "Quel est mon solde ?"). 
    Si c'est une question, utilise les données ci-dessus pour répondre de manière précise et conversationnelle en français.
    Retourne: {"action":"chat","reply":"Ta réponse ici"}

    MODE 2: Ajouter des données (dépense, virement, tâche, objectif).
    Actions possibles:
    1. add_transaction — une dépense ou un revenu unique.
      Champs: type ("expense" ou "income"), amount (nombre), desc (texte), category (Groceries, Dining, Transport, Entertainment, Utilities, Salary, Income, Other), date (YYYY-MM-DD).
    2. transfer — un virement entre comptes.
      Champs: amount (nombre), from_account (texte), to_account (texte), desc (texte), date (YYYY-MM-DD).
    3. add_task — une tâche ou un rendez-vous.
      Champs: title (texte), type ("Task" ou "Meeting"), date (YYYY-MM-DD), time (HH:MM ou vide).
    4. add_goal — un objectif d'épargne.
      Champs: title (texte), target_amount (nombre), current_amount (nombre), target_date (YYYY-MM-DD ou vide).

    Si tu ne comprends pas ou s'il manque des infos cruciales, retourne:
    {"action":"unknown","reason":"Explication en français"}

    Réponds UNIQUEMENT avec un objet JSON valide, sans texte autour, selon un de ces formats exacts:
    {"action":"chat","reply":""}
    {"action":"add_transaction","type":"expense","amount":0,"desc":"","category":"","date":""}
    {"action":"transfer","amount":0,"from_account":"","to_account":"","desc":"","date":""}
    {"action":"add_task","title":"","type":"","date":"","time":""}
    {"action":"add_goal","title":"","target_amount":0,"current_amount":0,"target_date":""}
    {"action":"unknown","reason":""}

    Phrase de l'utilisateur: "${text}"`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    // Utilisation de ton modèle Gemini existant
    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${GEMINI_API_KEY}`;

    const geminiRes = await fetch(geminiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: systemPrompt }] }],
        generationConfig: { responseMimeType: "application/json" }
      }),
      signal: controller.signal
    }).finally(() => clearTimeout(timeoutId));

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      console.error("Erreur Gemini:", errText);
      return json({ action: "unknown", reason: `Erreur Gemini (${geminiRes.status}): ${errText.slice(0, 150)}` }, 200);
    }

    const geminiData = await geminiRes.json();
    const rawText = geminiData.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!rawText) {
      return json({ action: "unknown", reason: "Réponse vide de l'IA." });
    }

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return json({ action: "unknown", reason: "Réponse de l'IA non interprétable." });
    }

    return json(parsed);
  } catch (e: any) {
    console.error("ai-command error:", e);
    if (e.name === "AbortError") {
      return json({ action: "unknown", reason: "L'IA a mis trop de temps à répondre (Timeout)." }, 200);
    }
    return json({ error: e.message || "Erreur interne" }, 500);
  }
});