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
    const footballApiKey = Deno.env.get('FOOTBALL_DATA_API_KEY')
    if (!footballApiKey) {
      throw new Error("FOOTBALL_DATA_API_KEY non configurée dans les secrets Supabase.")
    }

    // Date du jour exacte en heure de Paris (YYYY-MM-DD)
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Paris',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date())

    const url = `https://api.football-data.org/v4/matches?date=${today}`
    console.log(`Appel API Football pour la date : ${today}`)

    const response = await fetch(url, {
      headers: { 'X-Auth-Token': footballApiKey }
    })

    const textBody = await response.text()

    // Si l'API externe renvoie une erreur (403, 429, etc.), on l'attrape proprement
    if (!response.ok) {
      throw new Error(`API Football Erreur ${response.status}: ${textBody}`)
    }

    let data;
    try {
      data = JSON.parse(textBody)
    } catch (_e) {
      throw new Error(`L'API n'a pas renvoyé du JSON valide : ${textBody}`)
    }

    const matches = data.matches || []

    // Filtrage strict : Real Madrid ou FC Barcelona
    const filteredMatches = matches.filter((m: any) => {
      const home = (m.homeTeam?.name || '').toLowerCase()
      const away = (m.awayTeam?.name || '').toLowerCase()
      return home.includes('real madrid') || away.includes('real madrid') ||
             home.includes('barcelona') || away.includes('barcelona')
    })

    const formattedEvents = filteredMatches.map((m: any) => {
      const matchTime = new Date(m.utcDate).toLocaleTimeString('fr-FR', { 
        hour: '2-digit', 
        minute: '2-digit', 
        timeZone: 'Europe/Paris' 
      })
      const homeShort = m.homeTeam?.shortName || m.homeTeam?.name || 'Domicile'
      const awayShort = m.awayTeam?.shortName || m.awayTeam?.name || 'Extérieur'
      
      return {
        id: `match_${m.id}`,
        type: 'Match',
        title: `⚽ ${homeShort} vs ${awayShort}`,
        time: matchTime,
        competition: m.competition?.name || 'Compétition',
        utcDate: m.utcDate
      }
    })

    return new Response(JSON.stringify(formattedEvents), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
    })

  } catch (error: any) {
    console.error("Erreur dans l'Edge Function fetch-matches:", error.message)
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
    })
  }
})