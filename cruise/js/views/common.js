// Pieces shared by several views.
import { all, one } from '../db.js';
import { previousInSeries, money } from '../prices.js';
import { providers } from '../providers/index.js';
import { h, lineBadge, pill, ago, change, sourceTag, fmtDate, table } from '../ui.js';
import { unwatch } from '../prices.js';
import { refresh } from '../app.js';

// One status card per provider. Always shows every cruise line's provider on
// its own, so one line's connection is never mistaken for another's.
export function providerCards({ highlight = null } = {}) {
  return h('div.grid.g2', {}, providers().map(p => {
    const s = p.status();
    const live = s.capabilities.filter(c => c.availability === 'live').length;
    return h('div.card.prov', { style: { opacity: highlight && highlight !== p.lineId ? 0.55 : 1 }, 'data-provider': p.providerKey },
      h('div.card-h', {}, h('div', {}, lineBadge(p.lineId, { full: true }), ' ', h('b', {}, p.providerKey)), pill(s.connection_status)),
      h('dl', {},
        h('dt', {}, 'Data availability'), h('dd', {}, live ? `${live} of ${s.capabilities.length} data types from the live feed`
          : 'No live data — manual and imported prices only'),
        h('dt', {}, 'Last successful update'), h('dd', {}, s.last_success_at ? `${fmtDate(s.last_success_at)} (${ago(s.last_success_at)})` : 'Never'),
        h('dt', {}, 'Failed jobs (7 days)'), h('dd', {}, String(s.failedJobs7d), s.failedJobs ? h('span.muted', {}, ` · ${s.failedJobs} total`) : null),
        h('dt', {}, 'Status'), h('dd', {}, s.status_detail || '—')),
      h('div', {}, h('a', { href: `#/integrations?p=${p.providerKey}` }, 'Details & connection settings →')));
  }));
}

// Watchlist rows with the latest price, the change from the one before, and the low.
export function watchRows(lineId) {
  const items = all(`SELECT w.*, s.departure_date, s.nights, s.is_sample, sh.name AS ship_name,
      sc.name AS category_name, ap.name AS addon_name, ap.product_type
    FROM watchlist_items w JOIN sailings s ON s.id = w.sailing_id JOIN ships sh ON sh.id = s.ship_id
    LEFT JOIN stateroom_categories sc ON sc.id = w.stateroom_category_id
    LEFT JOIN addon_products ap ON ap.id = w.addon_product_id
    WHERE 1=1 ${lineId ? 'AND w.cruise_line_id = ?' : ''} ORDER BY s.departure_date`, lineId ? [lineId] : []);
  return items.map(w => {
    const where = w.stateroom_category_id ? 'stateroom_category_id = ?' : w.addon_product_id ? 'addon_product_id = ?' : null;
    const latest = where ? one(`SELECT o.*, ft.name AS fare_name, dp.display_name AS provider_name FROM price_observations o
        LEFT JOIN fare_types ft ON ft.id = o.fare_type_id LEFT JOIN data_providers dp ON dp.id = o.provider_id
        WHERE sailing_id = ? AND ${where} ORDER BY observed_at DESC, id DESC LIMIT 1`, [w.sailing_id, w.stateroom_category_id || w.addon_product_id])
      : one(`SELECT o.*, sc.name AS cat, ft.name AS fare_name FROM price_observations o
        JOIN stateroom_categories sc ON sc.id = o.stateroom_category_id LEFT JOIN fare_types ft ON ft.id = o.fare_type_id
        WHERE sailing_id = ? AND subject_type = 'stateroom' AND o.price_basis = 'per_person'
        AND observed_at = (SELECT max(observed_at) FROM price_observations WHERE sailing_id = ? AND subject_type = 'stateroom')
        ORDER BY price_cents LIMIT 1`, [w.sailing_id, w.sailing_id]);
    const prev = latest ? previousInSeries(latest) : null;
    const low = latest ? one(`SELECT min(price_cents) AS v FROM price_observations WHERE sailing_id = ? AND stateroom_category_id IS ?
        AND addon_product_id IS ? AND fare_type_id IS ? AND price_basis = ?`,
    [latest.sailing_id, latest.stateroom_category_id, latest.addon_product_id, latest.fare_type_id, latest.price_basis]).v : null;
    return { ...w, latest, prev, low };
  });
}

export function watchTable(lineId, { compact = false } = {}) {
  const rows = watchRows(lineId);
  return table(['Cruise line', 'Sailing', 'Watching', { label: 'Latest', cls: 'r' }, 'Change', { label: 'Lowest seen', cls: 'r' },
    { label: 'Target', cls: 'r' }, compact ? null : ''].filter(x => x !== null),
  rows.map(w => h('tr.click', { onclick: e => { if (!e.target.closest('button')) location.hash = `#/sailing/${w.sailing_id}`; } },
    h('td', {}, lineBadge(w.cruise_line_id)),
    h('td', {}, h('div', {}, w.ship_name), h('div.sub', {}, `${fmtDate(w.departure_date)} · ${w.nights} nights`)),
    h('td', {}, w.category_name || w.addon_name || h('span', {}, 'Lowest stateroom fare', w.latest?.cat ? h('div.sub', {}, w.latest.cat) : null),
      w.latest?.fare_name ? h('div.sub', {}, w.latest.fare_name) : null),
    h('td.r.num', {}, w.latest ? [money(w.latest.price_cents, w.latest.currency), ' ', sourceTag(w.latest)] : h('span.muted', {}, 'no price yet'),
      w.latest ? h('div.sub', {}, ago(w.latest.observed_at)) : null),
    h('td', {}, w.latest ? change(w.latest.price_cents, w.prev?.price_cents, w.latest.currency) : '—'),
    h('td.r.num', {}, money(w.low)),
    h('td.r.num', {}, w.target_price_cents != null ? money(w.target_price_cents) : '—',
      w.target_price_cents != null && w.latest && w.latest.price_cents <= w.target_price_cents ? h('div.sub.down', {}, 'target reached') : null),
    compact ? null : h('td', {}, h('button.btn.sm.ghost', { onclick: () => { unwatch(w.id); refresh(); }, title: 'Stop watching' }, 'Remove')))),
  { empty: lineId ? 'Nothing watched on this cruise line yet. Open a sailing and choose “Watch”.' : 'Nothing watched yet. Open a sailing and choose “Watch”.' });
}
