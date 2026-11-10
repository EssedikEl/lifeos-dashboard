// js/goals.js
// Objectifs d'épargne — module additif, indépendant du reste de life.js.
// Le remplissage n'est jamais stocké: recalculé à chaque rendu à partir du
// solde réel du compte choisi + de l'ordre de priorité des objectifs.

let goalsSortableInstance = null;

// Vue courante de la liste: 'active' (en cours) ou 'done' (atteints).
// Volontairement non persisté dans state — c'est un filtre d'affichage
// temporaire, pas une préférence à sauvegarder dans le cloud.
let goalsViewMode = 'active';

function setGoalsView(mode) {
  goalsViewMode = mode;
  renderGoals();
}

// Calcule la cascade de financement pour une liste de goals selon un solde
// donné. Ne mute rien — retourne [{goal, allocated, pct}], trié par
// priorité. Fonction PARTAGÉE: utilisée à la fois par renderGoals()
// (Life & Budget) et renderOverviewGoals() (Overview), pour éviter que
// les deux vues divergent si la règle de calcul change un jour.
function getGoalsAllocation(goals, accountBalance) {
  const sorted = [...(goals || [])].sort((a, b) => (a.order || 0) - (b.order || 0));
  let remaining = accountBalance || 0;

  return sorted.map(g => {
    let allocated, pct;
    if (g.done) {
      allocated = g.target;
      pct = 100;
    } else {
      allocated = Math.max(0, Math.min(remaining, g.target));
      remaining -= allocated;
      pct = g.target > 0 ? Math.min(100, Math.round((allocated / g.target) * 100)) : 0;
    }
    return { goal: g, allocated, pct };
  });
}

function populateGoalsAccountSelect() {
  const sel = document.getElementById('goals-account');
  if (!sel || !state.accounts) return;

  if (!state.savingsAccountId) {
    state.savingsAccountId = state.accounts[0] ? state.accounts[0].id : null;
  }

  sel.innerHTML = state.accounts.map(a =>
    `<option value="${a.id}" ${a.id === state.savingsAccountId ? 'selected' : ''}>${a.name}</option>`
  ).join('');
}

async function setGoalsAccount(id) {
  state.savingsAccountId = id;
  
  // Save to DB
  await window.sbClient.from('user_settings').upsert({
    user_id: window.currentUserId,
    savings_account_id: id
  });

  save();
  if (typeof renderActivePage === 'function') renderActivePage();
}

async function addGoal() {
  const nameEl = document.getElementById('goal-name');
  const targetEl = document.getElementById('goal-target');
  const name = nameEl.value.trim();
  const target = parseFloat(targetEl.value.replace(',', '.'));

  if (!name || isNaN(target) || target <= 0) {
    return alert("Merci de remplir un nom et un montant cible valide.");
  }

  if (!state.savingsGoals) state.savingsGoals = [];
  const maxOrder = state.savingsGoals.reduce((m, g) => Math.max(m, g.order || 0), -1);
  const newId = Date.now();
  const newOrder = maxOrder + 1;

  // 1. Save to DB
  const { error } = await window.sbClient.from('savings_goals').insert({
    id: newId, user_id: window.currentUserId, name, target, order_index: newOrder, done: false
  });
  if (error) return alert("Error saving goal: " + error.message);

  // 2. Update local state
  state.savingsGoals.push({ id: newId, name, target, order: newOrder, done: false });
  save();
  if (typeof renderActivePage === 'function') renderActivePage();

  nameEl.value = '';
  targetEl.value = '';
}

async function deleteGoal(id) {
  if (!confirm("Supprimer cet objectif définitivement ?")) return;
  
  const { error } = await window.sbClient.from('savings_goals').delete().eq('id', id);
  if (error) return alert("Error deleting goal");

  state.savingsGoals = state.savingsGoals.filter(g => g.id !== id);
  save();
  if (typeof renderActivePage === 'function') renderActivePage();
}

async function toggleGoalDone(id) {
  const g = state.savingsGoals.find(x => x.id === id);
  if (g) {
    g.done = !g.done;
    
    await window.sbClient.from('savings_goals').update({ done: g.done }).eq('id', id);
    
    save();
    if (typeof renderActivePage === 'function') renderActivePage();
  }
}

async function onGoalsReordered() {
  const items = document.querySelectorAll('#goals-list .goal-item');
  const visibleIds = Array.from(items).map(el => parseInt(el.dataset.id, 10));
  const visibleGoals = visibleIds
    .map(id => state.savingsGoals.find(g => g.id === id))
    .filter(Boolean);

  const orderSlots = visibleGoals.map(g => g.order || 0).sort((a, b) => a - b);

  // 1. Update local state
  visibleGoals.forEach((g, idx) => {
    g.order = orderSlots[idx];
  });

  // 2. Sync updates to DB
  const promises = visibleGoals.map(g => 
    window.sbClient.from('savings_goals').update({ order_index: g.order }).eq('id', g.id)
  );
  await Promise.all(promises);

  save();
  renderGoals();
}

