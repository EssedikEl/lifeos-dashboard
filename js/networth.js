// js/networth.js — Net worth hero (animated total + history chart + per-account breakdown)
//
// Net worth = bank accounts + cash only (crypto stays on the Trading page).
// History is rebuilt from your transactions: balance on day D = current balance
// minus every transaction dated after D. No extra database or API needed.
// (A manual balance correction in "Edit Accounts" is not a transaction, so older
// days can be slightly off if you ever made one.)

const NW = { range: 30, shown: null, draw: true };

const nwEur = v => {
  const [i, c] = (Math.round(Math.abs(v) * 100) / 100).toFixed(2).split('.');
  return (v < 0 ? '-' : '') + Number(i).toLocaleString('fr-FR') + '<small>,' + c + ' €</small>';
};
const nwShort = v => Math.round(v).toLocaleString('fr-FR') + ' €';
const nwIso = k => getLocalDateString(new Date(Date.now() - k * 864e5));

function nwCashNow() {
  return (state.accounts || []).reduce((s, a) => s + (a.balance || 0), 0);
}

function nwCashAt(iso, cashNow) {
  return cashNow - (state.transactions || []).reduce(
    (d, t) => t.date > iso ? d + (t.type === 'income' ? t.amount : -t.amount) : d, 0);
}

function nwSeries(cashNow) {
  const today = getLocalDateString();
  const earliest = (state.transactions || []).reduce((m, t) => t.date < m ? t.date : m, today);
  const days = NW.range > 0 ? NW.range : Math.max(1, Math.round((new Date(today) - new Date(earliest)) / 864e5));
  const step = Math.max(1, Math.ceil(days / 90));
  const pts = [];
  for (let k = days; k > 0; k -= step) { const d = nwIso(k); pts.push({ d, v: nwCashAt(d, cashNow) }); }
  pts.push({ d: today, v: cashNow });
  return pts;
}

function nwChartHtml(pts) {
  if (pts.length < 2) return '<div class="nw-empty">Not enough activity yet to draw a chart.</div>';
  const W = 600, H = 170, pad = 8, cls = NW.draw ? ' draw' : '';
  const vs = pts.map(p => p.v), min = Math.min(...vs), max = Math.max(...vs), span = (max - min) || 1;
  const lo = min - span * .12, hi = max + span * .12;
  const x = i => pad + i * (W - 2 * pad) / (pts.length - 1);
  const y = v => H - pad - (v - lo) / (hi - lo) * (H - 2 * pad);
  const line = pts.map((p, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.v).toFixed(1)).join(' ');
  const area = `${line} L${x(pts.length - 1).toFixed(1)} ${H} L${x(0).toFixed(1)} ${H} Z`;
  return `<svg viewBox="0 0 ${W} ${H}" class="nw-svg">
    <defs><linearGradient id="nwg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--accent);stop-opacity:.28"/><stop offset="1" style="stop-color:var(--accent);stop-opacity:0"/></linearGradient></defs>
    <path d="${area}" fill="url(#nwg)" class="nw-area${cls}"/>
    <path d="${line}" pathLength="1" class="nw-line${cls}" fill="none" stroke-width="2.25" stroke-linejoin="round" stroke-linecap="round"/>
    <line id="nw-cursor" y1="0" y2="${H}" stroke-dasharray="3 4" opacity="0"/>
    <circle id="nw-dot" r="5" stroke-width="2" cx="${x(pts.length - 1).toFixed(1)}" cy="${y(pts[pts.length - 1].v).toFixed(1)}"/>
  </svg><div id="nw-tip" class="nw-tip"></div>`;
}

function nwHover(pts) {
  const box = document.getElementById('nw-chart'), svg = box && box.querySelector('svg');
  if (!svg) return;
  const cursor = svg.querySelector('#nw-cursor'), tip = box.querySelector('#nw-tip'), W = 600, pad = 8;
  const move = e => {
    const r = svg.getBoundingClientRect();
    const cx = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
    const i = Math.max(0, Math.min(pts.length - 1, Math.round((cx / r.width * W - pad) / (W - 2 * pad) * (pts.length - 1))));
    const px = pad + i * (W - 2 * pad) / (pts.length - 1);
    cursor.setAttribute('x1', px); cursor.setAttribute('x2', px); cursor.setAttribute('opacity', 1);
    tip.style.left = (px / W * 100) + '%';
    tip.innerHTML = `<b>${nwShort(pts[i].v)}</b><span>${pts[i].d}</span>`;
    tip.style.opacity = 1;
  };
  svg.onmousemove = move; svg.ontouchmove = move;
  svg.onmouseleave = () => { cursor.setAttribute('opacity', 0); tip.style.opacity = 0; };
}

