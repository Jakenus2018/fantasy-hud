// Cross-line comparison.
//
// Rules this module keeps:
//   - Every figure stays attached to its cruise line, category, fare and source.
//   - Stateroom categories are grouped by broad family ("balcony") or, in strict
//     mode, by compare_key; a row lists each line's own category names, and any
//     difference in tier or key is spelled out rather than hidden.
//   - Add-ons are paired only when their compare_keys match. Products that merely
//     share a word in their names are never paired. Paired products still have
//     their recorded terms diffed, and unknown terms are reported as unknown.
//   - Conversions (per day ↔ per cruise, per cabin → per person) are labelled as
//     computed, and nothing missing is estimated.
import { all, one } from './db.js';
import { latestBySeries, FAMILY_LABEL } from './prices.js';

export const KEY_LABEL = {
  'lowest.advertised': 'Lowest advertised fare (cabin type not stated)',
  'inside.standard': 'Standard inside', 'inside.virtual_view': 'Inside with virtual view', 'inside.view_onboard': 'Inside with onboard view',
  'oceanview.standard': 'Standard ocean view', 'oceanview.panoramic': 'Panoramic ocean view',
  'balcony.standard': 'Standard balcony / veranda', 'balcony.view_onboard': 'Balcony facing an onboard neighborhood',
  'balcony.infinite': 'Infinite Veranda (Edge class)', 'balcony.enhanced': 'Veranda with class perks (Concierge / AquaClass)',
  'suite.entry': 'Entry suite', 'suite.mid': 'Mid-tier suite', 'suite.premium': 'Premium suite', 'suite.family_premium': 'Family premium suite',
  'suite.retreat_entry': 'The Retreat — entry suite', 'suite.retreat_mid': 'The Retreat — mid-tier suite', 'suite.retreat_premium': 'The Retreat — premium suite',
  'beverage.soda': 'Soda package', 'beverage.non_alcoholic': 'Non-alcoholic package', 'beverage.alcoholic': 'Alcoholic drinks package',
  'beverage.alcoholic_premium': 'Premium alcoholic drinks package', 'internet.basic': 'Wi-Fi (no streaming)', 'internet.streaming': 'Wi-Fi with streaming',
  'dining.specialty_unlimited': 'Unlimited specialty dining', 'dining.specialty_multi': 'Multi-meal specialty dining',
  'dining.specialty_single': 'Single specialty meal', 'spa.treatment': 'Spa treatment', 'spa.thermal_pass': 'Thermal suite pass',
  'gratuities.standard': 'Gratuities',
};
export const INCLUSION_LABEL = {
  'beverage.classic': 'Classic drinks package', 'beverage.premium': 'Premium drinks package', 'internet.basic': 'Basic Wi-Fi',
  'internet.premium': 'Premium Wi-Fi', gratuities: 'Gratuities', 'dining.retreat': 'Retreat dining (Luminae)',
};
// A fare inclusion and the add-on compare_keys that come closest to buying it separately.
const INCLUSION_TO_ADDON = {
  'beverage.classic': ['beverage.alcoholic'], 'beverage.premium': ['beverage.alcoholic_premium', 'beverage.alcoholic'],
  'internet.basic': ['internet.basic'], 'internet.premium': ['internet.streaming'], gratuities: ['gratuities.standard'],
};

const parse = s => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

export function sailingSummary(id) {
  return one(`SELECT s.*, cl.code AS line_code, cl.name AS line_name, cl.short_name AS line_short, cl.brand_color,
      sh.name AS ship_name, sh.ship_class, p.name AS port_name
    FROM sailings s JOIN cruise_lines cl ON cl.id = s.cruise_line_id JOIN ships sh ON sh.id = s.ship_id
    LEFT JOIN ports p ON p.id = s.departure_port_id WHERE s.id = ?`, [id]);
}

