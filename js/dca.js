// js/dca.js
// Assistant DCA intelligent — s'ajoute au système existant sans le modifier.
// state.usdcBalance (le portefeuille unique existant) reste géré par
// manageUsdcWallet() exactement comme avant. Ce fichier ajoute EN PLUS deux
// poches (long/court terme) utilisées uniquement pour les suggestions DCA.

async function saveDcaState() {
  if (!window.sbClient || !window.currentUserId) return;
  const settings = getDcaSettings();
  
  await window.sbClient.from('dca_state').upsert({
    user_id: window.currentUserId,
    buy_amount: settings.buyAmount,
    long_levels: settings.longLevels,
    short_buy_levels: settings.shortBuyLevels,
    short_sell_levels: settings.shortSellLevels,
    pool_split: settings.poolSplit,
    long_balance: state.usdcLongBalance || 0,
    short_balance: state.usdcShortBalance || 0,
    updated_at: new Date().toISOString()
  });
}
function getDcaSettings() {
  if (!state.dcaSettings) {
    state.dcaSettings = {
      buyAmount: 50,
      longLevels: [-15, -30, -50],
      shortBuyLevels: [-8, -15, -25],
      shortSellLevels: [8, 15, 25],
      poolSplit: { long: 0.7, short: 0.3 }
    };
  }
  return state.dcaSettings;
}

// Initialise les 2 poches. Si elles n'existent pas encore, on les amorce en
// répartissant l'état ACTUEL de state.usdcBalance selon le ratio — mais on
// ne modifie JAMAIS state.usdcBalance lui-même après ça.
function ensureDcaPools() {
  getDcaSettings();
  if (state.usdcLongBalance === undefined || state.usdcShortBalance === undefined) {
    const split = state.dcaSettings.poolSplit;
    const base = state.usdcBalance || 0;
    state.usdcLongBalance = +(base * split.long).toFixed(2);
    state.usdcShortBalance = +(base * split.short).toFixed(2);
  }
}

function adjustTermBucket(term, delta) {
  ensureDcaPools();
  if (term === 'short') {
    state.usdcShortBalance = +(state.usdcShortBalance + delta).toFixed(2);
  } else {
    state.usdcLongBalance = +(state.usdcLongBalance + delta).toFixed(2);
  }
  
  // Fire-and-forget DB sync for the new balance
  saveDcaState(); 
}

async function manageLongPool() {
  ensureDcaPools();
  const input = prompt(
    `Poche Long terme: $${fmt(state.usdcLongBalance)}\n\n` +
    `Entrez un montant à AJOUTER (ex: 200), ou négatif pour RETIRER (ex: -50).`
  );
  if (input === null) return;
  const amount = parseFloat(input.trim().replace(',', '.'));
  if (isNaN(amount)) return alert('Montant invalide');

  state.usdcLongBalance = +(state.usdcLongBalance + amount).toFixed(2);

  await saveDcaState(); // Save to DB
  save(); // Save to local/JSON for account balances
  if (typeof renderActivePage === 'function') renderActivePage();
  if (typeof showToast === 'function') showToast(`✅ Poche Long terme: $${fmt(state.usdcLongBalance)}`, 'success');
}

async function manageShortPool() {
  ensureDcaPools();
  const input = prompt(
    `Poche Court terme: $${fmt(state.usdcShortBalance)}\n\n` +
    `Entrez un montant à AJOUTER (ex: 200), ou négatif pour RETIRER (ex: -50).`
  );
  if (input === null) return;
  const amount = parseFloat(input.trim().replace(',', '.'));
  if (isNaN(amount)) return alert('Montant invalide');

  state.usdcShortBalance = +(state.usdcShortBalance + amount).toFixed(2);

  await saveDcaState();
  save();
  if (typeof renderActivePage === 'function') renderActivePage();
  if (typeof showToast === 'function') showToast(`✅ Poche Court terme: $${fmt(state.usdcShortBalance)}`, 'success');
}

function prefillTermForPair() {
  const pairEl = document.getElementById('trade-pair');
  const termEl = document.getElementById('trade-term');
  if (!pairEl || !termEl || !state.lastTermByPair) return;
  const pair = pairEl.value.trim().toUpperCase();
  if (state.lastTermByPair[pair]) termEl.value = state.lastTermByPair[pair];
}