function nwCount(to) {
  const el = document.getElementById('nw-value');
  if (!el) return;
  const from = NW.shown === null ? 0 : NW.shown;
  NW.shown = to;
  if (Math.abs(to - from) < 0.005) { el.innerHTML = nwEur(to); return; }
  const t0 = performance.now(), dur = 900;
  const step = now => {
    const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
    el.innerHTML = nwEur(from + (to - from) * e);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function nwDeltaHtml(label, diff, base) {
  if (!isFinite(diff)) return '';
  const pct = base ? diff / Math.abs(base) * 100 : 0, up = diff >= 0;
  return `<span class="${up ? 'up' : 'down'}">${up ? '▲' : '▼'} ${up ? '+' : '-'}${nwShort(Math.abs(diff))} (${up ? '+' : ''}${pct.toFixed(1)}%) <span class="mute">${label}</span></span>`;
}

function nwPaint() {
  const el = document.getElementById('networth-hero');
  if (!el || !state || !el.dataset.ready) return;
  const cash = nwCashNow(), pts = nwSeries(cash);

  nwCount(cash);

  const first = pts[0].v, yest = nwCashAt(nwIso(1), cash);
  const rangeLbl = NW.range === 0 ? 'all time' : NW.range + ' days';
  document.getElementById('nw-delta').innerHTML =
    nwDeltaHtml(rangeLbl, cash - first, first) + nwDeltaHtml('vs yesterday', cash - yest, yest);

  el.querySelectorAll('#nw-ranges button').forEach(b =>
    b.className = 'btn btn-sm' + (+b.dataset.r === NW.range ? ' btn-green' : ''));

  const key = NW.range + '|' + pts.length + '|' + Math.round(cash);
  if (key !== el.dataset.key) {
    el.dataset.key = key;
    document.getElementById('nw-chart').innerHTML = nwChartHtml(pts);
    NW.draw = false;
    nwHover(pts);
  }

  const accts = (state.accounts || []).map(a => [a.name, a.balance || 0, `var(${a.color || '--blue'})`]);
  const sum = accts.reduce((s, p) => s + Math.max(0, p[1]), 0) || 1;
  document.getElementById('nw-bar').innerHTML =
    accts.map(p => `<i style="width:${Math.max(0, p[1]) / sum * 100}%;background:${p[2]}"></i>`).join('');
  document.getElementById('nw-legend').innerHTML =
    accts.map(p => `<span style="--c:${p[2]}">${escapeHtml(p[0])}<b>${nwShort(p[1])}</b></span>`).join('');
  document.getElementById('nw-note').textContent =
    'Bank accounts + cash. Crypto is tracked separately on the Trading page. Past days are rebuilt from your transactions.';
}

function nwSkeleton(el) {
  el.innerHTML = `
    <div class="nw-top">
      <div>
        <div class="nw-label">Total net worth</div>
        <div id="nw-value" class="nw-value">—</div>
        <div id="nw-delta" class="nw-delta"></div>
      </div>
      <div class="nw-ranges" id="nw-ranges">
        ${[[7, '7D'], [30, '30D'], [90, '90D'], [0, 'All']].map(([d, l]) => `<button class="btn btn-sm" data-r="${d}">${l}</button>`).join('')}
      </div>
    </div>
    <div id="nw-chart" class="nw-chart"></div>
    <div class="nw-bar" id="nw-bar"></div>
    <div class="nw-legend" id="nw-legend"></div>
    <div class="nw-note" id="nw-note"></div>`;
  el.querySelector('#nw-ranges').onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    NW.range = +b.dataset.r; NW.draw = true; el.dataset.key = '';
    nwPaint();
  };
}

function renderNetWorthHero() {
  const el = document.getElementById('networth-hero');
  if (!el || !state) return;
  if (!el.dataset.ready) { nwSkeleton(el); el.dataset.ready = '1'; }
  nwPaint();
}
