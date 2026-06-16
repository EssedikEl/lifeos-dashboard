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
    // 1. RECEPTION DES MESSAGES / ACTIONS (POST)
    // =================================================================
    if (req.method === 'POST') {
      const body = await req.json();

      // --- CAS A : CLICS SUR LES BOUTONS INLINE KEYBOARD ---
      if (body.callback_query) {
        const data = body.callback_query.data;
        
        const { data: stateData } = await supabase.from('app_state').select('data').eq('id', 'main_user').single();
        if (!stateData) return new Response("No state", { status: 200 });
        const state = stateData.data;

        // Validation d'un inventaire ou d'une tâche
        if (data.startsWith('done_inv_')) {
          const invId = parseInt(data.split('_')[2]);
          const inv = state.inventories?.find((i: any) => i.id === invId);
          if (inv && !inv.done) {
            inv.done = true;
            await supabase.from('app_state').update({ data: state, updated_at: new Date().toISOString() }).eq('id', 'main_user');
            await sendTelegramMessage(`✅ L'inventaire <b>${inv.store}</b> a été validé.`);
          }
        } else if (data.startsWith('done_todo_')) {
          const todoId = parseInt(data.split('_')[2]);
          const todo = state.todos?.find((t: any) => t.id === todoId);
          if (todo && !todo.done) {
            todo.done = true;
            await supabase.from('app_state').update({ data: state, updated_at: new Date().toISOString() }).eq('id', 'main_user');
            await sendTelegramMessage(`✅ <b>${todo.title}</b> a été rayé de ta liste.`);
          }
        }

        // ==========================================
        // FLUX APPLE PAY - ÉTAPE 2 : CHOIX DU COMPTE
        // ==========================================
        else if (data.startsWith('selacct|')) {
          // Format: selacct|a1|15.5|Macdo
          const parts = data.split('|');
          const acctId = parts[1];
          const montant = parts[2];
          const desc = parts.slice(3).join('|');

          // Clavier des catégories exactes de ton application LifeOS
          const keyboard = [
            [
              { text: "🛒 Groceries", callback_data: `paycat|${acctId}|${montant}|Groceries|${desc}` },
              { text: "🍔 Dining", callback_data: `paycat|${acctId}|${montant}|Dining|${desc}` }
            ],
            [
              { text: "🚗 Transport", callback_data: `paycat|${acctId}|${montant}|Transport|${desc}` },
              { text: "🎉 Entertainment", callback_data: `paycat|${acctId}|${montant}|Entertainment|${desc}` }
            ],
            [
              { text: "🏠 Rent/Util", callback_data: `paycat|${acctId}|${montant}|Utilities|${desc}` },
              { text: "🛍️ Other", callback_data: `paycat|${acctId}|${montant}|Other|${desc}` }
            ]
          ];

          await sendTelegramMessage(`🏦 Compte sélectionné.\n\n<i>2️⃣ Quelle est la catégorie pour <b>${desc}</b> ?</i>`, keyboard);
        }

        // ==========================================
        // FLUX APPLE PAY - ÉTAPE 3 : SAUVEGARDE FINALE
        // ==========================================
        else if (data.startsWith('paycat|')) {
          // Format: paycat|a1|15.5|Dining|Macdo
          const parts = data.split('|');
          const acctId = parts[1];
          const amount = parseFloat(parts[2]);
          const category = parts[3];
          const desc = parts.slice(4).join('|');

          const acct = state.accounts?.find((a: any) => a.id === acctId);
          if (acct) {
            acct.balance -= amount;
            if (!state.transactions) state.transactions = [];
            
            state.transactions.push({
              id: Date.now(),
              type: 'expense',
              date: new Date().toISOString().slice(0, 10),
              desc: desc,
              cat: category,
              amount: amount,
              acct: acctId,
              balanceAfter: acct.balance
            });

            await supabase.from('app_state').update({ data: state, updated_at: new Date().toISOString() }).eq('id', 'main_user');
            await sendTelegramMessage(`✅ <b>Dépense enregistrée !</b>\n💰 Compte : ${acct.name}\n📉 Nouveau solde : ${acct.balance.toFixed(2)} €\n🏷️ Catégorie : ${category}`);
          }
        }
        return new Response("OK", { status: 200 });
      }

      // --- CAS B : MESSAGES TEXTES ENTRANTS ---
      if (body.message && body.message.text) {
        const text = body.message.text.trim();

        // 📋 COMMANDE MENU : /start, /help ou /menu
        if (text === '/start' || text === '/help' || text === '/menu') {
          const menuText = `🤖 <b>Assistant LifeOS</b>\n\n` +
                           `Voici les commandes rapides que tu peux utiliser :\n\n` +
                           `💸 <b>/pay [montant] [description]</b>\n` +
                           `<i>Ex: /pay 15.50 McDo</i>\n\n` +
                           `⚡ <b>/todo [titre] @ [HH:MM]</b>\n` +
                           `<i>Ex: /todo Appeler la banque @ 14:00</i>\n\n` +
                           `ℹ️ Tu recevras automatiquement tes rappels RGIS et tes alertes ici !`;
          await sendTelegramMessage(menuText);
          return new Response("OK", { status: 200 });
        }
        
        // 🛍️ COMMANDE DEPENSE : /pay [montant] [description]
        if (text.startsWith('/pay ')) {
          const raw = text.replace('/pay ', '').trim();
          const firstSpace = raw.indexOf(' ');
          const montantStr = firstSpace !== -1 ? raw.substring(0, firstSpace) : raw;
          let desc = firstSpace !== -1 ? raw.substring(firstSpace).trim() : "Achat Rapide";
          const montant = parseFloat(montantStr.replace(',', '.'));

          if (isNaN(montant)) {
            await sendTelegramMessage("❌ Format incorrect. Exemple : `/pay 14.50 Carrefour`");
            return new Response("OK", { status: 200 });
         }

         // Sécurité Telegram (la donnée d'un bouton est limitée à 64 octets, on raccourcit la description si elle est trop longue)
         if (desc.length > 20) desc = desc.substring(0, 20) + '...';

         // Récupération dynamique de tes comptes depuis Supabase
         const { data: stateData } = await supabase.from('app_state').select('data').eq('id', 'main_user').single();
         if (stateData && stateData.data.accounts) {
           const accounts = stateData.data.accounts;
           const keyboard = [];
           let row: any[] = [];
           
           accounts.forEach((acct: any, index: number) => {
             row.push({
               text: `🏦 ${acct.name}`,
               callback_data: `selacct|${acct.id}|${montant}|${desc}`
             });
             if (row.length === 2 || index === accounts.length - 1) {
               keyboard.push(row);
               row = [];
             }
           });

           await sendTelegramMessage(`💳 <b>Nouvelle dépense : ${montant.toFixed(2)} €</b>\n📝 Note : ${desc}\n\n<i>1️⃣ Depuis quel compte as-tu payé ?</i>`, keyboard);
         }
         return new Response("OK", { status: 200 });
        }

        // 📝 COMMANDE TACHE RAPIDE : /todo
        if (text.startsWith('/todo ')) {
          const rawTodo = text.replace('/todo ', '').trim();
          let title = rawTodo;
          let time = '—';

          if (rawTodo.includes('@')) {
            const parts = rawTodo.split('@');
            title = parts[0].trim();
            time = parts[1].trim();
          }

          const { data: stateData } = await supabase.from('app_state').select('data').eq('id', 'main_user').single();
          if (stateData) {
            const state = stateData.data;
            if (!state.todos) state.todos = [];
            
            state.todos.push({
              id: Date.now(),
              type: 'Task',
              title: title,
              date: new Date().toISOString().slice(0, 10),
              time: time,
              done: false
            });

            await supabase.from('app_state').update({ data: state, updated_at: new Date().toISOString() }).eq('id', 'main_user');
            await sendTelegramMessage(`⚡ Tâche ajoutée pour aujourd'hui :\n🔹 <b>${title}</b> ${time !== '—' ? 'à ' + time : ''}`);
          }
          return new Response("OK", { status: 200 });
        }
      }
    }

    // =================================================================
    // 2. VERIFICATION PROGRAMMÉE (CRON JOB)
    // =================================================================
    const now = new Date();
    const parisTime = new Date(now.toLocaleString('en-US', { timeZone: 'Europe/Paris' }));
    const currentHour = parisTime.getHours();
    const currentMinute = parisTime.getMinutes();
    const todayIso = `${parisTime.getFullYear()}-${String(parisTime.getMonth() + 1).padStart(2, '0')}-${String(parisTime.getDate()).padStart(2, '0')}`;

    const { data: stateData } = await supabase.from('app_state').select('data').eq('id', 'main_user').single();
    if (!stateData) return new Response("No data", { status: 200 });
    const state = stateData.data;

    const todayInventories = (state.inventories || []).filter((i: any) => i.date === todayIso && !i.done);
    const todayTodos = (state.todos || []).filter((t: any) => t.date === todayIso && !t.done);

    if (currentHour === 8 && currentMinute === 0) {
      let msg = `🌅 <b>Bonjour ! Voici ton programme du jour :</b>\n\n`;
      if (todayInventories.length > 0) {
        msg += `🏢 <b>Missions RGIS :</b>\n`;
        todayInventories.forEach((i: any) => { msg += `- ${i.store} à ${i.time}\n`; });
        msg += `\n`;
      }
      if (todayTodos.length > 0) {
        msg += `⚡ <b>Tâches & Meetings :</b>\n`;
        todayTodos.forEach((t: any) => { msg += `- ${t.title} ${t.time !== '—' ? 'à ' + t.time : ''}\n`; });
      }
      if (todayInventories.length === 0 && todayTodos.length === 0) msg += `<i>Aucun événement aujourd'hui.</i> ☕`;
      await sendTelegramMessage(msg);
    }

    for (const inv of todayInventories) {
      if (!inv.time || inv.time === '—') continue;
      const [invHStr, invMStr] = inv.time.split(':');
      const diffMinutes = (parseInt(invHStr) * 60 + parseInt(invMStr)) - (currentHour * 60 + currentMinute);

      if (diffMinutes === 60) await sendTelegramMessage(`⚠️ <b>Départ Imminent</b>\nTon inventaire à <b>${inv.store}</b> commence dans 1 heure (à ${inv.time}).`);
      if (diffMinutes === -15) await sendTelegramMessage(`🏢 <b>Suivi d'activité</b>\nEs-tu bien sur place et as-tu commencé l'inventaire de <b>${inv.store}</b> ?`, [[{ text: "✅ Oui, j'y suis", callback_data: `done_inv_${inv.id}` }]]);
    }

    for (const todo of todayTodos) {
      if (!todo.time || todo.time === '—') continue;
      const [todoHStr, todoMStr] = todo.time.split(':');
      const diffMinutes = (parseInt(todoHStr) * 60 + parseInt(todoMStr)) - (currentHour * 60 + currentMinute);

      if (diffMinutes === 60) await sendTelegramMessage(`⏰ <b>Rappel</b>\nTa tâche/réunion <b>${todo.title}</b> est prévue dans 1 heure (à ${todo.time}).`);
      if (diffMinutes === -15) await sendTelegramMessage(`⚡ <b>Suivi d'activité</b>\nAs-tu terminé : <b>${todo.title}</b> ?`, [[{ text: "✅ Tâche terminée", callback_data: `done_todo_${todo.id}` }]]);
    }

    return new Response("Exécution terminée", { status: 200 });
  } catch (error) {
    console.error(error);
    return new Response("Erreur", { status: 500 });
  }
});