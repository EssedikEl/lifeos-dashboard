// js/chart_theme.js — one shared look for every Chart.js graph.
// Load right after the Chart.js CDN script. Colours are read from CSS (pro.css),
// so changing --accent there re-colours the charts too.

function chartTheme() {
  const css = getComputedStyle(document.documentElement);
  const v = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  return {
    accent: v('--accent', '#6ea8ff'), green: v('--green', '#3ecf8e'), red: v('--red', '#f4616d'),
    amber: v('--amber', '#e5b45a'), text: v('--text', '#ecedf0'), text2: v('--text2', '#9aa0ac'),
    text3: v('--text3', '#646a77'), grid: 'rgba(255,255,255,.05)',
    mono: v('--font-mono', "'Geist Mono', ui-monospace, monospace")
  };
}

function hexA(hex, a) {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec((hex || '').trim());
  return m ? `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})` : hex;
}

// Soft vertical gradient under a line
function chartFill(ctx2d, color, height = 260, top = 0.28) {
  const g = ctx2d.createLinearGradient(0, 0, 0, height);
  g.addColorStop(0, hexA(color, top));
  g.addColorStop(1, hexA(color, 0));
  return g;
}

const chartUsd = n => '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const chartUsdCompact = n => '$' + Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

(function applyChartDefaults() {
  if (typeof Chart === 'undefined') return;
  const T = chartTheme(), D = Chart.defaults;
  D.font.family = T.mono;
  D.font.size = 11;
  D.color = T.text2;
  D.borderColor = T.grid;
  Object.assign(D.animation, { duration: 700, easing: 'easeOutQuart' });
  Object.assign(D.interaction, { mode: 'index', intersect: false });
  Object.assign(D.plugins.legend.labels, { usePointStyle: true, boxWidth: 8, boxHeight: 8, padding: 16 });
  Object.assign(D.plugins.tooltip, {
    backgroundColor: 'rgba(15,17,21,.96)', borderColor: 'rgba(255,255,255,.14)', borderWidth: 1,
    cornerRadius: 10, padding: 10, titleColor: T.text2, bodyColor: T.text, boxPadding: 4, usePointStyle: true
  });
})();
