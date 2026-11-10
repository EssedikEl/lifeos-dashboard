// supabase/functions/widget-data/lib.ts — pure logic (testable): app state -> compact widget payload.
// All dates are "YYYY-MM-DD" strings in Paris time; no timezone maths on the client.

export type Item = { kind: "rgis" | "meeting" | "task" | "sub" | "bday"; title: string; time: string; amount?: number; place?: string };

export const addDays = (iso: string, n: number): string => {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const cleanTime = (t?: string) => (t && t !== "—" ? t : "");
const isTransfer = (t: any) => typeof t.desc === "string" && t.desc.startsWith("[Virement");

export function itemsFor(state: any, iso: string): Item[] {
  const items: Item[] = [];
  const day = Number(iso.slice(8, 10)), monthKey = iso.slice(0, 7);

  (state.inventories || []).forEach((i: any) => {
    if (!i.done && i.date === iso) items.push({ kind: "rgis", title: String(i.store), time: cleanTime(i.time), place: i.place });
  });
  (state.todos || []).forEach((t: any) => {
    if (!t.done && t.date === iso)
      items.push({ kind: t.type === "Meeting" ? "meeting" : "task", title: String(t.title), time: cleanTime(t.time) });
  });
  const paid: any[] = (state.paidSubs && state.paidSubs[monthKey]) || [];
  (state.subscriptions || []).forEach((s: any) => {
    if (s.active && Number(s.renewalDay) === day && !paid.includes(s.id))
      items.push({ kind: "sub", title: String(s.name), time: "", amount: Number(s.amount) || 0 });
  });
  (state.birthdays || []).forEach((b: any) => {
    if (typeof b.date === "string" && b.date.slice(5) === iso.slice(5)) items.push({ kind: "bday", title: String(b.name), time: "" });
  });

  // timed items first (by time), untimed after
  return items.sort((a, b) => (a.time && b.time ? a.time.localeCompare(b.time) : a.time ? -1 : b.time ? 1 : 0));
}

export function buildPayload(state: any, today: string, days: number) {
  const list = Array.from({ length: days }, (_, k) => {
    const date = addDays(today, k);
    return { date, items: itemsFor(state, date) };
  });

  const monthKey = today.slice(0, 7);
  const txs = (state.transactions || []).filter((t: any) => t.date.startsWith(monthKey) && !isTransfer(t));
  const sum = (arr: any[]) => arr.reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const spentByCat: Record<string, number> = {};
  txs.filter((t: any) => t.type === "expense").forEach((t: any) => { spentByCat[t.cat] = (spentByCat[t.cat] || 0) + Number(t.amount); });

  let budget_alert: { category: string; pct: number } | null = null;
  Object.entries(state.budgets || {}).forEach(([cat, limit]: [string, any]) => {
    if (!(limit > 0)) return;
    const pct = Math.round(((spentByCat[cat] || 0) / limit) * 100);
    if (pct >= 75 && (!budget_alert || pct > budget_alert.pct)) budget_alert = { category: cat, pct };
  });

  const budgets = Object.entries(state.budgets || {})
    .filter(([, limit]: [string, any]) => limit > 0)
    .map(([category, limit]: [string, any]) => ({
      category, limit, spent: Math.round((spentByCat[category] || 0) * 100) / 100,
      pct: Math.round(((spentByCat[category] || 0) / limit) * 100),
    }));

  const next = (state.inventories || [])
    .filter((i: any) => !i.done && i.date >= today)
    .sort((a: any, b: any) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")))[0];

  return {
    generatedAt: new Date().toISOString(),
    today,
    days: list,
    summary: {
      cash: (state.accounts || []).reduce((s: number, a: any) => s + (a.balance || 0), 0),
      month_spent: sum(txs.filter((t: any) => t.type === "expense")),
      month_income: sum(txs.filter((t: any) => t.type === "income")),
      budget_alert,
      budgets,
      open_today: list[0] ? list[0].items.filter((i) => i.kind === "task" || i.kind === "meeting").length : 0,
      subs_week_total: list.reduce((s, d) => s + d.items.filter((i) => i.kind === "sub").reduce((x, i) => x + (i.amount || 0), 0), 0),
      next_mission: next ? { store: next.store, date: next.date, time: next.time || "", place: next.place || "" } : null,
    },
  };
}


// ---------------------------------------------------------------------------
// Trading view (same rules as js/dca.js, computed server-side with live prices)
// ---------------------------------------------------------------------------
function extendLevels(base: number[], pct: number): number[] {
  const levels = [...base];
  const neg = levels[0] < 0;
  const gap = levels.length > 1 ? Math.abs(levels[levels.length - 1] - levels[levels.length - 2]) : Math.abs(levels[0] || 10);
  for (let guard = 0; guard < 50 && (neg ? pct <= levels[levels.length - 1] : pct >= levels[levels.length - 1]); guard++) {
    levels.push(neg ? levels[levels.length - 1] - gap : levels[levels.length - 1] + gap);
  }
  return levels;
}

const arr = (v: any, fallback: number[]) => (Array.isArray(v) && v.length ? v.map(Number) : fallback);
const tickerOf = (pair: string) => pair.split("-")[0].replace("USDC", "");

export function buildTrading(state: any, prices: Record<string, number>) {
  const trades: any[] = state.trades || [];
  const openBuys = trades.filter((t) => t.side === "buy" && !t.soldBy);
  const st = state.dcaSettings || {};
  const buyAmount = Number(st.buyAmount) || 50;
  const longLevels = arr(st.longLevels, [-15, -30, -50]);
  const shortBuyLevels = arr(st.shortBuyLevels, [-8, -15, -25]);
  const shortSellLevels = arr(st.shortSellLevels, [8, 15, 25]);
  const pools = { long: Number(state.usdcLongBalance) || 0, short: Number(state.usdcShortBalance) || 0 };

  // positions aggregated by pair
  const g: Record<string, { amount: number; cost: number; pure: number }> = {};
  openBuys.forEach((t) => {
    const x = (g[t.pair] = g[t.pair] || { amount: 0, cost: 0, pure: 0 });
    x.amount += t.amount; x.cost += t.total; x.pure += t.price * t.amount;
  });
  const positions = Object.entries(g).map(([pair, x]) => {
    const price = prices[pair] ?? null;
    const value = price !== null ? x.amount * price : null;
    const pnl = value !== null ? value - x.cost : null;
    return {
      pair, ticker: tickerOf(pair), amount: x.amount, pru: x.pure / x.amount, price, cost: x.cost, value, pnl,
      pnl_pct: pnl !== null && x.cost > 0 ? (pnl / x.cost) * 100 : null,
    };
  }).sort((a, b) => (b.value ?? 0) - (a.value ?? 0));

  const priced = positions.filter((p) => p.value !== null);
  const value_usd = priced.reduce((s, p) => s + (p.value as number), 0);
  const invested_usd = priced.reduce((s, p) => s + p.cost, 0);
  const pnl_usd = value_usd - invested_usd;

  // realised results (same formula as the Trading page stats)
  const closed = trades.filter((t) => t.side === "sell" && t.linkedBuy);
  let realized = 0, wins = 0;
  closed.forEach((s) => {
    const b = trades.find((x) => x.id === s.linkedBuy);
    if (!b) return;
    realized += s.total - b.total;
    if (s.total > b.total) wins++;
  });

  // DCA buy signals: one per (pair, term), measured from the LAST open buy
  const buy_signals: any[] = [];
  const groups: Record<string, any[]> = {};
  openBuys.forEach((t) => { (groups[t.pair + "|" + (t.term || "long")] ||= []).push(t); });
  Object.entries(groups).forEach(([key, list]) => {
    const [pair, term] = key.split("|");
    const last = list.slice().sort((a, b) => (a.date || "").localeCompare(b.date || "") || a.id - b.id).pop();
    const price = prices[pair] ?? last.price;
    const pct = ((price - last.price) / last.price) * 100;
    const levels = extendLevels(term === "short" ? shortBuyLevels : longLevels, pct);
    const reached = levels.filter((lv) => pct <= lv).length;
    const next = levels[reached] ?? null;
    const pool = term === "short" ? pools.short : pools.long;
    buy_signals.push({
      pair, ticker: tickerOf(pair), term, pct, last_buy_price: last.price, reached, next_level: next,
      to_go: next !== null ? pct - next : null,
      status: reached > 0 ? (pool >= buyAmount ? "buy" : "no_funds") : "waiting", amount: buyAmount,
    });
  });

  // sell signals: every open SHORT-term buy, measured from its own entry
  const sell_signals = openBuys.filter((t) => (t.term || "long") === "short").map((t) => {
    const price = prices[t.pair] ?? t.price;
    const pct = ((price - t.price) / t.price) * 100;
    const levels = extendLevels(shortSellLevels, pct);
    const reached = levels.filter((lv) => pct >= lv).length;
    const next = levels[reached] ?? null;
    return {
      buy_id: t.id, pair: t.pair, ticker: tickerOf(t.pair), pct, reached, next_level: next,
      to_go: next !== null ? next - pct : null, status: reached > 0 ? "sell" : "waiting",
    };
  });

  const rank: Record<string, number> = { buy: 0, sell: 0, no_funds: 1, waiting: 2 };
  const bySignal = (a: any, b: any) => rank[a.status] - rank[b.status] || (a.to_go ?? 1e9) - (b.to_go ?? 1e9);

  return {
    generatedAt: new Date().toISOString(),
    trading: {
      value_usd, invested_usd, pnl_usd, pnl_pct: invested_usd > 0 ? (pnl_usd / invested_usd) * 100 : 0,
      usdc_long: pools.long, usdc_short: pools.short, usdc_total: pools.long + pools.short,
      open_count: openBuys.length, closed_count: closed.length, wins,
      win_rate: closed.length ? Math.round((wins / closed.length) * 100) : null, realized_pnl: realized,
      prices_ok: positions.every((p) => p.price !== null),
      positions, buy_signals: buy_signals.sort(bySignal), sell_signals: sell_signals.sort(bySignal),
    },
  };
}
