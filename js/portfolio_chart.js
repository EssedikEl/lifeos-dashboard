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
    return {
      labels: last30Days.map(d => d.snapshot_date),
      highs: last30Days.map(d => parseFloat(d.crypto_worth)),
      lows: last30Days.map(d => parseFloat(d.crypto_worth_low || d.crypto_worth))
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

  return { labels, highs, lows };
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
          borderColor: '#4d9fff', // Bleu
          backgroundColor: 'transparent',
          borderWidth: 2,
          pointRadius: data.labels.length > 31 ? 0 : 3,
          tension: 0.15
        },
        {
          label: 'Daily Low ($)',
          data: data.lows,
          borderColor: '#ff4d4d', // Rouge
          backgroundColor: 'rgba(255, 77, 77, 0.05)', // Remplissage très léger sous le bas
          borderWidth: 2,
          pointRadius: data.labels.length > 31 ? 0 : 3,
          tension: 0.15,
          fill: true 
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { 
        legend: { display: true, labels: { color: 'var(--text2)' } } 
      },
      scales: {
        x: { ticks: { color: 'var(--text3)' } },
        y: { ticks: { color: 'var(--text3)', callback: value => '$' + value.toLocaleString() } }
      }
    }
  });
}

function changePortfolioPeriod(period) {
  currentPeriod = period;
  const buttons = document.querySelectorAll('#portfolio-view-filters .btn');
  buttons.forEach(btn => btn.classList.remove('active'));
  if (event) event.target.classList.add('active');
  initPortfolioChart();
}