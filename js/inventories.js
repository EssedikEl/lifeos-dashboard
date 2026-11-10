// js/inventories.js

function renderInventories() {
  if (!state) return;

  // Sécurité d'initialisation du schéma pour tes missions RGIS
  if (!state.inventories) state.inventories = [];
  if (!state.invCounter) state.invCounter = 1;

  renderOpenInventories();
  renderClosedInventories();
  updateStoreAutocomplete();
}

// 1. FORMULAIRE : AJOUTER UN INVENTAIRE (DONNÉE TYPÉE TIME NATIVE)
async function addInventory() {
  const store = document.getElementById('inv-store').value.trim();
  const date = document.getElementById('inv-date').value;
  const time = document.getElementById('inv-time').value; 
  const place = document.getElementById('inv-place').value;

  if (!store || !date || !time) return alert('Please fill Store Name, Date, and Time');

  const newInv = {
    id: state.invCounter++, store, date, time, place, done: false,
    hours: 0, driveHours: 0, pph: 0, accuracy: 0, paid: false
  };

  const { error } = await window.sbClient.from('inventories').insert({
    id: newInv.id, user_id: window.currentUserId, store: newInv.store, date: newInv.date,
    time: newInv.time, place: newInv.place, done: false, hours: 0, drive_hours: 0, pph: 0, accuracy: 0, paid: false
  });

  if (error) return alert("Error saving inventory: " + error.message);

  state.inventories.push(newInv);
  save(); 
  if (typeof renderActivePage === 'function') renderActivePage();

  document.getElementById('inv-store').value = '';
  document.getElementById('inv-time').value = '';
}

// Génère la liste des suggestions uniques basées sur l'historique de Supabase
function updateStoreAutocomplete() {
  const datalist = document.getElementById('stores-autocomplete');
  if (!datalist || !state.inventories) return;

  // Extraction des noms, suppression des doublons avec un Set, et tri alphabétique
  const uniqueStores = [...new Set(state.inventories.map(i => i.store))]
    .filter(Boolean)
    .sort();

  // Injection des options HTML
  datalist.innerHTML = uniqueStores
    .map(storeName => `<option value="${storeName}"></option>`)
    .join('');
}

// 2. RENDU DU TABLEAU DES MISSIONS À VENIR (OPEN) - FORMAT 24H SÉCURISÉ
function renderOpenInventories() {
  const el = document.getElementById('open-inventories');
  if (!el) return;

  const opens = state.inventories.filter(i => !i.done);
  
  el.innerHTML = opens.map(i => {
    // Sécurité pour s'assurer que l'heure s'affiche au format HH:MM (24h)
    let timeDisplay = i.time;
    if (i.time && i.time.includes(':')) {
      const [hours, minutes] = i.time.split(':');
      timeDisplay = `${hours.padStart(2, '0')}:${minutes.padStart(2, '0')}`;
    }

    return `
      <tr>
        <td>
          <input type="checkbox" class="sub-check" style="width:18px; height:18px; cursor:pointer;" onclick="checkInventoryDone(${i.id})">
        </td>
        <td><span class="badge badge-blue">#INV-${i.id}</span></td>
        <td>${i.date}</td>
        <td style="font-family:var(--font-mono); font-weight:500;">${timeDisplay}</td>
        <td style="color:var(--text); font-weight:500">${escapeHtml(i.store)}</td>
        <td><span class="badge ${i.place === 'Direct' ? 'badge-green' : 'badge-amber'}">${i.place}</span></td>
        <td>
          <button class="btn btn-sm btn-icon btn-red" onclick="deleteInventory(${i.id})">✕</button>
        </td>
      </tr>
    `;
  }).join('') || '<tr><td colspan="7" style="text-align:center; padding:20px; color:var(--text3)">No scheduled inventories</td></tr>';
}

// 3. ACTION : COCHER LA CHECKBOX -> PASSE EN ARCHIVE (CLOSED)
async function checkInventoryDone(id) {
  const inv = state.inventories.find(i => i.id === id);
  if (inv) {
    inv.done = true;
    
    await window.sbClient.from('inventories').update({ done: true }).eq('id', id);
    
    save();
    if (typeof renderActivePage === 'function') renderActivePage();
  }
}

