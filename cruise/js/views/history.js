import { all, setting } from '../db.js';
import { BASIS_LABEL, FAMILY_LABEL, ADDON_TYPES, ADDON_LABEL, money } from '../prices.js';
import { renderChart, MAX_SERIES, colorFor } from '../chart.js';
import { h, lineSelector, selectedLine, lineById, lineDash, select, toast, fmtDate } from '../ui.js';
import { refresh } from '../app.js';

let sel = null, selFor = '';

export function historyView() {
  const lid = selectedLine();
  const opt = (() => { try { return JSON.parse(setting('ui.history') || '{}'); } catch { return {}; } })();
  const range = opt.range || '90', subject = opt.subject || 'stateroom', group = opt.group || '';
  const save = patch => { setting('ui.history', JSON.stringify({ ...opt, ...patch })); sel = null; refresh(); };
  const since = range === 'all' ? '0000' : new Date(Date.now() - Number(range) * 864e5).toISOString();

  const obs = all(`SELECT o.*, sh.name AS ship, s.departure_date, s.nights, sc.name AS cat, sc.family, ap.name AS addon, ap.product_type,
      ft.name AS fare, cl.short_name AS line
    FROM price_observations o JOIN sailings s ON s.id = o.sailing_id JOIN ships sh ON sh.id = s.ship_id
    JOIN cruise_lines cl ON cl.id = o.cruise_line_id
    LEFT JOIN stateroom_categories sc ON sc.id = o.stateroom_category_id LEFT JOIN addon_products ap ON ap.id = o.addon_product_id
    LEFT JOIN fare_types ft ON ft.id = o.fare_type_id
    WHERE o.subject_type = ? AND o.observed_at >= ? ${lid ? 'AND o.cruise_line_id = ?' : ''}
      ${group ? (subject === 'stateroom' ? 'AND sc.family = ?' : 'AND ap.product_type = ?') : ''}
    ORDER BY cl.sort_order, s.departure_date, sh.name, sc.rank, ap.name, o.observed_at`,
  [subject, since, ...(lid ? [lid] : []), ...(group ? [group] : [])]);

  const series = new Map();
  for (const o of obs) {
    const key = `${o.sailing_id}|${o.stateroom_category_id || 'a' + o.addon_product_id}|${o.fare_type_id}|${o.price_basis}|${o.occupancy}`;
    if (!series.has(key)) series.set(key, { key, line: o.line, lineId: o.cruise_line_id, dash: lineDash(o.cruise_line_id), currency: o.currency,
      label: `${o.ship} ${fmtDate(o.departure_date)} · ${o.cat || o.addon}${o.fare ? ' · ' + o.fare : ''}${o.price_basis !== 'per_person' ? ' · ' + BASIS_LABEL[o.price_basis] : ''}`,
      points: [] });
    series.get(key).points.push({ t: Date.parse(o.observed_at), v: o.price_cents, sample: !!o.is_sample, source: o.source_detail });
  }
  const list = [...series.values()];
  const sig = `${lid}|${range}|${subject}|${group}`;
  if (!sel || selFor !== sig) {
    selFor = sig;
    const watched = new Set(all('SELECT sailing_id, stateroom_category_id, addon_product_id FROM watchlist_items')
      .map(w => `${w.sailing_id}|${w.stateroom_category_id || 'a' + w.addon_product_id}`));
    const pref = list.filter(x => watched.has(x.key.split('|').slice(0, 2).join('|')));
    // default: watched series first, then one per cruise line so both lines show up
    const pick = [...pref];
    for (const l of new Set(list.map(x => x.lineId))) { const f = list.find(x => x.lineId === l && !pick.includes(x)); if (f) pick.push(f); }
    for (const x of list) if (pick.length < 4 && !pick.includes(x)) pick.push(x);
    sel = new Set(pick.slice(0, MAX_SERIES).map(x => x.key));
  }
  const shown = list.filter(x => sel.has(x.key));
  const host = h('div');
  requestAnimationFrame(() => renderChart(host, shown, { title: 'Price history' }));

  return h('div', {},
    h('div.page-head', {}, h('div', {}, h('h1', {}, 'Price history'),
      h('div.muted', {}, lid ? `${lineById(lid).name} only.` : 'All cruise lines. Royal Caribbean lines are solid, Celebrity lines dashed; each is named in the legend.')),
    h('div.toolbar', {}, lineSelector(() => { sel = null; refresh(); }))),
    h('div.toolbar', { style: { marginBottom: '14px' } },
      h('div.seg', {}, [['30', '30 days'], ['90', '90 days'], ['365', '1 year'], ['all', 'All']].map(([k, l]) =>
        h('button', { class: range === k ? 'on' : '', onclick: () => save({ range: k }) }, l))),
      h('div.seg', {}, [['stateroom', 'Staterooms'], ['addon', 'Packages & excursions']].map(([k, l]) =>
        h('button', { class: subject === k ? 'on' : '', onclick: () => save({ subject: k, group: '' }) }, l))),
      h('div', { style: { width: '220px' } }, select('group', subject === 'stateroom'
        ? [['', 'Every stateroom type'], ...['inside', 'oceanview', 'balcony', 'suite'].map(f => [f, FAMILY_LABEL[f]])]
        : [['', 'Every product type'], ...ADDON_TYPES.map(t => [t, ADDON_LABEL[t]])], group, { onchange: e => save({ group: e.target.value }) }))),
    h('div.card', {}, host),
    h('div.card.section', {}, h('div.card-h', {}, h('h3', {}, `${list.length} price series`), h('span.sub', {}, `Choose up to ${MAX_SERIES} to chart.`)),
      list.length ? h('div', { style: { display: 'grid', gap: '4px' } }, list.map(x => {
        const last = x.points[x.points.length - 1];
        return h('label.chk', { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
          h('input', { type: 'checkbox', checked: sel.has(x.key), onchange: e => {
            if (e.target.checked) { if (sel.size >= MAX_SERIES) { e.target.checked = false; toast(`Up to ${MAX_SERIES} series at once.`); return; } sel.add(x.key); }
            else sel.delete(x.key);
            refresh();
          } }),
          sel.has(x.key) ? h('i', { style: { width: '14px', borderTop: `2px ${x.dash ? 'dashed' : 'solid'} ${colorFor(x.key)}` } }) : h('i', { style: { width: '14px' } }),
          h('b', {}, x.line), h('span', {}, x.label), h('span.sub', {}, `${x.points.length} obs · latest ${money(last.v, x.currency)}${last.sample ? ' (sample)' : ''}`));
      })) : h('div.empty', {}, 'No prices recorded in this range.')));
}