// ------------------------------------------------------------ similar sailings
export function findSimilar(sailingId, { otherLinesOnly = true, dateWindow = 30, nightsTolerance = 2, limit = 12 } = {}) {
  const a = sailingSummary(sailingId);
  if (!a) return [];
  const callsA = new Set(parse(a.ports_of_call) || []);
  const rows = all(`SELECT s.id FROM sailings s WHERE s.id <> ? ${otherLinesOnly ? 'AND s.cruise_line_id <> ?' : ''}
      AND abs(s.nights - ?) <= ? AND abs(julianday(s.departure_date) - julianday(?)) <= ?`,
  [sailingId, ...(otherLinesOnly ? [a.cruise_line_id] : []), a.nights, nightsTolerance, a.departure_date, dateWindow]);
  return rows.map(({ id }) => {
    const b = sailingSummary(id);
    const reasons = [], diffs = [];
    let score = 0;
    if (a.region && b.region) {
      if (a.region === b.region) { score += 40; reasons.push(`Both ${a.region}`); }
      else { score -= 30; diffs.push(`${a.region} vs ${b.region}`); }
    }
    if (a.departure_port_id && a.departure_port_id === b.departure_port_id) { score += 20; reasons.push(`Both from ${a.port_name}`); }
    else if (a.port_name && b.port_name) diffs.push(`Departs ${b.port_name}, not ${a.port_name}`);
    const dn = Math.abs(a.nights - b.nights);
    score += 20 - dn * 6;
    (dn ? diffs : reasons).push(dn ? `${b.nights} nights vs ${a.nights}` : `Both ${a.nights} nights`);
    const dd = Math.abs(days(a.departure_date, b.departure_date));
    score += Math.max(0, 20 - dd * 0.7);
    reasons.push(dd === 0 ? 'Same departure date' : `Departs ${dd} day${dd === 1 ? '' : 's'} ${Date.parse(b.departure_date) > Date.parse(a.departure_date) ? 'later' : 'earlier'}`);
    const shared = (parse(b.ports_of_call) || []).filter(p => callsA.has(p));
    if (shared.length) { score += shared.length * 5; reasons.push(`Shared ports: ${shared.join(', ')}`); }
    return { sailing: b, score: Math.round(score), reasons, diffs, sharedPorts: shared };
  }).sort((x, y) => y.score - x.score).slice(0, limit);
}

// ----------------------------------------------------------- price helpers
// Per-person price for the whole cruise, when it can be derived from how the price was quoted.
export function perPersonCruise(o, nights) {
  switch (o.price_basis) {
    case 'per_person': return { cents: o.price_cents, computed: false };
    case 'per_person_per_day': return { cents: o.price_cents * nights, computed: true, how: `× ${nights} days` };
    case 'per_cabin': return o.occupancy ? { cents: Math.round(o.price_cents / o.occupancy), computed: true, how: `÷ ${o.occupancy} guests` } : null;
    default: return null;   // per device / per booking can't be turned into per person
  }
}
export function perDay(o, nights) {
  switch (o.price_basis) {
    case 'per_person_per_day': case 'per_device_per_day': return { cents: o.price_cents, computed: false };
    case 'per_person': case 'per_device': return { cents: Math.round(o.price_cents / nights), computed: true, how: `÷ ${nights} days` };
    default: return null;
  }
}

function attrDiff(items) {
  const keys = new Set(items.flatMap(i => Object.keys(i.attributes || {})));
  const out = [];
  for (const k of keys) {
    const vals = items.map(i => (i.attributes && k in i.attributes ? i.attributes[k] : undefined));
    const known = vals.filter(v => v !== undefined && v !== null);
    if (known.length < vals.length) out.push({ key: k, kind: 'unknown', values: vals });
    else if (new Set(known.map(v => JSON.stringify(v))).size > 1) out.push({ key: k, kind: 'differs', values: vals });
  }
  return out;
}

// ----------------------------------------------------------- the comparison
const rowKeyOf = (c, mode) => (c.compare_key === 'lowest.advertised' ? c.compare_key
  : c.family === 'other' ? null : mode === 'strict' ? c.compare_key : c.family);
