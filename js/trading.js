// js/trading.js

function getUnrealizedPnL() {
  if (!state || !state.trades) return 0;
  return state.trades
    .filter(t => t.side === 'buy' && !t.soldBy)
    .reduce((sum, t) => {
      const price = livePrices[t.pair] || 0;
      if (price === 0) return sum;
      const currentVal = t.amount * price;
      return sum + (currentVal - t.total);
    }, 0);
}

function getCryptoNetWorth(){
  if (!state || !state.trades) return 0;
  return state.trades
    .filter(t => t.side === 'buy' && !t.soldBy)
    .reduce((sum, t) => {
      const price = livePrices[t.pair] || 0;
      return sum + (t.amount * price);
    }, 0);
}

function calcTotal(){
  const p = parseFloat(document.getElementById('trade-price').value)||0;
  const a = parseFloat(document.getElementById('trade-amount').value)||0;
  const f = parseFloat(document.getElementById('trade-fees').value)||0;
  const side = document.getElementById('trade-side').value;

  if(p && a) {
    const subtotal = p * a;
    document.getElementById('trade-total').value = (side === 'buy' ? (subtotal + f) : (subtotal - f)).toFixed(2);
  }
}

function calcFromTotal(){
  const t = parseFloat(document.getElementById('trade-total').value)||0;
  const a = parseFloat(document.getElementById('trade-amount').value)||0;
  const f = parseFloat(document.getElementById('trade-fees').value)||0;
  const side = document.getElementById('trade-side').value;

  if(t && a) {
    const adjustedTotal = side === 'buy' ? (t - f) : (t + f);
    document.getElementById('trade-price').value = (adjustedTotal / a).toFixed(2);
  }
}

function calcEditTotal(){
  const p = parseFloat(document.getElementById('edit-trade-price').value)||0;
  const a = parseFloat(document.getElementById('edit-trade-amount').value)||0;
  const f = parseFloat(document.getElementById('edit-trade-fees').value)||0;
  const side = document.getElementById('edit-trade-side').value;

  if(p && a) {
    const subtotal = p * a;
    document.getElementById('edit-trade-total').value = (side.toUpperCase() === 'BUY' ? (subtotal + f) : (subtotal - f)).toFixed(2);
  }
}

function toggleSellField(){
  const isSell = document.getElementById('trade-side').value === 'sell';
  const row = document.getElementById('sell-link-row');
  if (row) row.style.display = isSell ? 'block' : 'none';
  if (isSell) populateBuyLinks();
  calcTotal();
}

function populateBuyLinks(){
  const sel = document.getElementById('trade-link-buy');
  if (!sel) return;
  const openBuys = state.trades.filter(t => t.side === 'buy' && !t.soldBy);
  sel.innerHTML = '<option value="">— Select open BUY position —</option>' +
    openBuys.map(t => `<option value="${t.id}">#${t.id} | ${t.pair} | ${t.amount} @ $${fmt(t.price)}</option>`).join('');
}

function autoFillSellInfo(){
  const linkId = parseInt(document.getElementById('trade-link-buy').value);
  if(!linkId) return;
  const buyTrade = state.trades.find(t => t.id === linkId);
  if(buyTrade){
    document.getElementById('trade-pair').value = buyTrade.pair;
    document.getElementById('trade-amount').value = buyTrade.amount;
    calcTotal();
  }
}

// ==== NEW: USDC wallet management ====
// Buying spends USDC (debit), selling receives USDC (credit).
// This only affects trades added/edited/deleted from now on — it does NOT
// retroactively recalculate past trades. Set your real current balance once
// via manageUsdcWallet(), then the system keeps it accurate going forward.

