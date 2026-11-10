// js/life.js

function renderLife() {
  if (!state) return;
  
  if (!state.transactions) state.transactions = [];
  if (!state.budgets) state.budgets = {};
  if (!state.subscriptions) state.subscriptions = [];
  if (!state.paidSubs) state.paidSubs = {};

  renderMovements();
  renderTxAcctPills(); 
  populateLifeAccountSelects(); 
  renderTransactions();
  renderBudgets();
  renderSubs(); 
  populateMonthFilter();

  // NEW: objectifs d'épargne — module additif, ne touche à rien d'existant
  if (typeof renderGoals === 'function') renderGoals();
}

function acctName(id){ return (state.accounts.find(a=>a.id===id)||{name:'?'}).name }

function renderMovements(){
  const el = document.getElementById('movements-list');
  if(!el) return;
  const recent = [...state.transactions].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,10);
  el.innerHTML = recent.map(t=>`
    <tr>
      <td>${t.date}</td>
      <td style="color:var(--text);font-family:var(--font-sans)">${escapeHtml(t.desc||t.cat)}</td>
      <td><span class="badge badge-blue">${acctName(t.acct)}</span></td>
      <td style="color:${t.type==='income'?'var(--green)':'var(--red)'}">${t.type==='income'?'+':'-'} ${fmt(t.amount)} €</td>
      <td>${fmt(t.balanceAfter)} €</td>
    </tr>
  `).join('');
}

function renderTxAcctPills() {
  const container = document.getElementById('tx-acct-pills');
  const select = document.getElementById('tx-account');
  if (!container || !select) return;
  
  const accounts = state.accounts || [];
  
  // Sécurité : Si aucune valeur n'est sélectionnée dans le champ masqué, on prend le premier compte
  if (!select.value && accounts.length > 0) {
    select.value = accounts[0].id;
  }
  const currentSelected = select.value;

  // Rendu des boutons avec la classe "sel" alignée sur le fichier style.css
  container.innerHTML = accounts.map(a => `
    <div class="acct-pill ${String(a.id) === String(currentSelected) ? 'sel' : ''}" 
         style="--pill-color: var(${a.color || '--blue'})" 
         onclick="selectTxAccountPill('${a.id}')">
      ${a.name}
    </div>
  `).join('');
}

function selectTxAccountPill(id) {
  const select = document.getElementById('tx-account');
  if (select) {
    select.value = id;
    renderTxAcctPills();
  }
}

function populateLifeAccountSelects() {
  const txSel = document.getElementById('tx-account'); // LE SÉLECTEUR PRINCIPAL MANQUANT
  const subSel = document.getElementById('sub-account');
  const editSubSel = document.getElementById('edit-sub-account');
  const accounts = state.accounts || [];
  
  // 1. Alimenter le sélecteur masqué des transactions
  if (txSel) {
    txSel.innerHTML = accounts.map(a => `<option value="${a.id}">${a.name}</option>`).join('');
  }
  
  // 2. Alimenter les sélecteurs des abonnements
  if (subSel) {
    subSel.innerHTML = accounts.map(a => `<option value="${a.id}">${a.name}</option>`).join('');
  }
  if (editSubSel) {
    editSubSel.innerHTML = accounts.map(a => `<option value="${a.id}">${a.name}</option>`).join('');
  }
}

async function addTransaction() {
  const type = document.getElementById('tx-type').value;
  const date = document.getElementById('tx-date').value;
  const desc = document.getElementById('tx-desc').value.trim();
  const cat = document.getElementById('tx-cat').value;
  const amount = parseFloat(document.getElementById('tx-amount').value);
  const acctId = document.getElementById('tx-account').value;

  if (!date || isNaN(amount) || !acctId) return alert('Please fill in Date, Amount and Account');

  const acct = state.accounts.find(a => a.id === acctId);
  if (!acct) return;

  if (type === 'expense') acct.balance -= amount;
  else acct.balance += amount;

  // 1. Insert directly into Supabase
  const { data, error } = await window.sbClient.from('transactions').insert({
    user_id: window.currentUserId,
    type: type,
    date: date,
    description: desc,
    category: cat,
    amount: amount,
    account_id: acctId,
    balance_after: acct.balance
  }).select().single();

  if (error) {
    console.error(error);
    return alert("Error saving transaction to cloud.");
  }

  // 2. Update local state with the new DB row
  state.transactions.push({
    id: data.id,
    type,
    date,
    desc,
    cat,
    amount,
    acct: acctId,
    balanceAfter: acct.balance
  });

  // Save the updated account balance to the DB
  await saveAccountToDB(acct);
  save();
  if (typeof renderActivePage === 'function') renderActivePage();

  document.getElementById('tx-desc').value = '';
  document.getElementById('tx-amount').value = '';
}

