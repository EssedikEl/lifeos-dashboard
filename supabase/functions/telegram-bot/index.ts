import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";

const TELEGRAM_BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN')!;
const TELEGRAM_CHAT_ID = Deno.env.get('TELEGRAM_CHAT_ID')!;
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

async function sendTelegramMessage(text: string, inlineKeyboard: any = null) {
  const url = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`;
  const body: any = { chat_id: TELEGRAM_CHAT_ID, text: text, parse_mode: 'HTML' };
  
  if (inlineKeyboard) {
    body.reply_markup = { inline_keyboard: inlineKeyboard };
  }
  
  await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
}

serve(async (req) => {
  try {
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    
    // =================================================================
    // 1. RÉCEPTION DES CLICS TELEGRAM
    // =================================================================
    if (req.method === 'POST') {
      const body = await req.json();
      
      if (body.callback_query) {
        const data = body.callback_query.data; 
        
        // Clic sur un Inventaire RGIS
        if (data.startsWith('done_inv_')) {
          const invId = parseInt(data.split('_')[2]);
          const { data: stateData } = await supabase.from('app_state').select('data').eq('id', 'main_user').single();
          
          if (stateData) {
            const state = stateData.data;
            const inv = state.inventories.find((i: any) => i.id === invId);
            
            if (inv && !inv.done) {
              inv.done = true;
              await supabase.from('app_state').update({ data: state, updated_at: new Date().toISOString() }).eq('id', 'main_user');
              await sendTelegramMessage(`✅ Super ! L'inventaire <b>${inv.store}</b> a été validé.`);
            } else if (inv && inv.done) {
              await sendTelegramMessage(`ℹ️ L'inventaire <b>${inv.store}</b> était déjà marqué comme terminé.`);
            }
          }
        }
        
        // Clic sur une Tâche / Meeting
        else if (data.startsWith('done_todo_')) {
          const todoId = parseInt(data.split('_')[2]);
          const { data: stateData } = await supabase.from('app_state').select('data').eq('id', 'main_user').single();
          
          if (stateData) {
            const state = stateData.data;
            const todo = state.todos.find((t: any) => t.id === todoId);
            
            if (todo && !todo.done) {
              todo.done = true;
              await supabase.from('app_state').update({ data: state, updated_at: new Date().toISOString() }).eq('id', 'main_user');
              await sendTelegramMessage(`✅ Parfait ! <b>${todo.title}</b> a été rayé de ta liste.`);
            } else if (todo && todo.done) {
              await sendTelegramMessage(`ℹ️ <b>${todo.title}</b> était déjà terminé.`);
            }
          }
        }
        return new Response("OK", { status: 200 });
      }
    }

    // =================================================================
    // 2. VÉRIFICATION PROGRAMMÉE (Cron Job)
    // =================================================================
    
    const now = new Date();
    const parisTime = new Date(now.toLocaleString('en-US', { timeZone: 'Europe/Paris' }));
    const currentHour = parisTime.getHours();
    const currentMinute = parisTime.getMinutes();
    
    const year = parisTime.getFullYear();
    const month = String(parisTime.getMonth() + 1).padStart(2, '0');
    const day = String(parisTime.getDate()).padStart(2, '0');
    const todayIso = `${year}-${month}-${day}`;

    const { data: stateData } = await supabase.from('app_state').select('data').eq('id', 'main_user').single();
    if (!stateData) return new Response("No data", { status: 200 });
    
    const state = stateData.data;
    const todayInventories = (state.inventories || []).filter((i: any) => i.date === todayIso && !i.done);
    const todayTodos = (state.todos || []).filter((t: any) => t.date === todayIso && !t.done);

    // --- Briefing de 8h00 ---
    if (currentHour === 8 && currentMinute === 0) {
      let msg = `🌅 <b>Bonjour ! Voici ton programme du jour (${day}/${month}) :</b>\n\n`;
      
      if (todayInventories.length > 0) {
        msg += `🏢 <b>Missions RGIS :</b>\n`;
        todayInventories.forEach((i: any) => { msg += `- ${i.store} à ${i.time} (${i.place})\n`; });
        msg += `\n`;
      }
      if (todayTodos.length > 0) {
        msg += `⚡ <b>Tâches & Meetings :</b>\n`;
        todayTodos.forEach((t: any) => { msg += `- ${t.title} ${t.time && t.time !== '—' ? 'à ' + t.time : ''}\n`; });
      }
      if (todayInventories.length === 0 && todayTodos.length === 0) {
        msg += `<i>Aucun inventaire ou tâche prévu aujourd'hui.</i> ☕`;
      }
      
      await sendTelegramMessage(msg);
    }

    // --- Suivi des inventaires RGIS ---
    for (const inv of todayInventories) {
      if (!inv.time || inv.time === '—') continue;
      const [invHStr, invMStr] = inv.time.split(':');
      const diffMinutes = (parseInt(invHStr) * 60 + parseInt(invMStr)) - (currentHour * 60 + currentMinute);

      if (diffMinutes === 60) {
        await sendTelegramMessage(`⚠️ <b>Départ Imminent</b>\nTon inventaire à <b>${inv.store}</b> commence dans 1 heure (à ${inv.time}).`);
      }
      if (diffMinutes === -15) {
        const keyboard = [[{ text: "✅ Oui, j'y suis", callback_data: `done_inv_${inv.id}` }]];
        await sendTelegramMessage(`🏢 <b>Suivi d'activité</b>\nEs-tu bien sur place et as-tu commencé l'inventaire de <b>${inv.store}</b> ?`, keyboard);
      }
    }

    // --- Suivi des Tâches & Meetings ---
    for (const todo of todayTodos) {
      if (!todo.time || todo.time === '—') continue; // Ignore les tâches sans heure précise
      
      const [todoHStr, todoMStr] = todo.time.split(':');
      const diffMinutes = (parseInt(todoHStr) * 60 + parseInt(todoMStr)) - (currentHour * 60 + currentMinute);

      if (diffMinutes === 60) {
        await sendTelegramMessage(`⏰ <b>Rappel</b>\nTa tâche/réunion <b>${todo.title}</b> est prévue dans 1 heure (à ${todo.time}).`);
      }
      if (diffMinutes === -15) {
        const keyboard = [[{ text: "✅ Tâche terminée", callback_data: `done_todo_${todo.id}` }]];
        await sendTelegramMessage(`⚡ <b>Suivi d'activité</b>\nAs-tu terminé : <b>${todo.title}</b> ?`, keyboard);
      }
    }

    return new Response("Exécution terminée", { status: 200 });
  } catch (error) {
    console.error(error);
    return new Response("Erreur serveur", { status: 500 });
  }
});