// js/app.js

function getLocalDateString(date = new Date()) {
  const offset = date.getTimezoneOffset();
  const localDate = new Date(date.getTime() - (offset * 60 * 1000));
  return localDate.toISOString().slice(0, 10);
}

function fmt(n) {
  return (Math.round((n || 0) * 100) / 100).toLocaleString('fr-FR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function getCurrentMonthKey() {
  return new Date().toISOString().slice(0, 7);
}

function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => {
    toast.style.animation = 'slideIn 0.3s ease reverse';
    setTimeout(() => toast.remove(), 300);
  }, 3500);
}

function showSpinner() {
  if (document.getElementById('loading-spinner')) return;
  const overlay = document.createElement('div');
  overlay.id = 'loading-spinner';
  overlay.className = 'spinner-overlay';
  overlay.innerHTML = '<div class="spinner"></div>';
  document.body.appendChild(overlay);
}

function hideSpinner() {
  const spinner = document.getElementById('loading-spinner');
  if (spinner) spinner.remove();
}

function showPage(pageId) {
  // Hide all pages & update tab active states
  document.querySelectorAll('.page').forEach(page => page.style.display = 'none');
  document.querySelectorAll('.nav-tab').forEach(tab => tab.classList.remove('active'));

  // The Overview tab's underlying section kept its original id "main",
  // not "overview" — this mapping is required or getElementById returns
  // null and nothing gets shown (the blank-page bug).
  let actualId = pageId;
  if (pageId === 'overview') actualId = 'main';

  const selectedPage = document.getElementById(`page-${actualId}`);
  if (selectedPage) {
    selectedPage.style.display = 'block';
  }

  const targetTab = document.querySelector(`.nav-tab[onclick*="${pageId}"]`);
  if (targetTab) targetTab.classList.add('active');

  // Trigger Acurast fetch function when switching to 'acurast'
  if (pageId === 'acurast') {
    loadAcurastData(); // Replace with your fetch/render function name
  }

  if (typeof renderAll === 'function') {
    renderAll();
  }
}

function openModal(id) {
  if (id === 'modal-account-edit' && typeof openAccountEdit === 'function') openAccountEdit();
  if (id === 'modal-sub' && typeof populateSubAcct === 'function') populateSubAcct();
  
  const modal = document.getElementById(id);
  if (modal) modal.classList.add('open');
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (modal) modal.classList.remove('open');
}

let renderTimeout;
function renderAll() {
  clearTimeout(renderTimeout);
  renderTimeout = setTimeout(() => {
    console.log("🔄 Rafraîchissement global de l'interface...");
    if (typeof renderOverview === 'function') renderOverview();
    if (typeof renderLife === 'function') renderLife();
    if (typeof renderTrades === 'function') renderTrades();
    if (typeof renderInventories === 'function') renderInventories();
    if (typeof renderTasks === 'function') renderTasks();
  }, 50);
}

const FILTER_IDS = [
  'filter-month', 'filter-type',
  'filter-trade-pair', 'filter-trade-start', 'filter-trade-end',
  'filter-inv-paid', 'filter-inv-start', 'filter-inv-end'
];

function getSavedFilters() {
  try {
    return JSON.parse(localStorage.getItem('lifeos_filters') || '{}');
  } catch (e) {
    return {};
  }
}

function saveFilterValue(id, value) {
  const filters = getSavedFilters();
  filters[id] = value;
  localStorage.setItem('lifeos_filters', JSON.stringify(filters));
}

function initFilterPersistence() {
  const savedFilters = getSavedFilters();
  
  // Appliquer les valeurs sauvegardées aux éléments statiques immédiatement
  FILTER_IDS.forEach(id => {
    const el = document.getElementById(id);
    if (el && savedFilters[id] !== undefined) {
      // On ignore temporairement les sélecteurs dynamiques qui s'alimentent via JS
      if (id === 'filter-month' || id === 'filter-trade-pair') return;
      el.value = savedFilters[id];
    }
  });

  // Écouter dynamiquement les changements pour les sauvegarder instantanément
  FILTER_IDS.forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener('change', () => saveFilterValue(id, el.value));
      el.addEventListener('input', () => saveFilterValue(id, el.value));
    }
  });
}

// Intercepteur pour charger la persistance sur les filtres de trading dynamiques (paires)
setTimeout(() => {
  if (typeof window.renderTrades === 'function') {
    const originalRenderTrades = window.renderTrades;
    window.renderTrades = function(...args) {
      const el = document.getElementById('filter-trade-pair');
      const saved = getSavedFilters()['filter-trade-pair'];
      
      if (el && saved && el.value === 'all') {
        const optionExists = Array.from(el.options).some(opt => opt.value === saved);
        if (optionExists) el.value = saved;
      }
      
      originalRenderTrades(...args);
      
      if (el && saved && el.value !== saved) {
        const optionExists = Array.from(el.options).some(opt => opt.value === saved);
        if (optionExists) {
          el.value = saved;
          originalRenderTrades(...args); // Ré-affichage avec le filtre appliqué
        }
      }
    };
  }
}, 300);

