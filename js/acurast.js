// js/acurast.js

const ACU = { rows: null, wallets: null, at: 0, loading: false, period: 'day', price: null, priceSrc: '', priceAt: 0, chart: null, sig: '' };
const ACU_TTL = 300000;
const ACU_PRICE_KEY = 'acurast_price_cache';
const ACU_MANUAL_KEY = 'acurast_price_manual';

const acuNum = (n, d = 2) => Number(n).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const acuSigned = (n, d = 2) => (n > 0 ? '+' : n < 0 ? '−' : '') + acuNum(Math.abs(n), d);
const acuTone = n => n > 0 ? 'var(--green)' : n < 0 ? 'var(--red)' : 'var(--text2)';

const parisDay = iso => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })
  .format(new Date(new Date(iso).getTime() - 6 * 3600e3));

// ---------- data ----------
async function acuLoadRows() {
  if (!window.sbClient) return;
  try {
    // 1. Fetch active wallets (including manual_balance)
    const { data: walletsData, error: wErr } = await window.sbClient.from('acurast_wallets')
      .select('address,label,is_manual,manual_balance').eq('active', true);
    if (wErr) throw wErr;
    ACU.wallets = walletsData || [];

    // 2. Fetch history (only for native auto-scraped wallets)
    const { data: history, error: hErr } = await window.sbClient.from('acurast_balance_history')
      .select('wallet,label,balance_acu,recorded_at').order('recorded_at', { ascending: true }).range(0, 9999);
    if (hErr) throw hErr;
    ACU.rows = history || [];

    ACU.at = Date.now();
  } catch (e) { console.error('acurast history', e); }
}

async function acuLoadPrice() {
  const manual = parseFloat(localStorage.getItem(ACU_MANUAL_KEY));
  if (manual > 0) { ACU.price = manual; ACU.priceSrc = 'manual'; ACU.priceAt = Date.now(); return; }
  try {
    const r = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=acurast&vs_currencies=usd');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const p = (await r.json()).acurast?.usd;
    if (!(p > 0)) throw new Error('no price');
    ACU.price = p; ACU.priceSrc = 'CoinGecko'; ACU.priceAt = Date.now();
    localStorage.setItem(ACU_PRICE_KEY, JSON.stringify({ p, at: ACU.priceAt }));
  } catch (e) {
    try {
      const c = JSON.parse(localStorage.getItem(ACU_PRICE_KEY) || 'null');
      if (c && c.p > 0) { ACU.price = c.p; ACU.priceSrc = 'last known'; ACU.priceAt = c.at; }
    } catch (_) { /* no cache */ }
  }
}

function setAcuPrice() {
  const cur = localStorage.getItem(ACU_MANUAL_KEY) || '';
  const input = prompt('ACU price in USDC.\nLeave empty to use the automatic price (CoinGecko).', cur);
  if (input === null) return;
  const v = parseFloat(input.trim().replace(',', '.'));
  if (input.trim() === '') localStorage.removeItem(ACU_MANUAL_KEY);
  else if (v > 0) localStorage.setItem(ACU_MANUAL_KEY, String(v));
  else return alert('Invalid price');
  ACU.priceAt = 0;
  renderAcurast(true);
}

// ---------- UI: Manual Edit ----------
async function editAcuManualBalance(wallet, currentBal) {
  const input = prompt(`Update manual balance (ACU):`, currentBal);
  if (input === null) return;
  
  const newBal = parseFloat(input.trim().replace(',', '.'));
  if (isNaN(newBal) || newBal < 0) return alert('Invalid amount');

  const btn = event.target;
  btn.disabled = true;

  const { error } = await window.sbClient.from('acurast_wallets')
    .update({ manual_balance: newBal })
    .eq('address', wallet);

  btn.disabled = false;

  if (error) return alert('Error saving: ' + error.message);
  
  if (typeof showToast === 'function') showToast('✅ Manual balance updated', 'success');
  ACU.at = 0; // Force cache refresh
  renderAcurast(true);
}