function manageUsdcWallet() {
  if (!state.usdcBalance) state.usdcBalance = 0;
  const input = prompt(
    `Current USDC Balance: $${fmt(state.usdcBalance)}\n\n` +
    `Enter an amount to ADD funds (e.g. 500), or a negative number to WITHDRAW (e.g. -200):`
  );
  if (input === null) return;
  const normalized = input.trim().replace(',', '.');
  const amount = parseFloat(normalized);
  if (isNaN(amount)) return alert('Please enter a valid number');

  state.usdcBalance += amount;
  save();
  renderAll();
  if (typeof showToast === 'function') {
    showToast(`✅ USDC wallet updated: $${fmt(state.usdcBalance)}`, 'success');
  }
}
// ======================================

function addTrade(){
  const side = document.getElementById('trade-side').value;
  const date = document.getElementById('trade-date').value;
  const pair = document.getElementById('trade-pair').value.trim().toUpperCase();
  const amount = parseFloat(document.getElementById('trade-amount').value);
  const price = parseFloat(document.getElementById('trade-price').value);
  const fees = parseFloat(document.getElementById('trade-fees').value) || 0;
  const total = parseFloat(document.getElementById('trade-total').value);
  const notes = document.getElementById('trade-notes').value.trim();
  
  if(!date || !pair || !amount || !price) return alert('Please fill date, pair, amount, and price');

  const trade = {id:state.tradeCounter++,side,date,pair,amount,price,total,fees,notes};
  
  // NEW: capture the term (defaults to 'long' if the select doesn't exist yet)
  const termEl = document.getElementById('trade-term');
  trade.term = termEl ? termEl.value : 'long';

  if(side === 'sell'){
    const linkId = parseInt(document.getElementById('trade-link-buy').value);
    if(!linkId) return alert('Please link this sell to a BUY trade');
    trade.linkedBuy = linkId;
    const buyTrade = state.trades.find(t => t.id === linkId);
    if(buyTrade) buyTrade.soldBy = trade.id;
    // A sell inherits its term from the buy it's closing
    trade.term = buyTrade ? (buyTrade.term || 'long') : 'long';
  }

  // NEW: update the USDC wallet based on this trade
  if (!state.usdcBalance) state.usdcBalance = 0;
  if (side === 'buy') {
    state.usdcBalance -= total;
  } else if (side === 'sell') {
    state.usdcBalance += total;
  }

  // NEW: also track the same movement in the long/short DCA pockets,
  // in parallel with the existing single usdcBalance above (untouched).
  if (typeof adjustTermBucket === 'function') {
    adjustTermBucket(trade.term, side === 'buy' ? -total : total);
  }
  if (typeof state.lastTermByPair === 'undefined') state.lastTermByPair = {};
  if (side === 'buy') state.lastTermByPair[pair] = trade.term;

  state.trades.push(trade);
  save(); 
  renderTrades();
  
  ['trade-pair','trade-amount','trade-price','trade-total','trade-fees','trade-notes'].forEach(id=>document.getElementById(id).value='');

  const feesEl = document.getElementById('trade-fees');
  if (feesEl) feesEl.value = '0';
}

function deleteTrade(id){
  if (!confirm("Voulez-vous vraiment supprimer ce trade ?")) return;
  const t = state.trades.find(x => x.id === id);
  if(t && t.soldBy){ const s = state.trades.find(x => x.id === t.soldBy); if(s) delete s.linkedBuy; }
  if(t && t.linkedBuy){ const b = state.trades.find(x => x.id === t.linkedBuy); if(b) delete b.soldBy; }

  // NEW: reverse this trade's effect on the USDC wallet before removing it
  if (t) {
    if (!state.usdcBalance) state.usdcBalance = 0;
    if (t.side === 'buy') state.usdcBalance += t.total;
    else if (t.side === 'sell') state.usdcBalance -= t.total;

    // NEW: same reversal in the long/short pockets
    if (typeof adjustTermBucket === 'function') {
      adjustTermBucket(t.term || 'long', t.side === 'buy' ? t.total : -t.total);
    }
  }

  state.trades = state.trades.filter(x => x.id !== id);
  save(); 
  renderTrades();
}

