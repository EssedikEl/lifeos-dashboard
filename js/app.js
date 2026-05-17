// js/app.js

function fmt(n) {
  return (Math.round((n || 0) * 100) / 100).toLocaleString('fr-FR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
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

  // Forcer le rafraîchissement des modules lors du changement d'onglet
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

function renderAll() {
  console.log("🔄 Rafraîchissement global de l'interface...");
  if (typeof renderOverview === 'function') renderOverview();
  if (typeof renderLife === 'function') renderLife();
  if (typeof renderTrades === 'function') renderTrades();
  if (typeof renderInventories === 'function') renderInventories(); // Ajout RGIS
}

async function bootstrapApplication() {
  console.log("🚀 Initialisation de LifeOS...");
  await load(); 
  
  const todayIso = new Date().toISOString().slice(0, 10);
  if (document.getElementById('tx-date')) document.getElementById('tx-date').value = todayIso;
  if (document.getElementById('trade-date')) document.getElementById('trade-date').value = todayIso;
  if (document.getElementById('inv-date')) document.getElementById('inv-date').value = todayIso; // Ajout RGIS
  
  if (typeof refreshPrices === 'function') {
    setTimeout(refreshPrices, 500);
  }
}

bootstrapApplication();