// 4. RENDU DU TABLEAU DES MISSIONS EFFECTUÉES (CLOSED) - AVEC FILTRES DYNAMIQUES
function renderClosedInventories() {
  const el = document.getElementById('closed-inventories');
  if (!el) return;

  // 1. Initialiser la liste complète des missions terminées
  let closed = state.inventories ? state.inventories.filter(i => i.done) : [];

  // 2. Filtre par statut de paiement
  const payFilter = document.getElementById('filter-inv-paid')?.value || 'all';
  if (payFilter === 'paid') {
    closed = closed.filter(i => i.paid);
  } else if (payFilter === 'unpaid') {
    closed = closed.filter(i => !i.paid);
  }

  // 3. Filtre par période de dates (Chronologique)
  const startDate = document.getElementById('filter-inv-start')?.value || '';
  const endDate = document.getElementById('filter-inv-end')?.value || '';

  if (startDate) {
    closed = closed.filter(i => i.date >= startDate);
  }
  if (endDate) {
    closed = closed.filter(i => i.date <= endDate);
  }

  // 4. Tri par date décroissante
  closed.sort((a, b) => b.date.localeCompare(a.date));

  // ➔ NOUVEAUTÉ : On envoie la liste filtrée aux cartes de KPIs en haut
  renderInventoryStats(closed);

  // 5. Génération du HTML
  el.innerHTML = closed.map(i => `
    <tr>
      <td><span class="badge badge-green">#INV-${i.id}</span></td>
      <td>${i.date}</td>
      <td style="font-weight:500">${escapeHtml(i.store)}</td>
      <td>${i.hours > 0 ? i.hours + ' h' : '—'}</td>
      <td>${i.driveHours > 0 ? i.driveHours + ' h' : '—'}</td>
      <td class="${i.pph >= 100 ? 'text-green' : 'text-amber'}">${i.pph > 0 ? i.pph + ' %' : '—'}</td>
      <td>${i.accuracy > 0 ? i.accuracy + ' %' : '—'}</td>
      <td><span class="badge ${i.place === 'Direct' ? 'badge-green' : 'badge-amber'}">${i.place}</span></td>
      <td>
        <button class="btn btn-sm ${i.paid ? 'btn-green' : 'btn-red'}" style="padding:3px 8px; font-size:11px; min-width:70px;" onclick="toggleInvPaid(${i.id})">
          ${i.paid ? '✓ Paid' : '◯ Unpaid'}
        </button>
      </td>
      <td>
        <div class="flex gap4">
          <button class="btn btn-sm btn-icon btn-amber" onclick="openInventoryEdit(${i.id})">✎</button>
          <button class="btn btn-sm btn-icon btn-red" onclick="deleteInventory(${i.id})">✕</button>
        </div>
      </td>
    </tr>
  `).join('') || '<tr><td colspan="10" style="text-align:center; padding:20px; color:var(--text3)">No matching archives found</td></tr>';
}

// Fonction Bonus : Réinitialiser rapidement les filtres de date
// REMPLACEZ LA FONCTION EXISTANTE PAR CELLE-CI :
function clearInventoryFilters() {
  if (document.getElementById('filter-inv-start')) document.getElementById('filter-inv-start').value = '';
  if (document.getElementById('filter-inv-end')) document.getElementById('filter-inv-end').value = '';
  if (document.getElementById('filter-inv-paid')) document.getElementById('filter-inv-paid').value = 'all';
  
  // Synchronisation avec le stockage local
  const filters = getSavedFilters();
  filters['filter-inv-start'] = '';
  filters['filter-inv-end'] = '';
  filters['filter-inv-paid'] = 'all';
  localStorage.setItem('lifeos_filters', JSON.stringify(filters));

  renderClosedInventories();
}

// 5. MODAL ÉDITION : OUVERTURE ET CHARGEMENT
function openInventoryEdit(id) {
  const inv = state.inventories.find(i => i.id === id);
  if (!inv) return;

  document.getElementById('edit-inv-id').value = inv.id;
  document.getElementById('edit-inv-hours').value = inv.hours || '';
  document.getElementById('edit-inv-drive-hours').value = inv.driveHours || '';
  document.getElementById('edit-inv-pph').value = inv.pph || '';
  document.getElementById('edit-inv-accuracy').value = inv.accuracy || '';

  openModal('modal-inv-edit');
}

