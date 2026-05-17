// js/trading.js

// 1. MOTEURS DE CALCULS MATHÉMATIQUES (Strictement identiques à LIFEOS.html)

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
    document.getElementById('edit-trade-total').value = (side === 'BUY' ? (subtotal + f) : (subtotal - f)).toFixed(2);
  }
}

function calcEditFromTotal(){
  const t = parseFloat(document.getElementById('edit-trade-total').value)||0;
  const a = parseFloat(document.getElementById('edit-trade-amount').value)||0;
  const f = parseFloat(document.getElementById('edit-trade-fees').value)||0;
  const side = document.getElementById('edit-trade-side').value;

  if(t && a) {
    const adjustedTotal = side === 'BUY' ? (t - f) : (t + f);
    document.getElementById('edit-trade-price').value = (adjustedTotal / a).toFixed(2);
  }
}


// 2. INTERACTIONS ACTIONS FORMULAIRES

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

function addTrade(){
  const side = document.getElementById('trade-side').value;
  const date = document.getElementById('trade-date').value;
  const pair = document.getElementById('trade-pair').value.trim().toUpperCase();
  const amount = parseFloat(document.getElementById('trade-amount').value);
  const price = parseFloat(document.getElementById('trade-price').value);
  const fees = parseFloat(document.getElementById('trade-fees').value)||0;
  const total = parseFloat(document.getElementById('trade-total').value);
  const notes = document.getElementById('trade-notes').value.trim();
  
  if(!date || !pair || !amount || !price) return alert('Please fill date, pair, amount, and price');
  
  const trade = { id: state.tradeCounter++, side, date, pair, amount, price, fees, total, notes };
  
  if(side === 'sell'){
    const linkId = parseInt(document.getElementById('trade-link-buy').value);
    if(!linkId) return alert('Please link this sell to a BUY trade');
    trade.linkedBuy = linkId;
    const buyTrade = state.trades.find(t => t.id === linkId);
    if(buyTrade) buyTrade.soldBy = trade.id;
  }
  
  state.trades.push(trade);
  save(); 
  renderTrades();
  
  // Reset champs formulaire
  ['trade-pair','trade-amount','trade-price','trade-total','trade-notes'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  const feesEl = document.getElementById('trade-fees');
  if (feesEl) feesEl.value = '0';
}

function deleteTrade(id){
  if (!confirm("Voulez-vous vraiment supprimer ce trade ?")) return;
  const t = state.trades.find(x => x.id === id);
  if(t && t.soldBy){ const s = state.trades.find(x => x.id === t.soldBy); if(s) delete s.linkedBuy; }
  if(t && t.linkedBuy){ const b = state.trades.find(x => x.id === t.linkedBuy); if(b) delete b.soldBy; }
  state.trades = state.trades.filter(x => x.id !== id);
  save(); 
  renderTrades();
}

function openTradeEdit(tradeId) {
  // 1. Trouver le trade correspondant dans l'état global
  const trade = state.trades.find(t => t.id == tradeId);
  if (!trade) return alert("Trade introuvable");

  // 2. Remplir les champs de la modal d'édition avec les données du trade
  // (Vérifiez bien que ces IDs existent dans votre modal HTML d'édition)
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

  // Stocker l'ID du trade en cours d'édition pour pouvoir le sauvegarder après
  // Vous pouvez le mettre dans une variable globale ou un attribut data-id sur la modal
  document.getElementById('modal-trade-edit').dataset.currentTradeId = tradeId;

  // 3. Ouvrir la modal en lui ajoutant la classe 'open'
  openModal('modal-trade-edit');
}

function updateTrade(){
  const id = parseInt(document.getElementById('edit-trade-id').value);
  const t = state.trades.find(x => x.id === id);
  if(!t) return;

  const date = document.getElementById('edit-trade-date').value;
  const pair = document.getElementById('edit-trade-pair').value.trim().toUpperCase();
  const amount = parseFloat(document.getElementById('edit-trade-amount').value);
  const price = parseFloat(document.getElementById('edit-trade-price').value);
  const fees = parseFloat(document.getElementById('edit-trade-fees').value)||0;
  const total = parseFloat(document.getElementById('edit-trade-total').value);
  const notes = document.getElementById('edit-trade-notes').value.trim();

  if(!date || !pair || !amount || !price) return alert('Please fill missing parameters');

  t.date = date;
  t.pair = pair;
  t.amount = amount;
  t.price = price;
  t.fees = fees;
  t.total = total;
  t.notes = notes;

  save();
  renderTrades();
  closeModal('modal-trade-edit');
}


// 3. ENGINS DE RENDU VISUEL INTERFACES (KPIs, Donut Chart, Tableaux)

function renderTradingStats() {
  const statsEl = document.getElementById('pnl-stats');
  if(!statsEl) return;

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
      <div class="stat-label">REALIZED P&L</div>
      <div class="stat-val ${totalPnl >= 0 ? 'pos' : 'neg'}">${totalPnl >= 0 ? '+' : ''}$${fmt(totalPnl)}</div>
      <div class="stat-sub">${closed.length} closed trades</div>
    </div>
    
    <div class="stat">
      <div class="stat-label">CRYPTO PORTFOLIO</div>
      <div class="stat-val neu">$${fmt(cryptoNet)}</div>
      <div class="stat-sub ${unrealizedPnL >= 0 ? 'text-green' : 'text-red'}">
        P&L: ${unrealizedPnL >= 0 ? '+' : ''}$${fmt(unrealizedPnL)}
      </div>
    </div>
    
    <div class="stat">
      <div class="stat-label">WIN RATE</div>
      <div class="stat-val ${wins / (closed.length || 1) >= .5 ? 'pos' : 'neg'}">${closed.length ? Math.round(wins / closed.length * 100) : 0}%</div>
      <div class="stat-sub">${wins}W / ${closed.length - wins}L</div>
    </div>
    
    <div class="stat">
      <div class="stat-label">OPEN POSITIONS</div>
      <div class="stat-val neu">${state.trades.filter(t => t.side === 'buy' && !t.soldBy).length}</div>
      <div class="stat-sub">Active trades</div>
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
    legend.innerHTML = `<div class="text-muted">No active assets</div>`;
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
      <div class="legend-item">
        <div class="legend-color" style="background: ${color}"></div>
        <span><strong>${asset.pair}</strong>: $${fmt(asset.value)} (${asset.percentage.toFixed(1)}%)</span>
      </div>`;
  });
}

function renderTrades(){
  if (!state || !state.trades) return;

  // Déclenchement immédiat du rendu des 4 blocs de statistiques du haut
  renderTradingStats();

  const opens = state.trades.filter(t => t.side === 'buy' && !t.soldBy);
  const cryptoNet = getCryptoNetWorth();

  // Moteur d'allocation pour le graphique circulaire
  const assetMap = {};
  opens.forEach(t => {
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

  // Rendu du tableau des positions ouvertes
  const opEl = document.getElementById('open-positions');
  if(opEl) opEl.innerHTML = opens.map(t => {
    const lp = livePrices[t.pair] || null;
    const curVal = lp ? lp * t.amount : null;
    const pnl = curVal != null ? curVal - t.total : null;
    const pnlPct = pnl != null ? (pnl / t.total * 100) : null;
    return `<tr>
      <td><span class="badge badge-green">#${t.id}</span></td>
      <td>${t.date}</td>
      <td style="color:var(--text);font-weight:500">${t.pair}</td>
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
  }).join('') || '<tr><td colspan="12" style="text-align:center;padding:20px;color:var(--text3)">No open positions</td></tr>';

  // Rendu du tableau des positions archivées / clôturées
  const clEl = document.getElementById('closed-trades');
  if(clEl) {
    const closedT = state.trades.filter(t => t.side === 'sell' && t.linkedBuy);
    clEl.innerHTML = closedT.map(sell => {
      const buy = state.trades.find(b => b.id === sell.linkedBuy);
      if(!buy) return '';
      const pnl = sell.total - buy.total;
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

async function refreshPrices(){
  const btn = document.getElementById('refresh-btn');
  if(!btn) return;
  btn.innerText = "Refreshing...";
  btn.disabled = true;
  
  const pairs = [...new Set(state.trades.filter(t => t.side === 'buy' && !t.soldBy).map(t => t.pair))];
  for(const p of pairs){ const pr = await fetchPrice(p); if(pr) livePrices[p]=pr; }
  
  renderAll();
  btn.innerText = "Refresh Prices Now";
  btn.disabled = false;
}

function saveTradeEdit() {
  // 1. Récupérer l'ID du trade qui était stocké dans la modal
  const modal = document.getElementById('modal-trade-edit');
  const tradeId = modal.dataset.currentTradeId;
  
  if (!tradeId) return alert("Erreur : Aucun ID de trade trouvé.");

  // 2. Trouver le trade dans vos données globales (state.trades)
  const t = state.trades.find(x => x.id == tradeId);
  if (!t) return alert("Trade introuvable dans la base de données.");

  // 3. Récupérer les nouvelles valeurs saisies dans le formulaire
  const date = document.getElementById('edit-trade-date').value;
  const pair = document.getElementById('edit-trade-pair').value.trim().toUpperCase();
  const amount = parseFloat(document.getElementById('edit-trade-amount').value);
  const price = parseFloat(document.getElementById('edit-trade-price').value);
  const fees = parseFloat(document.getElementById('edit-trade-fees').value) || 0;
  const total = parseFloat(document.getElementById('edit-trade-total').value);
  const notes = document.getElementById('edit-trade-notes').value.trim();

  // Validation rapide
  if (!date || !pair || isNaN(amount) || isNaN(price)) {
    return alert('Veuillez remplir tous les champs obligatoires (Date, Paire, Quantité, Prix)');
  }

  // 4. Mettre à jour l'objet du trade
  t.date = date;
  t.pair = pair;
  t.amount = amount;
  t.price = price;
  t.fees = fees;
  t.total = total;
  t.notes = notes;

  // 5. Sauvegarder dans Supabase et mettre à jour l'affichage
  if (typeof save === 'function') {
    save(); // Lance la synchronisation vers Supabase configurée dans supabase.js
  }
  
  if (typeof renderTrades === 'function') {
    renderTrades(); // Recalcule les stats, le graphique et reconstruit le tableau des trades
  } else if (typeof renderAll === 'function') {
    renderAll();
  }

  // 6. Fermer la modal
  closeModal('modal-trade-edit');
}