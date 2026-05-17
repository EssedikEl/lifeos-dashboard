// js/life.js

function renderLife() {
  if (!state) return;
  
  // Sécurité d'initialisation de ton schéma cloud
  if (!state.transactions) state.transactions = [];
  if (!state.budgets) state.budgets = {};
  if (!state.subscriptions) state.subscriptions = [];
  if (!state.paidSubs) state.paidSubs = {};

  renderMovements();
  renderTxAcctPills(); // Génère les pilules de sélection
  populateLifeAccountSelects(); // Génère le select caché ou les modals
  renderTransactions();
  renderBudgets();
  renderSubs(); // Appelle la fonction attendue par ton index.html
  populateMonthFilter();
}

function acctName(id){ return (state.accounts.find(a=>a.id===id)||{name:'?'}).name }

function renderMovements(){
  const el = document.getElementById('movements-list');
  if(!el) return;
  const recent = [...state.transactions].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,10);
  el.innerHTML = recent.map(t=>`
    <tr>
      <td>${t.date}</td>
      <td style="color:var(--text);font-family:var(--font-sans)">${t.desc||t.cat}</td>
      <td><span class="badge badge-blue">${acctName(t.acct)}</span></td>
      <td style="color:${t.type==='income'?'var(--green)':'var(--red)'}">${t.type==='income'?'+':'-'}${fmt(t.amount)} €</td>
      <td>${fmt(state.accounts.find(a=>a.id===t.acct)?.balance||0)} €</td>
    </tr>
  `).join('') || '<tr><td colspan="5" style="color:var(--text3);text-align:center;padding:20px">No transactions yet</td></tr>';
}

function renderTxAcctPills(){
  const container = document.getElementById('tx-acct-pills');
  if(!container) return;
  if(container.innerHTML.trim() !== "") return; // Évite de réinitialiser la sélection à chaque frappe
  container.innerHTML = state.accounts.map((a,i)=>`
    <div class="acct-pill ${i===0?'sel':''}" onclick="selAcct(this,'${a.id}')" data-id="${a.id}">${a.name}</div>
  `).join('');
}

function selAcct(el,id){
  document.querySelectorAll('#tx-acct-pills .acct-pill').forEach(x=>x.classList.remove('sel'));
  el.classList.add('sel');
}

function getSelAcct(){
  const el = document.querySelector('#tx-acct-pills .acct-pill.sel');
  return el ? el.dataset.id : state.accounts[0].id;
}

function populateLifeAccountSelects() {
  const txSel = document.getElementById('tx-account');
  if(txSel) txSel.innerHTML = state.accounts.map(a=>`<option value="${a.id}">${a.name}</option>`).join('');
}

function addTransaction(){
  const type = document.getElementById('tx-type').value;
  const date = document.getElementById('tx-date').value;
  const desc = document.getElementById('tx-desc').value.trim();
  const cat = document.getElementById('tx-cat').value;
  const amt = parseFloat(document.getElementById('tx-amount').value);
  const acct = getSelAcct();
  
  if(!date||!amt||amt<=0) return alert('Please fill date and amount');
  
  const tx = {id:Date.now(),type,date,desc,cat,amount:amt,acct};
  state.transactions.push(tx);
  
  const a = state.accounts.find(x=>x.id===acct);
  if(a) a.balance += type==='income'?amt:-amt;
  
  save(); 
  renderAll();
  document.getElementById('tx-desc').value='';
  document.getElementById('tx-amount').value='';
}

function deleteTransaction(id){
  const tx = state.transactions.find(t=>t.id===id);
  if(!tx) return;
  const a = state.accounts.find(x=>x.id===tx.acct);
  if(a) a.balance -= tx.type==='income'?tx.amount:-tx.amount;
  state.transactions = state.transactions.filter(t=>t.id!==id);
  save(); renderAll();
}

function renderTransactions(){
  const fm = document.getElementById('filter-month')?.value||'all';
  const ft = document.getElementById('filter-type')?.value||'all';
  let txs = [...state.transactions].sort((a,b)=>b.date.localeCompare(a.date));
  if(fm!=='all') txs = txs.filter(t=>t.date.slice(0,7)===fm);
  if(ft!=='all') txs = txs.filter(t=>t.type===ft);
  const el = document.getElementById('tx-list');
  if(!el) return;
  el.innerHTML = txs.map(t=>`
    <tr>
      <td>${t.date}</td>
      <td style="font-family:var(--font-sans);color:var(--text)">${t.desc||'—'}</td>
      <td><span class="badge badge-amber" style="font-family:var(--font-sans)">${t.cat}</span></td>
      <td style="font-family:var(--font-sans)">${acctName(t.acct)}</td>
      <td style="color:${t.type==='income'?'var(--green)':'var(--red)'}">${t.type==='income'?'+':'-'}${fmt(t.amount)} €</td>
      <td><button class="btn btn-sm btn-icon btn-red" onclick="deleteTransaction(${t.id})">✕</button></td>
    </tr>
  `).join('') || '<tr><td colspan="6" style="color:var(--text3);text-align:center;padding:20px">No transactions</td></tr>';
}

function populateMonthFilter(){
  const sel = document.getElementById('filter-month');
  if(!sel) return;
  const months = [...new Set(state.transactions.map(t=>t.date.slice(0,7)))].sort().reverse();
  const cur = sel.value;
  sel.innerHTML = '<option value="all">All time</option>'+months.map(m=>`<option value="${m}"${m===cur?' selected':''}>${m}</option>`).join('');
}