function renderTransactions() {
  const el = document.getElementById('tx-list');
  if (!el) return;
  
  const mF = document.getElementById('filter-month').value;
  const tF = document.getElementById('filter-type').value;

  let list = [...state.transactions];
  if (mF !== 'all') list = list.filter(t => t.date.startsWith(mF));
  if (tF !== 'all') list = list.filter(t => t.type === tF);

  list.sort((a,b) => b.date.localeCompare(a.date));

  el.innerHTML = list.map(t => `
    <tr>
      <td>${t.date}</td>
      <td>${escapeHtml(t.desc) || '—'}</td>
      <td><span class="badge" style="background:var(--bg4)">${t.cat}</span></td>
      <td><span class="badge badge-blue">${acctName(t.acct)}</span></td>
      <td style="color:${t.type==='income'?'var(--green)':'var(--red)'}; font-weight:600">
        ${t.type==='income'?'+':'-'} ${fmt(t.amount)} €
      </td>
      <td><button class="btn btn-sm btn-icon btn-red" onclick="deleteTransaction(${t.id})">✕</button></td>
    </tr>
  `).join('');
}

async function deleteTransaction(id) {
  const idx = state.transactions.findIndex(t => t.id === id);
  if (idx === -1) return;
  
  const t = state.transactions[idx];

  // 1. Delete from Supabase
  const { error } = await window.sbClient.from('transactions').delete().eq('id', id);
  if (error) return alert("Error deleting transaction from cloud.");

  // 2. Revert account balance
  const acct = state.accounts.find(a => a.id === t.acct);
  if (acct) {
    if (t.type === 'expense') acct.balance += t.amount;
    else acct.balance -= t.amount;
    await saveAccountToDB(acct);
  }

  // 3. Remove from local state
  state.transactions.splice(idx, 1);
  
  save(); // Save the reverted balance to JSON
  if (typeof renderActivePage === 'function') renderActivePage();
}

function renderBudgets() {
  const el = document.getElementById('budget-list');
  if (!el) return;
  const currentMonth = getCurrentMonthKey();
  const cats = Object.keys(state.budgets || {});
  
  if (!cats.length) {
    el.innerHTML = '<div class="text-muted" style="font-size:13px;padding:8px 0">No budget limits set yet.</div>';
    return;
  }

  el.innerHTML = cats.map(cat => {
    const limit = state.budgets[cat];
    const spent = state.transactions
      .filter(t => t.type === 'expense' && t.cat === cat && t.date.startsWith(currentMonth))
      .reduce((sum, t) => sum + t.amount, 0);
    
    const pctUsed = Math.min(100, Math.round((spent / limit) * 100)) || 0;
    const overBudget = spent > limit;

    let progressColor = 'var(--green)';
    if (overBudget) {
      progressColor = 'var(--red)';
    } else if (pctUsed > 75) {
      progressColor = 'var(--amber)';
    }

    return `
      <div style="margin-bottom: 16px;">
        <div class="flex justify-between items-center" style="margin-bottom: 6px; font-size: 13px;">
          <div style="font-weight: 500; color: var(--text); font-family: var(--font-sans);">${cat}</div>
          
          <!-- NEW: Wrapper for amount and delete button -->
          <div class="flex items-center gap8">
            <div style="font-family: var(--font-mono); font-size: 12px; color: ${overBudget ? 'var(--red)' : 'var(--text2)'};">
              ${fmt(spent)} / ${fmt(limit)} € (${pctUsed}%)
            </div>
            <button class="btn btn-sm btn-icon btn-red" onclick="deleteBudget('${cat}')" style="width: 22px; height: 22px; font-size: 11px; padding: 0;" title="Supprimer la limite">✕</button>
          </div>
          
        </div>
        <div class="progress-bar" style="height: 6px; background: var(--bg4); border-radius: 4px; overflow: hidden;">
          <div class="progress-fill" style="width: ${pctUsed}%; height: 100%; background: ${progressColor}; border-radius: 4px; transition: width 0.3s ease;"></div>
        </div>
      </div>
    `;
  }).join('');
}