function openTradeEdit(tradeId) {
  const trade = state.trades.find(t => t.id == tradeId);
  if (!trade) return alert("Trade introuvable");

  const dateInput = document.getElementById('edit-trade-date');
  const pairInput = document.getElementById('edit-trade-pair');
  const amountInput = document.getElementById('edit-trade-amount');
  const priceInput = document.getElementById('edit-trade-price');
  const feesInput = document.getElementById('edit-trade-fees');
  const totalInput = document.getElementById('edit-trade-total');
  const notesInput = document.getElementById('edit-trade-notes');

  if (dateInput) dateInput.value = trade.date;
  if (pairInput) pairInput.value = trade.pair;
  if (amountInput) amountInput.value = trade.amount;
  if (priceInput) priceInput.value = trade.price;
  if (feesInput) feesInput.value = trade.fees || 0;
  if (totalInput) totalInput.value = trade.total;
  if (notesInput) notesInput.value = trade.notes || '';

  document.getElementById('modal-trade-edit').dataset.currentTradeId = tradeId;
  openModal('modal-trade-edit');
}

function saveTradeEdit() {
  const modal = document.getElementById('modal-trade-edit');
  const tradeId = modal.dataset.currentTradeId;
  if (!tradeId) return;

  const t = state.trades.find(x => x.id == tradeId);
  if (!t) return;

  // NEW: snapshot old values so we can reverse their effect on the USDC wallet
  const oldTotal = t.total;
  const oldSide = t.side;

  t.date = document.getElementById('edit-trade-date').value;
  t.pair = document.getElementById('edit-trade-pair').value.trim().toUpperCase();
  t.amount = parseFloat(document.getElementById('edit-trade-amount').value);
  t.price = parseFloat(document.getElementById('edit-trade-price').value);
  t.fees = parseFloat(document.getElementById('edit-trade-fees').value) || 0;
  t.total = parseFloat(document.getElementById('edit-trade-total').value);
  t.notes = document.getElementById('edit-trade-notes').value.trim();

  // NEW: undo the old trade's wallet effect, then apply the new one
  if (!state.usdcBalance) state.usdcBalance = 0;
  if (oldSide === 'buy') state.usdcBalance += oldTotal;
  else if (oldSide === 'sell') state.usdcBalance -= oldTotal;

  if (t.side === 'buy') state.usdcBalance -= t.total;
  else if (t.side === 'sell') state.usdcBalance += t.total;

  // NEW: same undo/reapply in the long/short pockets (term doesn't change here)
  if (typeof adjustTermBucket === 'function') {
    const term = t.term || 'long';
    adjustTermBucket(term, oldSide === 'buy' ? oldTotal : -oldTotal);
    adjustTermBucket(term, t.side === 'buy' ? -t.total : t.total);
  }

  save();
  renderTrades();
  closeModal('modal-trade-edit');
}

function renderTradingStats() {
  const statsEl = document.getElementById('pnl-stats');
  if(!statsEl) return;

  if (!state.usdcBalance) state.usdcBalance = 0;

  const closed = state.trades.filter(t => t.side === 'sell' && t.linkedBuy);
  const totalPnl = closed.reduce((s, t) => {
    const buy = state.trades.find(b => b.id === t.linkedBuy);
    return s + (buy ? t.total - buy.total : 0);
  }, 0);
  const wins = closed.filter(t => { 
    const b = state.trades.find(x => x.id === t.linkedBuy); 
    return b && t.total > b.total; 
  }).length;
  
  const cryptoNet = getCryptoNetWorth();
  const unrealizedPnL = getUnrealizedPnL();

  statsEl.innerHTML = `
    <div class="stat">
      <div class="stat-label">CRYPTO PORTFOLIO</div>
      <div class="stat-val neu">$${fmt(cryptoNet)}</div>
      <div class="stat-sub ${unrealizedPnL >= 0 ? 'text-green' : 'text-red'}">
        P&L: ${unrealizedPnL >= 0 ? '+' : ''}$${fmt(unrealizedPnL)}
      </div>
    </div>
    <div class="stat">
      <div class="stat-label">USDC WALLET</div>
      <div class="stat-val neu">$${fmt((state.usdcLongBalance || 0) + (state.usdcShortBalance || 0))}</div>
      <div class="stat-sub">Long + Court (voir Assistant DCA)</div>
    </div>
    <div class="stat">
      <div class="stat-label">REALIZED P&L</div>
      <div class="stat-val ${totalPnl >= 0 ? 'pos' : 'neg'}">${totalPnl >= 0 ? '+' : ''}$${fmt(totalPnl)}</div>
      <div class="stat-sub">${closed.length} closed trades</div>
    </div>
    <div class="stat">
      <div class="stat-label">WIN RATE</div>
      <div class="stat-val ${wins / (closed.length || 1) >= .5 ? 'pos' : 'neg'}">${closed.length ? Math.round(wins / closed.length * 100) : 0}%</div>
      <div class="stat-sub">${wins}W / ${closed.length - wins}L</div>
    </div>
    <div class="stat">
      <div class="stat-label">OPEN POSITIONS</div>
      <div class="stat-val neu">${state.trades.filter(t => t.side === 'buy' && !t.soldBy).length}</div>
    </div>
  `;
}

