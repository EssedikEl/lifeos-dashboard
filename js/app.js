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
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-tab').forEach(t => t.classList.remove('active'));
  
  let actualId = pageId;
  if (pageId === 'overview') actualId = 'main';
  
  const targetPage = document.getElementById(`page-${actualId}`);
  if (targetPage) targetPage.classList.add('active');
  
  const targetTab = document.querySelector(`.nav-tab[onclick*="${pageId}"]`);
  if (targetTab) targetTab.classList.add('active');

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

async function bootstrapApplication() {
  console.log("🚀 Initialisation de LifeOS...");
  await load(); 
  
  const todayIso = getLocalDateString();
  
  if (document.getElementById('tx-date')) document.getElementById('tx-date').value = todayIso;
  if (document.getElementById('trade-date')) document.getElementById('trade-date').value = todayIso;
  if (document.getElementById('inv-date')) document.getElementById('inv-date').value = todayIso; 
  if (document.getElementById('todo-date')) document.getElementById('todo-date').value = todayIso; 
  if (document.getElementById('bday-date')) document.getElementById('bday-date').value = todayIso; 
  
  if (typeof refreshPrices === 'function') {
    setTimeout(refreshPrices, 500);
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
    }
  }, 60000);
}

bootstrapApplication();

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