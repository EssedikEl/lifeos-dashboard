// js/candidatures.js
// Aucun secret ici — l'appel à parse-job-offer passe par window.sbClient,
// qui attache automatiquement la session de l'utilisateur connecté.
// La fonction vérifie ce jeton de session côté serveur, pas un token statique.

const CAND_STATUSES = ['Envoyée', 'Relance', 'Entretien', 'Test technique', 'Offre', 'Refusée', 'Retirée'];

let candStatusFilter = 'all';

function getCandStatusBadgeClass(status) {
  switch (status) {
    case 'Entretien':
    case 'Offre':
      return 'badge-green';
    case 'Relance':
    case 'Test technique':
      return 'badge-amber';
    case 'Refusée':
      return 'badge-red';
    default:
      return 'badge-blue'; // Envoyée, Retirée
  }
}

function initCandState() {
  if (!state.candidatures) state.candidatures = [];
}

async function addCandidature() {
  const position = document.getElementById('cand-position').value.trim();
  const company = document.getElementById('cand-company').value.trim();
  const platform = document.getElementById('cand-platform').value.trim();
  const date = document.getElementById('cand-date').value || getLocalDateString();
  const status = document.getElementById('cand-status').value;
  const notes = document.getElementById('cand-notes').value.trim();
  const link = document.getElementById('cand-url').value.trim();

  if (!position || !company) return alert("Merci de renseigner au moins le poste et l'entreprise.");

  initCandState();
  const newCand = { id: Date.now(), date, position, company, platform, status, notes, link: link || null };

  const { error } = await window.sbClient.from('candidatures').insert({
    id: newCand.id, user_id: window.currentUserId, date: newCand.date, 
    position: newCand.position, company: newCand.company, platform: newCand.platform,
    status: newCand.status, notes: newCand.notes, link: newCand.link
  });
  if (error) return alert("Error saving application: " + error.message);

  state.candidatures.push(newCand);
  save();
  if (typeof renderActivePage === 'function') renderActivePage();

  ['cand-position', 'cand-company', 'cand-platform', 'cand-notes', 'cand-url'].forEach(id => {
    document.getElementById(id).value = '';
  });
  document.getElementById('cand-date').value = getLocalDateString();
  document.getElementById('cand-status').value = 'Envoyée';
}

async function deleteCandidature(id) {
  if (!confirm("Supprimer cette candidature ?")) return;
  
  const { error } = await window.sbClient.from('candidatures').delete().eq('id', id);
  if (error) return alert("Error deleting application");

  state.candidatures = state.candidatures.filter(c => c.id !== id);
  save();
  if (typeof renderActivePage === 'function') renderActivePage();
}

async function updateCandidatureStatus(id, newStatus) {
  const c = state.candidatures.find(x => x.id === id);
  if (c) {
    c.status = newStatus;
    
    await window.sbClient.from('candidatures').update({ status: newStatus }).eq('id', id);
    
    save();
    if (typeof renderActivePage === 'function') renderActivePage();
  }
}

function setCandFilter(status) {
  candStatusFilter = status;
  renderCandidatures();
}