async function bootstrapApplication() {
  console.log("🚀 Initialisation de LifeOS...");
  await load(); 

  // ⬇️ CHARGEMENT DES DONNÉES ACURAST
  if (typeof fetchAcurastNodes === 'function') {
    await loadAcurastData();
  }
  
  // INITIALISATION DES FILTRES DE LA PAGE APRES LE CHARGEMENT DES DONNEES
  initFilterPersistence();
  
  const todayIso = getLocalDateString();
  
  if (document.getElementById('tx-date')) document.getElementById('tx-date').value = todayIso;
  if (document.getElementById('trade-date')) document.getElementById('trade-date').value = todayIso;
  if (document.getElementById('inv-date')) document.getElementById('inv-date').value = todayIso; 
  if (document.getElementById('todo-date')) document.getElementById('todo-date').value = todayIso; 
  if (document.getElementById('bday-date')) document.getElementById('bday-date').value = todayIso; 
  
  if (typeof refreshPrices === 'function') {
      // 1. Premier rafraîchissement au lancement
      setTimeout(refreshPrices, 500);
      
      let timeLeft = 60;
      const timerElement = document.getElementById('refresh-timer');
      const refreshButton = document.getElementById('refresh-btn');

      // Fonction pour mettre à jour l'affichage du texte
      function updateTimerDisplay() {
        if (timerElement) {
          timerElement.textContent = `00:00:${timeLeft}`;
        }
      }

      // 2. Boucle de 1 seconde pour le compte à rebours visuel
      setInterval(() => {
        timeLeft--;
        
        if (timeLeft <= 0) {
          timeLeft = 60; // Réinitialisation du compteur
          console.log("🔄 Auto-refresh des prix en cours...");
          refreshPrices();
        }
        
        updateTimerDisplay();
      }, 1000);

      // 3. Si l'utilisateur clique manuellement, on remet le compteur à 60 secondes
      if (refreshButton) {
        refreshButton.addEventListener('click', () => {
          timeLeft = 60;
          updateTimerDisplay();
        });
      }
    }

  let currentDayCheck = new Date().getDate();
  setInterval(() => {
    const checkDay = new Date().getDate();
    if (checkDay !== currentDayCheck) {
      console.log("📆 Changement de jour détecté ! Actualisation complète...");
      currentDayCheck = checkDay;
      
      const newTodayIso = getLocalDateString();
      if (document.getElementById('tx-date')) document.getElementById('tx-date').value = newTodayIso;
      if (document.getElementById('trade-date')) document.getElementById('trade-date').value = newTodayIso;
      if (document.getElementById('inv-date')) document.getElementById('inv-date').value = newTodayIso; 
      if (document.getElementById('todo-date')) document.getElementById('todo-date').value = newTodayIso; 
      if (document.getElementById('bday-date')) document.getElementById('bday-date').value = newTodayIso; 

      if (typeof renderAll === 'function') renderAll(); 
      
      // Refresh Acurast nodes on new day rollover as well
      if (typeof fetchAcurastNodes === 'function') fetchAcurastNodes();
    }
  }, 60000);
}

document.addEventListener('DOMContentLoaded', bootstrapApplication);

function exportToJSON() {
  const timestamp = new Date().toISOString().slice(0, 10);
  const blob = new Blob([JSON.stringify(state, null, 2)], {type: 'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `lifeos-backup-${timestamp}.json`;
  a.click();
  URL.revokeObjectURL(url);
  if (typeof showToast === 'function') {
    showToast("✅ Data exported successfully", "success");
  }
}

function importFromJSON() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'application/json';
  input.onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const imported = JSON.parse(event.target.result);
        if (confirm('This will replace all current data. Continue?')) {
          state = imported;
          await save();
          renderAll();
          if (typeof showToast === 'function') {
            showToast("✅ Data imported successfully", "success");
          }
        }
      } catch (e) {
        if (typeof showToast === 'function') {
          showToast("❌ Invalid backup file", "error");
        }
      }
    };
    reader.readAsText(file);
  };
  input.click();
}

function toggleSysMenu(event) {
  // Empêche le clic de se propager et de fermer le menu immédiatement
  event.stopPropagation(); 
  const menu = document.getElementById('sys-menu');
  if (menu) {
    menu.classList.toggle('show');
  }
}

// Fermeture du menu si on clique n'importe où ailleurs sur la page
document.addEventListener('click', function(event) {
  const menu = document.getElementById('sys-menu');
  if (menu && menu.classList.contains('show')) {
    // Si on clique en dehors du menu, on le cache
    menu.classList.remove('show');
  }
});

function clearTradeFilters() {
  if (document.getElementById('filter-trade-pair')) document.getElementById('filter-trade-pair').value = 'all';
  if (document.getElementById('filter-trade-start')) document.getElementById('filter-trade-start').value = '';
  if (document.getElementById('filter-trade-end')) document.getElementById('filter-trade-end').value = '';

  // Synchronisation avec le stockage local
  const filters = getSavedFilters();
  filters['filter-trade-pair'] = 'all';
  filters['filter-trade-start'] = '';
  filters['filter-trade-end'] = '';
  localStorage.setItem('lifeos_filters', JSON.stringify(filters));

  if (typeof renderTrades === 'function') renderTrades();
}