async function addBudget() {
  const cat = document.getElementById('budget-cat').value;
  const limit = parseFloat(document.getElementById('budget-limit').value);
  if (isNaN(limit) || limit <= 0) return;

  // Upsert means if the category exists, update it. If not, create it.
  const { error } = await window.sbClient.from('budgets').upsert({
    category: cat, 
    user_id: window.currentUserId, 
    limit_amount: limit
  });

  if (error) return alert("Error saving budget: " + error.message);

  state.budgets[cat] = limit;
  closeModal('modal-budget');
  save();
  if (typeof renderActivePage === 'function') renderActivePage();
}

async function deleteBudget(category) {
  if (!confirm(`Supprimer la limite de budget pour "${category}" ?`)) return;

  // 1. Delete from Supabase
  const { error } = await window.sbClient
    .from('budgets')
    .delete()
    .eq('category', category);

  if (error) return alert("Erreur lors de la suppression du budget : " + error.message);

  // 2. Remove from local state
  delete state.budgets[category];
  
  save();
  if (typeof renderActivePage === 'function') renderActivePage();
  if (typeof showToast === 'function') showToast('✅ Limite de budget supprimée', 'success');
}

function populateMonthFilter() {
  const select = document.getElementById('filter-month');
  if (!select) return;
  const months = [...new Set(state.transactions.map(t => t.date.slice(0,7)))].sort().reverse();
  
  // Récupérer le filtre persistant si aucune sélection à chaud n'est active
  const savedFilters = getSavedFilters();
  const current = select.value && select.value !== 'all' ? select.value : (savedFilters['filter-month'] || 'all');
  
  select.innerHTML = '<option value="all">All time</option>' + months.map(m => `<option value="${m}">${m}</option>`).join('');
  select.value = current || 'all';
}

function clearLifeFilters() {
  const filterMonth = document.getElementById('filter-month');
  const filterType = document.getElementById('filter-type');
  
  if (filterMonth) filterMonth.value = 'all';
  if (filterType) filterType.value = 'all';
  
  // Nettoyage dans le stockage persistant
  const filters = getSavedFilters();
  filters['filter-month'] = 'all';
  filters['filter-type'] = 'all';
  localStorage.setItem('lifeos_filters', JSON.stringify(filters));
  
  // Rafraîchir l'affichage du tableau
  renderTransactions();
}

// ================= GESTION DU SYSTÈME DES ABONNEMENTS AVEC NOTIFICATIONS ET STYLO ✎ =================

