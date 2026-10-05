// js/ai-assistant.js
// Barre flottante accessible depuis n'importe quelle page.

const AI_CATEGORIES = ['Groceries', 'Dining', 'Transport', 'Entertainment', 'Utilities', 'Salary', 'Income', 'Other'];

let aiPendingAction = null; // garde l'action en attente de confirmation

async function sendAiCommand() {
  const input = document.getElementById('ai-input');
  const btn = document.getElementById('ai-send-btn');
  const text = input.value.trim();
  if (!text) return;

  btn.disabled = true;
  btn.textContent = '...';

  try {
    const { data, error } = await window.sbClient.functions.invoke('ai-command', {
      body: { text }
    });

    if (error) {
      showAiUnknown("Erreur de connexion à l'assistant: " + (error.message || ''));
      return;
    }

    if (data.action === 'add_transaction') {
      showAiTransactionConfirm(data);
    } else if (data.action === 'transfer') {
      showAiTransferConfirm(data);
    } else if (data.action === 'add_task') {
      showAiTaskConfirm(data);
    } else if (data.action === 'add_goal') {
      showAiGoalConfirm(data);
    } else {
      showAiUnknown(data.reason || "Je n'ai pas compris cette phrase.");
    }

    input.value = '';
  } catch (e) {
    showAiUnknown("Erreur inattendue: " + e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Envoyer';
  }
}

function showAiUnknown(reason) {
  aiPendingAction = null;
  const el = document.getElementById('ai-confirm-content');
  el.innerHTML = `
    <p style="color:var(--text2); font-size:14px; margin-bottom:16px;">🤔 ${escapeHtml(reason)}</p>
    <p style="color:var(--text3); font-size:12px;">Essaie de reformuler, ou utilise le formulaire habituel de la page concernée.</p>
  `;
  openModal('modal-ai-confirm');
}

// 1. Confirmation d'une transaction classique
function showAiTransactionConfirm(data) {
  aiPendingAction = { type: 'add_transaction' };
  const el = document.getElementById('ai-confirm-content');

  const accountOptions = (state.accounts || []).map(a =>
    `<option value="${a.id}">${a.name}</option>`
  ).join('');

  const categoryOptions = AI_CATEGORIES.map(c =>
    `<option value="${c}" ${c === data.category ? 'selected' : ''}>${c}</option>`
  ).join('');

  const isIncome = data.type === 'income';

  el.innerHTML = `
    <div class="form-row cols2">
      <div class="form-group">
        <div class="form-label">Type de transaction</div>
        <select id="ai-tx-type">
          <option value="expense" ${!isIncome ? 'selected' : ''}>💸 Dépense</option>
          <option value="income" ${isIncome ? 'selected' : ''}>💰 Revenu</option>
        </select>
      </div>
      <div class="form-group"><div class="form-label">Montant (€)</div><input type="number" step="0.01" id="ai-tx-amount" value="${data.amount || ''}"></div>
    </div>
    <div class="form-row cols2">
      <div class="form-group"><div class="form-label">Description</div><input type="text" id="ai-tx-desc" value="${escapeHtml(data.desc || '')}"></div>
      <div class="form-group"><div class="form-label">Date</div><input type="date" id="ai-tx-date" value="${data.date || getLocalDateString()}"></div>
    </div>
    <div class="form-row cols2">
      <div class="form-group"><div class="form-label">Catégorie</div><select id="ai-tx-category">${categoryOptions}</select></div>
      <div class="form-group"><div class="form-label">Compte</div><select id="ai-tx-account">${accountOptions}</select></div>
    </div>
    <button class="btn btn-green w100 mt16" onclick="confirmAiAction()">✓ Confirmer et ajouter</button>
  `;
  openModal('modal-ai-confirm');
}

// 2. Confirmation d'un Transfert entre comptes
function showAiTransferConfirm(data) {
  aiPendingAction = { type: 'transfer' };
  const el = document.getElementById('ai-confirm-content');

  const accounts = state.accounts || [];

  // Détection automatique du compte source et destination si l'IA a capturé un nom
  const fromAcctObj = accounts.find(a => a.name.toLowerCase().includes((data.from_account || '').toLowerCase()));
  const toAcctObj = accounts.find(a => a.name.toLowerCase().includes((data.to_account || '').toLowerCase()));

  const fromOptions = accounts.map(a =>
    `<option value="${a.id}" ${fromAcctObj && a.id === fromAcctObj.id ? 'selected' : ''}>${a.name}</option>`
  ).join('');

  const toOptions = accounts.map(a =>
    `<option value="${a.id}" ${toAcctObj && a.id === toAcctObj.id ? 'selected' : ''}>${a.name}</option>`
  ).join('');

  el.innerHTML = `
    <div class="form-row cols2">
      <div class="form-group"><div class="form-label">Montant du virement (€)</div><input type="number" step="0.01" id="ai-tr-amount" value="${data.amount || ''}"></div>
      <div class="form-group"><div class="form-label">Date</div><input type="date" id="ai-tr-date" value="${data.date || getLocalDateString()}"></div>
    </div>
    <div class="form-row cols2">
      <div class="form-group"><div class="form-label">Depuis le compte (Débit)</div><select id="ai-tr-from">${fromOptions}</select></div>
      <div class="form-group"><div class="form-label">Vers le compte (Crédit)</div><select id="ai-tr-to">${toOptions}</select></div>
    </div>
    <div class="form-row">
      <div class="form-group"><div class="form-label">Description</div><input type="text" id="ai-tr-desc" value="${escapeHtml(data.desc || 'Virement interne')}"></div>
    </div>
    <button class="btn btn-green w100 mt16" onclick="confirmAiAction()">🔄 Confirmer le transfert</button>
  `;
  openModal('modal-ai-confirm');
}

// 3. Confirmation d'une Tâche / RDV
function showAiTaskConfirm(data) {
  aiPendingAction = { type: 'add_task' };
  const el = document.getElementById('ai-confirm-content');

  el.innerHTML = `
    <div class="form-row">
      <div class="form-group"><div class="form-label">Titre</div><input type="text" id="ai-task-title" value="${escapeHtml(data.title || '')}"></div>
    </div>
    <div class="form-row cols2">
      <div class="form-group"><div class="form-label">Type</div>
        <select id="ai-task-type">
          <option value="Task" ${data.type === 'Task' ? 'selected' : ''}>Task</option>
          <option value="Meeting" ${data.type === 'Meeting' ? 'selected' : ''}>Meeting</option>
        </select>
      </div>
      <div class="form-group"><div class="form-label">Date</div><input type="date" id="ai-task-date" value="${data.date || getLocalDateString()}"></div>
    </div>
    <div class="form-row">
      <div class="form-group"><div class="form-label">Heure (optionnel)</div><input type="time" id="ai-task-time" value="${data.time || ''}"></div>
    </div>
    <button class="btn btn-green w100 mt16" onclick="confirmAiAction()">✓ Confirmer et ajouter</button>
  `;
  openModal('modal-ai-confirm');
}

// 4. Confirmation d'un Objectif / Goal
function showAiGoalConfirm(data) {
  aiPendingAction = { type: 'add_goal' };
  const el = document.getElementById('ai-confirm-content');

  el.innerHTML = `
    <div class="form-row">
      <div class="form-group"><div class="form-label">Nom de l'objectif</div><input type="text" id="ai-goal-title" value="${escapeHtml(data.title || '')}"></div>
    </div>
    <div class="form-row cols2">
      <div class="form-group"><div class="form-label">Montant cible (€)</div><input type="number" step="0.01" id="ai-goal-target" value="${data.target_amount || ''}"></div>
      <div class="form-group"><div class="form-label">Déjà épargné (€)</div><input type="number" step="0.01" id="ai-goal-current" value="${data.current_amount || 0}"></div>
    </div>
    <div class="form-row">
      <div class="form-group"><div class="form-label">Date cible (optionnel)</div><input type="date" id="ai-goal-date" value="${data.target_date || ''}"></div>
    </div>
    <button class="btn btn-green w100 mt16" onclick="confirmAiAction()">🎯 Valider l'objectif</button>
  `;
  openModal('modal-ai-confirm');
}

// Exécution des actions
function confirmAiAction() {
  if (!aiPendingAction) return;

  if (aiPendingAction.type === 'add_transaction') {
    const txType = document.getElementById('ai-tx-type').value;
    const amount = parseFloat(document.getElementById('ai-tx-amount').value);
    const desc = document.getElementById('ai-tx-desc').value.trim();
    const date = document.getElementById('ai-tx-date').value || getLocalDateString();
    const category = document.getElementById('ai-tx-category').value;
    const acctId = document.getElementById('ai-tx-account').value;

    if (isNaN(amount) || amount <= 0 || !desc || !acctId) {
      return alert("Merci de vérifier le montant, la description et le compte.");
    }

    const acct = state.accounts.find(a => a.id === acctId);
    if (acct) {
      if (txType === 'income') acct.balance += amount;
      else acct.balance -= amount;
    }

    if (!state.transactions) state.transactions = [];
    state.transactions.push({
      id: Date.now(),
      type: txType,
      date,
      desc,
      cat: category,
      amount,
      acct: acctId,
      balanceAfter: acct ? acct.balance : null
    });

    save();
    renderAll();
    closeModal('modal-ai-confirm');
    if (typeof showToast === 'function') showToast(`✅ Transaction enregistrée`, 'success');

  } else if (aiPendingAction.type === 'transfer') {
    const amount = parseFloat(document.getElementById('ai-tr-amount').value);
    const fromId = document.getElementById('ai-tr-from').value;
    const toId = document.getElementById('ai-tr-to').value;
    const desc = document.getElementById('ai-tr-desc').value.trim();
    const date = document.getElementById('ai-tr-date').value || getLocalDateString();

    if (isNaN(amount) || amount <= 0 || fromId === toId) {
      return alert("Veuillez choisir deux comptes différents et un montant valide.");
    }

    const fromAcct = state.accounts.find(a => a.id === fromId);
    const toAcct = state.accounts.find(a => a.id === toId);

    if (fromAcct && toAcct) {
      fromAcct.balance -= amount;
      toAcct.balance += amount;

      if (!state.transactions) state.transactions = [];
      // Transaction de débit
      state.transactions.push({
        id: Date.now(),
        type: 'expense',
        date,
        desc: `[Virement vers ${toAcct.name}] ${desc}`,
        cat: 'Other',
        amount,
        acct: fromId,
        balanceAfter: fromAcct.balance
      });
      // Transaction de crédit
      state.transactions.push({
        id: Date.now() + 1,
        type: 'income',
        date,
        desc: `[Virement depuis ${fromAcct.name}] ${desc}`,
        cat: 'Other',
        amount,
        acct: toId,
        balanceAfter: toAcct.balance
      });

      save();
      renderAll();
      closeModal('modal-ai-confirm');
      if (typeof showToast === 'function') showToast(`🔄 Virement de ${amount}€ effectué avec succès`, 'success');
    }

  } else if (aiPendingAction.type === 'add_task') {
    const title = document.getElementById('ai-task-title').value.trim();
    const type = document.getElementById('ai-task-type').value;
    const date = document.getElementById('ai-task-date').value || getLocalDateString();
    const time = document.getElementById('ai-task-time').value || '—';

    if (!title) return alert("Merci de vérifier le titre.");

    if (!state.todos) state.todos = [];
    state.todos.push({ id: Date.now(), type, title, date, time, done: false });

    save();
    renderAll();
    closeModal('modal-ai-confirm');
    if (typeof showToast === 'function') showToast(`✅ Tâche ajoutée`, 'success');

  } else if (aiPendingAction.type === 'add_goal') {
    const name = document.getElementById('ai-goal-title').value.trim();
    const target = parseFloat(document.getElementById('ai-goal-target').value);

    if (!name || isNaN(target) || target <= 0) {
      return alert("Veuillez renseigner un nom et un montant cible valide.");
    }

    // Initialisation du bon tableau utilisé par goals.js
    if (!state.savingsGoals) state.savingsGoals = [];
    
    // Calcul de l'ordre de priorité (exigé par goals.js)
    const maxOrder = state.savingsGoals.reduce((m, g) => Math.max(m, g.order || 0), -1);

    state.savingsGoals.push({
      id: Date.now(),
      name: name,
      target: target,
      order: maxOrder + 1,
      done: false
    });

    save();
    
    // Rafraîchissement global de l'interface et du module des objectifs
    renderAll();

    closeModal('modal-ai-confirm');
    if (typeof showToast === 'function') showToast(`🎯 Objectif "${name}" enregistré`, 'success');
  }

  aiPendingAction = null;
}