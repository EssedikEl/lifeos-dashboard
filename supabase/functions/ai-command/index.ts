// supabase/functions/ai-command/index.ts

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY")!;
const WIDGET_TOKEN = Deno.env.get("WIDGET_TOKEN");

// Modèle Gemini qui fonctionne chez toi
const GEMINI_MODEL = "gemini-3.5-flash-lite";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-widget-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" }
  });
}

// ==========================================
// DATE HELPERS (Paris timezone)
// ==========================================

function getTodayParis(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function isValidIsoDate(s: any): boolean {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

// ==========================================
// JSON & AMOUNT PARSING (robuste)
// ==========================================

function safeExtractJson(raw: string): any | null {
  if (!raw) return null;
  let cleaned = raw.trim();

  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  }

  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        return JSON.parse(match[0]);
      } catch {
        return null;
      }
    }
    return null;
  }
}

function parseAmount(val: any): number | null {
  if (typeof val === "number") return val > 0 ? val : null;
  if (typeof val === "string") {
    const normalized = val.replace(",", ".").replace(/[^\d.]/g, "");
    const n = parseFloat(normalized);
    return !isNaN(n) && n > 0 ? n : null;
  }
  return null;
}

// ==========================================
// GEMINI CALL
// ==========================================

async function callGemini(prompt: string): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 20000);

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json" }
      }),
      signal: controller.signal
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini ${res.status}: ${errText.slice(0, 200)}`);
    }

    const data = await res.json();
    return data.candidates?.[0]?.content?.parts?.[0]?.text || "";
  } finally {
    clearTimeout(timeoutId);
  }
}

// ==========================================
// ACCOUNT MATCHING
// ==========================================

function pickAccount(accounts: any[]): any | null {
  if (!accounts || accounts.length === 0) return null;
  const revolut = accounts.find(a => /revolut/i.test(a.name || ""));
  if (revolut) return revolut;
  return [...accounts].sort((a, b) => Number(b.balance) - Number(a.balance))[0];
}

function findAccountByName(accounts: any[], name: string | null | undefined): any | null {
  if (!name) return null;
  const n = String(name).toLowerCase().trim();
  if (!n) return null;

  // 1. Match exact
  const exact = accounts.find(a => (a.name || "").toLowerCase().trim() === n);
  if (exact) return exact;

  // 2. Match partiel (dans un sens ou dans l'autre)
  return accounts.find(a => {
    const an = (a.name || "").toLowerCase();
    return an.includes(n) || n.includes(an);
  }) || null;
}

// ==========================================
// HANDLER: SHORTCUT (OCR depuis Share Sheet)
// ==========================================

async function handleShortcut(supabase: any, userId: string, text: string, today: string) {
  // 1. Récupérer les comptes pour que Gemini puisse identifier la banque
  const { data: accountsData } = await supabase
    .from("accounts")
    .select("*")
    .eq("user_id", userId);

  const accounts: any[] = accountsData || [];
  const accountNames = accounts.map(a => a.name).join(", ");

  const systemPrompt = `Tu es un assistant financier.
Le texte suivant est extrait par OCR d'une ou plusieurs notifications bancaires ou reçus.

Il peut contenir UNE OU PLUSIEURS transactions. Tu dois extraire TOUTES les transactions présentes.

Pour chaque transaction:
- amount: le montant dépensé (nombre décimal positif, sans devise, sans signe)
- desc: une description courte (nom du marchand ou type de dépense)
- category: parmi Groceries, Dining, Transport, Entertainment, Utilities, Other
- date: format YYYY-MM-DD
- account: le nom exact d'un compte parmi [${accountNames}], ou null si la banque n'est pas identifiable dans le texte

Règles importantes:
- IGNORE complètement les soldes (ex: "Solde EUR : 68,85 €").
- Le montant dépensé est celui débité, pas le solde.
- Si le texte contient plusieurs lignes "Vous avez dépensé ...", retourne une transaction par ligne.
- Ne regroupe pas et n'additionne pas les montants.