function renderSubs() {
  const listEl = document.getElementById('sub-list');
  const manageEl = document.getElementById('sub-manage-list');
  const emptyEl = document.getElementById('sub-empty');
  
  if (!state.subscriptions) state.subscriptions = [];
  if (!state.paidSubs) state.paidSubs = {};

  const monthKey = getCurrentMonthKey();
  const today = new Date();
  const currentDay = today.getDate();

  // 1. Liste active du mois (à cocher)
  const activeSubs = state.subscriptions.filter(s => s.active);
  const unpaidSubs = activeSubs.filter(s => !state.paidSubs[monthKey]?.includes(s.id));

  if (listEl) {
    if (unpaidSubs.length === 0) {
      listEl.innerHTML = '';
      if (emptyEl) emptyEl.style.display = 'block';
    } else {
      if (emptyEl) emptyEl.style.display = 'none';
      listEl.innerHTML = unpaidSubs.map(s => {
        let alertBadge = '';
        let borderStyle = '';
        
        // Calcul intelligent de la notification de renouvellement
        if (s.renewalDay) {
          let daysLeft = s.renewalDay - currentDay;
          if (daysLeft < 0) {
            // Le jour est passé ce mois-ci, calcul par rapport au mois prochain
            const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, s.renewalDay);
            daysLeft = Math.ceil((nextMonth - today) / (1000 * 60 * 60 * 24));
          }
          
          if (daysLeft <= 5) {
            alertBadge = `<span class="badge badge-amber" style="font-size:10px; margin-left:8px;">⚠️ In ${daysLeft} days</span>`;
            borderStyle = 'border-left: 3px solid var(--amber); padding-left: 8px;';
          } else {
            alertBadge = `<span class="badge" style="font-size:10px; background: var(--bg4); color: var(--text2); margin-left:8px;">Day ${s.renewalDay}</span>`;
          }
        }

        return `
          <div class="sub-item" style="${borderStyle}">
            <div>
              <div style="font-weight:600; display:flex; align-items:center;">${s.name} ${alertBadge}</div>
              <div style="font-size:11px;color:var(--text3)">€${fmt(s.amount)} via ${acctName(s.acct)}</div>
            </div>
            <button class="btn btn-sm btn-green" onclick="paySub(${s.id})">Mark Paid</button>
          </div>
        `;
      }).join('');
    }
  }

  // 2. Zone d'administration (Manage All Subscriptions) avec icône STYLO ✎
  if (manageEl) {
    manageEl.innerHTML = state.subscriptions.map(s => `
      <div class="sub-item" style="opacity: ${s.active ? '1' : '0.5'}; background: ${s.active ? 'var(--bg3)' : 'var(--bg2)'}">
        <div>
          <div style="font-weight:500">
            ${s.name} 
            <span style="font-size:11px; color:var(--text2); font-family:var(--font-mono)">
              (${s.renewalDay ? 'Day ' + s.renewalDay : 'No date'})
            </span>
          </div>
          <div style="font-size:11px;color:var(--text3)">€${fmt(s.amount)} via ${acctName(s.acct)}</div>
        </div>
        <div class="flex gap4">
          <button class="btn btn-sm btn-icon btn-amber" onclick="openSubEdit(${s.id})">✎</button>
          <button class="btn btn-sm ${s.active ? 'btn-red' : 'btn-green'}" onclick="toggleSubActive(${s.id})">
            ${s.active ? 'Deactivate' : 'Activate'}
          </button>
          <button class="btn btn-sm btn-icon btn-red" onclick="deleteSub(${s.id})">✕</button>
        </div>
      </div>
    `).join('');
  }
}

async function addSubscription() {
  const name = document.getElementById('sub-name').value.trim();
  const amount = parseFloat(document.getElementById('sub-amount').value);
  const rDay = parseInt(document.getElementById('sub-renewal-day').value) || 1;
  const acct = document.getElementById('sub-account').value;

  if (!name || isNaN(amount) || !acct) return alert('Please fill in Name, Amount and Account');

  const newSub = { id: Date.now(), name, amount, renewalDay: rDay, acct, active: true };

  const { error } = await window.sbClient.from('subscriptions').insert({
    id: newSub.id, user_id: window.currentUserId, name, amount, renewal_day: rDay, account_id: acct, active: true
  });
  if (error) return alert("Error saving subscription: " + error.message);

  state.subscriptions.push(newSub);
  closeModal('modal-sub');
  save();
  if (typeof renderActivePage === 'function') renderActivePage();

  document.getElementById('sub-name').value = '';
  document.getElementById('sub-amount').value = '';
  document.getElementById('sub-renewal-day').value = '';
}

