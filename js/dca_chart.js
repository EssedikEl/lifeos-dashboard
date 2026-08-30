let dcaTimelineChartInstance = null;

function renderDcaTimelineChart() {
  const selector = document.getElementById('dca-chart-pair');
  const canvas = document.getElementById('dcaTimelineChart');
  if (!selector || !canvas) return;

  // 1. Filtrer les achats non clôturés
  const openTrades = state.trades.filter(t => t.side === 'buy' && !t.soldBy);
  if (openTrades.length === 0) {
    selector.innerHTML = '<option value="">Aucune position</option>';
    if (dcaTimelineChartInstance) dcaTimelineChartInstance.destroy();
    return;
  }

  // 2. Mettre à jour le dropdown
  const uniquePairs = [...new Set(openTrades.map(t => t.pair))];
  const currentSelected = selector.value;
  selector.innerHTML = uniquePairs.map(p => 
    `<option value="${p}" ${p === currentSelected ? 'selected' : ''}>${p}</option>`
  ).join('');

  const selectedPair = selector.value || uniquePairs[0];
  
  // Trier les trades chronologiquement
  const pairTrades = openTrades
    .filter(t => t.pair === selectedPair)
    .sort((a, b) => new Date(a.date || 0) - new Date(b.date || 0));
    
  const livePrice = livePrices[selectedPair] || 0;

  // 3. Calcul du PRU
  let totalCost = 0;
  let totalAmount = 0;
  pairTrades.forEach(t => {
    totalCost += parseFloat(t.price) * parseFloat(t.amount);
    totalAmount += parseFloat(t.amount);
  });
  const pru = totalAmount > 0 ? (totalCost / totalAmount) : 0;

  // 4. Préparer les points du graphique
  const scatterPoints = pairTrades.map(t => {
    const diffPct = livePrice > 0 ? (((livePrice - t.price) / t.price) * 100).toFixed(2) : '0.00';
    const isProfit = parseFloat(t.price) <= livePrice; 
    const term = t.term || 'long';
    
    return {
      x: t.date ? new Date(t.date).toLocaleDateString('fr-FR') : `#${t.id}`,
      y: parseFloat(t.price),
      amount: t.amount,
      diffPct: diffPct,
      tradeId: t.id,
      term: term,
      pointColor: isProfit ? '#00d084' : '#ff4d4d'
    };
  });

  // Même forme (cercle) pour les deux termes — la seule différence est un
  // anneau bleu marqué autour des positions court terme.
  const pointStyles = scatterPoints.map(() => 'circle');
  const pointBorderColors = scatterPoints.map(p => p.term === 'short' ? '#ffffff' : p.pointColor);
  const pointBorderWidths = scatterPoints.map(p => p.term === 'short' ? 3 : 1);

  const ctx = canvas.getContext('2d');
  if (dcaTimelineChartInstance) dcaTimelineChartInstance.destroy();

  dcaTimelineChartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels: scatterPoints.map(p => p.x),
      datasets: [
        {
          label: 'Positions',
          data: scatterPoints.map(p => p.y),
          backgroundColor: scatterPoints.map(p => p.pointColor),
          borderColor: pointBorderColors,
          borderWidth: pointBorderWidths,
          pointStyle: pointStyles,
          pointRadius: 6,
          pointHoverRadius: 9,
          showLine: false
        },
        {
          label: `Prix Actuel ($${livePrice})`,
          data: Array(scatterPoints.length).fill(livePrice),
          borderColor: '#f59e0b', // Orange
          borderDash: [5, 5],
          borderWidth: 2,
          pointRadius: 0,
          fill: false,
          pointStyle: 'line' // Représentation sous forme de ligne dans la légende
        },
        {
          label: `Mon PRU ($${pru.toFixed(2)})`,
          data: Array(scatterPoints.length).fill(pru),
          borderColor: '#10b981', // Vert
          borderDash: [3, 3],
          borderWidth: 2,
          pointRadius: 0,
          fill: false,
          pointStyle: 'line' // Représentation sous forme de ligne dans la légende
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          labels: {
            usePointStyle: true, // Active la distinction de style par dataset
            color: '#aaa',
            font: { size: 12 }
          }
        },
        tooltip: {
          callbacks: {
            label: function(context) {
              if (context.datasetIndex === 0) {
                const pt = scatterPoints[context.dataIndex];
                const prefix = pt.diffPct >= 0 ? '+' : '';
                const termLabel = pt.term === 'short' ? 'Court terme' : 'Long terme';
                return ` Achat #${pt.tradeId} (${termLabel}): $${pt.y} (${pt.amount}) | ${prefix}${pt.diffPct}% vs Actuel`;
              }
              return ` ${context.dataset.label}`;
            }
          }
        }
      },
      scales: {
        y: {
          grid: { color: 'rgba(255, 255, 255, 0.05)' },
          ticks: { color: '#888' }
        },
        x: {
          grid: { color: 'rgba(255, 255, 255, 0.02)' },
          ticks: { color: '#888' }
        }
      }
    }
  });
}