async function reclassifyTradeTerm(id) {
  const t = state.trades.find(x => x.id === id);
  if (!t || t.side !== 'buy') return;
  const oldTerm = t.term || 'long';
  const newTerm = oldTerm === 'long' ? 'short' : 'long';
  if (!confirm(`Reclasser ce trade en "${newTerm === 'long' ? 'Long terme' : 'Court terme'}" ?`)) return;

  adjustTermBucket(oldTerm, t.total);
  t.term = newTerm;
  adjustTermBucket(newTerm, -t.total);

  // Update DB
  await window.sbClient.from('trades').update({ term: newTerm }).eq('id', id);

  save();
  if (typeof renderActivePage === 'function') renderActivePage();
}

// Étend l'échelle au-delà du dernier seuil défini, avec le même espacement.
function extendLevels(baseLevels, pctChange) {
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

function getOpenBuyPairsByTerm(term) {
  const pairs = new Set();
  (state.trades || []).forEach(t => {
    if (t.side === 'buy' && !t.soldBy && (t.term || 'long') === term) pairs.add(t.pair);
  });
  return [...pairs];
}

function getLastOpenBuy(pair, term) {
  const matches = (state.trades || []).filter(
    t => t.side === 'buy' && t.pair === pair && (t.term || 'long') === term && !t.soldBy
  );
  if (matches.length === 0) return null;
  matches.sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.id - b.id);
  return matches[matches.length - 1];
}

function computeBuySignal(pair, term) {
  const settings = getDcaSettings();
  const lastBuy = getLastOpenBuy(pair, term);
  if (!lastBuy) return null;

  const currentPrice = livePrices[pair] || lastBuy.price;
  const pctChange = ((currentPrice - lastBuy.price) / lastBuy.price) * 100;

  const baseLevels = term === 'long' ? settings.longLevels : settings.shortBuyLevels;
  const levels = extendLevels(baseLevels, pctChange);

  let reachedCount = 0;
  levels.forEach(lv => { if (pctChange <= lv) reachedCount++; });
  const nextLevel = levels[reachedCount] !== undefined ? levels[reachedCount] : null;

  ensureDcaPools();
  const bucketBalance = term === 'short' ? state.usdcShortBalance : state.usdcLongBalance;
  let status = 'waiting';
  if (reachedCount > 0) {
    status = bucketBalance >= settings.buyAmount ? 'signal' : 'empty_pool';
  }

  return {
    pair, term, lastBuyPrice: lastBuy.price, currentPrice, pctChange,
    reachedCount, nextLevel, status, suggestedAmount: settings.buyAmount
  };
}

function computeSellSignals() {
  const settings = getDcaSettings();
  const openShortBuys = (state.trades || []).filter(
    t => t.side === 'buy' && (t.term || 'long') === 'short' && !t.soldBy
  );

  return openShortBuys.map(buy => {
    const currentPrice = livePrices[buy.pair] || buy.price;
    const pctChange = ((currentPrice - buy.price) / buy.price) * 100;
    const levels = extendLevels(settings.shortSellLevels, pctChange);

    let reachedCount = 0;
    levels.forEach(lv => { if (pctChange >= lv) reachedCount++; });
    const nextLevel = levels[reachedCount] !== undefined ? levels[reachedCount] : null;

    return {
      buyId: buy.id, pair: buy.pair, entryPrice: buy.price, currentPrice, pctChange,
      reachedCount, nextLevel, status: reachedCount > 0 ? 'signal' : 'waiting'
    };
  });
}

function prioritySort(a, b) {
  if (a.status !== 'waiting' && b.status === 'waiting') return -1;
  if (a.status === 'waiting' && b.status !== 'waiting') return 1;
  return a.pctChange - b.pctChange;
}

function renderDcaPockets() {
  const el = document.getElementById('dca-pockets');
  if (!el) return;
  ensureDcaPools();

  el.innerHTML = `
    <div class="stat" style="cursor:pointer; border-left:3px solid var(--green)" onclick="manageLongPool()">
      <div class="stat-label">POCHE LONG TERME</div>
      <div class="stat-val pos">$${fmt(state.usdcLongBalance)}</div>
      <div class="stat-sub">Tap pour ajouter / retirer</div>
    </div>
    <div class="stat" style="cursor:pointer; border-left:3px solid var(--blue)" onclick="manageShortPool()">
      <div class="stat-label">POCHE COURT TERME</div>
      <div class="stat-val pos">$${fmt(state.usdcShortBalance)}</div>
      <div class="stat-sub">Tap pour ajouter / retirer</div>
    </div>
  `;
}

