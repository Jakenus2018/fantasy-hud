import { all, setting } from '../db.js';
import { SERIES_COLS, money, FAMILY_LABEL } from '../prices.js';
import { providers } from '../providers/index.js';
import { CAPABILITY_LABEL } from '../providers/provider.js';
import { h, lineSelector, selectedLine, lineBadge, sourceTag, fmtDate, table, field, select, dollarsToCents, pill, toast, lineById } from '../ui.js';
import { addToCompare } from './compare.js';
import { refresh } from '../app.js';

export const REGIONS = ['Caribbean', 'Bahamas', 'Bermuda', 'Mexico (Pacific)', 'Alaska', 'Canada & New England', 'Hawaii', 'Europe',
  'Mediterranean', 'Northern Europe', 'Transatlantic', 'Panama Canal', 'South America', 'Asia', 'Australia & New Zealand',
  'South Pacific', 'Galápagos', 'Repositioning', 'Other'];

const getQ = () => { try { return JSON.parse(setting('ui.search') || '{}'); } catch { return {}; } };

export function searchView() {
  const lid = selectedLine();
  const q = getQ();
  const where = ['1=1'], args = [];
  if (lid) { where.push('s.cruise_line_id = ?'); args.push(lid); }
  if (q.from) { where.push('s.departure_date >= ?'); args.push(q.from); }
  if (q.to) { where.push('s.departure_date <= ?'); args.push(q.to); }
  if (q.nmin) { where.push('s.nights >= ?'); args.push(Number(q.nmin)); }
  if (q.nmax) { where.push('s.nights <= ?'); args.push(Number(q.nmax)); }
  if (q.region) { where.push('s.region = ?'); args.push(q.region); }
  if (q.port) { where.push('s.departure_port_id = ?'); args.push(Number(q.port)); }
  if (q.ship) { where.push('s.ship_id = ?'); args.push(Number(q.ship)); }
  if (q.text) { where.push("(s.itinerary_name LIKE ? OR s.ports_of_call LIKE ? OR sh.name LIKE ?)"); args.push(...Array(3).fill(`%${q.text}%`)); }
  if (!q.past) where.push("s.departure_date >= date('now')");
  const fam = q.family || null;
  const part = SERIES_COLS.join(', ');
  const rows = all(`
    WITH latest AS (
      SELECT o.*, sc.family, ROW_NUMBER() OVER (PARTITION BY ${part.split(', ').map(c => 'o.' + c).join(', ')} ORDER BY o.observed_at DESC, o.id DESC) AS rn
      FROM price_observations o JOIN stateroom_categories sc ON sc.id = o.stateroom_category_id
      WHERE o.subject_type = 'stateroom' AND o.price_basis = 'per_person' ${fam ? 'AND sc.family = ?' : ''}),
    best AS (
      SELECT l.sailing_id, l.price_cents, l.currency, l.source_kind, l.is_sample, l.observed_at, sc.name AS cat, ft.name AS fare,
        ROW_NUMBER() OVER (PARTITION BY l.sailing_id ORDER BY l.price_cents) AS r
      FROM latest l JOIN stateroom_categories sc ON sc.id = l.stateroom_category_id LEFT JOIN fare_types ft ON ft.id = l.fare_type_id
      WHERE l.rn = 1)
    SELECT s.*, sh.name AS ship_name, sh.ship_class, p.name AS port_name,
      b.price_cents, b.currency, b.source_kind, b.cat, b.fare, b.observed_at,
      (SELECT count(*) FROM price_observations o WHERE o.sailing_id = s.id) AS n_obs
    FROM sailings s JOIN ships sh ON sh.id = s.ship_id LEFT JOIN ports p ON p.id = s.departure_port_id
    LEFT JOIN best b ON b.sailing_id = s.id AND b.r = 1
    WHERE ${where.join(' AND ')} ${q.max ? 'AND b.price_cents <= ?' : ''}
    ORDER BY ${{ price: 'b.price_cents IS NULL, b.price_cents', nights: 's.nights, s.departure_date' }[q.sort] || 's.departure_date, s.cruise_line_id'}
    LIMIT 300`, [...(fam ? [fam] : []), ...args, ...(q.max ? [dollarsToCents(q.max)] : [])]);

  const ships = all(`SELECT id, name, cruise_line_id FROM ships WHERE 1=1 ${lid ? 'AND cruise_line_id = ?' : ''} ORDER BY cruise_line_id, name`, lid ? [lid] : []);
  const ports = all('SELECT DISTINCT p.id, p.name FROM ports p JOIN sailings s ON s.departure_port_id = p.id ORDER BY p.name');

  const form = h('form.form', { onsubmit: e => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    d.past = e.target.past.checked ? 1 : 0;
    setting('ui.search', JSON.stringify(d)); refresh();
  } },
  field('Departing from', h('input', { type: 'date', name: 'from', value: q.from || '' })),
  field('Departing by', h('input', { type: 'date', name: 'to', value: q.to || '' })),
  field('Nights (min)', h('input', { type: 'number', name: 'nmin', min: 1, value: q.nmin || '' })),
  field('Nights (max)', h('input', { type: 'number', name: 'nmax', min: 1, value: q.nmax || '' })),
  field('Region', select('region', [['', 'Any region'], ...REGIONS], q.region)),
  field('Departure port', select('port', [['', 'Any port'], ...ports.map(p => [p.id, p.name])], q.port)),
  field('Ship', select('ship', [['', lid ? 'Any ship' : 'Any ship, any line'], ...ships.map(s => [s.id, lid ? s.name : `${lineById(s.cruise_line_id).short_name} — ${s.name}`])], q.ship)),
  field('Stateroom type', select('family', [['', 'Any (lowest fare)'], ...['inside', 'oceanview', 'balcony', 'suite'].map(f => [f, FAMILY_LABEL[f]])], q.family),
    { hint: 'Matches each line’s own categories in that family.' }),
  field('Max price / person', h('input', { name: 'max', inputmode: 'decimal', placeholder: '$', value: q.max || '' })),
  field('Itinerary, port or ship', h('input', { name: 'text', value: q.text || '', placeholder: 'e.g. Cozumel' })),
  field('Sort by', select('sort', [['date', 'Departure date'], ['price', 'Lowest price'], ['nights', 'Length']], q.sort)),
  h('label.chk', {}, h('input', { type: 'checkbox', name: 'past', checked: !!Number(q.past) }), 'Include past sailings'),
  h('div.actions', {}, h('button.btn.pri', { type: 'submit' }, 'Search'),
    h('button.btn.ghost', { type: 'button', onclick: () => { setting('ui.search', '{}'); refresh(); } }, 'Clear filters')));

  return h('div', {},
    h('div.page-head', {}, h('div', {}, h('h1', {}, 'Cruise search'),
      h('div.muted', {}, 'Searches every sailing in your CruiseRadar database; connected provider feeds can add more.')),
    h('div.toolbar', {}, lineSelector(() => { const c = getQ(); delete c.ship; setting('ui.search', JSON.stringify(c)); refresh(); }))),
    h('div.card', {}, form),
    providerSearchPanel(lid, q),
    h('div.card.section', {}, h('div.card-h', {}, h('h2', {}, `${rows.length} sailing${rows.length === 1 ? '' : 's'}`),
      h('a.btn.sm', { href: '#/data?add=sailing' }, '+ Add a sailing by hand')),
    table(['Cruise line', 'Ship', 'Departs', { label: 'Nights', cls: 'r' }, 'Itinerary', 'From',
      { label: fam ? `Lowest ${FAMILY_LABEL[fam].toLowerCase()} / person` : 'Lowest fare / person', cls: 'r' }, ''],
    rows.map(s => h('tr.click', { onclick: e => { if (!e.target.closest('button')) location.hash = `#/sailing/${s.id}`; } },
      h('td', {}, lineBadge(s.cruise_line_id), s.is_sample ? [' ', h('span.tag.sample', {}, 'SAMPLE')] : null),
      h('td', {}, s.ship_name, h('div.sub', {}, s.ship_class ? `${s.ship_class} class` : '')),
      h('td', {}, fmtDate(s.departure_date)), h('td.r.num', {}, s.nights),
      h('td', {}, s.itinerary_name || h('span.muted', {}, '—'), h('div.sub', {}, [s.region, ...(JSON.parse(s.ports_of_call || '[]'))].filter(Boolean).join(' · '))),
      h('td', {}, s.port_name || '—'),
      h('td.r.num', {}, s.price_cents != null ? [money(s.price_cents, s.currency), ' ', sourceTag(s), h('div.sub', {}, `${s.cat}${s.fare ? ' · ' + s.fare : ''}`)]
        : h('span.muted', {}, s.n_obs ? 'no matching price' : 'no prices yet')),
      h('td', {}, h('button.btn.sm', { onclick: () => { addToCompare(s.id); toast('Added to comparison.'); } }, 'Compare')))),
    { empty: 'No sailings match. Add sailings by hand (Data page), import them, or connect a provider feed.' })));
}

