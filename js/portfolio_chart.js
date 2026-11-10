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
    const { data, error } = await window.sbClient
      .from('portfolio_history')
      .select('*')
      .eq('id_user', USER_INSTANCE_ID)
      .order('snapshot_date', { ascending: true });
    if (error) throw error;
    return data || [];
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

  const T = chartTheme(), c2d = ctx.getContext('2d');
  const radius = data.labels.length > 31 ? 0 : 3;
  const line = (label, vals, color, extra = {}) => ({
    label, data: vals, borderColor: color, backgroundColor: 'transparent', borderWidth: 2,
    pointRadius: radius, pointHoverRadius: 5, pointBackgroundColor: color, tension: 0.25, ...extra
  });

  portfolioChartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels: data.labels,
      datasets: [
        line('Daily high', data.highs, T.accent, { fill: true, backgroundColor: chartFill(c2d, T.accent, 260), yAxisID: 'y' }),
        line('Daily low', data.lows, T.text2, { borderWidth: 1.5, yAxisID: 'y' }),
        // USDC has a much smaller scale, so it gets its own right-hand axis
        line('USDC balance', data.usdc, T.amber, { borderDash: [5, 4], yAxisID: 'y1' })
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: true, position: 'top', align: 'end' },
        tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${chartUsd(c.parsed.y)}` } }
      },
      scales: {
        x: { grid: { display: false }, ticks: { maxTicksLimit: 8, maxRotation: 0 } },
        y: { position: 'left', grid: { color: T.grid }, ticks: { callback: v => chartUsdCompact(v) } },
        y1: { position: 'right', grid: { drawOnChartArea: false }, ticks: { color: T.amber, callback: v => chartUsdCompact(v) } }
      }
    }
  });
}

// Snapshots are written server-side by the track_portfolio_ath_task() cron job.

function changePortfolioPeriod(period, btn) {
  currentPeriod = period;
  document.querySelectorAll('#portfolio-view-filters .btn').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  initPortfolioChart();
}