function addBudget(){
  const cat = document.getElementById('budget-cat').value;
  const limit = parseFloat(document.getElementById('budget-limit').value);
  if(!limit||limit<=0) return;
  state.budgets[cat] = limit;
  save(); renderAll(); closeModal('modal-budget');
}

function renderBudgets(){
  const el = document.getElementById('budget-list');
  if(!el) return;
  const now = new Date().toISOString().slice(0,7);
  const cats = Object.keys(state.budgets);
  if(!cats.length){ el.innerHTML='<div class="text-muted" style="font-size:13px">No budget limits set yet.</div>'; return; }
  el.innerHTML = cats.map(cat=>{
    const limit = state.budgets[cat];
    const spent = state.transactions.filter(t=>t.type==='expense'&&t.cat===cat&&t.date.slice(0,7)===now).reduce((s,t)=>s+t.amount,0);
    const pctUsed = Math.min(100,Math.round(spent/limit*100));
    const overBudget = spent>limit;
    return `<div class="mb16">
      <div class="flex justify-between items-center mb8">
        <div style="font-weight:500;color:var(--text)">${cat}</div>
        <div class="flex items-center gap8">
          <span style="font-family:var(--font-mono);font-size:12px;color:${overBudget?'var(--red)':'var(--text2)'}">€${fmt(spent)} / €${fmt(limit)}</span>
          <button class="btn btn-sm btn-icon btn-red" onclick="deleteBudget('${cat}')">✕</button>
        </div>
      </div>
      <div class="progress-bar">
        <div class="progress-fill" style="width:${pctUsed}%;background:${overBudget?'var(--red)':pctUsed>75?'var(--amber)':'var(--green)'}"></div>
      </div>
    </div>`;
  }).join('');
}

function deleteBudget(cat){ delete state.budgets[cat]; save(); renderAll(); }

function populateSubAcct(){
  const sel = document.getElementById('sub-acct-sel');
  if(!sel) return;
  sel.innerHTML = state.accounts.map(a=>`<option value="${a.id}">${a.name}</option>`).join('');
}

function addSubscription(){
  const name = document.getElementById('sub-name').value.trim();
  const amount = parseFloat(document.getElementById('sub-amount').value);
  const acct = document.getElementById('sub-acct-sel').value;
  if(!name||!amount||amount<=0) return;
  state.subscriptions.push({id:Date.now(),name,amount,acct,active:true});
  save(); renderAll(); closeModal('modal-sub');
  document.getElementById('sub-name').value='';
  document.getElementById('sub-amount').value='';
}

function toggleSubActive(id){
    const s = state.subscriptions.find(x => x.id == id);
    if(s) { s.active = !s.active; save(); renderAll(); }
}

function renderSubs(){
  const el = document.getElementById('sub-list');
  const manageEl = document.getElementById('sub-manage-list');
  const empty = document.getElementById('sub-empty');
  if(!el) return;

  const monthKey = new Date().toISOString().slice(0,7);
  const toPay = state.subscriptions.filter(s => s.active && !state.paidSubs[monthKey+s.id]);
  
  if(!toPay.length){ 
    el.innerHTML=''; 
    if(empty) empty.style.display='block'; 
  } else {
    if(empty) empty.style.display='none';
    el.innerHTML = toPay.map(s=>`
      <div class="sub-item">
        <div class="flex items-center gap12">
          <div class="sub-check" onclick="paySub('${s.id}')"> </div>
          <div>
            <div style="font-weight:500">${s.name}</div>
            <div style="font-size:11px;color:var(--text3)">${acctName(s.acct)}</div>
          </div>
        </div>
        <div class="mono" style="color:var(--red)">-€${fmt(s.amount)}</div>
      </div>
    `).join('');
  }

  if(manageEl) {
    manageEl.innerHTML = state.subscriptions.map(s => `
      <div class="sub-item" style="opacity: ${s.active ? '1' : '0.5'}; background: ${s.active ? 'var(--bg3)' : 'var(--bg2)'}">
        <div>
            <div style="font-weight:500">${s.name} ${s.active ? '' : '<span style="font-size:10px; color:var(--text3)">(Inactive)</span>'}</div>
            <div style="font-size:11px;color:var(--text3)">€${fmt(s.amount)} via ${acctName(s.acct)}</div>
        </div>
        <div class="flex gap8">
            <button class="btn btn-sm ${s.active ? 'btn-red' : 'btn-green'}" onclick="toggleSubActive(${s.id})">
                ${s.active ? 'Deactivate' : 'Activate'}
            </button>
            <button class="btn btn-sm btn-icon btn-red" onclick="deleteSub(${s.id})">✕</button>
        </div>
      </div>
    `).join('');
  }
}

function paySub(id){
  const s = state.subscriptions.find(x=>x.id==id);
  if(!s) return;
  const monthKey = new Date().toISOString().slice(0,7);
  state.paidSubs[monthKey+s.id] = true;
  const a = state.accounts.find(x=>x.id===s.acct);
  if(a) a.balance -= s.amount;
  state.transactions.push({id:Date.now(),type:'expense',date:new Date().toISOString().slice(0,10),desc:s.name+' (sub)',cat:'Subscriptions',amount:s.amount,acct:s.acct});
  save(); renderAll();
}

function deleteSub(id){ state.subscriptions=state.subscriptions.filter(x=>x.id!=id); save(); renderAll(); }