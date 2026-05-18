// js/overview.js

function renderOverview() {
  if (!state) return;
  
  // 1. Rendu des cartes de solde bancaire
  renderAccountCards();

  // 2. Initialisation des moteurs de calculs chronologiques de l'Overview
  const today = new Date(); // Détectera automatiquement le 18 mai 2026
  renderTodayTimeline(today);
  renderMonthlyAgenda(today);
}

function renderAccountCards() {
  const container = document.getElementById('account-cards');
  if (!container) return;
  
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

  let cryptoValue = 0;
  if (state.trades) {
    state.trades.forEach(t => {
      if (t.side === 'buy' && !t.soldBy) {
        const currentPrice = (livePrices && livePrices[t.pair]) ? livePrices[t.pair] : t.price;
        cryptoValue += ((t.amount || 0) * (currentPrice || 0));
      }
    });
  }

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

// ================= GESTION DU PANNEAU : TODAY'S TIMELINE CORRIGÉ =================
function renderTodayTimeline(today) {
  const container = document.getElementById('today-timeline-container');
  if (!container) return;

  const todayIso = today.toISOString().slice(0, 10); // Format YYYY-MM-DD
  const currentDayNum = today.getDate();
  let timelineHtml = [];

  // 1. Scan des Missions RGIS (Couleur Ambre / Orange)
  if (state.inventories) {
    state.inventories.filter(i => i.date === todayIso && !i.done).forEach(i => {
      timelineHtml.push(`
        <div class="today-item" style="border-left: 3px solid var(--amber)">
          <div>
            <span class="badge badge-amber">RGIS Mission</span>
            <div style="font-weight:600; margin-top:6px; color:var(--text);">${i.store}</div>
          </div>
          <div style="font-family:var(--font-mono); font-size:12px; color:var(--text2)">${i.time}</div>
        </div>
      `);
    });
  }

  // 2. Scan des Tâches & Réunions (Tâches = Bleu, Réunions = Violet)
  if (state.todos) {
    state.todos.filter(t => t.date === todayIso && !t.done).forEach(t => {
      const isMeeting = t.type === 'Meeting';
      // Si réunion : Violet/Purple. Si tâche : Bleu.
      const borderBorder = isMeeting ? 'var(--purple)' : 'var(--blue)';
      const badgeStyle = isMeeting ? 'background:#1f0030; color:#d8b4fe; border:1px solid #a78bfa' : 'background:var(--blue-bg); color:var(--blue); border:1px solid #1a4a80';
      
      timelineHtml.push(`
        <div class="today-item" style="border-left: 3px solid ${borderBorder}">
          <div>
            <span class="badge" style="${badgeStyle}">${t.type}</span>
            <div style="font-weight:600; margin-top:4px; color:var(--text);">${t.title}</div>
          </div>
          <div style="font-family:var(--font-mono); font-size:12px; color:var(--text2)">${t.time || '—'}</div>
        </div>
      `);
    });
  }

  // 3. Scan des Abonnements (Couleur Rouge)
  if (state.subscriptions) {
    const monthKey = today.toISOString().slice(0, 7);
    const checkedPaid = state.paidSubs?.[monthKey] || [];
    
    state.subscriptions.filter(s => s.active && s.renewalDay === currentDayNum && !checkedPaid.includes(s.id)).forEach(s => {
      timelineHtml.push(`
        <div class="today-item" style="border-left: 3px solid var(--red)">
          <div>
            <span class="badge badge-red">Subscription</span>
            <div style="font-weight:600; margin-top:4px; color:var(--text);">${s.name}</div>
          </div>
          <div style="font-family:var(--font-mono); font-size:12px; color:var(--red); font-weight:600;">-${fmt(s.amount)} €</div>
        </div>
      `);
    });
  }

  // 4. Scan des Anniversaires (Couleur Violet/Purple pour correspondre à l'Agenda)
  if (state.birthdays) {
    state.birthdays.forEach(b => {
      const bDate = new Date(b.date);
      if (bDate.getDate() === currentDayNum && bDate.getMonth() === today.getMonth()) {
        timelineHtml.push(`
          <div class="today-item" style="border-left: 3px solid var(--purple)">
            <div>
              <span class="badge" style="background:#1f0030; color:#d8b4fe; border:1px solid #a78bfa">🎂 Birthday</span>
              <div style="font-weight:600; margin-top:4px; color:var(--text);">${b.name}'s Birthday !</div>
            </div>
            <div style="font-size:18px;">🎉</div>
          </div>
        `);
      }
    });
  }

  // Injection dans le DOM
  container.innerHTML = timelineHtml.join('') || `<div class="today-empty">☕ Nothing on schedule for today. Rest up!</div>`;
}

// ================= GESTION DE L'AGENDA MENSUEL MACRO =================
function renderMonthlyAgenda(today) {
  const grid = document.getElementById('agenda-days-grid');
  if (!grid) return;

  grid.innerHTML = '';

  const year = today.getFullYear();
  const month = today.getMonth();

  // Premier jour du mois et nombre total de jours
  const firstDayIndex = new Date(year, month, 1).getDay(); 
  const totalDays = new Date(year, month + 1, 0).getDate();

  // Ajustement pour que la semaine commence un lundi (Lundi=0, ..., Dimanche=6)
  const startOffset = firstDayIndex === 0 ? 6 : firstDayIndex - 1;

  // 1. Cases vides pour le début du mois
  for (let i = 0; i < startOffset; i++) {
    grid.innerHTML += `<div class="agenda-day empty"></div>`;
  }

  // 2. Boucle sur chaque jour du mois
  for (let day = 1; day <= totalDays; day++) {
    const isToday = day === today.getDate() && month === today.getMonth() && year === today.getFullYear();
    
    // CORRECTION DU SCRIPT : Construction de la chaîne locale YYYY-MM-DD propre sans décalage UTC
    const mmStr = String(month + 1).padStart(2, '0');
    const ddStr = String(day).padStart(2, '0');
    const currentIsoStr = `${year}-${mmStr}-${ddStr}`; // Format strict "YYYY-MM-DD" identique à tes données

    // Vérification des Abonnements (basée sur le jour numérique)
    let hasSub = false;
    if (state.subscriptions) {
      const monthKey = `${year}-${mmStr}`;
      const checkedPaid = state.paidSubs?.[monthKey] || [];
      hasSub = state.subscriptions.some(s => s.active && s.renewalDay === day && !checkedPaid.includes(s.id));
    }

    // Vérification des Missions RGIS (Correction : comparaison sur la string locale)
    let hasRgis = false;
    if (state.inventories) {
      hasRgis = state.inventories.some(i => i.date === currentIsoStr);
    }

    // Vérification des Tâches & Réunions (Correction : comparaison sur la string locale)
    let hasTask = false;
    if (state.todos) {
      hasTask = state.todos.some(t => t.date === currentIsoStr && !t.done);
    }

    // Vérification des Anniversaires (basée sur le jour et le mois)
    let hasBday = false;
    if (state.birthdays) {
      hasBday = state.birthdays.some(b => {
        const d = new Date(b.date);
        return d.getDate() === day && d.getMonth() === month;
      });
    }

    // Construction des pastilles HTML
    let dotsHtml = '';
    if (hasSub)  dotsHtml += `<span class="dot dot-sub" title="Subscription expected"></span>`;
    if (hasRgis) dotsHtml += `<span class="dot dot-rgis" title="RGIS Mission scheduled"></span>`;
    if (hasTask) dotsHtml += `<span class="dot dot-task" title="Active Task / Meeting"></span>`;
    if (hasBday) dotsHtml += `<span class="dot dot-bday" title="Friend's Birthday"></span>`;

    grid.innerHTML += `
      <div class="agenda-day current-month ${isToday ? 'today' : ''}">
        <span class="day-num">${day}</span>
        <div class="agenda-dots">${dotsHtml}</div>
      </div>
    `;
  }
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