// 6. MODAL ÉDITION : ENREGISTRER LA PERFORMANCE METRICS
async function saveInventoryEdit() {
  const id = parseInt(document.getElementById('edit-inv-id').value);
  const inv = state.inventories.find(i => i.id === id);
  
  if (inv) {
    inv.hours = parseFloat(document.getElementById('edit-inv-hours').value) || 0;
    inv.driveHours = parseFloat(document.getElementById('edit-inv-drive-hours').value) || 0;
    inv.pph = parseFloat(document.getElementById('edit-inv-pph').value) || 0;
    inv.accuracy = parseFloat(document.getElementById('edit-inv-accuracy').value) || 0;

    const { error } = await window.sbClient.from('inventories').update({
      hours: inv.hours, drive_hours: inv.driveHours, pph: inv.pph, accuracy: inv.accuracy
    }).eq('id', id);

    if (error) return alert("Error updating metrics: " + error.message);

    save();
    if (typeof renderActivePage === 'function') renderActivePage();
    closeModal('modal-inv-edit');
  }
}

// 7. ACTION : TOGGLE STATUS POUR LA CONFIRMATION DE PAIEMENT
async function toggleInvPaid(id) {
  const inv = state.inventories.find(i => i.id === id);
  if (inv) {
    inv.paid = !inv.paid;
    
    await window.sbClient.from('inventories').update({ paid: inv.paid }).eq('id', id);
    
    save();
    if (typeof renderActivePage === 'function') renderActivePage();
  }
}

// 8. ACTION : SUPPRIMER UNE MISSIONS
async function deleteInventory(id) {
  if (!confirm('Delete this inventory mission entry permanently?')) return;
  
  const { error } = await window.sbClient.from('inventories').delete().eq('id', id);
  if (error) return alert("Error deleting inventory");

  state.inventories = state.inventories.filter(i => i.id !== id);
  save();
  if (typeof renderActivePage === 'function') renderActivePage();
}

// 9. CALCULS ET RENDU DES KPIS DE RENDEMENT (RGIS Track Record)
function renderInventoryStats(filteredClosed) {
  const el = document.getElementById('inv-stats');
  if (!el) return;

  // Si on reçoit une liste filtrée, on l'utilise. Sinon (fallback), on prend tout le closed.
  const closed = filteredClosed || (state.inventories ? state.inventories.filter(i => i.done) : []);
  
  const totalMissions = closed.length;
  const totalHours = closed.reduce((sum, i) => sum + (i.hours || 0), 0);
  const totalDrive = closed.reduce((sum, i) => sum + (i.driveHours || 0), 0);
  
  const pphTrades = closed.filter(i => i.pph > 0);
  const avgPph = pphTrades.length ? Math.round(pphTrades.reduce((sum, i) => sum + i.pph, 0) / pphTrades.length) : 0;
  
  const unpaidCount = closed.filter(i => !i.paid).length;

  el.innerHTML = `
    <div class="stat" style="border-left:3px solid var(--green)">
      <div class="stat-label">COMPLETED MISSIONS</div>
      <div class="stat-val neu">${totalMissions}</div>
      <div class="stat-sub">Archived tasks</div>
    </div>
    <div class="stat" style="border-left:3px solid var(--blue)">
      <div class="stat-label">TOTAL HOURS WORKED</div>
      <div class="stat-val neu">${totalHours.toFixed(1)} h</div>
      <div class="stat-sub">+ ${totalDrive.toFixed(1)} h de conduite</div>
    </div>
    <div class="stat" style="border-left:3px solid var(--purple)">
      <div class="stat-label">AVERAGE PPH SCORE</div>
      <div class="stat-val ${avgPph >= 100 ? 'pos' : 'neu'}">${avgPph > 0 ? avgPph + ' %' : '—'}</div>
      <div class="stat-sub">Performance velocity</div>
    </div>
    <div class="stat" style="border-left:3px solid var(--red)">
      <div class="stat-label">UNPAID INVENTORIES</div>
      <div class="stat-val ${unpaidCount > 0 ? 'neg' : 'pos'}">${unpaidCount}</div>
      <div class="stat-sub">Pending RGIS transfers</div>
    </div>
  `;
}