let portfolioChartInstance = null;
let currentPeriod = 'day';

async function initPortfolioChart() {
  let rawData = await fetchPortfolioHistory();
  if (!rawData || rawData.length === 0) return;
  const processedData = groupDataByPeriod(rawData, currentPeriod);
  renderChart(processedData);
}

async function fetchPortfolioHistory() {
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/portfolio_history?id_user=eq.${USER_INSTANCE_ID}&order=snapshot_date.asc`, {
      method: "GET",
      headers: supabaseHeaders
    });
    if (!response.ok) throw new Error("Fetch error");
    return await response.json();
  } catch (e) {
    console.error("Erreur historique :", e);
    return [];
  }
}

function groupDataByPeriod(data, period) {
  if (period === 'day') {
    const last30Days = data.slice(-30);
    let lastKnownUsdc = 0;
    
    return {
      labels: last30Days.map(d => d.snapshot_date),
      highs: last30Days.map(d => parseFloat(d.crypto_worth)),
      lows: last30Days.map(d => parseFloat(d.crypto_worth_low || d.crypto_worth)),
      usdc: last30Days.map(d => {
        const currentUsdc = parseFloat(d.usdc_balance);
        if (!isNaN(currentUsdc) && currentUsdc > 0) {
          lastKnownUsdc = currentUsdc;
        }
        return lastKnownUsdc;
      })
    };
  }

  const groups = {};
  data.forEach(d => {
    let key = period === 'month' ? d.snapshot_date.slice(0, 7) : d.snapshot_date.slice(0, 4);
    if (!groups[key]) groups[key] = [];
    groups[key].push(d);
  });

  const labels = Object.keys(groups).sort();
  const highs = labels.map(label => {
    return Math.max(...groups[label].map(d => parseFloat(d.crypto_worth)));
  });
  const lows = labels.map(label => {
    return Math.min(...groups[label].map(d => parseFloat(d.crypto_worth_low || d.crypto_worth)));
  });
  
  let lastKnownUsdcGroup = 0;
  const usdc = labels.map(label => {
    const entries = groups[label];
    const last = entries[entries.length - 1];
    const currentUsdc = parseFloat(last.usdc_balance);
    
    if (!isNaN(currentUsdc) && currentUsdc > 0) {
      lastKnownUsdcGroup = currentUsdc;
    }
    return lastKnownUsdcGroup;
  });

  return { labels, highs, lows, usdc };
}

function renderChart(data) {
  const ctx = document.getElementById('portfolioChart');
  if (!ctx) return;

  if (portfolioChartInstance) portfolioChartInstance.destroy();

  portfolioChartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels: data.labels,
      datasets: [
        {
          label: 'Daily High ($)',
          data: data.highs,
          borderColor: '#4d9fff',
          backgroundColor: 'transparent',
          borderWidth: 2,
          pointRadius: data.labels.length > 31 ? 0 : 3,
          tension: 0.15,
          yAxisID: 'y'
        },
        {
          label: 'Daily Low ($)',
          data: data.lows,
          borderColor: '#ff4d4d',
          backgroundColor: 'rgba(255, 77, 77, 0.05)',
          borderWidth: 2,
          pointRadius: data.labels.length > 31 ? 0 : 3,
          tension: 0.15,
          fill: true,
          yAxisID: 'y'
        },
        {
          // NEW: USDC wallet balance line — plotted on its own right-side
          // axis (y1) since its scale is much smaller than crypto worth
          // and would otherwise get flattened near zero on a shared axis.
          label: 'USDC Balance ($)',
          data: data.usdc,
          borderColor: '#00d084',
          backgroundColor: 'transparent',
          borderWidth: 2,
          borderDash: [4, 3],
          pointRadius: data.labels.length > 31 ? 0 : 3,
          tension: 0.15,
          yAxisID: 'y1'
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { 
        legend: { 
          display: true, 
          labels: { 
            color: '#ffffff',
            font: { family: 'var(--font-mono)' }
          } 
        } 
      },
      scales: {
        x: { 
          grid: { color: 'rgba(255, 255, 255, 0.05)' },
          ticks: { 
            color: '#e0e0e0',
            font: { family: 'var(--font-mono)', size: 11 } 
          } 
        },
        y: { 
          position: 'left',
          grid: { color: 'rgba(255, 255, 255, 0.05)' },
          ticks: { 
            color: '#e0e0e0',
            font: { family: 'var(--font-mono)', size: 11 },
            callback: value => '$' + value.toLocaleString() 
          } 
        },
        y1: {
          // NEW: independent right-side axis just for USDC balance
          position: 'right',
          grid: { drawOnChartArea: false }, // avoid a second overlapping grid
          ticks: {
            color: '#00d084',
            font: { family: 'var(--font-mono)', size: 11 },
            callback: value => '$' + value.toLocaleString()
          }
        }
      }
    }
  });
}

// ==== NEW: client-side daily snapshot writer ====
// Called from refreshPrices() in trading.js, roughly every 60s while the
// app is open. Keeps today's row's crypto_worth as a running HIGH and
// crypto_worth_low as a running LOW across however many ticks happen today,
// and stores the current USDC balance alongside it.
// NOTE: assumes portfolio_history has an 'id' primary key column for the
// PATCH-by-id call below — adjust if your actual column name differs.
async function snapshotPortfolioHistory() {
  try {
    if (!state) return;
    const cryptoWorth = getCryptoNetWorth();
    const usdc = state.usdcBalance || 0;
    const todayIso = getLocalDateString();

    const checkResp = await fetch(
      `${SUPABASE_URL}/rest/v1/portfolio_history?id_user=eq.${USER_INSTANCE_ID}&snapshot_date=eq.${todayIso}`,
      { method: "GET", headers: supabaseHeaders }
    );
    if (!checkResp.ok) throw new Error("Snapshot check failed");
    const existing = await checkResp.json();

    if (existing && existing.length > 0) {
      const row = existing[0];
      const newHigh = Math.max(parseFloat(row.crypto_worth) || 0, cryptoWorth);
      const newLow = Math.min(parseFloat(row.crypto_worth_low ?? row.crypto_worth ?? cryptoWorth), cryptoWorth);

      await fetch(`${SUPABASE_URL}/rest/v1/portfolio_history?id=eq.${row.id}`, {
        method: "PATCH",
        headers: supabaseHeaders,
        body: JSON.stringify({
          crypto_worth: newHigh,
          crypto_worth_low: newLow,
          usdc_balance: usdc
        })
      });
    } else {
      await fetch(`${SUPABASE_URL}/rest/v1/portfolio_history`, {
        method: "POST",
        headers: supabaseHeaders,
        body: JSON.stringify({
          id_user: USER_INSTANCE_ID,
          snapshot_date: todayIso,
          crypto_worth: cryptoWorth,
          crypto_worth_low: cryptoWorth,
          usdc_balance: usdc
        })
      });
    }
  } catch (e) {
    console.error("❌ Portfolio snapshot failed:", e);
  }
}
// ==================================================

function changePortfolioPeriod(period) {
  currentPeriod = period;
  const buttons = document.querySelectorAll('#portfolio-view-filters .btn');
  buttons.forEach(btn => btn.classList.remove('active'));
  if (event) event.target.classList.add('active');
  initPortfolioChart();
}