// ✎ FONCTION : OUVRIR LE FORMULAIRE DE MODIFICATION ET PRÉ-REMPLIR LES APPS EXISTANTES
function openSubEdit(id) {
  const s = state.subscriptions.find(x => x.id === id);
  if (!s) return;

  document.getElementById('edit-sub-id').value = s.id;
  document.getElementById('edit-sub-name').value = s.name;
  document.getElementById('edit-sub-amount').value = s.amount;
  document.getElementById('edit-sub-renewal-day').value = s.renewalDay || '';
  document.getElementById('edit-sub-account').value = s.acct;

  openModal('modal-sub-edit');
}

// ENREGISTRER L'ÉDITION SANS PERDRE L'HISTORIQUE SUPABASE
async function saveSubEdit() {
  const id = parseInt(document.getElementById('edit-sub-id').value);
  const s = state.subscriptions.find(x => x.id === id);
  if (!s) return;

  const name = document.getElementById('edit-sub-name').value.trim();
  const amount = parseFloat(document.getElementById('edit-sub-amount').value);
  const rDay = parseInt(document.getElementById('edit-sub-renewal-day').value) || null;
  const acct = document.getElementById('edit-sub-account').value;

  if (!name || isNaN(amount)) return alert('Name and Amount are required');

  s.name = name; s.amount = amount; s.renewalDay = rDay; s.acct = acct;

  const { error } = await window.sbClient.from('subscriptions').update({
    name, amount, renewal_day: rDay, account_id: acct
  }).eq('id', id);
  
  if (error) return alert("Error updating subscription: " + error.message);

  closeModal('modal-sub-edit');
  save();
  if (typeof renderActivePage === 'function') renderActivePage();
}

async function paySub(id){
  const s = state.subscriptions.find(x => x.id == id);
  if (!s) return;
  const monthKey = getCurrentMonthKey();
  
  // 1. Save payment to DB
  const { error } = await window.sbClient.from('subscription_payments').insert({
    user_id: window.currentUserId, subscription_id: id, month_key: monthKey
  });
  if (error && error.code !== '23505') return alert("Error saving payment status"); // Ignore duplicate errors

  // 2. Update local state
  if (!state.paidSubs[monthKey]) state.paidSubs[monthKey] = [];
  state.paidSubs[monthKey].push(id);

  // 3. Create transaction for the expense
  const acct = state.accounts.find(a => a.id === s.acct);
  if (acct) {
    acct.balance -= s.amount;
    await saveAccountToDB(acct);
    const txId = Date.now();
    state.transactions.push({
      id: txId, type: 'expense', date: getLocalDateString(), desc: `[Sub] ${s.name}`,
      cat: 'Entertainment', amount: s.amount, acct: s.acct, balanceAfter: acct.balance
    });
    
    // Also save the transaction to the DB!
    await window.sbClient.from('transactions').insert({
      user_id: window.currentUserId, type: 'expense', date: getLocalDateString(),
      description: `[Sub] ${s.name}`, category: 'Entertainment', amount: s.amount,
      account_id: s.acct, balance_after: acct.balance
    });
  }

  save();
  if (typeof renderActivePage === 'function') renderActivePage();
}

async function unpaySub(id) {
  const monthKey = getCurrentMonthKey();
  
  const { error } = await window.sbClient.from('subscription_payments')
    .delete().eq('subscription_id', id).eq('month_key', monthKey);
  if (error) return alert("Error removing payment status");

  if (state.paidSubs && state.paidSubs[monthKey]) {
    state.paidSubs[monthKey] = state.paidSubs[monthKey].filter(subId => subId != id);
    save();
    if (typeof renderActivePage === 'function') renderActivePage();
  }
}

async function toggleSubActive(id) {
  const s = state.subscriptions.find(x => x.id === id);
  if (s) {
    s.active = !s.active;
    await window.sbClient.from('subscriptions').update({ active: s.active }).eq('id', id);
    save();
    if (typeof renderActivePage === 'function') renderActivePage();
  }
}

async function deleteSub(id) {
  if (!confirm('Delete this subscription permanently?')) return;
  
  const { error } = await window.sbClient.from('subscriptions').delete().eq('id', id);
  if (error) return alert("Error deleting subscription");

  state.subscriptions = state.subscriptions.filter(x => x.id !== id);
  save();
  if (typeof renderActivePage === 'function') renderActivePage();
}