// ---------- aggregation ----------
function acuDaily(rows) {
  const byWallet = {};
  rows.forEach(r => {
    const w = byWallet[r.wallet] = byWallet[r.wallet] || {};
    w[parisDay(r.recorded_at)] = parseFloat(r.balance_acu);
  });
  
  const days = [...new Set(Object.values(byWallet).flatMap(w => Object.keys(w)))].sort();
  if (!days.length) return [];

  const last = {};
  const wallets = ACU.wallets || [];
  let manualTotal = 0;

  wallets.forEach(w => {
    last[w.address] = null;
    if (w.is_manual) manualTotal += (w.manual_balance || 0);
  });

  const out = [];
  let prevTotal = 0;
  let isFirstDay = true;
  
  const end = new Date(days[days.length - 1] + 'T12:00:00Z');
  
  for (let t = new Date(days[0] + 'T12:00:00Z'); t <= end; t = new Date(t.getTime() + 864e5)) {
    const d = t.toISOString().slice(0, 10);
    let total = 0;
    let walletBalances = {};

    wallets.forEach(w => {
      if (w.is_manual) {
        // Manual wallet is static, just add its balance
        walletBalances[w.address] = w.manual_balance || 0;
      } else {
        // Native wallet, check history
        if (byWallet[w.address] && byWallet[w.address][d] !== undefined) {
          last[w.address] = byWallet[w.address][d];
        }
        if (last[w.address] !== null) {
          total += last[w.address];
          walletBalances[w.address] = last[w.address];
        }
      }
    });

    // Add the manual baseline to the total line
    total += manualTotal;

    // The gain bar only reflects the native wallets (mining)
    const gain = isFirstDay ? 0 : total - prevTotal;
    out.push({ d, total, gain, walletBalances });
    prevTotal = total;
    isFirstDay = false;
  }
  
  return out;
}

function acuBucket(daily, period) {
  if (period === 'day') return daily.slice(-60).map(p => ({ label: p.d.slice(5), total: p.total, gain: p.gain }));
  const len = period === 'month' ? 7 : 4, m = new Map();
  daily.forEach(p => {
    const k = p.d.slice(0, len), b = m.get(k) || { label: k, total: 0, gain: 0 };
    b.gain += p.gain; b.total = p.total; m.set(k, b);
  });
  return [...m.values()];
}

// ---------- Render ----------
function setAcuPeriod(p) { ACU.period = p; ACU.sig = ''; renderAcurast(); }

function acuPaintCards(daily) {
  const container = document.getElementById('acu-wallet-cards');
  if (!container) return;
  
  const latest = daily.length ? daily[daily.length - 1] : { walletBalances: {}, total: 0, gain: 0 };
  const sumLast = n => daily.slice(-n).reduce((s, p) => s + p.gain, 0);
  const wallets = ACU.wallets || [];

  // Build Wallet Cards
  let cardsHtml = '';
  wallets.forEach(w => {
    const bal = latest.walletBalances[w.address] || (w.is_manual ? w.manual_balance : 0);
    const editBtn = w.is_manual 
      ? `<button class="btn btn-sm btn-icon btn-amber" style="position:absolute; top:12px; right:12px;" onclick="editAcuManualBalance('${w.address}', ${bal})">✎</button>` 
      : '';
      
    cardsHtml += `
      <div class="stat acu-card" style="position:relative;">
        ${editBtn}
        <div class="stat-label">${w.label} ${w.is_manual ? '<span style="font-size:10px;color:var(--text3);">(Manual)</span>' : ''}</div>
        <div class="stat-val pos acu-big">${acuNum(bal)} <small>ACU</small></div>
      </div>
    `;
  });

  // Add the "Total" Card and USDC Card
  const total = latest.total;
  const usdcVal = ACU.price ? total * ACU.price : 0;
  
  cardsHtml += `
    <div class="stat acu-card" style="border-left: 3px solid var(--blue)">
      <div class="stat-label">Total Portfolio</div>
      <div class="stat-val pos acu-big">${acuNum(total)} <small>ACU</small></div>
      <div class="acu-sub">
        <span><em>Last day</em><b style="color:${acuTone(latest.gain)}">${acuSigned(latest.gain)}</b></span>
        <span><em>7 days</em><b style="color:${acuTone(sumLast(7))}">${acuSigned(sumLast(7))}</b></span>
        <span><em>30 days</em><b style="color:${acuTone(sumLast(30))}">${acuSigned(sumLast(30))}</b></span>
      </div>
    </div>

    <div class="stat acu-card">
      <div class="stat-label">Total Value</div>
      <div class="stat-val neu acu-big">${ACU.price ? acuNum(usdcVal) : '—'} <small>USDC</small></div>
      <div class="acu-sub">
         ${ACU.price ? `<span><em>1 ACU</em><b>${acuNum(ACU.price, 4)}</b></span><a href="#" onclick="setAcuPrice();return false;">Set price</a>` : `<span>Price unavailable</span>`}
      </div>
    </div>
  `;

  container.innerHTML = cardsHtml;
}

