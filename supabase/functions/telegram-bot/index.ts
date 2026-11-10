// supabase/functions/telegram-bot/index.ts
//
// Two entry points, now both protected:
//  - POST from Telegram (webhook): must carry Telegram's secret-token header
//    AND come from your own chat id. Anything else is ignored/rejected.
//  - GET from pg_cron (every minute): must carry the x-cron-secret header.
//
// The secret checks only apply once the secrets exist, so you can deploy first
// and switch them on afterwards (see steps in the chat).
//
// Deploy: supabase functions deploy telegram-bot --no-verify-jwt
// (--no-verify-jwt is required: Telegram and pg_cron can't send a Supabase JWT)
//
// Secrets: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID (already set)
//          TELEGRAM_WEBHOOK_SECRET, CRON_SECRET (new)

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";

const TELEGRAM_BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN")!;
const TELEGRAM_CHAT_ID = Deno.env.get("TELEGRAM_CHAT_ID")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const WEBHOOK_SECRET = Deno.env.get("TELEGRAM_WEBHOOK_SECRET");
const CRON_SECRET = Deno.env.get("CRON_SECRET");

// Telegram parse_mode HTML breaks on < > & in user text (store names, task titles...)
const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// "YYYY-MM-DD" in Paris time (toISOString is UTC and gives the wrong day after midnight)
function parisDateIso(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(d);
}

