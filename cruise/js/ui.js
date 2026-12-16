// Small DOM helpers shared by the views. Text always goes in as text nodes,
// never as HTML, because names and notes come from feeds, imports and users.
import { all, setting } from './db.js';
import { money } from './prices.js';

export function h(tag, props = {}, ...kids) {
  const [name, ...cls] = tag.split('.');
  const n = document.createElement(name || 'div');
  if (cls.length) n.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') n.className += (n.className ? ' ' : '') + v;
    else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
    else if (k in n && typeof v !== 'string') n[k] = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  append(n, kids);
  return n;
}
function append(n, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    n.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}

// ---------------------------------------------------------------- lines
export const lines = () => all('SELECT * FROM cruise_lines WHERE is_enabled = 1 ORDER BY sort_order, name');
export const lineById = id => lines().find(l => l.id === id);
export function lineBadge(l, { full = false } = {}) {
  if (typeof l === 'number') l = lineById(l);
  if (!l) return h('span.lb', {}, '?');
  return h('span.lb', { title: l.name, 'data-line': l.code }, h('i', { style: { background: l.brand_color } }), full ? l.name : l.short_name);
}
export function lineDash(lineId) {
  const i = lines().findIndex(l => l.id === lineId);
  return ['', '7 5', '2 4', '10 4 2 4'][Math.max(0, i) % 4];
}

// Selected cruise line, shared by dashboard, search, watchlist and history.
export function selectedLine() {
  const v = setting('ui.line');
  return v && v !== 'all' ? Number(v) : null;
}
export function lineSelector(onChange) {
  const cur = selectedLine();
  const wrap = h('div.linesel', { role: 'radiogroup', 'aria-label': 'Cruise line' });
  const opts = [{ id: null, label: 'All Cruise Lines' }, ...lines().map(l => ({ id: l.id, label: l.name.replace(/\s+International$/, ''), color: l.brand_color }))];
  for (const o of opts) {
    wrap.appendChild(h('button', {
      role: 'radio', 'aria-checked': String(o.id === cur), class: o.id === cur ? 'on' : '', 'data-line-id': o.id ?? 'all',
      onclick: () => { setting('ui.line', o.id == null ? 'all' : String(o.id)); onChange?.(o.id); },
    }, o.color ? h('i', { style: { background: o.color } }) : null, o.label));
  }
  return wrap;
}
export const lineFilterSql = (col, lineId) => (lineId ? [` AND ${col} = ?`, [lineId]] : ['', []]);

// ---------------------------------------------------------------- bits
export const STATUS_LABEL = {
  not_configured: 'Not connected', awaiting_authorization: 'Awaiting authorization', connected: 'Connected',
  degraded: 'Degraded', error: 'Error', disabled: 'Disabled',
  live: 'Live feed', manual_only: 'Manual / import only', unavailable: 'Not offered by feed', unknown: 'Unknown',
};
export const pill = (status, text) => h(`span.pill.${status}`, {}, text || STATUS_LABEL[status] || status);
export function sourceTag(o) {
  const k = o.source_kind || o.source;
  const label = { provider: 'FEED', manual: 'MANUAL', import: 'IMPORT', sample: 'SAMPLE' }[k] || k?.toUpperCase();
  const title = k === 'sample' ? 'Sample data — illustrative, not a real price'
    : [o.provider_name, o.source_detail, o.source_url].filter(Boolean).join(' · ');
  return h(`span.tag.${k}`, { title }, label);
}
export const fmtDate = d => (d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—');
export const fmtDateTime = d => (d ? new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
export function ago(d) {
  if (!d) return 'never';
  const s = (Date.now() - Date.parse(d)) / 1000;
  if (s < 60) return 'just now'; if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`; return `${Math.floor(s / 86400)} d ago`;
}
export function change(cur, prev, currency) {
  if (prev == null || cur == null || prev === cur) return h('span.muted', {}, prev == null ? '—' : 'no change');
  const d = cur - prev, pct = d / prev * 100;
  return h(`span.${d < 0 ? 'down' : 'up'}`, {}, `${d < 0 ? '▼' : '▲'} ${money(Math.abs(d), currency)} (${pct > 0 ? '+' : ''}${pct.toFixed(1)}%)`);
}
export function toast(msg, ms = 3200) {
  const t = h('div.toast', { role: 'status' }, msg);
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}
export function table(headers, rows, { empty = 'Nothing here yet.' } = {}) {
  if (!rows.length) return h('div.empty', {}, empty);
  return h('div.tw', {}, h('table', {},
    h('thead', {}, h('tr', {}, headers.map(x => (typeof x === 'string' ? h('th', {}, x) : h('th', { class: x.cls }, x.label))))),
    h('tbody', {}, rows)));
}
export function field(label, input, { wide = false, hint } = {}) {
  return h('label', { class: wide ? 'wide' : '' }, label, input, hint ? h('span.hint', {}, hint) : null);
}
export function select(name, options, value, props = {}) {
  return h('select', { name, ...props }, options.map(o => {
    const [v, l] = Array.isArray(o) ? o : [o, o];
    return h('option', { value: v ?? '', selected: String(v ?? '') === String(value ?? '') }, l);
  }));
}
export const dollarsToCents = s => {
  const n = Number(String(s).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && String(s).trim() !== '' ? Math.round(n * 100) : null;
};
export function sailingTitle(s) {
  return `${s.ship_name} · ${fmtDate(s.departure_date)} · ${s.nights} nights`;
}
export { money };