export function compareSailings(ids, { mode = 'family' } = {}) {
  const sailings = ids.map(sailingSummary).filter(Boolean);
  const cats = new Map(), adds = new Map();
  for (const s of sailings) {
    cats.set(s.id, latestBySeries(s.id, 'stateroom'));
    adds.set(s.id, latestBySeries(s.id, 'addon'));
  }

  // --- staterooms
  const rowKeys = new Map();   // key -> { label, family, order }
  // Only categories this ship's class offers (catalog entries without a class list are fleet-wide).
  const catalogFor = s => all('SELECT * FROM stateroom_categories WHERE cruise_line_id = ? ORDER BY rank', [s.cruise_line_id])
    .filter(c => !c.ship_classes || !s.ship_class || (parse(c.ship_classes) || []).includes(s.ship_class));
  for (const s of sailings) for (const c of catalogFor(s)) {
    const advertised = c.compare_key === 'lowest.advertised';   // same definition on every line: the site's "from" price
    if (c.family === 'other' && !advertised) continue;
    const key = rowKeyOf(c, mode);
    if (!key) continue;
    const order = advertised ? 0 : { inside: 1, oceanview: 2, balcony: 3, suite: 4 }[c.family] * 1000 + (mode === 'strict' ? c.rank : 0);
    const label = advertised || mode === 'strict' ? KEY_LABEL[key] || key : FAMILY_LABEL[c.family];
    const r = rowKeys.get(key);
    if (!r || order < r.order) rowKeys.set(key, { key, label, family: c.family, order });
  }
  const staterooms = [...rowKeys.values()].sort((a, b) => a.order - b.order).map(row => {
    const cells = sailings.map(s => {
      const lineCats = catalogFor(s).filter(c => rowKeyOf(c, mode) === row.key);
      const prices = cats.get(s.id).filter(p => rowKeyOf({ compare_key: p.cat_key, family: p.family }, mode) === row.key)
        .map(p => ({ ...p, pp: perPersonCruise(p, s.nights) })).filter(p => p.pp);
      prices.sort((a, b) => a.pp.cents - b.pp.cents);
      const best = prices[0] || null;
      return { sailing: s, categories: lineCats, best, perNight: best ? Math.round(best.pp.cents / s.nights) : null,
        inclusions: best ? parse(best.fare_inclusions) || [] : [], others: prices.slice(1) };
    });
    // Spell out definitional differences inside the row.
    const notes = [];
    const keysByLine = cells.map(c => new Set(c.categories.map(x => x.compare_key)));
    if (mode === 'family' && cells.length > 1) {
      // Only flag kinds of room that actually have a price here, so the warnings stay about the figures shown.
      const allKeys = new Set(cells.flatMap(c => [c.best, ...c.others].filter(Boolean).map(x => x.cat_key)).filter(Boolean));
      for (const k of allKeys) {
        const missing = cells.filter((c, i) => !keysByLine[i].has(k)).map(c => c.sailing.line_short);
        const has = cells.filter((c, i) => keysByLine[i].has(k));
        if (missing.length && has.length) {
          const names = [...new Set(has.flatMap(c => c.categories.filter(x => x.compare_key === k).map(x => `${c.sailing.line_short} ${x.name}`)))];
          notes.push(`${names.join(', ')} (${KEY_LABEL[k] || k}) — no direct equivalent on ${[...new Set(missing)].join(', ')} for this ship.`);
        }
      }
    }
    for (const c of cells) if (c.best && c.best.cat_key && mode === 'family') {
      const peers = cells.filter(o => o !== c && o.best);
      for (const o of peers) if (o.best.cat_key !== c.best.cat_key && o.sailing.line_code !== c.sailing.line_code) {
        const n = `Lowest prices are for different kinds of room: ${c.sailing.line_short} ${c.best.category_name} vs ${o.sailing.line_short} ${o.best.category_name}.`;
        if (!notes.some(x => x.includes(c.best.category_name) && x.includes(o.best.category_name))) notes.push(n);
      }
    }
    if (row.key === 'lowest.advertised' && cells.filter(c => c.best).length > 1)
      notes.push('Each line’s advertised “from” price may be for a different kind of stateroom and a different sail date; use it as a headline, not a like-for-like comparison.');
    const incl = cells.map(c => c.inclusions);
    if (cells.filter(c => c.best).length > 1 && new Set(incl.map(i => [...i].sort().join())).size > 1)
      notes.push('The fares include different things (see “Fare includes”), so the prices are not like for like; the inclusion-adjusted estimate adds what one fare lacks, where its price is recorded.');
    return { ...row, cells, notes };
  });

  // --- inclusion-adjusted estimate (per person, whole cruise)
  for (const row of staterooms) {
    const union = new Set(row.cells.flatMap(c => c.inclusions));
    for (const c of row.cells) {
      if (!c.best || !union.size) continue;
      const missing = [...union].filter(i => !c.inclusions.includes(i));
      let total = c.best.pp.cents;
      const parts = [], gaps = [];
      for (const inc of missing) {
        const keys = INCLUSION_TO_ADDON[inc];
        const conv = a => perPersonCruise(a, c.sailing.nights) || perPersonCruise(
          { ...a, price_basis: { per_device_per_day: 'per_person_per_day', per_device: 'per_person' }[a.price_basis] }, c.sailing.nights);
        const hit = keys && adds.get(c.sailing.id).find(a => keys.includes(a.addon_key) && conv(a));
        if (!hit) { gaps.push(INCLUSION_LABEL[inc] || inc); continue; }
        const v = conv(hit);
        if (hit.price_basis.startsWith('per_device')) v.how = `${v.how || ''}, assuming one device per person`.replace(/^, /, '');
        total += v.cents; parts.push({ label: hit.addon_name, cents: v.cents, how: v.how });
      }
      c.adjusted = missing.length ? { total: gaps.length ? null : total, parts, gaps } : { total, parts: [], gaps: [] };
    }
  }

  // --- add-ons, paired by compare_key only
  const addonRows = new Map();
  for (const s of sailings) for (const a of adds.get(s.id)) {
    if (a.product_type === 'excursion') continue;
    const key = a.addon_key ? `k:${a.addon_key}` : `u:${s.cruise_line_id}:${a.addon_product_id}`;
    if (!addonRows.has(key)) addonRows.set(key, { key, compare_key: a.addon_key, type: a.product_type,
      label: a.addon_key ? KEY_LABEL[a.addon_key] || a.addon_key : a.addon_name, cells: new Map() });
    const cellList = addonRows.get(key).cells;
    if (!cellList.has(s.id)) cellList.set(s.id, []);
    cellList.get(s.id).push({ ...a, pd: perDay(a, s.nights), pp: perPersonCruise(a, s.nights),
      attributes: parse(one('SELECT attributes FROM addon_products WHERE id = ?', [a.addon_product_id]).attributes) });
  }
  const addons = [...addonRows.values()].map(r => {
    const cells = sailings.map(s => ({ sailing: s, items: r.cells.get(s.id) || [] }));
    const present = cells.filter(c => c.items.length);
    const paired = present.length > 1;
    const diffs = paired ? attrDiff(present.map(c => c.items[0])) : [];
    const names = new Set(present.map(c => c.items[0].addon_name));
    return { ...r, cells, paired, diffs, sameName: names.size === 1 && paired };
  }).sort((a, b) => a.type.localeCompare(b.type) || (b.paired - a.paired));

  // --- excursions, grouped by shared port; tours are similar at best, never identical
  const excursions = [];
  const byPort = new Map();
  for (const s of sailings) for (const a of adds.get(s.id).filter(x => x.product_type === 'excursion')) {
    const port = a.addon_port_id ? one('SELECT name FROM ports WHERE id = ?', [a.addon_port_id]).name : 'Port not recorded';
    if (!byPort.has(port)) byPort.set(port, new Map());
    const m = byPort.get(port);
    if (!m.has(s.id)) m.set(s.id, []);
    const p = one('SELECT activity, duration_hours FROM addon_products WHERE id = ?', [a.addon_product_id]);
    m.get(s.id).push({ ...a, ...p });
  }
  for (const [port, m] of byPort) excursions.push({ port, cells: sailings.map(s => ({ sailing: s, items: m.get(s.id) || [] })) });

  return { sailings, mode, staterooms, addons, excursions };
}
