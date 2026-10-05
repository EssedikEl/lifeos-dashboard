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

  const supabaseAuth = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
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

    const systemPrompt = `Tu es un assistant qui convertit une phrase en français en une action structurée pour une app de gestion personnelle. Date d'aujourd'hui: ${today}.

    Actions possibles:

    1. add_transaction — une dépense ou un revenu unique sur un compte.
      Champs:
      - type ("expense" pour une dépense, "income" pour un revenu/salaire/gain, obligatoire)
      - amount (nombre positif, obligatoire)
      - desc (texte court, obligatoire)
      - category (une seule valeur parmi: Groceries, Dining, Transport, Entertainment, Utilities, Salary, Income, Other)
      - date (format YYYY-MM-DD, aujourd'hui par défaut si non précisé)

    2. transfer — un virement/transfert d'argent entre deux comptes.
      Champs:
      - amount (nombre positif, obligatoire)
      - from_account (nom du compte source si mentionné, sinon vide)
      - to_account (nom du compte destinataire si mentionné, sinon vide)
      - desc (texte court, ex: "Virement épargne", obligatoire)
      - date (format YYYY-MM-DD, aujourd'hui par défaut si non précisé)

    3. add_task — une tâche ou un rendez-vous.
      Champs:
      - title (texte court, obligatoire)
      - type (une seule valeur parmi: Task, Meeting)
      - date (format YYYY-MM-DD, aujourd'hui par défaut si non précisé)
      - time (format HH:MM sur 24h, vide si non précisé)

    4. add_goal — un objectif d'épargne ou financier.
      Champs:
      - title (texte court, obligatoire, ex: "Voyage au Japon")
      - target_amount (nombre positif, montant cible à atteindre, obligatoire)
      - current_amount (nombre positif, montant déjà mis de côté, 0 par défaut)
      - target_date (format YYYY-MM-DD, date limite si mentionnée, sinon vide)

    Si la phrase ne correspond clairement à aucune de ces actions, ou s'il manque une information essentielle (comme un montant), réponds avec action "unknown" et un champ reason expliquant brièvement pourquoi en français.

    Réponds UNIQUEMENT avec un objet JSON valide, sans texte autour, selon un de ces cinq formats exacts:
    {"action":"add_transaction","type":"expense","amount":0,"desc":"","category":"","date":""}
    {"action":"transfer","amount":0,"from_account":"","to_account":"","desc":"","date":""}
    {"action":"add_task","title":"","type":"","date":"","time":""}
    {"action":"add_goal","title":"","target_amount":0,"current_amount":0,"target_date":""}
    {"action":"unknown","reason":""}

    Phrase à analyser: "${text}"`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    // Modèle actif gemini-2.5-flash avec clé transmise en paramètre URL
    // Modèle actif standard
    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent?key=${GEMINI_API_KEY}`;

    const geminiRes = await fetch(geminiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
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