// ==========================================
// MOTEUR D'AFFICHAGE DES NIVEAUX (TIMELINE)
// ==========================================
function buildLevelsDisplay(currentPct, levels, isSell = false) {
    let html = `<div style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; align-items: center;">`;

    for (let i = 0; i < levels.length; i++) {
        const level = levels[i];
        let isDone = isSell ? currentPct >= level : currentPct <= level;
        
        if (isDone) {
            // NIVEAU ATTEINT (Vert)
            html += `
                <div style="padding: 4px 10px; border-radius: 6px; font-size: 11px; font-weight: 600; background: rgba(16, 185, 129, 0.1); color: #10b981; border: 1px solid rgba(16, 185, 129, 0.25);">
                    Niveau ${i+1} (${level}%) ✓
                </div>`;
        } else {
            let isNext = false;
            if (i === 0) {
                isNext = true;
            } else {
                const prevLevel = levels[i-1];
                const prevDone = isSell ? currentPct >= prevLevel : currentPct <= prevLevel;
                if (prevDone) isNext = true;
            }

            if (isNext) {
                // PROCHAIN NIVEAU (Orange)
                const remaining = Math.abs(level - currentPct).toFixed(1);
                html += `
                    <div style="padding: 4px 10px; border-radius: 6px; font-size: 11px; font-weight: 600; background: rgba(245, 158, 11, 0.1); color: #f59e0b; border: 1px solid rgba(245, 158, 11, 0.25);">
                        Niveau ${i+1} (${level}%) ⏳ Encore ${remaining}%
                    </div>`;
            } else {
                // NIVEAUX SUIVANTS (Gris)
                html += `
                    <div style="padding: 4px 10px; border-radius: 6px; font-size: 11px; font-weight: 500; background: rgba(255, 255, 255, 0.03); color: #777; border: 1px solid rgba(255, 255, 255, 0.08);">
                        Niveau ${i+1} (${level}%)
                    </div>`;
            }
        }
    }
    html += `</div>`;
    return html;
}

// ==========================================
// NOUVEAU RENDU DES CARTES D'ACHAT
// ==========================================
function renderBuySignalCard(sig) {
  const settings = getDcaSettings();
  
  // 1. Récupération dynamique des niveaux applicables (étendus si nécessaire)
  const baseLevels = sig.term === 'long' ? settings.longLevels : settings.shortBuyLevels;
  const levelsToDisplay = extendLevels(baseLevels, sig.pctChange);
  
  // 2. Génération de la timeline des badges
  const badgesHtml = buildLevelsDisplay(sig.pctChange, levelsToDisplay, false);

  // 3. Bouton d'action (affiché uniquement si on est en position d'achat)
  let actionHtml = '';
  if (sig.status === 'signal') {
    actionHtml = `
      <div style="background:var(--green-bg); border-radius:6px; padding:8px 12px; display:flex; justify-content:space-between; align-items:center; margin-top:12px;">
        <span style="font-size:13px; color:var(--green)">Niveau ${sig.reachedCount} atteint</span>
        <span style="font-size:14px; font-weight:600; color:var(--green); cursor:pointer;">Acheter ${fmt(sig.suggestedAmount)} USDC</span>
      </div>`;
  } else if (sig.status === 'empty_pool') {
    actionHtml = `
      <div style="background:var(--amber-bg); border-radius:6px; padding:8px 12px; display:flex; justify-content:space-between; align-items:center; margin-top:12px;">
        <span style="font-size:13px; color:var(--amber)">Niveau ${sig.reachedCount} atteint, poche vide</span>
        <span style="font-size:13px; font-weight:600; color:var(--amber)">En attente de fonds</span>
      </div>`;
  }

  // 4. Construction globale de la carte
  return `
    <div class="stat" style="margin-bottom:10px">
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <div>
          <span style="font-weight:600">${sig.pair.replace('-USDC', '')}</span>
          <span style="font-size:12px; margin-left:6px; color:${sig.pctChange <= 0 ? 'var(--red)' : 'var(--green)'}">${sig.pctChange >= 0 ? '+' : ''}${sig.pctChange.toFixed(1)}%</span>
        </div>
        <div style="font-size:11px; color:var(--text3)">dernier achat: $${fmt(sig.lastBuyPrice)}</div>
      </div>
      ${badgesHtml}
      ${actionHtml}
    </div>
  `;
}

