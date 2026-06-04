import { serve } from "https://deno.land/std@0.168.0/http/server.ts"

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS, PATCH, PUT, DELETE',
}

serve(async (req) => {
  // Gestion du protocole CORS Preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    // La fonction attend un payload JSON contenant l'endpoint Notion, la méthode et le body
    const { endpoint, method, body } = await req.json()
    
    // Récupération de la clé secrète stockée en toute sécurité dans Supabase
    const NOTION_API_KEY = Deno.env.get('NOTION_API_KEY')

    if (!NOTION_API_KEY) {
      return new Response(JSON.stringify({ error: 'La clé API Notion n\'est pas configurée sur le serveur Supabase.' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // Requête sortante vers l'API officielle de Notion
    const notionResponse = await fetch(`https://api.notion.com/v1${endpoint}`, {
      method: method || 'GET',
      headers: {
        'Authorization': `Bearer ${NOTION_API_KEY}`,
        'Notion-Version': '2022-06-28',
        'Content-Type': 'application/json'
      },
      body: body ? JSON.stringify(body) : null
    })

    const data = await notionResponse.json()

    return new Response(JSON.stringify(data), {
      status: notionResponse.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })

  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }
})