function renderDonutChart(allocation) {
  const chart = document.getElementById('donut-chart');
  const legend = document.getElementById('chart-legend');
  if(!chart || !legend) return;

  chart.innerHTML = '';
  legend.innerHTML = '';

  if (allocation.length === 0) {
    chart.innerHTML = `<circle cx="21" cy="21" r="15.915" fill="transparent" stroke="var(--border)" stroke-width="6"></circle>`;
    legend.innerHTML = `<div class="text-muted" style="font-size:12px">No active assets</div>`;
    return;
  }

  let accumulatedPercent = 0;
  allocation.forEach((asset, index) => {
    const color = CHART_COLORS[index % CHART_COLORS.length];
    const strokeDashArray = `${asset.percentage} ${100 - asset.percentage}`;
    const strokeDashOffset = 100 - accumulatedPercent;

    chart.innerHTML += `
      <circle cx="21" cy="21" r="15.915" fill="transparent" 
              stroke="${color}" stroke-width="6" 
              stroke-dasharray="${strokeDashArray}" 
              stroke-dashoffset="${strokeDashOffset}">
      </circle>`;

    accumulatedPercent += asset.percentage;

    legend.innerHTML += `
      <div class="legend-item" style="font-size:11px; margin-bottom:4px;">
        <div class="legend-color" style="background: ${color}; width:10px; height:10px; display:inline-block; margin-right:6px; border-radius:2px;"></div>
        <span>
          <strong>${asset.pair.split('-')[0].replace('USDC', '')}</strong>: 
          ${asset.percentage.toFixed(1)}% 
          <span style="color:var(--text3); font-weight:500; margin-left:4px;">($${fmt(asset.value)})</span>
        </span>
      </div>`;
  });
}

