// Price observations, watchlist and alerts. Every write path (manual entry,
// import, provider feeds, the sample set) goes through recordObservation, so
// validation and alerting are the same whatever the source.
import { all, one, val, run, tx, now } from './db.js';

export const BASIS_LABEL = {
  per_person: 'per person', per_person_per_day: 'per person / day', per_device: 'per device',
  per_device_per_day: 'per device / day', per_cabin: 'per cabin', per_booking: 'per booking',
};
export const ADDON_TYPES = ['beverage', 'excursion', 'dining', 'internet', 'spa', 'gratuities'];
export const ADDON_LABEL = { beverage: 'Beverage', excursion: 'Shore excursions', dining: 'Dining', internet: 'Internet', spa: 'Spa', gratuities: 'Gratuities' };
export const FAMILY_LABEL = { inside: 'Inside / Interior', oceanview: 'Ocean view', balcony: 'Balcony / Veranda', suite: 'Suite', other: 'Other' };

const BASES = Object.keys(BASIS_LABEL);

// o: { sailing_id, subject_type, stateroom_category_id | addon_product_id, fare_type_id?, promotion_id?,
//      price_cents, currency?, price_basis, occupancy?, taxes_included?, observed_at?, provider_id?,
//      source_kind, source_detail?, source_url? }
export function recordObservation(o, { inTx = false } = {}) {
  const s = one('SELECT id, cruise_line_id FROM sailings WHERE id = ?', [o.sailing_id]);
  if (!s) throw new Error('Unknown sailing.');
  if (!Number.isInteger(o.price_cents) || o.price_cents < 0) throw new Error('Price must be a positive amount.');
  if (!BASES.includes(o.price_basis)) throw new Error('Choose how the price is quoted (per person, per day, ...).');
  if (!['provider', 'manual', 'import', 'sample'].includes(o.source_kind)) throw new Error('Unknown price source.');
  if (o.source_kind === 'provider' && !o.provider_id) throw new Error('A provider price needs its provider.');
  const observed = o.observed_at || now();
  if (Number.isNaN(Date.parse(observed))) throw new Error('Observed date is not a valid date.');
  const doIt = () => {
    // The schema triggers reject any cross-line link (e.g. a Celebrity category on a Royal Caribbean sailing).
    const { id } = run(`INSERT INTO price_observations
      (cruise_line_id, sailing_id, subject_type, stateroom_category_id, addon_product_id, fare_type_id, promotion_id,
       price_cents, currency, price_basis, occupancy, taxes_included, observed_at, provider_id, source_kind,
       source_detail, source_url, is_sample, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [s.cruise_line_id, s.id, o.subject_type, o.stateroom_category_id ?? null, o.addon_product_id ?? null,
      o.fare_type_id ?? null, o.promotion_id ?? null, o.price_cents, o.currency || 'USD', o.price_basis,
      o.occupancy ?? null, o.taxes_included ?? null, observed, o.provider_id ?? null, o.source_kind,
      o.source_detail || null, o.source_url || null, o.source_kind === 'sample' ? 1 : 0, now()]);
    evaluateAlerts(id);
    return id;
  };
  return inTx ? doIt() : tx(doIt);
}

// Observations are comparable over time only within the same subject, fare
// type, basis and occupancy; a change of any of those is a different series.
export const SERIES_COLS = ['sailing_id', 'subject_type', 'stateroom_category_id', 'addon_product_id', 'fare_type_id', 'price_basis', 'occupancy'];
const seriesWhere = SERIES_COLS.map(c => `${c} IS ?`).join(' AND ');
const seriesArgs = o => SERIES_COLS.map(c => o[c] ?? null);

export function previousInSeries(o) {
  return one(`SELECT * FROM price_observations WHERE ${seriesWhere} AND id <> ? AND observed_at <= ?
              ORDER BY observed_at DESC, id DESC LIMIT 1`, [...seriesArgs(o), o.id, o.observed_at]);
}

function evaluateAlerts(obsId) {
  const o = one('SELECT * FROM price_observations WHERE id = ?', [obsId]);
  const items = all(`SELECT * FROM watchlist_items WHERE sailing_id = ? AND stateroom_category_id IS ? AND addon_product_id IS ?`,
    [o.sailing_id, o.stateroom_category_id, o.addon_product_id]);
  if (!items.length) return;
  const prev = previousInSeries(o);
  const label = subjectLabel(o);
  for (const w of items) {
    if (w.target_price_cents != null && o.price_cents <= w.target_price_cents &&
        (!prev || prev.price_cents > w.target_price_cents))
      addAlert(w, o, 'target_reached', `${label}: ${money(o.price_cents, o.currency)} is at or below your target of ${money(w.target_price_cents, o.currency)}.`);
    if (prev && prev.price_cents > 0) {
      const pct = (o.price_cents - prev.price_cents) / prev.price_cents * 100;
      if (pct <= -(w.alert_drop_pct ?? 0) && pct < 0)
        addAlert(w, o, 'price_drop', `${label}: down ${money(prev.price_cents - o.price_cents, o.currency)} (${pct.toFixed(1)}%) to ${money(o.price_cents, o.currency)}.`);
      else if (pct > 0 && pct >= (w.alert_drop_pct ?? 5))
        addAlert(w, o, 'price_rise', `${label}: up ${money(o.price_cents - prev.price_cents, o.currency)} (+${pct.toFixed(1)}%) to ${money(o.price_cents, o.currency)}.`);
    }
  }
}
function addAlert(w, o, kind, message) {
  run('INSERT INTO alerts (cruise_line_id, watchlist_item_id, observation_id, kind, message, created_at) VALUES (?,?,?,?,?,?)',
    [w.cruise_line_id, w.id, o.id, kind, (o.is_sample ? '[Sample] ' : '') + message, now()]);
}

export function subjectLabel(o) {
  const r = one(`SELECT cl.short_name AS line, sh.name AS ship, s.departure_date AS dep, s.nights,
      sc.name AS cat, ap.name AS addon
    FROM sailings s JOIN cruise_lines cl ON cl.id = s.cruise_line_id JOIN ships sh ON sh.id = s.ship_id
    LEFT JOIN stateroom_categories sc ON sc.id = ?
    LEFT JOIN addon_products ap ON ap.id = ?
    WHERE s.id = ?`, [o.stateroom_category_id, o.addon_product_id, o.sailing_id]);
  return `${r.line} · ${r.ship} ${r.dep} · ${r.cat || r.addon}`;
}

export function money(cents, currency = 'USD', { compact = false } = {}) {
  if (cents == null) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: compact || cents % 100 === 0 ? 0 : 2,
    minimumFractionDigits: compact || cents % 100 === 0 ? 0 : 2 }).format(cents / 100);
}

// --------------------------------------------------------------- watchlist
export function watch({ sailing_id, stateroom_category_id = null, addon_product_id = null, target_price_cents = null, alert_drop_pct = 5, notes = null }) {
  const s = one('SELECT cruise_line_id FROM sailings WHERE id = ?', [sailing_id]);
  return tx(() => {
    const ex = one('SELECT id FROM watchlist_items WHERE sailing_id = ? AND stateroom_category_id IS ? AND addon_product_id IS ?',
      [sailing_id, stateroom_category_id, addon_product_id]);
    if (ex) {
      run('UPDATE watchlist_items SET target_price_cents = ?, alert_drop_pct = ?, notes = ? WHERE id = ?',
        [target_price_cents, alert_drop_pct, notes, ex.id]);
      return ex.id;
    }
    return run(`INSERT INTO watchlist_items (cruise_line_id, sailing_id, stateroom_category_id, addon_product_id,
      target_price_cents, alert_drop_pct, notes, created_at) VALUES (?,?,?,?,?,?,?,?)`,
    [s.cruise_line_id, sailing_id, stateroom_category_id, addon_product_id, target_price_cents, alert_drop_pct, notes, now()]).id;
  });
}
export const unwatch = id => tx(() => run('DELETE FROM watchlist_items WHERE id = ?', [id]));

// Latest price and the history range for every series on a sailing.
export function latestBySeries(sailingId, subjectType) {
  return all(`
    WITH ranked AS (
      SELECT o.*, ROW_NUMBER() OVER (PARTITION BY ${SERIES_COLS.join(', ')} ORDER BY observed_at DESC, id DESC) AS rn,
        COUNT(*) OVER (PARTITION BY ${SERIES_COLS.join(', ')}) AS n,
        MIN(price_cents) OVER (PARTITION BY ${SERIES_COLS.join(', ')}) AS low,
        MAX(price_cents) OVER (PARTITION BY ${SERIES_COLS.join(', ')}) AS high,
        LAG(price_cents) OVER (PARTITION BY ${SERIES_COLS.join(', ')} ORDER BY observed_at, id) AS prev
      FROM price_observations o WHERE sailing_id = ? AND subject_type = ?)
    SELECT r.*, sc.name AS category_name, sc.family, sc.tier, sc.rank, sc.compare_key AS cat_key,
      ap.name AS addon_name, ap.product_type, ap.compare_key AS addon_key, ap.port_id AS addon_port_id,
      ft.name AS fare_name, ft.code AS fare_code, ft.inclusions AS fare_inclusions, pr.name AS promo_name,
      dp.display_name AS provider_name
    FROM ranked r
    LEFT JOIN stateroom_categories sc ON sc.id = r.stateroom_category_id
    LEFT JOIN addon_products ap ON ap.id = r.addon_product_id
    LEFT JOIN fare_types ft ON ft.id = r.fare_type_id
    LEFT JOIN promotions pr ON pr.id = r.promotion_id
    LEFT JOIN data_providers dp ON dp.id = r.provider_id
    WHERE rn = 1 ORDER BY sc.rank, ap.product_type, ap.name, r.price_cents`, [sailingId, subjectType]);
}

export function unreadAlertCount(lineId) {
  return val(`SELECT count(*) FROM alerts WHERE read_at IS NULL ${lineId ? 'AND cruise_line_id = ?' : ''}`, lineId ? [lineId] : []);
}