Règles pour la date:
- Date d'aujourd'hui = ${today} (heure de Paris).
- La capture est partagée au moment où tu reçois ce message, donc par défaut la date est aujourd'hui.
- "Xm ago" ou "Xh ago" (moins de 24h) => date = ${today}.
- "Hier" / "yesterday" / "1d ago" => un jour avant ${today}.
- "2d ago", "3d ago", etc. => N jours avant ${today}.
- Une date explicite dans le texte (ex: "12/12", "le 3 décembre") => utilise cette date (année en cours).
- En cas de doute => ${today}.

Règles pour le compte:
- Cherche dans le texte des indices de la banque/app: nom de la banque, logo, texte type "Revolut", "BNP", "Bourso", "Cash", etc.
- Si tu identifies un compte, mets son nom exact tel qu'il apparaît dans la liste [${accountNames}].
- Si aucun indice n'est présent dans le texte, mets account = null.

Exemple:
"ilévia — Vous avez dépensé 4,20 € — Solde EUR : 68,85 € — 25m ago"
=> {"transactions":[{"amount":4.2,"desc":"ilévia","category":"Transport","date":"${today}","account":"Revolut"}]}

Réponds UNIQUEMENT avec ce JSON exact:
{"transactions":[{"amount":0,"desc":"","category":"","date":"YYYY-MM-DD","account":null}]}

Texte:
"${text}"`;

  const rawText = await callGemini(systemPrompt);
  const parsed = safeExtractJson(rawText);

  let rawTxs: any[] = [];
  if (parsed && Array.isArray(parsed.transactions)) {
    rawTxs = parsed.transactions;
  } else if (parsed && (parsed.amount || parsed.montant)) {
    rawTxs = [parsed];
  }

  const cleanTxs = rawTxs
    .map((t: any) => ({
      amount: parseAmount(t.amount ?? t.montant),
      desc: t.desc || t.description || "Dépense (Raccourci)",
      category: t.category || "Other",
      date: isValidIsoDate(t.date) ? t.date : today,
      account: t.account || null
    }))
    .filter((t: any) => t.amount !== null && t.amount > 0);

  if (cleanTxs.length === 0) {
    return json({
      error: "Impossible de lire le montant dans l'image.",
      debug: { textRecu: text, geminiRaw: rawText, parsed }
    });
  }

  // 2. Choisir un compte par défaut (fallback)
  const defaultAcct = pickAccount(accounts);
  if (!defaultAcct) return json({ error: "Aucun compte trouvé." }, 404);

  // 3. Construire les lignes et calculer les soldes par compte
  // On trie par date croissante pour que balance_after soit chronologiquement cohérent
  const sortedTxs = [...cleanTxs].sort((a, b) => a.date.localeCompare(b.date));

  const balances: Record<string, number> = {};
  const matchedAccounts: Record<string, any> = {};

  const rows = sortedTxs.map((tx: any) => {
    const matched = findAccountByName(accounts, tx.account);
    const acct = matched || defaultAcct;

    matchedAccounts[acct.id] = acct;
    if (balances[acct.id] === undefined) balances[acct.id] = Number(acct.balance);

    balances[acct.id] -= tx.amount;

    return {
      user_id: userId,
      type: "expense",
      date: tx.date,
      description: tx.desc,
      category: tx.category,
      amount: tx.amount,
      account_id: acct.id,
      balance_after: balances[acct.id],
      __account_name: acct.name,
      __matched: !!matched
    };
  });

  // On retire les champs internes pour l'insertion
  const insertRows = rows.map(r => {
    const { __account_name, __matched, ...rest } = r;
    return rest;
  });

  // 4. Insérer toutes les transactions
  const { error: txError } = await supabase.from("transactions").insert(insertRows);
  if (txError) {
    return json({ error: "Erreur transaction: " + txError.message }, 500);
  }

  // 5. Mettre à jour chaque compte touché
  await Promise.all(
    Object.entries(balances).map(([acctId, bal]) =>
      supabase.from("accounts").update({ balance: bal }).eq("id", acctId)
    )
  );

  // 6. Message de confirmation
  const total = cleanTxs.reduce((s: number, t: any) => s + t.amount, 0);

  const details = rows
    .map(r => `${r.amount.toFixed(2)}€ ${r.category} (${r.description})${r.__matched ? " → " + r.__account_name : " → " + r.__account_name + " (défaut)"}`)
    .join(", ");

  let message: string;
  if (rows.length === 1) {
    const r = rows[0];
    message = `${r.amount.toFixed(2)}€ ajouté dans ${r.category} (${r.description})${r.__matched ? " → " + r.__account_name : " → " + r.__account_name + " (défaut)"}`;
  } else {
    message = `${rows.length} dépenses ajoutées (${total.toFixed(2)}€) : ${details}`;
  }

  return json({
    success: true,
    count: rows.length,
    message
  });
}

// ==========================================
// HANDLER: WEB APP (chat + actions)
// ==========================================

async function handleWebCommand(supabase: any, userId: string, text: string, today: string) {
  const [accounts, txs, trades, todos] = await Promise.all([
    supabase.from("accounts").select("name, balance"),
    supabase.from("transactions").select("type, amount, category, description, date")
      .order("date", { ascending: false }).limit(30),
    supabase.from("trades").select("side, pair, amount, price, total, sold_by_id"),
    supabase.from("todos").select("title, type, date, done").eq("done", false).limit(10)
  ]);

  const contextStr = `
