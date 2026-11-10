// js/monthly_report.js

function prepareMonthlyPayload(monthKey) {
  const txs = (state.transactions || []).filter(t => t.date.startsWith(monthKey));

  const totalIncome = txs.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const totalExpense = txs.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0);

  const budgetsAnalysis = Object.keys(state.budgets || {}).map(cat => {
    const limit = state.budgets[cat];
    const spent = txs.filter(t => t.type === 'expense' && t.cat === cat).reduce((s, t) => s + t.amount, 0);
    return {
      category: cat,
      limit,
      spent,
      pct_used: limit > 0 ? Math.round((spent / limit) * 100) : 0,
      status: spent > limit ? 'EXCEEDED' : 'OK'
    };
  });

  const closedTrades = (state.trades || []).filter(t => t.side === 'sell' && t.linkedBuy && t.date.startsWith(monthKey));
  const realizedPnl = closedTrades.reduce((s, t) => {
    const buy = state.trades.find(b => b.id === t.linkedBuy);
    return s + (buy ? t.total - buy.total : 0);
  }, 0);

  const openPositions = (state.trades || []).filter(t => t.side === 'buy' && !t.soldBy);

  return {
    month: monthKey,
    cashflow: {
      total_income: totalIncome,
      total_expense: totalExpense,
      net_savings: totalIncome - totalExpense,
      savings_rate_pct: totalIncome > 0 ? Math.round(((totalIncome - totalExpense) / totalIncome) * 100) : 0
    },
    budgets: budgetsAnalysis,
    trading: {
      closed_trades_count: closedTrades.length,
      realized_pnl_usdc: Math.round(realizedPnl * 100) / 100,
      open_positions_count: openPositions.length,
      usdc_pockets: {
        long: state.usdcLongBalance || 0,
        short: state.usdcShortBalance || 0
      }
    },
    goals_progress: (() => {
      if (typeof getGoalsAllocation !== 'function') return [];
      const accId = state.savingsAccountId || (state.accounts[0] && state.accounts[0].id);
      const acc = (state.accounts || []).find(a => a.id === accId);
      return getGoalsAllocation(state.savingsGoals, acc ? acc.balance : 0)
        .map(r => ({ name: r.goal.name, target: r.goal.target, allocated: r.allocated, pct: r.pct, done: !!r.goal.done }));
    })()
  };
}

async function generateMonthlyReport() {
  const currentMonth = typeof getCurrentMonthKey === 'function' ? getCurrentMonthKey() : new Date().toISOString().slice(0, 7);
  const payload = prepareMonthlyPayload(currentMonth);

  if (typeof showSpinner === 'function') showSpinner();

  try {
    const { data, error } = await window.sbClient.functions.invoke('ai-monthly-report', {
      body: payload
    });

    if (error) throw error;

    renderMonthlyReportModal(data);
  } catch (err) {
    if (typeof showToast === 'function') {
      showToast("❌ Erreur génération bilan : " + err.message, "error");
    } else {
      alert("Erreur génération bilan : " + err.message);
    }
  } finally {
    if (typeof hideSpinner === 'function') hideSpinner();
  }
}

function renderMonthlyReportModal(data) {
  const container = document.getElementById('monthly-report-content');
  if (!container) return;

  const scoreColor = data.score_health >= 75 ? 'var(--green)' : data.score_health >= 50 ? 'var(--amber)' : 'var(--red)';

  // Conversion simple du Markdown en HTML propre
  let formattedMarkdown = data.markdown_report
    .replace(/^### (.*$)/gim, '<h4 style="margin:12px 0 6px 0; color:var(--text); font-size:14px;">$1</h4>')
    .replace(/^## (.*$)/gim, '<h3 style="margin:14px 0 8px 0; color:var(--text); font-size:15px;">$1</h3>')
    .replace(/^\* (.*$)/gim, '<li style="margin-left:16px; margin-bottom:4px;">$1</li>')
    .replace(/^- (.*$)/gim, '<li style="margin-left:16px; margin-bottom:4px;">$1</li>')
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br>');

  container.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px; padding-bottom:12px; border-bottom:1px solid var(--border);">
      <div>
        <div style="font-size:16px; font-weight:700;">${escapeHtml(data.headline)}</div>
        <div style="font-size:12px; color:var(--text2); margin-top:2px;">Analyse IA globale basée sur votre activité</div>
      </div>
      <div style="background:var(--bg3); border:1px solid var(--border); border-radius:8px; padding:8px 14px; text-align:center; flex-shrink:0;">
        <div style="font-size:10px; color:var(--text3); font-weight:600;">SCORE SANTE</div>
        <div style="font-size:18px; font-weight:700; color:${scoreColor};">${data.score_health}/100</div>
      </div>
    </div>

    <div class="grid3 mb16">
      <div class="card" style="padding:10px 12px; background:var(--bg3);">
        <div style="font-size:10px; color:var(--text3); font-weight:600;">TAUX D'ÉPARGNE</div>
        <div style="font-size:15px; font-weight:700; margin-top:2px;">${escapeHtml(data.kpis.savings_rate)}</div>
      </div>
      <div class="card" style="padding:10px 12px; background:var(--bg3);">
        <div style="font-size:10px; color:var(--text3); font-weight:600;">DÉPASSEMENT CLÉ</div>
        <div style="font-size:15px; font-weight:700; color:var(--red); margin-top:2px;">${escapeHtml(data.kpis.top_leak)}</div>
      </div>
      <div class="card" style="padding:10px 12px; background:var(--bg3);">
        <div style="font-size:10px; color:var(--text3); font-weight:600;">P&L TRADING</div>
        <div style="font-size:15px; font-weight:700; color:var(--green); margin-top:2px;">${escapeHtml(data.kpis.trading_pnl)}</div>
      </div>
    </div>

    <div class="card" style="font-size:13px; line-height:1.6; max-height:380px; overflow-y:auto; background:var(--bg2);">
      ${formattedMarkdown}
    </div>
  `;

  if (typeof openModal === 'function') openModal('modal-monthly-report');
}