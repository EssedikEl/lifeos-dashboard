// js/overview.js

function renderOverview() {
  if (!state) return;
  // Appelle le moteur de rendu des cartes
  renderAccountCards();
}

function renderAccountCards() {
  const container = document.getElementById('account-cards');
  if (!container) return;
  
  // 1. Calcul des soldes des comptes bancaires
  let totalCash = 0;
  let accountsHtml = (state.accounts || []).map(acct => {
    totalCash += (acct.balance || 0);
    return `
      <div class="stat" style="border-left: 3px solid var(${acct.color || '--blue'})">
        <div class="stat-label">${acct.name}</div>
        <div class="stat-val ${acct.balance >= 0 ? 'pos' : 'neg'}">${fmt(acct.balance)} €</div>
      </div>
    `;
  }).join('');

  // 2. Calcul du portefeuille de Trading sécurisé (Fallback sur le prix d'achat si livePrices est vide)
  let cryptoValue = 0;
  if (state.trades) {
    state.trades.forEach(t => {
      if (t.side === 'buy' && !t.soldBy) {
        const currentPrice = (livePrices && livePrices[t.pair]) ? livePrices[t.pair] : t.price;
        cryptoValue += ((t.amount || 0) * (currentPrice || 0));
      }
    });
  }

  // 3. Injection dynamique des cartes individuelles + les 2 cartes de totaux globaux (sans le texte souligné)
  container.innerHTML = accountsHtml + `
    <div class="stat" style="border-left: 3px solid var(--purple)">
      <div class="stat-label">CRYPTO PORTFOLIO</div>
      <div class="stat-val pos">$${fmt(cryptoValue)}</div>
      <div class="stat-sub">Live valuation</div>
    </div>
    <div class="stat" style="border-left: 3px solid var(--text)">
      <div class="stat-label">TOTAL NET WORTH</div>
      <div class="stat-val pos">${fmt(totalCash)} €</div>
      <div class="stat-sub">Banks + Cash</div>
    </div>
  `;
}

function openAccountEdit() {
  const el = document.getElementById('acct-edit-list');
  if (!el) return;
  el.innerHTML = (state.accounts || []).map(a => `
    <div class="flex items-center gap8 mb8">
      <input type="text" value="${a.name}" style="flex:1" onchange="renameAcct('${a.id}',this.value)">
      <div class="stat-val mono" style="font-size:14px;min-width:90px;text-align:right;color:var(${a.color || '--blue'})">${fmt(a.balance)} €</div>
    </div>
  `).join('');
}

function renameAcct(id, val) { 
  const a = state.accounts.find(x => x.id === id); 
  if (a) { a.name = val.trim(); save(); renderAll(); } 
}