async function tg(method: string, payload: unknown) {
  await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

async function sendTelegramMessage(text: string, inlineKeyboard: any = null) {
  const body: any = { chat_id: TELEGRAM_CHAT_ID, text, parse_mode: "HTML" };
  if (inlineKeyboard) body.reply_markup = { inline_keyboard: inlineKeyboard };
  await tg("sendMessage", body);
}

serve(async (req) => {
  try {
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    const loadState = async () => {
      const { data } = await supabase.from("app_state").select("data").eq("id", "main_user").single();
      return data ? data.data : null;
    };
    const saveState = (state: any) =>
      supabase.from("app_state").update({ data: state, updated_at: new Date().toISOString() }).eq("id", "main_user");

    // =================================================================
    // 1. TELEGRAM WEBHOOK (POST)
    // =================================================================
    if (req.method === "POST") {
      if (WEBHOOK_SECRET && req.headers.get("x-telegram-bot-api-secret-token") !== WEBHOOK_SECRET) {
        return new Response("Forbidden", { status: 403 });
      }

      const body = await req.json();

      // Only ever act for your own chat
      const fromChat = String(body.callback_query?.message?.chat?.id ?? body.message?.chat?.id ?? "");
      if (fromChat !== String(TELEGRAM_CHAT_ID)) return new Response("OK", { status: 200 });

      // --- A: inline keyboard clicks ---
      if (body.callback_query) {
        const data: string = body.callback_query.data || "";
        await tg("answerCallbackQuery", { callback_query_id: body.callback_query.id }); // stops the button spinner

        const state = await loadState();
        if (!state) return new Response("No state", { status: 200 });

        if (data.startsWith("done_inv_")) {
          const inv = state.inventories?.find((i: any) => i.id === parseInt(data.split("_")[2]));
          if (inv && !inv.done) {
            inv.done = true;
            await saveState(state);
            await sendTelegramMessage(`✅ L'inventaire <b>${esc(inv.store)}</b> a été validé.`);
          }
        } else if (data.startsWith("done_todo_")) {
          const todo = state.todos?.find((t: any) => t.id === parseInt(data.split("_")[2]));
          if (todo && !todo.done) {
            todo.done = true;
            await saveState(state);
            await sendTelegramMessage(`✅ <b>${esc(todo.title)}</b> a été rayé de ta liste.`);
          }
        } else if (data.startsWith("selacct|")) {
          // selacct|a1|15.5|Macdo  -> step 2: choose category
          const parts = data.split("|");
          const acctId = parts[1], montant = parts[2], desc = parts.slice(3).join("|");
          const cat = (label: string, c: string) => ({ text: label, callback_data: `paycat|${acctId}|${montant}|${c}|${desc}` });
          const keyboard = [
            [cat("🛒 Groceries", "Groceries"), cat("🍔 Dining", "Dining")],
            [cat("🚗 Transport", "Transport"), cat("🎉 Entertainment", "Entertainment")],
            [cat("🏠 Rent/Util", "Utilities"), cat("🛍️ Other", "Other")],
          ];
          await sendTelegramMessage(`🏦 Compte sélectionné.\n\n<i>2️⃣ Quelle est la catégorie pour <b>${esc(desc)}</b> ?</i>`, keyboard);
        } else if (data.startsWith("paycat|")) {
          // paycat|a1|15.5|Dining|Macdo -> step 3: save
          const parts = data.split("|");
          const acctId = parts[1], amount = parseFloat(parts[2]), category = parts[3];
          const desc = parts.slice(4).join("|");

          const acct = state.accounts?.find((a: any) => a.id === acctId);
          if (acct && !isNaN(amount) && amount > 0) {
            acct.balance -= amount;
            if (!state.transactions) state.transactions = [];
            state.transactions.push({
              id: Date.now(), type: "expense", date: parisDateIso(), desc, cat: category,
              amount, acct: acctId, balanceAfter: acct.balance,
            });
            await saveState(state);
            await sendTelegramMessage(
              `✅ <b>Dépense enregistrée !</b>\n💰 Compte : ${esc(acct.name)}\n📉 Nouveau solde : ${acct.balance.toFixed(2)} €\n🏷️ Catégorie : ${esc(category)}`
            );
          }
        }
        return new Response("OK", { status: 200 });
      }

      // --- B: text messages ---
      if (body.message?.text) {
        const text: string = body.message.text.trim();

        if (text === "/start" || text === "/help" || text === "/menu") {
          await sendTelegramMessage(
            `🤖 <b>Assistant LifeOS</b>\n\nVoici les commandes rapides :\n\n` +
            `💸 <b>/pay [montant] [description]</b>\n<i>Ex: /pay 15.50 McDo</i>\n\n` +
            `⚡ <b>/todo [titre] @ [HH:MM]</b>\n<i>Ex: /todo Appeler la banque @ 14:00</i>\n\n` +
            `ℹ️ Tu recevras automatiquement tes rappels RGIS et tes alertes ici !`
          );
        } else if (text.startsWith("/pay ")) {
          const raw = text.replace("/pay ", "").trim();
          const firstSpace = raw.indexOf(" ");
          const montantStr = firstSpace !== -1 ? raw.substring(0, firstSpace) : raw;
          let desc = firstSpace !== -1 ? raw.substring(firstSpace).trim() : "Achat Rapide";
          const montant = parseFloat(montantStr.replace(",", "."));

          if (isNaN(montant) || montant <= 0) {
            await sendTelegramMessage("❌ Format incorrect. Exemple : <code>/pay 14.50 Carrefour</code>");
            return new Response("OK", { status: 200 });
          }
          // Telegram callback_data is limited to 64 bytes
          if (desc.length > 20) desc = desc.substring(0, 20) + "...";

          const state = await loadState();
          if (state?.accounts) {
            const keyboard: any[] = [];
            let row: any[] = [];
            state.accounts.forEach((acct: any, index: number) => {
              row.push({ text: `🏦 ${acct.name}`, callback_data: `selacct|${acct.id}|${montant}|${desc}` });
              if (row.length === 2 || index === state.accounts.length - 1) { keyboard.push(row); row = []; }
            });
            await sendTelegramMessage(
              `💳 <b>Nouvelle dépense : ${montant.toFixed(2)} €</b>\n📝 Note : ${esc(desc)}\n\n<i>1️⃣ Depuis quel compte as-tu payé ?</i>`,
              keyboard
            );
          }
        } else if (text.startsWith("/todo ")) {
          const rawTodo = text.replace("/todo ", "").trim();
          let title = rawTodo, time = "—";
          if (rawTodo.includes("@")) {
            const parts = rawTodo.split("@");
            title = parts[0].trim();
            time = parts[1].trim() || "—";
          }
          const state = await loadState();
          if (state) {
            if (!state.todos) state.todos = [];
            state.todos.push({ id: Date.now(), type: "Task", title, date: parisDateIso(), time, done: false });
            await saveState(state);
            await sendTelegramMessage(`⚡ Tâche ajoutée pour aujourd'hui :\n🔹 <b>${esc(title)}</b> ${time !== "—" ? "à " + esc(time) : ""}`);
          }
        }
      }
      // Any POST ends here: previously unmatched messages fell through to the
      // reminder logic below and could trigger duplicate reminders.
      return new Response("OK", { status: 200 });
    }

    // =================================================================
    // 2. SCHEDULED CHECK (GET from pg_cron, every minute)
    // =================================================================
    if (req.method !== "GET") return new Response("Method not allowed", { status: 405 });
    if (CRON_SECRET && req.headers.get("x-cron-secret") !== CRON_SECRET) {
      return new Response("Unauthorized", { status: 401 });
    }

    const now = new Date();
    const parisTime = new Date(now.toLocaleString("en-US", { timeZone: "Europe/Paris" }));
    const currentHour = parisTime.getHours();
    const currentMinute = parisTime.getMinutes();
    const todayIso = parisDateIso(now);

    const state = await loadState();
    if (!state) return new Response("No data", { status: 200 });

    const todayInventories = (state.inventories || []).filter((i: any) => i.date === todayIso && !i.done);
    const todayTodos = (state.todos || []).filter((t: any) => t.date === todayIso && !t.done);

    if (currentHour === 8 && currentMinute === 0) {
      let msg = `🌅 <b>Bonjour ! Voici ton programme du jour :</b>\n\n`;
      if (todayInventories.length > 0) {
        msg += `🏢 <b>Missions RGIS :</b>\n`;
        todayInventories.forEach((i: any) => { msg += `- ${esc(i.store)} à ${esc(i.time)}\n`; });
        msg += `\n`;
      }
      if (todayTodos.length > 0) {
        msg += `⚡ <b>Tâches & Meetings :</b>\n`;
        todayTodos.forEach((t: any) => { msg += `- ${esc(t.title)} ${t.time !== "—" ? "à " + esc(t.time) : ""}\n`; });
      }
      if (todayInventories.length === 0 && todayTodos.length === 0) msg += `<i>Aucun événement aujourd'hui.</i> ☕`;
      await sendTelegramMessage(msg);
    }

    const minutesOf = (hhmm: string) => {
      const [h, m] = hhmm.split(":");
      return parseInt(h) * 60 + parseInt(m);
    };
    const nowMinutes = currentHour * 60 + currentMinute;

    for (const inv of todayInventories) {
      if (!inv.time || inv.time === "—") continue;
      const diff = minutesOf(inv.time) - nowMinutes;
      if (diff === 60) await sendTelegramMessage(`⚠️ <b>Départ Imminent</b>\nTon inventaire à <b>${esc(inv.store)}</b> commence dans 1 heure (à ${esc(inv.time)}).`);
      if (diff === -15) await sendTelegramMessage(`🏢 <b>Suivi d'activité</b>\nEs-tu bien sur place et as-tu commencé l'inventaire de <b>${esc(inv.store)}</b> ?`, [[{ text: "✅ Oui, j'y suis", callback_data: `done_inv_${inv.id}` }]]);
    }

    for (const todo of todayTodos) {
      if (!todo.time || todo.time === "—") continue;
      const diff = minutesOf(todo.time) - nowMinutes;
      if (diff === 60) await sendTelegramMessage(`⏰ <b>Rappel</b>\nTa tâche/réunion <b>${esc(todo.title)}</b> est prévue dans 1 heure (à ${esc(todo.time)}).`);
      if (diff === -15) await sendTelegramMessage(`⚡ <b>Suivi d'activité</b>\nAs-tu terminé : <b>${esc(todo.title)}</b> ?`, [[{ text: "✅ Tâche terminée", callback_data: `done_todo_${todo.id}` }]]);
    }

    return new Response("Exécution terminée", { status: 200 });
  } catch (error) {
    console.error(error);
    return new Response("Erreur", { status: 500 });
  }
});
