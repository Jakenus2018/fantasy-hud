import { all, val, write, now } from '../db.js';
import { money, subjectLabel } from '../prices.js';
import { h, lineSelector, selectedLine, lineBadge, sourceTag, fmtDateTime, ago, table, lineById } from '../ui.js';
import { providerCards, watchTable } from './common.js';
import { refresh } from '../app.js';

export function dashboardView() {
  const lid = selectedLine();
  const f = lid ? ' AND cruise_line_id = ?' : '', a = lid ? [lid] : [];
  const since = d => new Date(Date.now() - d * 864e5).toISOString();
  const kpis = [
    ['Sailings tracked', val(`SELECT count(*) FROM sailings WHERE 1=1${f}`, a)],
    ['Watchlist items', val(`SELECT count(*) FROM watchlist_items WHERE 1=1${f}`, a)],
    ['Prices recorded, 30 days', val(`SELECT count(*) FROM price_observations WHERE observed_at >= ?${f}`, [since(30), ...a])],
    ['Price drops, 7 days', val(`SELECT count(*) FROM alerts WHERE kind IN ('price_drop','target_reached') AND created_at >= ?${f}`, [since(7), ...a])],
  ];
  const alerts = all(`SELECT * FROM alerts WHERE 1=1${f} ORDER BY created_at DESC LIMIT 12`, a);
  const recent = all(`SELECT o.*, dp.display_name AS provider_name FROM price_observations o
    LEFT JOIN data_providers dp ON dp.id = o.provider_id WHERE 1=1${f.replace('cruise_line_id', 'o.cruise_line_id')}
    ORDER BY o.created_at DESC, o.id DESC LIMIT 10`, a);
  const byLine = all(`SELECT cl.id, cl.short_name, count(o.id) AS n, max(o.observed_at) AS last
    FROM cruise_lines cl LEFT JOIN price_observations o ON o.cruise_line_id = cl.id
    WHERE cl.is_enabled = 1 GROUP BY cl.id ORDER BY cl.sort_order`);

  return h('div', {},
    h('div.page-head', {}, h('div', {}, h('h1', {}, 'Dashboard'),
      h('div.muted', {}, lid ? `Showing ${lineById(lid).name} only.` : 'Royal Caribbean and Celebrity Cruises, side by side.')),
    h('div.toolbar', {}, lineSelector(() => refresh()))),

    h('h2', { style: { margin: '0 0 10px' } }, 'Integration status'),
    providerCards({ highlight: lid }),

    h('div.grid.g4.section', {}, kpis.map(([l, v]) => h('div.card.kpi', {}, h('div.l', {}, l), h('div.v', {}, String(v))))),

    h('div.card.section', {}, h('div.card-h', {}, h('h2', {}, 'Watchlist'), h('a', { href: '#/watchlist' }, 'All watched items →')),
      watchTable(lid, { compact: true })),

    h('div.grid.g2.section', {},
      h('div.card', {}, h('div.card-h', {}, h('h2', {}, 'Alerts'),
        alerts.some(x => !x.read_at) ? h('button.btn.sm', { onclick: () => {
          write(`UPDATE alerts SET read_at = ? WHERE read_at IS NULL${f}`, [now(), ...a]); refresh();
        } }, 'Mark all read') : null),
      alerts.length ? h('div', {}, alerts.map(x => h('div', { style: { padding: '8px 0', borderBottom: '1px solid var(--line-2)', opacity: x.read_at ? 0.6 : 1 } },
        h('div', {}, lineBadge(x.cruise_line_id), ' ', h('b', { class: x.kind === 'price_rise' ? 'up' : 'down' },
          { price_drop: 'Price drop', target_reached: 'Target reached', price_rise: 'Price rise', provider: 'Provider' }[x.kind])),
        h('div', {}, x.message), h('div.sub', {}, ago(x.created_at)))))
        : h('div.empty', {}, 'No alerts. Watch a sailing and set a target price to get one when a recorded price drops.')),

      h('div.card', {}, h('h2', {}, 'Recently recorded prices'),
        table(['Line', 'What', { label: 'Price', cls: 'r' }, 'Recorded'], recent.map(o =>
          h('tr.click', { onclick: () => { location.hash = `#/sailing/${o.sailing_id}`; } },
            h('td', {}, lineBadge(o.cruise_line_id)), h('td', {}, subjectLabel(o).split(' · ').slice(1).join(' · ')),
            h('td.r.num', {}, money(o.price_cents, o.currency), ' ', sourceTag(o)), h('td.sub', {}, fmtDateTime(o.observed_at)))),
        { empty: 'No prices recorded yet. Add a sailing and record a price from the Data page, or connect a provider feed.' }),
        h('div.sub', { style: { marginTop: '10px' } }, byLine.map((l, i) =>
          [i ? ' · ' : '', `${l.short_name}: ${l.n} price${l.n === 1 ? '' : 's'}${l.last ? `, latest ${ago(l.last)}` : ''}`])))));
}
