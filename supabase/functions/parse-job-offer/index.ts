// supabase/functions/parse-job-offer/index.ts
//
// Reçoit { url } et tente d'en extraire le poste + l'entreprise, en lisant
// (dans cet ordre de priorité) :
//   1. Les données structurées schema.org "JobPosting" (JSON-LD) — présentes
//      sur beaucoup de sites d'offres pour le référencement Google.
//   2. Les balises Open Graph (og:title, og:site_name).
//   3. La balise <title> brute, en dernier recours.
//
// Honnêteté: aucune méthode n'est garantie à 100% — certains sites
// (contenu généré en JavaScript, pages derrière connexion) ne renverront
// pas grand-chose de fiable. Le champ retourné est toujours "meilleur
// effort", à vérifier/corriger côté utilisateur avant de sauvegarder.
//
// Déploiement:
//   supabase functions new parse-job-offer
//   coller ce fichier
//   Aucun secret à configurer: SUPABASE_URL et SUPABASE_ANON_KEY sont
//   injectés automatiquement par Supabase dans toutes les Edge Functions.
//   supabase functions deploy parse-job-offer
//
// Sécurité: pas de token statique ici. La fonction vérifie que l'appel
// vient d'une vraie session utilisateur connectée (le même principe que
// app_state avec RLS) — rien à cacher dans le code client.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  // x-client-info et apikey sont envoyés automatiquement par
  // window.sbClient.functions.invoke() — sans eux ici, le navigateur
  // bloque la requête avant même qu'elle parte (échec silencieux côté client).
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" }
  });
}

const PLATFORM_MAP: Record<string, string> = {
  "linkedin.com": "LinkedIn",
  "indeed.com": "Indeed",
  "welcometothejungle.com": "Welcome to the Jungle",
  "glassdoor.com": "Glassdoor",
  "glassdoor.fr": "Glassdoor",
  "hellowork.com": "HelloWork",
  "apec.fr": "Apec",
  "monster.com": "Monster",
  "monster.fr": "Monster",
  "pole-emploi.fr": "France Travail",
  "francetravail.fr": "France Travail"
};

function guessPlatform(hostname: string): string {
  const clean = hostname.replace(/^www\./, "");
  for (const key in PLATFORM_MAP) {
    if (clean.includes(key)) return PLATFORM_MAP[key];
  }
  return clean;
}

function extractJsonLdJobPosting(html: string): { position?: string; company?: string } {
  const scriptRegex = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = scriptRegex.exec(html)) !== null) {
    try {
      const raw = match[1].trim();
      const parsed = JSON.parse(raw);
      const candidates = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of candidates) {
        const node = item["@graph"] ? item["@graph"].find((n: any) => n["@type"] === "JobPosting") : item;
        if (node && (node["@type"] === "JobPosting" || node["@type"]?.includes?.("JobPosting"))) {
          const position = node.title;
          const company = node.hiringOrganization?.name;
          if (position || company) return { position, company };
        }
      }
    } catch {
      // JSON-LD mal formé ou pas un JobPosting — on continue avec le script suivant
      continue;
    }
  }
  return {};
}

function extractMetaTags(html: string): { position?: string; company?: string } {
  const ogTitleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
  const ogSiteMatch = html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i);
  const titleTagMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);

  let rawTitle = ogTitleMatch?.[1]?.trim() || titleTagMatch?.[1]?.trim() || "";
  let company = ogSiteMatch?.[1]?.trim();

  if (rawTitle) {
    const hiringMatch = rawTitle.match(/^(.+?)\s+hiring\s+(.+?)(?:\s+in\s+.+)?$/i);
    if (hiringMatch) {
      if (!company) company = hiringMatch[1].trim();
      rawTitle = hiringMatch[2].trim();
    } else if (rawTitle.includes(" at ")) {
      const parts = rawTitle.split(" at ");
      if (!company) {
        const subParts = parts[1].split(" - ");
        company = subParts[0]?.trim();
      }
      rawTitle = parts[0]?.trim();
    }

    rawTitle = rawTitle.replace(/\s*-\s*[^|]+$/, "").trim();
    rawTitle = rawTitle.replace(/\s*\|\s*LinkedIn.*$/i, "").trim();
  }

  // Nettoyage radical du champ company s'il contient des résidus de localisation ou de balises LinkedIn
  if (company) {
    // Supprime tout ce qui suit un tiret (tiret simple, long "—", ou " - ") indiquant une ville ou une région
    company = company.split(/\s*[-—]\s*/)[0].trim();
    // Supprime les résidus "at [Nom]" ou "hiring" si restés coincés
    company = company.replace(/^at\s+/i, "").trim();
    company = company.replace(/\s*\|.*$/, "").trim();
  }

  return {
    position: rawTitle || undefined,
    company: company || undefined
  };
}

function posiitonOrNil(val: string) {
  return !val;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  // Vérifie que l'appel vient d'une session utilisateur réelle et valide —
  // window.sbClient.functions.invoke() attache ce jeton automatiquement,
  // rien à gérer côté client.
  const authHeader = req.headers.get("Authorization");
  const jwt = authHeader?.replace("Bearer ", "");
  if (!jwt) {
    return json({ error: "Unauthorized" }, 401);
  }

  const supabaseAuth = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  const { data: userData, error: userError } = await supabaseAuth.auth.getUser(jwt);
  if (userError || !userData?.user) {
    return json({ error: "Unauthorized" }, 401);
  }

  try {
    const { url } = await req.json();
    if (!url || typeof url !== "string") {
      return json({ error: "URL manquante" }, 400);
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      return json({ error: "URL invalide" }, 400);
    }

    const platform = guessPlatform(parsedUrl.hostname);

    const pageRes = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; LifeOS-JobParser/1.0)"
      }
    });

    if (!pageRes.ok) {
      return json({ error: `La page a répondu avec le statut ${pageRes.status}`, platform }, 200);
    }

    const html = await pageRes.text();

    let result = extractJsonLdJobPosting(html);
    if (!result.position && !result.company) {
      result = extractMetaTags(html);
    }

    return json({
      position: result.position || null,
      company: result.company || null,
      platform,
      warning: (!result.position && !result.company)
        ? "Aucune information fiable trouvée sur cette page — merci de compléter manuellement."
        : null
    });
  } catch (e) {
    console.error("parse-job-offer error:", e);
    return json({ error: e.message || "Erreur interne lors de l'extraction" }, 500);
  }
});