DONNÉES ACTUELLES DE L'UTILISATEUR:
- Comptes: ${JSON.stringify(accounts.data)}
- Dernières 30 transactions: ${JSON.stringify(txs.data)}
- Trades Crypto (positions ouvertes = sold_by_id null): ${JSON.stringify(trades.data)}
- Tâches à venir: ${JSON.stringify(todos.data)}
`;

  const systemPrompt = `Tu es LifeOS AI, un assistant personnel et financier. Date d'aujourd'hui: ${today} (heure de Paris).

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

Règles sur les dates:
- Aujourd'hui = ${today}.
- "hier" => ${today} - 1 jour.
- "avant-hier" => ${today} - 2 jours.
- "lundi", "mardi", etc. => le prochain jour correspondant.
- "le 15", "le 3 décembre" => la date correspondante.
- Si aucune date n'est précisée => ${today}.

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

  const rawText = await callGemini(systemPrompt);
  const parsed = safeExtractJson(rawText);

  if (!parsed) {
    return json({ action: "unknown", reason: "Réponse de l'IA non interprétable." });
  }

  if (parsed.date !== undefined && !isValidIsoDate(parsed.date)) {
    parsed.date = today;
  }
  if (parsed.target_date !== undefined && parsed.target_date && !isValidIsoDate(parsed.target_date)) {
    parsed.target_date = "";
  }

  return json(parsed);
}

// ==========================================
// MAIN HANDLER
// ==========================================

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  const widgetToken = req.headers.get("x-widget-token");
  const isShortcut = Boolean(widgetToken && WIDGET_TOKEN && widgetToken === WIDGET_TOKEN);

  let userId: string | null = null;
  let supabaseClient;

  if (isShortcut) {
    supabaseClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const { data } = await supabaseClient
      .from("app_state")
      .select("user_id")
      .eq("id", "main_user")
      .single();
    userId = data?.user_id ?? null;
  } else {
    const authHeader = req.headers.get("Authorization");
    const jwt = authHeader?.replace("Bearer ", "");
    if (!jwt) return json({ error: "Unauthorized" }, 401);

    supabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${jwt}` } }
    });
    const { data: userData, error: userError } = await supabaseClient.auth.getUser(jwt);
    if (userError || !userData?.user) return json({ error: "Unauthorized" }, 401);
    userId = userData.user.id;
  }

  if (!userId) return json({ error: "Unauthorized" }, 401);

  try {
    const { text } = await req.json();
    if (!text || typeof text !== "string") {
      return json({ error: "Texte manquant" }, 400);
    }

    if (!GEMINI_API_KEY) {
      return json({ action: "unknown", reason: "Clé GEMINI_API_KEY non configurée dans Supabase Secrets." });
    }

    const today = getTodayParis();

    if (isShortcut) {
      return await handleShortcut(supabaseClient, userId, text, today);
    } else {
      return await handleWebCommand(supabaseClient, userId, text, today);
    }

  } catch (e: any) {
    console.error("ai-command error:", e);
    if (e.name === "AbortError") {
      return json({ action: "unknown", reason: "L'IA a mis trop de temps à répondre (Timeout)." }, 200);
    }
    return json({ error: e.message || "Erreur interne" }, 500);
  }
});