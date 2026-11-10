// js/overview.js

let agendaViewMode = '3weeks'; 

function renderOverview() {
  if (!state) return;
  
  if (typeof renderNetWorthHero === 'function') renderNetWorthHero();
  renderAccountCards();
  renderOverviewGoals();

  const today = new Date(); 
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
      <div class="stat-val pos">$${fmt(cryptoValue + (state.usdcLongBalance || 0) + (state.usdcShortBalance || 0))}</div>
      <div class="stat-sub">Live valuation</div>
    </div>
    <div class="stat" style="border: 3px solid var(--text)">
      <div class="stat-label">TOTAL CASH</div>
      <div class="stat-val pos">${fmt(totalCash)} €</div>
      <div class="stat-sub">Banks + Cash</div>
    </div>
  `;
}

async function renderTodayTimeline(today) {
  const container = document.getElementById('today-timeline-container');
  if (!container) return;

  const todayIso = getLocalDateString(today);
  const currentDayNum = today.getDate();
  let timelineItems = [];

  // 1. Missions RGIS
  if (state.inventories) {
    state.inventories.filter(i => i.date === todayIso && !i.done).forEach(i => {
      timelineItems.push({
        time: i.time || '—',
        html: `
          <div class="today-item" style="border-left: 3px solid var(--amber)">
            <div>
              <span class="badge badge-amber">RGIS Mission</span>
              <div style="font-weight:600; margin-top:6px; color:var(--text);">${i.store}</div>
            </div>
            <div style="font-family:var(--font-mono); font-size:12px; color:var(--text2)">${i.time}</div>
          </div>
        `
      });
    });
  }

  // 2. Tâches et Réunions (Todos)
  if (state.todos) {
    state.todos.filter(t => t.date === todayIso && !t.done).forEach(t => {
      const isMeeting = t.type === 'Meeting';
      const borderBorder = isMeeting ? 'var(--purple)' : 'var(--blue)';
      const badgeStyle = isMeeting ? 'background:#1f0030; color:#d8b4fe; border:1px solid #a78bfa' : 'background:var(--blue-bg); color:var(--blue); border:1px solid #1a4a80';
      
      timelineItems.push({
        time: t.time || '—',
        html: `
          <div class="today-item" style="border-left: 3px solid ${borderBorder}">
            <div>
              <span class="badge" style="${badgeStyle}">${t.type}</span>
              <div style="font-weight:600; margin-top:4px; color:var(--text);">${t.title}</div>
            </div>
            <div style="font-family:var(--font-mono); font-size:12px; color:var(--text2)">${t.time || '—'}</div>
          </div>
        `
      });
    });
  }

  // 3. Abonnements
  if (state.subscriptions) {
    const monthKey = getCurrentMonthKey();
    const checkedPaid = state.paidSubs?.[monthKey] || [];
    
    state.subscriptions.filter(s => s.active && s.renewalDay === currentDayNum && !checkedPaid.includes(s.id)).forEach(s => {
      timelineItems.push({
        time: '00:00',
        html: `
          <div class="today-item" style="border-left: 3px solid var(--red)">
            <div>
              <span class="badge badge-red">Subscription</span>
              <div style="font-weight:600; margin-top:4px; color:var(--text);">${s.name}</div>
            </div>
            <div style="font-family:var(--font-mono); font-size:12px; color:var(--red); font-weight:600;">-${fmt(s.amount)} €</div>
          </div>
        `
      });
    });
  }

  // 4. Anniversaires
  if (state.birthdays) {
    state.birthdays.forEach(b => {
      const bDate = new Date(b.date);
      if (bDate.getDate() === currentDayNum && bDate.getMonth() === today.getMonth()) {
        timelineItems.push({
          time: '00:00',
          html: `
            <div class="today-item" style="border-left: 3px solid var(--purple)">
              <div>
                <span class="badge" style="background:#1f0030; color:#d8b4fe; border:1px solid #a78bfa">🎂 Birthday</span>
                <div style="font-weight:600; margin-top:4px; color:var(--text);">${b.name}'s Birthday !</div>
              </div>
              <div style="font-size:18px;">🎉</div>
            </div>
          `
        });
      }
    });
  }

  // 5. Récupération et fusion automatique des matchs de football
  timelineItems = await fetchAndMergeFootballMatches(timelineItems);

  // Rendu final dans le conteneur
  container.innerHTML = timelineItems.map(item => item.html).join('') || `<div class="today-empty">☕ Nothing scheduled for today.</div>`;
}

function toggleAgendaViewMode() {
  agendaViewMode = (agendaViewMode === '3weeks') ? 'full' : '3weeks';
  renderOverview(); 
}

function renderMonthlyAgenda(today) {
  const grid = document.getElementById('agenda-days-grid');
  const titleEl = document.getElementById('agenda-month-title');
  const toggleBtn = document.getElementById('btn-toggle-agenda-view');
  
  if (!grid || !titleEl) return;

  grid.innerHTML = '';
  const year = today.getFullYear();
  const month = today.getMonth();
  const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  // Changement dynamique du titre et de l'état du bouton de switch
  if (agendaViewMode === '3weeks') {
    titleEl.innerText = `Agenda — Focus Week View`;
    if (toggleBtn) toggleBtn.innerText = "Mode: Full Month";
  } else {
    titleEl.innerText = `Agenda — ${monthNames[month]} ${year}`;
    if (toggleBtn) toggleBtn.innerText = "Mode: 3 Weeks Focus";
  }

  const firstDayIndex = new Date(year, month, 1).getDay(); 
  const totalDays = new Date(year, month + 1, 0).getDate();
  const startOffset = firstDayIndex === 0 ? 6 : firstDayIndex - 1;

  let allCells = [];

  for (let i = 0; i < startOffset; i++) {
    allCells.push({ empty: true });
  }

  for (let day = 1; day <= totalDays; day++) {
    const mmStr = String(month + 1).padStart(2, '0');
    const ddStr = String(day).padStart(2, '0');
    const currentIsoStr = `${year}-${mmStr}-${ddStr}`;
    const isToday = day === today.getDate() && month === today.getMonth() && year === today.getFullYear();

    // Construction du HTML des points en respectant l'ordre et tes couleurs d'origine
    let dotsHtml = '';

    // 1. Abonnements (dot-sub)
    if (state.subscriptions) {
      const monthKey = `${year}-${mmStr}`;
      const checkedPaid = state.paidSubs?.[monthKey] || [];
      const todaysSubs = state.subscriptions.filter(s => s.active && Number(s.renewalDay) === day && !checkedPaid.includes(s.id));
      todaysSubs.forEach(() => {
        dotsHtml += `<span class="dot dot-sub"></span>`;
      });
    }

    // 2. Missions RGIS (dot-rgis)
    if (state.inventories) {
      const todaysRgis = state.inventories.filter(i => i.date === currentIsoStr);
      todaysRgis.forEach(() => {
        dotsHtml += `<span class="dot dot-rgis"></span>`;
      });
    }

    // 3. Tâches / Todos (dot-task)
    if (state.todos) {
      const todaysTasks = state.todos.filter(t => t.date === currentIsoStr && !t.done);
      todaysTasks.forEach(() => {
        dotsHtml += `<span class="dot dot-task"></span>`;
      });
    }
    
    // 4. Anniversaires (dot-bday)
    if (state.birthdays) {
      const todaysBirthdays = state.birthdays.filter(b => {
        const d = new Date(b.date);
        return d.getDate() === day && d.getMonth() === month;
      });
      todaysBirthdays.forEach(() => {
        dotsHtml += `<span class="dot dot-bday"></span>`;
      });
    }

    allCells.push({
      empty: false,
      day: day,
      isToday: isToday,
      iso: currentIsoStr,
      dotsHtml: dotsHtml
    });
  }

  let cellsToRender = [];

  if (agendaViewMode === '3weeks') {
    const todayIndex = allCells.findIndex(c => !c.empty && c.isToday);
    if (todayIndex !== -1) {
      const currentWeekStart = todayIndex - (todayIndex % 7);
      const targetStart = currentWeekStart - 7;
      
      for (let i = 0; i < 21; i++) {
        const cell = allCells[targetStart + i];
        cellsToRender.push(cell ? cell : { empty: true });
      }
    } else {
      cellsToRender = allCells.slice(0, 21);
    }
  } else {
    cellsToRender = allCells;
  }

  grid.innerHTML = cellsToRender.map(c => {
    if (c.empty) {
      return `<div class="agenda-day empty" style="opacity:0.15"></div>`;
    }

    return `
      <div class="agenda-day current-month ${c.isToday ? 'today' : ''}">
        <span class="day-num">${c.day}</span>
        <div class="agenda-dots">${c.dotsHtml}</div>
      </div>
    `;
  }).join('');
}

async function renameAcct(id, val) { 
  const a = state.accounts.find(x => x.id === id); 
  if (a) { 
    a.name = val.trim(); 
    await saveAccountToDB(a);
    if (typeof renderActivePage === 'function') renderActivePage(); 
  } 
}

function openAccountEdit() {
  const container = document.getElementById('acct-edit-list');
  if (!container || !state.accounts) return;

  container.innerHTML = state.accounts.map(a => `
    <div class="form-row cols2" style="margin-bottom: 12px; align-items: flex-end;">
      <div class="form-group">
        <div class="form-label">Nom du compte</div>
        <input type="text" value="${a.name}" onchange="renameAcct('${a.id}', this.value)">
      </div>
      <div class="form-group">
        <div class="form-label">Solde initial (€)</div>
        <input type="number" step="0.01" value="${a.balance}" onchange="updateAcctBalance('${a.id}', this.value)">
      </div>
    </div>
  `).join('');
}

async function updateAcctBalance(id, val) {
  const a = state.accounts.find(x => x.id === id);
  if (a) { 
    a.balance = parseFloat(val) || 0; 
    await saveAccountToDB(a);
    if (typeof renderActivePage === 'function') renderActivePage(); 
  }
}

function renderOverviewGoals() {
  const container = document.getElementById('overview-goals-container');
  if (!container || !state) return;

  if (!state.savingsGoals) state.savingsGoals = [];

  // Lit directement l'état, plus la valeur d'un <select> d'une autre page
  // (fragile si Overview se rend avant que Life & Budget ait initialisé le menu)
  const accountId = state.savingsAccountId || (state.accounts[0] && state.accounts[0].id);
  const account = (state.accounts || []).find(a => a.id === accountId);
  const balance = account ? account.balance : 0;

  const allRows = typeof getGoalsAllocation === 'function'
    ? getGoalsAllocation(state.savingsGoals, balance)
    : [];

  // Coup d'œil rapide = seulement ce qui n'est pas encore atteint.
  // Les objectifs cochés restent visibles en entier sur Life & Budget.
  const activeRows = allRows.filter(r => !r.goal.done);
  const doneCount = allRows.length - activeRows.length;

  if (activeRows.length === 0) {
    container.innerHTML = allRows.length > 0
      ? `<p style="color:var(--text3); font-size:13px;">🎉 Tous les objectifs sont atteints !</p>`
      : `<p style="color:var(--text3); font-size:13px;">Aucun objectif défini pour l'instant.</p>`;
    const noteElEmpty = document.getElementById('overview-goals-note');
    if (noteElEmpty) noteElEmpty.textContent = '';
    return;
  }

  const MAX_SHOWN = 4;
  const shown = activeRows.slice(0, MAX_SHOWN);
  const hiddenCount = activeRows.length - shown.length;

  const cardsHtml = shown.map(({ goal, allocated, pct }) => {
    const radius = 36;
    const circumference = 2 * Math.PI * radius;
    const offset = circumference - (pct / 100) * circumference;
    const strokeColor = pct >= 100 ? 'var(--green)' : 'var(--blue)';

    return `
      <div class="circular-goal">
        <div class="circular-goal-ring">
          <svg viewBox="0 0 88 88">
            <circle class="bg" cx="44" cy="44" r="${radius}"></circle>
            <circle class="progress" cx="44" cy="44" r="${radius}"
                    stroke-dasharray="${circumference}"
                    stroke-dashoffset="${offset}"
                    style="stroke: ${strokeColor};"></circle>
          </svg>
          <div class="circular-goal-content">
            <span class="percentage">${Math.round(pct)}%</span>
          </div>
        </div>
        <div class="circular-goal-name" title="${escapeHtml(goal.name)}">${escapeHtml(goal.name)}</div>
        <div style="font-size:10px; color:var(--text3); margin-top:2px; font-family:var(--font-mono); white-space:nowrap;">${Math.round(allocated)}&nbsp;/&nbsp;${Math.round(goal.target)}&nbsp;€</div>
      </div>
    `;
  }).join('');

  container.innerHTML = cardsHtml;

  // La note "+N autres / N atteints" va dans l'en-tête de section (en haut
  // à droite), plus dans le corps de la carte — évite l'espace vide en bas.
  const noteParts = [];
  if (hiddenCount > 0) noteParts.push(`+${hiddenCount} autre${hiddenCount > 1 ? 's' : ''}`);
  if (doneCount > 0) noteParts.push(`${doneCount} atteint${doneCount > 1 ? 's' : ''} ✓`);

  const noteEl = document.getElementById('overview-goals-note');
  if (noteEl) noteEl.textContent = noteParts.join(' · ');
}