function renderDcaAdvice(opens) {
  const adviceContainer = document.getElementById('dca-advice-container');
  if (!adviceContainer) return;

  const cryptoGroups = {};
  opens.forEach(t => {
    if (!cryptoGroups[t.pair]) {
      cryptoGroups[t.pair] = { totalTokens: 0, totalInvested: 0, pureCost: 0 };
    }
    cryptoGroups[t.pair].totalTokens += t.amount;
    cryptoGroups[t.pair].totalInvested += t.total;
    cryptoGroups[t.pair].pureCost += (t.price * t.amount);
  });

  const tokens = Object.keys(cryptoGroups);
  if (tokens.length === 0) {
    adviceContainer.innerHTML = '<div class="text-muted" style="font-size:12px; text-align:center; padding-top:40px;">No active tokens to analyze for DCA.</div>';
    return;
  }

  adviceContainer.innerHTML = tokens.map(pair => {
    const group = cryptoGroups[pair];
    const pru = group.pureCost / group.totalTokens;
    const currentPrice = livePrices[pair] || 0;
    const ticker = pair.split('-')[0];

    if (currentPrice === 0) {
      return `
        <div class="dca-item">
          <span style="font-weight:600">${ticker}</span>
          <span class="text-muted">Awaiting price pulse...</span>
        </div>
      `;
    }

    const priceDeviationPct = ((currentPrice - pru) / pru) * 100;

    let badgeClass = '';
    let adviceText = '';

    if (priceDeviationPct <= -15) {
      badgeClass = 'dca-strong-buy';
      adviceText = 'Strong Buy 🔥';
    } else if (priceDeviationPct > -15 && priceDeviationPct <= -5) {
      badgeClass = 'dca-weak-buy';
      adviceText = 'Accumulate 🟡';
    } else if (priceDeviationPct > -5 && priceDeviationPct <= 15) {
      badgeClass = 'dca-hold';
      adviceText = 'Neutral Hold ⚪';
    } else {
      badgeClass = 'dca-profit';
      adviceText = 'Take Profit 🔴';
    }

    return `
      <div class="dca-item">
        <div>
          <span style="font-weight:600; color:var(--text); font-size:14px;">${ticker}</span>
          <div style="font-size:12px; color:var(--text2); font-family:var(--font-mono); margin-top:4px; font-weight:500;">PRU: $${fmt(pru)}</div>
        </div>
        <div style="text-align:right">
          <span class="dca-badge ${badgeClass}">${adviceText}</span>
          <div style="font-size:11px; font-family:var(--font-mono); margin-top:6px; font-weight:600; color:${priceDeviationPct >= 0 ? 'var(--green)' : 'var(--red)'}">
            ${priceDeviationPct >= 0 ? '+' : ''}${priceDeviationPct.toFixed(1)}%
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function renderTrades() {
  if (!state || !state.trades) return;
  if (!state.usdcBalance) state.usdcBalance = 0;

  renderTradingStats();

  const allOpens = state.trades.filter(t => t.side === 'buy' && !t.soldBy);
  const cryptoNet = getCryptoNetWorth();

  const assetMap = {};
  allOpens.forEach(t => {
    const lp = livePrices[t.pair] || 0;
    const value = t.amount * lp;
    assetMap[t.pair] = (assetMap[t.pair] || 0) + value;
  });

  const allocation = Object.keys(assetMap).map(pair => ({
    pair,
    value: assetMap[pair],
    percentage: cryptoNet > 0 ? (assetMap[pair] / cryptoNet) * 100 : 0
  })).sort((a,b) => b.value - a.value);

  renderDonutChart(allocation);
  renderDcaAdvice(allOpens);
  if (typeof renderDcaAdvisor === 'function') renderDcaAdvisor();

  // ==========================================
  // SECTION FILTRES POUR LE TABLEAU (NOUVEAU)
  // ==========================================
  const pairFilterEl = document.getElementById('filter-trade-pair');
  if (pairFilterEl) {
    const uniquePairs = [...new Set(allOpens.map(t => t.pair))].sort();
    const currentVal = pairFilterEl.value;
    pairFilterEl.innerHTML = '<option value="all">All Pairs</option>' + 
      uniquePairs.map(p => `<option value="${p}">${p}</option>`).join('');
    pairFilterEl.value = uniquePairs.includes(currentVal) ? currentVal : 'all';
  }

  const pairFilter = pairFilterEl ? pairFilterEl.value : 'all';
  const startF = document.getElementById('filter-trade-start')?.value;
  const endF = document.getElementById('filter-trade-end')?.value;

  let filteredOpens = [...allOpens];
  if (pairFilter !== 'all') filteredOpens = filteredOpens.filter(t => t.pair === pairFilter);
  if (startF) filteredOpens = filteredOpens.filter(t => t.date >= startF);
  if (endF) filteredOpens = filteredOpens.filter(t => t.date <= endF);

  // ==========================================
  // RENDU DU TABLEAU OPEN POSITIONS
  // ==========================================
  const opEl = document.getElementById('open-positions');
  if (opEl) {
    let html = filteredOpens.map(t => {
      const lp = livePrices[t.pair] || null;
      const curVal = lp ? lp * t.amount : null;
      const pnl = curVal != null ? curVal - t.total : null;
      const pnlPct = pnl != null ? (pnl / t.total * 100) : null;
      return `<tr>
        <td><span class="badge badge-green">#${t.id}</span></td>
        <td>${t.date}</td>
        <td style="color:var(--text);font-weight:500">${t.pair} <span class="badge ${(t.term||'long') === 'short' ? 'badge-amber' : 'badge-blue'}" style="cursor:pointer" onclick="reclassifyTradeTerm(${t.id})" title="Cliquer pour changer le terme">${(t.term||'long') === 'short' ? 'Court' : 'Long'}</span></td>
        <td>${t.amount}</td>
        <td>$${fmt(t.price)}</td>
        <td>$${fmt(t.fees)}</td>
        <td style="color:var(--red)">$${fmt(t.total)}</td>
        <td>${lp ? `$${fmt(lp)}` : '—'}</td>
        <td>${curVal != null ? `$${fmt(curVal)}` : '—'}</td>
        <td style="color:${pnl >= 0 ? 'var(--green)' : 'var(--red)'}">${pnl != null ? (pnl >= 0 ? '+' : '') + `$${fmt(pnl)}` : '—'}</td>
        <td style="color:${pnlPct >= 0 ? 'var(--green)' : 'var(--red)'}">${pnlPct != null ? (pnlPct >= 0 ? '+' : '') + pnlPct.toFixed(2) + '%' : '—'}</td>
        <td>
          <div class="flex gap4">
            <button class="btn btn-sm btn-icon btn-amber" onclick="openTradeEdit(${t.id})">✎</button>
            <button class="btn btn-sm btn-icon btn-red" onclick="deleteTrade(${t.id})">✕</button>
          </div>
        </td>
      </tr>`;
    }).join('');

    const isFiltered = pairFilter !== 'all' || startF || endF;

    if (isFiltered && filteredOpens.length > 0) {
      const groups = {};
      
      filteredOpens.forEach(t => {
        if (!groups[t.pair]) groups[t.pair] = { amount: 0, fees: 0, total: 0, pureCost: 0, curVal: 0, pnl: 0 };
        groups[t.pair].amount += t.amount;
        groups[t.pair].fees += (t.fees || 0);
        groups[t.pair].total += t.total;
        groups[t.pair].pureCost += (t.price * t.amount);
        
        const lp = livePrices[t.pair] || 0;
        if (lp) {
          const cv = t.amount * lp;
          groups[t.pair].curVal += cv;
          groups[t.pair].pnl += (cv - t.total);
        }
      });

      Object.keys(groups).forEach(pair => {
        const g = groups[pair];
        const pru = g.pureCost / g.amount;
        const pnlPct = g.total > 0 ? (g.pnl / g.total * 100) : 0;
        
        html += `
          <tr style="background: var(--bg2); border-top: 2px solid var(--border); box-shadow: 0 -4px 10px rgba(0,0,0,0.1);">
            <td colspan="2" style="text-align:right; font-weight:600; color:var(--text2); font-size:11px; text-transform:uppercase;">Summary for</td>
            <td style="color:var(--text); font-weight:700;">${pair}</td>
            <td style="font-weight:600;">${g.amount.toFixed(6)}</td>
            <td style="color:var(--amber); font-weight:600; font-family:var(--font-mono); background:rgba(255,184,0,0.1); border-radius:4px;">PRU: $${fmt(pru)}</td>
            <td style="font-weight:600;">$${fmt(g.fees)}</td>
            <td style="color:var(--red); font-weight:600;">$${fmt(g.total)}</td>
            <td>—</td>
            <td style="font-weight:600;">${g.curVal > 0 ? '$'+fmt(g.curVal) : '—'}</td>
            <td style="color:${g.pnl >= 0 ? 'var(--green)' : 'var(--red)'}; font-weight:700;">${g.pnl >= 0 ? '+' : ''}$${fmt(g.pnl)}</td>
            <td style="color:${pnlPct >= 0 ? 'var(--green)' : 'var(--red)'}; font-weight:700;">${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}%</td>
            <td></td>
          </tr>
        `;
      });
    }

    opEl.innerHTML = html || '<tr><td colspan="12" style="text-align:center;padding:20px;color:var(--text3)">No open positions match the filters.</td></tr>';
  }

  // ==========================================
  // RENDU DU TABLEAU CLOSED TRADES (Inchangé)
  // ==========================================
  const clEl = document.getElementById('closed-trades');
  if(clEl) {
    const closedT = state.trades.filter(t => t.side === 'sell' && t.linkedBuy);
    clEl.innerHTML = closedT.map(sell => {
      const buy = state.trades.find(b => b.id === sell.linkedBuy);
      if(!buy) return '';
      const pnl = (sell.total - (sell.fees || 0)) - (buy.total + (buy.fees || 0));
      const roi = (pnl / buy.total * 100);
      const totalFees = (buy.fees || 0) + (sell.fees || 0);
      return `<tr>
        <td><span class="badge badge-green">#${buy.id}</span></td>
        <td>${buy.date}</td>
        <td>${sell.date}</td>
        <td style="font-weight:500">${buy.pair}</td>
        <td>${buy.amount}</td>
        <td>$${fmt(buy.price)}</td>
        <td>$${fmt(sell.price)}</td>
        <td>$${fmt(totalFees)}</td>
        <td style="color:var(--red)">$${fmt(buy.total)}</td>
        <td style="color:var(--green)">$${fmt(sell.total)}</td>
        <td style="color:${pnl >= 0 ? 'var(--green)' : 'var(--red)'};font-weight:600">${pnl >= 0 ? '+' : ''}$${fmt(pnl)}</td>
        <td style="color:${roi >= 0 ? 'var(--green)' : 'var(--red)'}">${roi >= 0 ? '+' : ''}${roi.toFixed(2)}%</td>
        <td>
          <div class="flex gap4">
            <button class="btn btn-sm btn-icon btn-amber" onclick="openTradeEdit(${sell.id})">✎</button>
            <button class="btn btn-sm btn-icon btn-red" onclick="deleteTrade(${sell.id})">✕</button>
          </div>
        </td>
      </tr>`;
    }).join('') || '<tr><td colspan="13" style="text-align:center;padding:20px;color:var(--text3)">No closed trades</td></tr>';
  }
}

async function fetchPrice(pair) {
  try {
    const cleanPair = pair.includes('-') ? pair : pair.replace('USDC', '-USDC');
    const response = await fetch(`https://api.coinbase.com/v2/prices/${cleanPair}/spot`);
    if (!response.ok) return null;
    const data = await response.json();
    return parseFloat(data.data.amount);
  } catch (e) { return null; }
}

async function refreshPrices() {
  const pairs = [...new Set(state.trades.filter(t => t.side === 'buy' && !t.soldBy).map(t => t.pair))];
  
  if (pairs.length === 0) {
    console.log("No open positions to refresh.");
    return;
  }

  console.log(`🔄 Fetching prices for ${pairs.length} pairs in parallel...`);
  
  await Promise.all(pairs.map(async (pair) => {
    try {
      const price = await fetchPrice(pair);
      if (price) livePrices[pair] = price;
    } catch (e) {
      console.error(`Failed to fetch price for ${pair}:`, e);
    }
  }));

  if (typeof renderTrades === 'function') renderTrades();
  if (typeof renderOverview === 'function') renderOverview();

  // NEW: update today's portfolio_history snapshot (crypto high/low + USDC)
  if (typeof snapshotPortfolioHistory === 'function') snapshotPortfolioHistory();

  if (typeof initPortfolioChart === 'function') initPortfolioChart();
  
  if (typeof showToast === 'function') {
    showToast(`✅ Prices refreshed for ${pairs.length} pairs`, "success");
  }
}
