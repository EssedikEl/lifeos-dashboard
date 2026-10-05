import { serve } from "https://deno.land/std@0.168.0/http/server.ts"

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS })
  }

  try {
    const payload = await req.json()
    const apiKey = Deno.env.get('GEMINI_API_KEY')

    if (!apiKey) {
      throw new Error("Clé GEMINI_API_KEY non configurée dans Supabase.")
    }

    const systemPrompt = `
Tu es un CFO personnel et analyste financier senior.
Ton rôle est d'analyser le bilan mensuel d'un utilisateur issu de son application LifeOS.
L'utilisateur combine une activité d'épargne personnelle, du trading spot DCA, et des missions/freelance.

ANALYSE EXIGÉE :
1. Rédige un diagnostic synthétique et direct (sans politesses inutiles).
2. Identifie les corrélations comportementales (ex: dérives de dépenses, gestion des liquidités USDC face aux opportunités DCA, efficacité des objectifs d'épargne).
3. Donne 3 recommandations d'actions concrètes pour le mois suivant.

FORMAT DE RÉPONSE OBLIGATOIRE (JSON STRICT) :
{
  "score_health": 85,
  "headline": "Phrase de synthèse de 15 mots max",
  "kpis": {
    "savings_rate": "32%",
    "top_leak": "Groceries (+15%)",
    "trading_pnl": "+$145.20"
  },
  "markdown_report": "Texte complet structuré en Markdown avec titres et puces"
}
`

    const userPrompt = `Voici les données agrégées du mois ${payload.month} :\n${JSON.stringify(payload, null, 2)}`

    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent?key=${apiKey}`

    const response = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [
            { text: systemPrompt },
            { text: userPrompt }
          ]
        }],
        generationConfig: {
          response_mime_type: "application/json"
        }
      })
    })

    const result = await response.json()
    const rawText = result.candidates[0].content.parts[0].text
    const reportData = JSON.parse(rawText)

    return new Response(JSON.stringify(reportData), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
    })

  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
    })
  }
})