// ==========================================
// NOUVEAU RENDU DES CARTES DE VENTE
// ==========================================
function renderSellSignalCard(sig) {
  const settings = getDcaSettings();

  // 1. Récupération dynamique des niveaux de vente (étendus si nécessaire)
  const levelsToDisplay = extendLevels(settings.shortSellLevels, sig.pctChange);
  
  // 2. Génération de la timeline des badges (Mode Vente activé = true)
  const badgesHtml = buildLevelsDisplay(sig.pctChange, levelsToDisplay, true);

  // 3. Bouton d'action (affiché uniquement si signal de vente validé)
  let actionHtml = '';
  if (sig.status === 'signal') {
    actionHtml = `
      <div style="background:var(--green-bg); border-radius:6px; padding:8px 12px; display:flex; justify-content:space-between; align-items:center; margin-top:12px;">
        <span style="font-size:13px; color:var(--green)">Niveau ${sig.reachedCount} atteint</span>
        <span style="font-size:14px; font-weight:600; color:var(--green); cursor:pointer;">Vendre cette position</span>
      </div>`;
  }

  // 4. Construction globale de la carte
  return `
    <div class="stat" style="margin-bottom:10px">
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <div>
          <span style="font-weight:600">${sig.pair.replace('-USDC', '')}</span>
          <span style="font-size:11px; color:var(--text3); margin-left:4px">#${sig.buyId}</span>
          <span style="font-size:12px; margin-left:6px; color:${sig.pctChange >= 0 ? 'var(--green)' : 'var(--red)'}">${sig.pctChange >= 0 ? '+' : ''}${sig.pctChange.toFixed(1)}%</span>
        </div>
        <div style="font-size:11px; color:var(--text3)">entrée: $${fmt(sig.entryPrice)}</div>
      </div>
      ${badgesHtml}
      ${actionHtml}
    </div>
  `;
}

function renderDcaBuySignals() {
  const el = document.getElementById('dca-buy-signals');
  if (!el) return;

  const longSignals = getOpenBuyPairsByTerm('long').map(p => computeBuySignal(p, 'long')).filter(Boolean);
  const shortSignals = getOpenBuyPairsByTerm('short').map(p => computeBuySignal(p, 'short')).filter(Boolean);
  longSignals.sort(prioritySort);
  shortSignals.sort(prioritySort);

  let html = '';
  if (longSignals.length > 0) {
    html += `<div style="font-size:13px; font-weight:600; margin-bottom:8px">Long terme, achats</div>`;
    html += longSignals.map(renderBuySignalCard).join('');
  }
  if (shortSignals.length > 0) {
    html += `<div style="font-size:13px; font-weight:600; margin:${longSignals.length ? '12px' : '0'} 0 8px">Court terme, achats</div>`;
    html += shortSignals.map(renderBuySignalCard).join('');
  }

  el.innerHTML = html || '<div class="text-muted" style="font-size:12px">Aucune position ouverte à suivre.</div>';
}

function renderDcaSellSignals() {
  const el = document.getElementById('dca-sell-signals');
  if (!el) return;

  const signals = computeSellSignals();
  signals.sort((a, b) => {
    if (a.status !== 'waiting' && b.status === 'waiting') return -1;
    if (a.status === 'waiting' && b.status !== 'waiting') return 1;
    return b.pctChange - a.pctChange;
  });

  if (signals.length === 0) {
    el.innerHTML = '';
    return;
  }

  el.innerHTML = `<div style="font-size:13px; font-weight:600; margin-bottom:8px">Court terme, ventes</div>` +
    signals.map(renderSellSignalCard).join('');
}

function renderDcaAdvisor() {
  if (!state) return;
  ensureDcaPools();
  renderDcaPockets();
  renderDcaBuySignals();
  renderDcaSellSignals();
  renderDcaTimelineChart();
}