async function fetchAndMergeFootballMatches(existingTimelineItems) {
  try {
    const { data, error } = await window.sbClient.functions.invoke('fetch-matches');
    if (error || !data || !Array.isArray(data)) return existingTimelineItems;

    const matchItems = data.map(m => {
      const matchTime = m.time || '—';
      const title = m.title || '⚽ Match de football';
      const competition = m.competition || 'Compétition';
      
      const isHighlight = title.toLowerCase().includes('real madrid') || title.toLowerCase().includes('barcelona');

      const itemStyle = isHighlight 
        ? 'border-left: 3px solid var(--amber); background: rgba(255,184,0,0.08);' 
        : 'border-left: 3px solid var(--blue);';

      const badgeClass = isHighlight ? 'badge-amber' : 'badge-blue';

      return {
        time: matchTime,
        html: `
          <div class="today-item" style="${itemStyle}">
            <div>
              <span class="badge ${badgeClass}" style="font-size:10px;">FOOT</span>
              <div style="font-weight:600; margin-top:4px; color:var(--text);">${title}</div>
              <div style="font-size:11px; color:var(--text3);">${competition}</div>
            </div>
            <div style="font-family:var(--font-mono); font-size:12px; color:var(--text2)">${matchTime}</div>
          </div>
        `
      };
    });

    const combined = [...existingTimelineItems, ...matchItems].sort((a, b) => {
      return (a.time || '00:00').localeCompare(b.time || '00:00');
    });

    return combined;
  } catch (e) {
    console.error("Impossible de charger les matchs de foot:", e);
    return existingTimelineItems;
  }
}