// Live search through each selected line's own provider. A line whose provider
// isn't connected says so; it never borrows another line's feed.
function providerSearchPanel(lid, q) {
  const list = providers().filter(p => !lid || p.lineId === lid);
  return h('div.card.section', {}, h('h3', {}, 'Live search by cruise line'),
    h('div.grid.g2', { style: { marginTop: '10px' } }, list.map(p => {
      const st = p.status();
      const cap = st.capabilities.find(c => c.capability === 'cruise_search');
      const can = p.isConfigured() && cap.availability === 'live';
      return h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' } },
        lineBadge(p.lineId, { full: true }), pill(st.connection_status),
        can ? h('button.btn.sm', { onclick: async e => {
          e.target.disabled = true;
          try {
            const ids = await p.searchCruises({ from: q.from, to: q.to, nightsMin: q.nmin, nightsMax: q.nmax, region: q.region });
            // Fetch current prices for what was found (capped, and still subject to the provider's rate limit).
            let priced = 0;
            if (p.capability('stateroom_pricing') === 'live')
              for (const id of ids.slice(0, 30)) { try { await p.collectPricing(id); priced++; } catch { /* logged as a failed job */ } }
            toast(`${p.displayName}: ${ids.length} sailing${ids.length === 1 ? '' : 's'} found; prices checked for ${priced}.`);
          } catch (err) { toast(err.message, 6000); }
          refresh();
        } }, `Search ${lineById(p.lineId).short_name} feed`)
          : h('span.sub', {}, p.isConfigured() ? `The connected feed does not offer ${CAPABILITY_LABEL.cruise_search.toLowerCase()}.`
            : 'Live search unavailable — requires authorized API access. Showing sailings you have added.'));
    })));
}