function initGoalsSortable() {
  const el = document.getElementById('goals-list');
  if (!el || typeof Sortable === 'undefined') return;
  if (goalsSortableInstance) goalsSortableInstance.destroy();
  goalsSortableInstance = new Sortable(el, {
    handle: '.goal-drag-handle',
    animation: 150,
    onEnd: onGoalsReordered
  });
}

function renderGoals() {
  if (!state) return;
  if (!state.savingsGoals) state.savingsGoals = [];
  if (state.savingsAccountId === undefined) state.savingsAccountId = null;

  populateGoalsAccountSelect();

  const accountId = state.savingsAccountId || (state.accounts[0] && state.accounts[0].id);
  const account = (state.accounts || []).find(a => a.id === accountId);

  const balanceEl = document.getElementById('goals-account-balance');
  if (balanceEl) balanceEl.textContent = account ? `${fmt(account.balance)} €` : '—';

  const rows = getGoalsAllocation(state.savingsGoals, account ? account.balance : 0);

  // Le calcul de cascade ci-dessus porte TOUJOURS sur tous les objectifs
  // (un objectif atteint consomme réellement sa part du solde). On ne
  // filtre qu'à l'affichage.
  const activeRows = rows.filter(r => !r.goal.done);
  const doneRows = rows.filter(r => r.goal.done);
  const visibleRows = goalsViewMode === 'done' ? doneRows : activeRows;

  // Mise à jour des boutons de bascule
  const btnActive = document.getElementById('goals-view-active');
  const btnDone = document.getElementById('goals-view-done');
  if (btnActive) {
    btnActive.textContent = `En cours (${activeRows.length})`;
    btnActive.className = goalsViewMode === 'active' ? 'btn btn-sm btn-green' : 'btn btn-sm';
  }
  if (btnDone) {
    btnDone.textContent = `Atteints (${doneRows.length})`;
    btnDone.className = goalsViewMode === 'done' ? 'btn btn-sm btn-green' : 'btn btn-sm';
  }

  const listEl = document.getElementById('goals-list');
  if (listEl) {
    listEl.innerHTML = visibleRows.map(({ goal: g, allocated, pct }) => `
      <div class="goal-item" data-id="${g.id}" style="display:flex; align-items:center; gap:10px; background:var(--bg3); border:1px solid var(--border); border-radius:8px; padding:12px 14px; margin-bottom:8px; ${g.done ? 'opacity:.55' : ''}">
        ${g.done ? '' : '<span class="goal-drag-handle" style="cursor:grab; color:var(--text3); font-size:16px; padding:0 4px; touch-action:none;">⠿</span>'}
        <input type="checkbox" ${g.done ? 'checked' : ''} onclick="toggleGoalDone(${g.id})" style="width:18px; height:18px; cursor:pointer; flex-shrink:0;">
        <div style="flex:1; min-width:0;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px; gap:8px;">
            <span style="font-weight:600; ${g.done ? 'text-decoration:line-through; color:var(--text3);' : ''}">${escapeHtml(g.name)}</span>
            <span style="font-size:12px; font-family:var(--font-mono); color:var(--text2); white-space:nowrap;">${fmt(allocated)} / ${fmt(g.target)} €</span>
          </div>
          ${!g.done
            ? `<div class="progress-bar"><div class="progress-fill" style="width:${pct}%; background:${pct >= 100 ? 'var(--green)' : 'var(--blue)'};"></div></div>`
            : `<div style="font-size:11px; color:var(--green);">✓ Objectif atteint</div>`
          }
        </div>
        <button class="btn btn-sm btn-icon btn-red" onclick="deleteGoal(${g.id})">✕</button>
      </div>
    `).join('') || `<div class="text-muted" style="font-size:13px; padding:8px 0;">${goalsViewMode === 'done' ? 'Aucun objectif atteint pour l\'instant.' : 'Aucun objectif en cours.'}</div>`;
  }

  // Le glisser-déposer ne sert que dans la vue "En cours": l'ordre de
  // priorité n'a plus de sens pour des objectifs déjà terminés.
  if (goalsViewMode === 'active') {
    initGoalsSortable();
  } else if (goalsSortableInstance) {
    goalsSortableInstance.destroy();
    goalsSortableInstance = null;
  }

  // Garde la vignette Overview synchronisée avec les mêmes données,
  // qu'on soit en train d'éditer les objectifs ou pas.
  if (typeof renderOverviewGoals === 'function') renderOverviewGoals();
}
