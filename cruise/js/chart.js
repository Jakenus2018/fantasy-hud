// Price history chart: step lines (a price holds until the next observation),
// one series per sailing + category + fare. Colour follows the series (stable
// for the session, so filtering never repaints survivors); the cruise line is
// a second, independent encoding (solid vs dashed) and is named in the legend
// and tooltip, so a price is never attributed by colour alone.
import { money } from './prices.js';

export const SERIES_COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
export const MAX_SERIES = SERIES_COLORS.length;
const assigned = new Map();
export function colorFor(key) {
  if (!assigned.has(key)) {
    const used = new Set(assigned.values());
    const free = SERIES_COLORS.find(c => !used.has(c)) || SERIES_COLORS[assigned.size % SERIES_COLORS.length];
    assigned.set(key, free);
  }
  return assigned.get(key);
}
export const LINE_DASH = ['', '7 5', '2 4', '10 4 2 4'];

const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
};
const fmtDate = t => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const fmtDateY = t => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

function niceTicks(min, max, n = 4) {
  if (min === max) { min -= 1; max += 1; }
  const span = max - min, step0 = span / n, mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= step0);
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const t = []; for (let v = lo; v <= hi + step / 2; v += step) t.push(Math.round(v));
  return t;
}

// series: [{ key, label, sublabel, line, dash, currency, points: [{ t, v, sample, source }] }]
export function renderChart(host, series, { height = 300, title = 'Price history' } = {}) {
  host.replaceChildren();
  host.classList.add('chart');
  if (!series.length || !series.some(s => s.points.length)) {
    const e = document.createElement('div'); e.className = 'chart-empty';
    e.textContent = 'No price observations to chart yet.';
    host.appendChild(e); return;
  }
  const currency = series[0].currency || 'USD';
  const W = Math.max(320, host.clientWidth || 640), H = height;
  const m = { l: 64, r: 16, t: 12, b: 28 };
  const pts = series.flatMap(s => s.points);
  let t0 = Math.min(...pts.map(p => p.t)), t1 = Math.max(...pts.map(p => p.t), Date.now());
  if (t1 - t0 < 864e5 * 2) t0 = t1 - 864e5 * 7;
  const vs = pts.map(p => p.v);
  const ticks = niceTicks(Math.min(...vs) * 0.97, Math.max(...vs) * 1.02);
  const v0 = ticks[0], v1 = ticks[ticks.length - 1];
  const x = t => m.l + (t - t0) / (t1 - t0) * (W - m.l - m.r);
  const y = v => H - m.b - (v - v0) / (v1 - v0) * (H - m.t - m.b);

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': title });
  const grid = el('g', { class: 'grid' }, svg);
  for (const v of ticks) {
    el('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }, grid);
    const tx = el('text', { x: m.l - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'tick' }, grid);
    tx.textContent = money(v, currency, { compact: true });
  }
  const xticks = 5;
  for (let i = 0; i <= xticks; i++) {
    const t = t0 + (t1 - t0) * i / xticks;
    const tx = el('text', { x: x(t), y: H - 8, 'text-anchor': i === 0 ? 'start' : i === xticks ? 'end' : 'middle', class: 'tick' }, grid);
    tx.textContent = fmtDate(t);
  }
  const plot = el('g', {}, svg);
  for (const s of series) {
    if (!s.points.length) continue;
    const c = colorFor(s.key);
    const ps = [...s.points].sort((a, b) => a.t - b.t);
    let d = `M${x(ps[0].t)},${y(ps[0].v)}`;
    for (let i = 1; i < ps.length; i++) d += `H${x(ps[i].t)}V${y(ps[i].v)}`;
    d += `H${x(t1)}`;
    el('path', { d, fill: 'none', stroke: c, 'stroke-width': 2, 'stroke-dasharray': s.dash || null, 'stroke-linejoin': 'round' }, plot);
    for (const p of ps)
      el('circle', { cx: x(p.t), cy: y(p.v), r: 4, fill: p.sample ? 'var(--surface)' : c, stroke: p.sample ? c : 'var(--surface)', 'stroke-width': 2 }, plot);
  }
  // crosshair + tooltip
  const hair = el('line', { y1: m.t, y2: H - m.b, class: 'hair', visibility: 'hidden' }, svg);
  const hit = el('rect', { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: 'transparent', tabindex: 0,
    'aria-label': 'Move across the chart to read prices on a date' }, svg);
  const tip = document.createElement('div'); tip.className = 'chart-tip'; tip.hidden = true;
  const valueAt = (s, t) => { let v = null; for (const p of [...s.points].sort((a, b) => a.t - b.t)) if (p.t <= t) v = p; return v; };
  const show = t => {
    hair.setAttribute('x1', x(t)); hair.setAttribute('x2', x(t)); hair.setAttribute('visibility', 'visible');
    tip.replaceChildren();
    const h = document.createElement('div'); h.className = 'tip-date'; h.textContent = fmtDateY(t); tip.appendChild(h);
    for (const s of series) {
      const p = valueAt(s, t);
      const row = document.createElement('div'); row.className = 'tip-row';
      const key = document.createElement('i'); key.style.borderTop = `2px ${s.dash ? 'dashed' : 'solid'} ${colorFor(s.key)}`;
      const v = document.createElement('b'); v.textContent = p ? money(p.v, s.currency) + (p.sample ? ' (sample)' : '') : '—';
      const l = document.createElement('span'); l.textContent = `${s.line} · ${s.label}`;
      row.append(key, v, l); tip.appendChild(row);
    }
    tip.hidden = false;
    const px = x(t) / W * host.clientWidth;
    tip.style.left = `${Math.min(px + 12, host.clientWidth - tip.offsetWidth - 4)}px`;
  };
  const nearest = cx => {
    const t = t0 + (cx - m.l) / (W - m.l - m.r) * (t1 - t0);
    let best = pts[0].t; for (const p of pts) if (Math.abs(p.t - t) < Math.abs(best - t)) best = p.t;
    return best;
  };
  hit.addEventListener('pointermove', e => {
    const r = svg.getBoundingClientRect();
    show(nearest((e.clientX - r.left) / r.width * W));
  });
  hit.addEventListener('pointerleave', () => { hair.setAttribute('visibility', 'hidden'); tip.hidden = true; });
  const times = [...new Set(pts.map(p => p.t))].sort((a, b) => a - b);
  let ki = times.length - 1;
  hit.addEventListener('focus', () => show(times[ki]));
  hit.addEventListener('blur', () => { hair.setAttribute('visibility', 'hidden'); tip.hidden = true; });
  hit.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') ki = Math.max(0, ki - 1); else if (e.key === 'ArrowRight') ki = Math.min(times.length - 1, ki + 1); else return;
    e.preventDefault(); show(times[ki]);
  });
  svg.style.width = '100%'; svg.style.height = 'auto';
  host.append(svg, tip);

  // legend (always present for 2+ series; names the cruise line for every series)
  if (series.length > 1 || series[0].line) {
    const lg = document.createElement('ul'); lg.className = 'legend';
    for (const s of series) {
      const li = document.createElement('li');
      const k = document.createElement('i'); k.style.borderTop = `2px ${s.dash ? 'dashed' : 'solid'} ${colorFor(s.key)}`;
      const ln = document.createElement('b'); ln.textContent = s.line;
      const lb = document.createElement('span'); lb.textContent = s.label;
      li.append(k, ln, lb); lg.appendChild(li);
    }
    host.appendChild(lg);
  }
  // table view
  const det = document.createElement('details'); det.className = 'chart-table';
  const sum = document.createElement('summary'); sum.textContent = 'Table view'; det.appendChild(sum);
  const tb = document.createElement('table');
  const hd = tb.createTHead().insertRow();
  for (const h of ['Cruise line', 'Series', 'Observed', 'Price', 'Source']) { const th = document.createElement('th'); th.textContent = h; hd.appendChild(th); }
  const body = tb.createTBody();
  for (const s of series) for (const p of [...s.points].sort((a, b) => b.t - a.t)) {
    const r = body.insertRow();
    for (const v of [s.line, s.label, fmtDateY(p.t), money(p.v, s.currency), (p.sample ? 'SAMPLE — ' : '') + (p.source || '')])
      r.insertCell().textContent = v;
  }
  det.appendChild(tb); host.appendChild(det);
}