async function extractJobOffer() {
  const urlEl = document.getElementById('cand-url');
  const statusEl = document.getElementById('cand-extract-status');
  const btn = document.getElementById('cand-extract-btn');
  const url = urlEl.value.trim();

  if (!url) {
    statusEl.textContent = "Colle d'abord un lien.";
    statusEl.style.color = 'var(--amber)';
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Extraction en cours...';
  statusEl.textContent = '';

  try {
    const { data, error } = await window.sbClient.functions.invoke('parse-job-offer', {
      body: { url }
    });

    if (error) {
      statusEl.textContent = `❌ ${error.message || "Échec de l'extraction"}`;
      statusEl.style.color = 'var(--red)';
      return;
    }

    // 1. AFFICHER DANS LA CONSOLE POUR DEBUG (Appuyez sur F12 dans votre navigateur)
    console.log("Données brutes reçues de l'Edge Function :", data);

    // 2. GÉRER L'IMBRICATION (si l'Edge Function renvoie { data: { ... } })
    const payload = data.data || data.result || data;

    if (payload.error && !payload.platform) {
      statusEl.textContent = `❌ ${payload.error}`;
      statusEl.style.color = 'var(--red)';
      return;
    }

    // 3. MAPPER LES DONNÉES (Test de plusieurs clés couramment générées par les IA)
    const position = payload.position || payload.title || payload.job_title || payload.poste || payload.role;
    const company = payload.company || payload.companyName || payload.company_name || payload.entreprise;
    const platform = payload.platform || payload.source || payload.site || payload.plateforme;

    // 4. INJECTER DANS LE FORMULAIRE
    if (position) document.getElementById('cand-position').value = position;
    if (company) document.getElementById('cand-company').value = company;
    if (platform) document.getElementById('cand-platform').value = platform;

    if (payload.warning) {
      statusEl.textContent = `⚠️ ${payload.warning}`;
      statusEl.style.color = 'var(--amber)';
    } else if (!position && !company) {
      statusEl.textContent = "⚠️ Succès, mais aucune donnée compatible trouvée. Regardez la console (F12).";
      statusEl.style.color = 'var(--amber)';
    } else {
      statusEl.textContent = "✅ Infos extraites — vérifie avant d'ajouter.";
      statusEl.style.color = 'var(--green)';
    }
  } catch (e) {
    statusEl.textContent = `❌ Échec de l'extraction: ${e.message}`;
    statusEl.style.color = 'var(--red)';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Extraire les infos';
  }
}

function renderCandStats() {
  const el = document.getElementById('cand-stats');
  if (!el) return;

  const all = state.candidatures || [];
  const total = all.length;
  const entretiens = all.filter(c => c.status === 'Entretien').length;
  const offres = all.filter(c => c.status === 'Offre').length;
  const refusees = all.filter(c => c.status === 'Refusée').length;

  el.innerHTML = `
    <div class="stat">
      <div class="stat-label">TOTAL CANDIDATURES</div>
      <div class="stat-val neu">${total}</div>
    </div>
    <div class="stat" style="border-left:3px solid var(--green)">
      <div class="stat-label">ENTRETIENS</div>
      <div class="stat-val pos">${entretiens}</div>
    </div>
    <div class="stat" style="border-left:3px solid var(--green)">
      <div class="stat-label">OFFRES REÇUES</div>
      <div class="stat-val pos">${offres}</div>
    </div>
    <div class="stat" style="border-left:3px solid var(--red)">
      <div class="stat-label">REFUSÉES</div>
      <div class="stat-val ${refusees > 0 ? 'neg' : 'neu'}">${refusees}</div>
    </div>
  `;
}

function renderCandFilterRow() {
  const el = document.getElementById('cand-status-filter-row');
  if (!el) return;

  const all = state.candidatures || [];
  const options = ['all', ...CAND_STATUSES];

  el.innerHTML = options.map(s => {
    const count = s === 'all' ? all.length : all.filter(c => c.status === s).length;
    const label = s === 'all' ? 'Toutes' : s;
    const active = candStatusFilter === s;
    return `<button class="btn btn-sm ${active ? 'btn-green' : ''}" onclick="setCandFilter('${s}')">${label} (${count})</button>`;
  }).join('');
}

function renderCandidatures() {
  if (!state) return;
  initCandState();

  const dateEl = document.getElementById('cand-date');
  if (dateEl && !dateEl.value) dateEl.value = getLocalDateString();

  renderCandStats();
  renderCandFilterRow();

  const list = candStatusFilter === 'all'
    ? state.candidatures
    : state.candidatures.filter(c => c.status === candStatusFilter);

  const sorted = [...list].sort((a, b) => b.date.localeCompare(a.date));

  const tbody = document.getElementById('candidatures-list');
  if (!tbody) return;

  tbody.innerHTML = sorted.map(c => `
    <tr>
      <td>${c.date}</td>
      <td style="font-weight:500; color:var(--text);">${escapeHtml(c.position)}</td>
      <td>${escapeHtml(c.company)}</td>
      <td>${escapeHtml(c.platform || '—')}</td>
      <td>
        <select onchange="updateCandidatureStatus(${c.id}, this.value)" style="width:auto; padding:4px 8px; font-size:11px;">
          ${CAND_STATUSES.map(s => `<option value="${s}" ${s === c.status ? 'selected' : ''}>${s}</option>`).join('')}
        </select>
      </td>
      <td>${c.link ? `<a href="${c.link}" target="_blank" rel="noopener" style="color:var(--blue);">🔗</a>` : '—'}</td>
      <td><button class="btn btn-sm btn-icon btn-red" onclick="deleteCandidature(${c.id})">✕</button></td>
    </tr>
  `).join('') || '<tr><td colspan="7" style="text-align:center; padding:20px; color:var(--text3)">Aucune candidature pour l\'instant.</td></tr>';
}