function acuDrawChart(points) {
  const canvas = document.getElementById('acurastChart');
  const empty = document.getElementById('acu-empty');
  if (!canvas) return;
  if (ACU.chart) { ACU.chart.destroy(); ACU.chart = null; }
  canvas.style.display = points.length ? '' : 'none';
  if (empty) empty.style.display = points.length ? 'none' : 'block';
  if (!points.length || typeof Chart === 'undefined') return;

  const T = typeof chartTheme === 'function' ? chartTheme() : { accent: '#6ea8ff', green: '#3ecf8e', red: '#f4616d', text2: '#9aa0ac', grid: 'rgba(255,255,255,.05)' };
  const c2d = canvas.getContext('2d');
  const fill = typeof chartFill === 'function' ? chartFill(c2d, T.accent, 340, 0.22) : 'transparent';

  ACU.chart = new Chart(canvas, {
    data: {
      labels: points.map(p => p.label),
      datasets: [
        { type: 'line', label: 'Total Portfolio (ACU)', data: points.map(p => p.total), yAxisID: 'y', order: 0,
          borderColor: T.accent, backgroundColor: fill, fill: true, borderWidth: 2.25, tension: 0.25,
          pointRadius: points.length > 40 ? 0 : 3, pointHoverRadius: 5, pointBackgroundColor: T.accent },
        { type: 'bar', label: 'Net Gain (ACU)', data: points.map(p => p.gain), yAxisID: 'y1', order: 1,
          backgroundColor: points.map(p => p.gain >= 0 ? T.green : T.red), borderRadius: 4, maxBarThickness: 28 }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { position: 'top', align: 'end' },
        tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${c.dataset.type === 'bar' ? acuSigned(c.parsed.y, 4) : acuNum(c.parsed.y, 4)}` } }
      },
      scales: {
        x: { grid: { display: false }, ticks: { maxTicksLimit: 10, maxRotation: 0 } },
        y: { position: 'left', title: { display: true, text: 'Total Portfolio (ACU)', color: T.accent }, grid: { color: T.grid }, ticks: { callback: v => acuNum(v, 0) } },
        y1: { position: 'right', beginAtZero: true, title: { display: true, text: 'Net Gain (ACU)', color: T.green }, grid: { drawOnChartArea: false }, ticks: { callback: v => acuNum(v, 1) } }
      }
    }
  });
}

function acuPaintButtons() {
  ['day', 'month', 'year'].forEach(p => {
    const b = document.getElementById('acu-p-' + p);
    if (b) b.className = 'btn btn-sm' + (ACU.period === p ? ' btn-green' : '');
  });
}

async function renderAcurast(force) {
  const page = document.getElementById('page-acurast');
  if (!page || !state || getComputedStyle(page).display === 'none') return;

  const stale = !ACU.rows || !ACU.wallets || Date.now() - ACU.at > ACU_TTL;
  const priceStale = !ACU.price || Date.now() - ACU.priceAt > ACU_TTL;
  if ((stale || priceStale || force) && !ACU.loading) {
    ACU.loading = true;
    try { await Promise.all([stale || force ? acuLoadRows() : null, priceStale || force ? acuLoadPrice() : null]); }
    finally { ACU.loading = false; }
  }

  const daily = acuDaily(ACU.rows || []);
  acuPaintCards(daily);
  acuPaintButtons();

  const points = acuBucket(daily, ACU.period);
  const sig = ACU.period + '|' + points.length + '|' + (points.length ? points[points.length - 1].total : 0);
  if (sig !== ACU.sig) { ACU.sig = sig; acuDrawChart(points); }
}