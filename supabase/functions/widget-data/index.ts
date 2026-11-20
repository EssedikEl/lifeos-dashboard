// supabase/functions/widget-data/index.ts

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const WIDGET_TOKEN = Deno.env.get("WIDGET_TOKEN");

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-widget-token",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const token = req.headers.get("x-widget-token");
  if (!WIDGET_TOKEN || token !== WIDGET_TOKEN) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });
  }

  const url = new URL(req.url);
  const daysParam = parseInt(url.searchParams.get("days") || "7");
  const view = url.searchParams.get("view") || "agenda";

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  
  // Get the user_id from the main app_state row
  const { data: appState } = await supabase.from("app_state").select("user_id").eq("id", "main_user").single();
  const userId = appState?.user_id;
  if (!userId) return new Response(JSON.stringify({ error: "User not found" }), { status: 404, headers: corsHeaders });

  if (view === "trading") {
    return await handleTrading(supabase, userId, corsHeaders);
  } else {
    return await handleAgenda(supabase, userId, daysParam, corsHeaders);
  }
});

// ==========================================
// 1. AGENDA / CALENDAR WIDGET LOGIC
// ==========================================
async function handleAgenda(supabase: any, userId: string, days: number, corsHeaders: any) {
  // 1. Force the date calculation to use Paris time, not UTC
  const getParisDate = (offsetDays = 0) => {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    return new Intl.DateTimeFormat('en-CA', { 
      timeZone: 'Europe/Paris', 
      year: 'numeric', month: '2-digit', day: '2-digit' 
    }).format(d);
  };

  const todayIso = getParisDate(0);
  const futureIso = getParisDate(days);

  // Fetch all relational data
  const [todos, invs, subs, bdays, txs, budgets] = await Promise.all([
    supabase.from("todos").select("*").eq("done", false).gte("date", todayIso).lte("date", futureIso),
    supabase.from("inventories").select("*").eq("done", false).gte("date", todayIso).lte("date", futureIso),
    supabase.from("subscriptions").select("*").eq("active", true),
    supabase.from("birthdays").select("*"),
    supabase.from("transactions").select("*").gte("date", todayIso.slice(0, 7) + "-01"),
    supabase.from("budgets").select("*").eq("user_id", userId)
  ]);

  const daysArr = [];
  for (let i = 0; i < days; i++) {
    const dStr = getParisDate(i); // Use Paris date for each day in the loop
    const dayItems: any[] = [];
    
    // We need to parse the date string to get the day/month for birthdays
    const [year, month, day] = dStr.split('-');
    const currentDayNum = parseInt(day);
    const currentMonth = parseInt(month) - 1;

    // 1. Todos
    (todos.data || []).filter(t => t.date === dStr).forEach(t => {
      dayItems.push({ kind: t.type === "Meeting" ? "meeting" : "task", title: t.title, time: t.time });
    });

    // 2. Inventories
    (invs.data || []).filter(i => i.date === dStr).forEach(i => {
      dayItems.push({ kind: "rgis", title: i.store, time: i.time });
    });

    // 3. Subscriptions
    (subs.data || []).forEach(s => {
      if (s.renewal_day === currentDayNum) {
        dayItems.push({ kind: "sub", title: s.name, amount: s.amount });
      }
    });

    // 4. Birthdays
    (bdays.data || []).forEach(b => {
      const bd = new Date(b.date);
      if (bd.getDate() === currentDayNum && bd.getMonth() === currentMonth) {
        dayItems.push({ kind: "bday", title: b.name });
      }
    });

    // Sort by time
    dayItems.sort((a, b) => (a.time || "00:00").localeCompare(b.time || "00:00"));
    daysArr.push({ date: dStr, items: dayItems });
  }

  const monthSpent = (txs.data || []).filter(t => t.type === "expense").reduce((s, t) => s + t.amount, 0);
  
  let nextMission = null;
  if (invs.data && invs.data.length > 0) {
    const sorted = [...invs.data].sort((a, b) => a.date.localeCompare(b.date));
    nextMission = {
      store: sorted[0].store,
      date: sorted[0].date,
      time: sorted[0].time
    };
  }

  const budgetStats = (budgets.data || []).map(b => {
    const spent = (txs.data || []).filter(t => t.type === "expense" && t.category === b.category).reduce((s, t) => s + t.amount, 0);
    return { category: b.category, pct: b.limit_amount > 0 ? Math.round((spent / b.limit_amount) * 100) : 0 };
  });

  return new Response(JSON.stringify({
    generatedAt: new Date().toISOString(),
    today: todayIso, // <--- THIS IS THE CRITICAL FIX. Passing "today" to the widget.
    days: daysArr,
    summary: {
      month_spent: monthSpent,
      next_mission: nextMission,
      subs_week_total: 0, 
      budgets: budgetStats
    }
  }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

// ==========================================
// 2. TRADING WIDGET LOGIC
// ==========================================
async function handleTrading(supabase: any, userId: string, corsHeaders: any) {
  const [tradesRes, dcaRes] = await Promise.all([
    supabase.from("trades").select("*"),
    supabase.from("dca_state").select("*").eq("user_id", userId).single()
  ]);

  const trades = tradesRes.data || [];
  const dca = dcaRes.data || {};
  
  const openBuys = trades.filter((t: any) => t.side === "buy" && !t.sold_by_id);
  const closedTrades = trades.filter((t: any) => t.side === "sell" && t.linked_buy_id);

  const pairs = [...new Set(openBuys.map((t: any) => t.pair))];
  const prices: Record<string, number> = {};
  
  await Promise.all(pairs.map(async (pair: any) => {
    try {
      const cleanPair = pair.includes("-") ? pair : pair.replace("USDC", "-USDC");
      const res = await fetch(`https://api.coinbase.com/v2/prices/${cleanPair}/spot`);
      if (res.ok) {
        const json = await res.json();
        prices[pair] = parseFloat(json.data.amount);
      }
    } catch (e) {}
  }));

  let totalValue = 0;
  let totalCost = 0;
  
  const positions = openBuys.map((t: any) => {
    const lp = prices[t.pair] || 0;
    const val = lp > 0 ? lp * t.amount : null;
    const pnl = val !== null ? val - t.total : null;
    if (val) {
      totalValue += val;
      totalCost += t.total;
    }
    return {
      ticker: t.pair.replace("-USDC", ""),
      value: val,
      pnl_pct: pnl !== null && t.total > 0 ? (pnl / t.total) * 100 : null
    };
  });

  const unrealizedPnl = totalValue - totalCost;
  const unrealizedPct = totalCost > 0 ? (unrealizedPnl / totalCost) * 100 : 0;

  const realizedPnl = closedTrades.reduce((s: number, t: any) => {
    const buy = trades.find((b: any) => b.id === t.linked_buy_id);
    return s + (buy ? t.total - buy.total : 0);
  }, 0);

  const wins = closedTrades.filter((t: any) => {
    const buy = trades.find((b: any) => b.id === t.linked_buy_id);
    return buy && t.total > buy.total;
  }).length;

  const dcaSettings = {
    buyAmount: dca.buy_amount || 50,
    longLevels: dca.long_levels || [-15, -30, -50],
    shortBuyLevels: dca.short_buy_levels || [-8, -15, -25],
    shortSellLevels: dca.short_sell_levels || [8, 15, 25],
    longBalance: parseFloat(dca.long_balance || 0),
    shortBalance: parseFloat(dca.short_balance || 0)
  };

  // --- DÉBUT DE LA LOGIQUE EXACTE DE DCA.JS ---
  
  function extendLevels(baseLevels: number[], pctChange: number): number[] {
    const levels = [...baseLevels];
    const isNegative = levels[0] < 0;
    const gap = Math.abs(levels[levels.length - 1] - levels[levels.length - 2]);
    let guard = 0;
    while (guard < 50 && (isNegative ? pctChange <= levels[levels.length - 1] : pctChange >= levels[levels.length - 1])) {
      levels.push(isNegative ? levels[levels.length - 1] - gap : levels[levels.length - 1] + gap);
      guard++;
    }
    return levels;
  }

  const buySignals = [];
  const sellSignals = [];

  // 1. BUY SIGNALS (On prend le DERNIER achat pour chaque paire)
  const openLongBuys = openBuys.filter((t: any) => (t.term || 'long') === 'long');
  const openShortBuys = openBuys.filter((t: any) => t.term === 'short');

  const uniqueLongPairs = [...new Set(openLongBuys.map((t: any) => t.pair))];
  uniqueLongPairs.forEach(pair => {
    const matches = openLongBuys.filter((t: any) => t.pair === pair);
    matches.sort((a: any, b: any) => (a.date || '').localeCompare(b.date || '') || a.id - b.id);
    const lastBuy = matches[matches.length - 1];
    if (!lastBuy) return;

    const currentPrice = prices[pair] || lastBuy.price;
    const pctChange = ((currentPrice - lastBuy.price) / lastBuy.price) * 100;
    
    const levels = extendLevels(dcaSettings.longLevels, pctChange);
    let reachedCount = 0;
    levels.forEach(lv => { if (pctChange <= lv) reachedCount++; });
    const nextLevel = levels[reachedCount] !== undefined ? levels[reachedCount] : null;
    
    let status = 'waiting';
    if (reachedCount > 0) {
      status = dcaSettings.longBalance >= dcaSettings.buyAmount ? 'buy' : 'no_funds';
    }
    
    buySignals.push({
        ticker: pair.replace('-USDC', ''), term: 'long', status, amount: status === 'buy' ? dcaSettings.buyAmount : 0,
        reached: reachedCount, next_level: nextLevel, pct: pctChange,
        to_go: nextLevel !== undefined ? Math.abs(nextLevel - pctChange) : 999
    });
  });

  const uniqueShortPairs = [...new Set(openShortBuys.map((t: any) => t.pair))];
  uniqueShortPairs.forEach(pair => {
    const matches = openShortBuys.filter((t: any) => t.pair === pair);
    matches.sort((a: any, b: any) => (a.date || '').localeCompare(b.date || '') || a.id - b.id);
    const lastBuy = matches[matches.length - 1];
    if (!lastBuy) return;

    const currentPrice = prices[pair] || lastBuy.price;
    const pctChange = ((currentPrice - lastBuy.price) / lastBuy.price) * 100;
    
    const levels = extendLevels(dcaSettings.shortBuyLevels, pctChange);
    let reachedCount = 0;
    levels.forEach(lv => { if (pctChange <= lv) reachedCount++; });
    const nextLevel = levels[reachedCount] !== undefined ? levels[reachedCount] : null;
    
    let status = 'waiting';
    if (reachedCount > 0) {
      status = dcaSettings.shortBalance >= dcaSettings.buyAmount ? 'buy' : 'no_funds';
    }
    
    buySignals.push({
        ticker: pair.replace('-USDC', ''), term: 'short', status, amount: status === 'buy' ? dcaSettings.buyAmount : 0,
        reached: reachedCount, next_level: nextLevel, pct: pctChange,
        to_go: nextLevel !== undefined ? Math.abs(nextLevel - pctChange) : 999
    });
  });

  // 2. SELL SIGNALS (On regarde CHAQUE position courte individuellement)
  openShortBuys.forEach((buy: any) => {
    const currentPrice = prices[buy.pair] || buy.price;
    const pctChange = ((currentPrice - buy.price) / buy.price) * 100;
    
    const levels = extendLevels(dcaSettings.shortSellLevels, pctChange);
    let reachedCount = 0;
    levels.forEach(lv => { if (pctChange >= lv) reachedCount++; });
    const nextLevel = levels[reachedCount] !== undefined ? levels[reachedCount] : null;

    const status = reachedCount > 0 ? 'sell' : 'waiting';

    sellSignals.push({
        ticker: buy.pair.replace('-USDC', ''), term: 'short', status, reached: reachedCount,
        next_level: nextLevel, pct: pctChange,
        to_go: nextLevel !== undefined ? Math.abs(nextLevel - pctChange) : 999,
        id: buy.id
    });
  });

  // --- FIN DE LA LOGIQUE ---

  const rank = { buy: 0, sell: 0, no_funds: 1, waiting: 2 };
  buySignals.sort((a: any, b: any) => rank[a.status as keyof typeof rank] - rank[b.status as keyof typeof rank] || a.to_go - b.to_go);
  sellSignals.sort((a: any, b: any) => rank[a.status as keyof typeof rank] - rank[b.status as keyof typeof rank] || a.to_go - b.to_go);

  return new Response(JSON.stringify({
    generatedAt: new Date().toISOString(),
    trading: {
      prices_ok: Object.keys(prices).length === pairs.length,
      value_usd: totalValue,
      pnl_usd: unrealizedPnl,
      pnl_pct: unrealizedPct,
      usdc_total: dcaSettings.longBalance + dcaSettings.shortBalance,
      usdc_long: dcaSettings.longBalance,
      usdc_short: dcaSettings.shortBalance,
      open_count: openBuys.length,
      realized_pnl: realizedPnl,
      win_rate: closedTrades.length > 0 ? Math.round((wins / closedTrades.length) * 100) : null,
      positions: positions,
      buy_signals: buySignals,
      sell_signals: sellSignals
    }
  }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
}