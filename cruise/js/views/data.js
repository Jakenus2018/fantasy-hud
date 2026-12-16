import { all, one, val, run, tx, write, now, exportBytes, importBytes, resetAll, persistNow } from '../db.js';
import { recordObservation, ADDON_TYPES, ADDON_LABEL, FAMILY_LABEL, BASIS_LABEL } from '../prices.js';
import { KEY_LABEL } from '../compare.js';
import { moduleFor } from '../catalog/index.js';
import { registerProviders } from '../providers/index.js';
import { hasSample, loadSample, removeSample } from '../sample.js';
import { h, lines, lineBadge, field, select, table, toast, dollarsToCents } from '../ui.js';
import { REGIONS } from './search.js';
import { refresh } from '../app.js';

const st = { line: null, catLine: null, catTab: 'staterooms' };

export function dataView({ query }) {
  const ls = lines();
  st.line ??= ls[0]?.id; st.catLine ??= ls[0]?.id;
  const open = query.get('add') === 'sailing';
  return h('div', {},
    h('div.page-head', {}, h('div', {}, h('h1', {}, 'Data'),
      h('div.muted', {}, 'Add sailings and prices by hand, import a spreadsheet, manage each cruise line’s catalog, and back up your database.'))),
    h('div.grid.g2', {}, addSailing(ls, open), importCsv()),
    catalog(ls),
    h('div.grid.g2.section', {}, backup(), sample()));
}

// ----------------------------------------------------------- add a sailing
function addSailing(ls, open) {
  const ships = all('SELECT id, name, ship_class FROM ships WHERE cruise_line_id = ? ORDER BY ship_class, name', [st.line]);
  const ports = all('SELECT name FROM ports ORDER BY name');
  const msg = h('div');
  return h('div.card', { style: open ? { borderColor: 'var(--acc)' } : {} }, h('h2', {}, 'Add a sailing'),
    h('form.form', { style: { marginTop: '12px' }, onsubmit: e => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target));
      try {
        if (!d.ship) throw new Error('Choose a ship.');
        if (!d.dep) throw new Error('Enter the departure date.');
        if (!(Number(d.nights) > 0)) throw new Error('Enter the number of nights.');
        const id = tx(() => {
          let pid = null;
          if (d.port?.trim()) { run('INSERT OR IGNORE INTO ports (name) VALUES (?)', [d.port.trim()]); pid = val('SELECT id FROM ports WHERE name = ?', [d.port.trim()]); }
          if (val('SELECT id FROM sailings WHERE ship_id = ? AND departure_date = ?', [Number(d.ship), d.dep])) throw new Error('That ship already has a sailing on that date.');
          const calls = (d.calls || '').split(',').map(x => x.trim()).filter(Boolean);
          return run(`INSERT INTO sailings (cruise_line_id, ship_id, departure_date, nights, departure_port_id, region, itinerary_name, ports_of_call, source, created_at)
                      VALUES (?,?,?,?,?,?,?,?, 'manual', ?)`,
          [st.line, Number(d.ship), d.dep, Number(d.nights), pid, d.region || null, d.name || null, calls.length ? JSON.stringify(calls) : null, now()]).id;
        });
        location.hash = `#/sailing/${id}`;
      } catch (err) { msg.replaceChildren(h('div.err', {}, err.message)); }
    } },
    field('Cruise line', select('line', ls.map(l => [l.id, l.name]), st.line, { onchange: e => { st.line = Number(e.target.value); refresh(); } })),
    field('Ship', h('select', { name: 'ship', required: true }, h('option', { value: '' }, 'Choose…'),
      [...new Set(ships.map(s => s.ship_class))].map(c => h('optgroup', { label: `${c || 'Other'} class` },
        ships.filter(s => s.ship_class === c).map(s => h('option', { value: s.id }, s.name)))))),
    field('Departure date', h('input', { name: 'dep', type: 'date', required: true })),
    field('Nights', h('input', { name: 'nights', type: 'number', min: 1, required: true })),
    field('Departure port', h('input', { name: 'port', list: 'portList', placeholder: 'e.g. Port Canaveral' })),
    h('datalist', { id: 'portList' }, ports.map(p => h('option', { value: p.name }))),
    field('Region', select('region', [['', '—'], ...REGIONS], '')),
    field('Itinerary name', h('input', { name: 'name', placeholder: 'As the cruise line titles it' }), { wide: true }),
    field('Ports of call', h('input', { name: 'calls', placeholder: 'Comma-separated, e.g. Cozumel, Roatán' }), { wide: true }),
    h('div.actions', {}, h('button.btn.pri', { type: 'submit' }, 'Add sailing'), msg)));
}

// ---------------------------------------------------------------- CSV import
const COLS = ['cruise_line', 'ship', 'departure_date', 'nights', 'departure_port', 'region', 'item_type', 'item', 'excursion_port',
  'fare', 'price', 'basis', 'occupancy', 'taxes_included', 'currency', 'observed_at', 'source_note', 'source_url'];
const TEMPLATE = COLS.join(',') + '\n' +
  'Royal Caribbean,Wonder of the Seas,2027-03-14,7,Port Canaveral,Caribbean,stateroom,Balcony,,Standard fare,1234.00,per_person,2,no,USD,2026-12-01,royalcaribbean.com quote,\n' +
  'Celebrity,Celebrity Beyond,2027-03-13,7,Fort Lauderdale,Caribbean,stateroom,Veranda,,All Included,1499.00,per_person,2,no,USD,2026-12-01,celebritycruises.com quote,\n' +
  'Celebrity,Celebrity Beyond,2027-03-13,7,,,beverage,Premium Beverage Package,,,99.00,per_person_per_day,,,USD,2026-12-01,cruise planner,\n';

export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}

export function importRows(text) {
  const rows = parseCsv(text);
  if (!rows.length) throw new Error('The file is empty.');
  const head = rows[0].map(x => x.trim().toLowerCase());
  const missing = ['cruise_line', 'ship', 'departure_date', 'item_type', 'item', 'price'].filter(c => !head.includes(c));
  if (missing.length) throw new Error(`Missing column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}.`);
  const ls = all('SELECT * FROM cruise_lines');
  const results = { ok: 0, errors: [] };
  rows.slice(1).forEach((r, i) => {
    const d = Object.fromEntries(head.map((k, j) => [k, (r[j] || '').trim()]));
    const line = ls.find(l => [l.code, l.name, l.short_name].some(x => x.toLowerCase() === d.cruise_line.toLowerCase()));
    try {
      if (!line) throw new Error(`Unknown cruise line "${d.cruise_line}".`);
      tx(() => {
        const ship = one('SELECT id FROM ships WHERE cruise_line_id = ? AND lower(name) = lower(?)', [line.id, d.ship]);
        if (!ship) throw new Error(`"${d.ship}" is not a ${line.short_name} ship in the catalog.`);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d.departure_date)) throw new Error('departure_date must be YYYY-MM-DD.');
        let sid = val('SELECT id FROM sailings WHERE ship_id = ? AND departure_date = ?', [ship.id, d.departure_date]);
        if (!sid) {
          if (!(Number(d.nights) > 0)) throw new Error('New sailing needs nights.');
          let pid = null;
          if (d.departure_port) { run('INSERT OR IGNORE INTO ports (name) VALUES (?)', [d.departure_port]); pid = val('SELECT id FROM ports WHERE name = ?', [d.departure_port]); }
          sid = run(`INSERT INTO sailings (cruise_line_id, ship_id, departure_date, nights, departure_port_id, region, source, created_at)
                     VALUES (?,?,?,?,?,?, 'manual', ?)`, [line.id, ship.id, d.departure_date, Number(d.nights), pid, d.region || null, now()]).id;
        }
        const cents = dollarsToCents(d.price);
        if (cents == null) throw new Error('price is not a number.');
        const basis = d.basis || (d.item_type === 'stateroom' ? 'per_person' : '');
        if (basis && !BASIS_LABEL[basis]) throw new Error(`basis must be one of ${Object.keys(BASIS_LABEL).join(', ')}.`);
        const o = { sailing_id: sid, price_cents: cents, currency: (d.currency || 'USD').toUpperCase(), source_kind: 'import',
          observed_at: d.observed_at ? new Date(d.observed_at.length === 10 ? d.observed_at + 'T12:00:00' : d.observed_at).toISOString() : undefined,
          source_detail: d.source_note || 'Imported from CSV', source_url: d.source_url || null };
        if (d.item_type === 'stateroom') {
          const cat = one('SELECT id FROM stateroom_categories WHERE cruise_line_id = ? AND (lower(name) = lower(?) OR code = ?)', [line.id, d.item, d.item]);
          if (!cat) throw new Error(`"${d.item}" is not a ${line.short_name} stateroom category. Add it to the ${line.short_name} catalog first.`);
          let fare = null;
          if (d.fare) {
            fare = val('SELECT id FROM fare_types WHERE cruise_line_id = ? AND (lower(name) = lower(?) OR code = ?)', [line.id, d.fare, d.fare.toUpperCase()]);
            if (!fare) {
              const rule = moduleFor(line.code)?.FARE_RULES?.find(([re]) => re.test(d.fare) && re.source !== '.*');
              fare = rule && val('SELECT id FROM fare_types WHERE cruise_line_id = ? AND code = ?', [line.id, rule[1]]);
            }
            if (!fare) throw new Error(`"${d.fare}" is not a ${line.short_name} fare type.`);
          }
          Object.assign(o, { subject_type: 'stateroom', stateroom_category_id: cat.id, fare_type_id: fare, price_basis: basis,
            occupancy: d.occupancy ? Number(d.occupancy) : null,
            taxes_included: /^(y|yes|true|1)$/i.test(d.taxes_included) ? 1 : /^(n|no|false|0)$/i.test(d.taxes_included) ? 0 : null });
        } else if (ADDON_TYPES.includes(d.item_type)) {
          let portId = null;
          if (d.item_type === 'excursion') {
            if (!d.excursion_port) throw new Error('Excursions need excursion_port.');
            run('INSERT OR IGNORE INTO ports (name) VALUES (?)', [d.excursion_port]); portId = val('SELECT id FROM ports WHERE name = ?', [d.excursion_port]);
          }
          const pid = val('SELECT id FROM addon_products WHERE cruise_line_id = ? AND product_type = ? AND lower(name) = lower(?) AND port_id IS ?',
            [line.id, d.item_type, d.item, portId]) ||
            run(`INSERT INTO addon_products (cruise_line_id, product_type, name, default_basis, port_id, source) VALUES (?,?,?,?,?, 'manual')`,
              [line.id, d.item_type, d.item, basis || 'per_person', portId]).id;
          Object.assign(o, { subject_type: 'addon', addon_product_id: pid,
            price_basis: basis || val('SELECT default_basis FROM addon_products WHERE id = ?', [pid]) || 'per_person' });
        } else throw new Error(`item_type must be stateroom or one of ${ADDON_TYPES.join(', ')}.`);
        recordObservation(o, { inTx: true });
      });
      results.ok++;
    } catch (e) { results.errors.push(`Row ${i + 2}: ${e.message}`); }
  });
  return results;
}

function importCsv() {
  const out = h('div');
  return h('div.card', {}, h('h2', {}, 'Import prices (CSV)'),
    h('p.muted', {}, 'One price per row. The cruise line column decides which catalog each row is checked against: a Celebrity row must name a Celebrity ship and a Celebrity category, and so on. Rows that don’t match are reported, not guessed.'),
    h('div.toolbar', {},
      h('label.btn', {}, 'Choose CSV file…', h('input', { type: 'file', accept: '.csv,text/csv', hidden: true, onchange: async e => {
        const f = e.target.files[0]; if (!f) return;
        try {
          const r = importRows(await f.text());
          out.replaceChildren(h('div.ok', {}, `${r.ok} price${r.ok === 1 ? '' : 's'} imported.`),
            r.errors.length ? h('div.err', {}, `${r.errors.length} row${r.errors.length === 1 ? '' : 's'} skipped:`, h('ul', {}, r.errors.slice(0, 30).map(x => h('li', {}, x)))) : null);
          toast(`${r.ok} prices imported.`);
        } catch (err) { out.replaceChildren(h('div.err', {}, err.message)); }
        e.target.value = '';
      } })),
      h('button.btn.ghost', { onclick: () => download('cruiseradar-import-template.csv', TEMPLATE, 'text/csv') }, 'Download template')),
    h('div.sub', { style: { marginTop: '8px' } }, 'Columns: ', COLS.join(', '), '. item_type is stateroom, ', ADDON_TYPES.join(', '), '.'),
    out);
}

// ------------------------------------------------------------------ catalog
function catalog(ls) {
  const lid = st.catLine;
  const line = ls.find(l => l.id === lid);
  const tabs = [['staterooms', 'Stateroom categories'], ['ships', 'Ships'], ['fares', 'Fare types'], ['addons', 'Packages'], ['promos', 'Promotions']];
  let body;
  if (st.catTab === 'staterooms') {
    const cats = all('SELECT * FROM stateroom_categories WHERE cruise_line_id = ? ORDER BY rank, name', [lid]);
    const msg = h('div');
    body = [table(['Category', 'Type', 'Tier', 'Compared as', 'Ships', 'Source', ''], cats.map(c => h('tr', {},
      h('td', {}, h('b', {}, c.name), c.code ? h('span.sub', {}, ` ${c.code}`) : null, c.description ? h('div.sub', {}, c.description) : null,
        c.inclusions ? h('div.sub', {}, 'Includes: ' + JSON.parse(c.inclusions).join(', ')) : null),
      h('td', {}, FAMILY_LABEL[c.family]), h('td', {}, c.tier || '—'),
      h('td.sub', {}, c.compare_key ? KEY_LABEL[c.compare_key] || c.compare_key : 'Not paired'),
      h('td.sub', {}, c.ship_classes ? JSON.parse(c.ship_classes).join(', ') + ' class' : 'Fleet-wide'),
      h('td', {}, h(`span.tag.${c.source === 'reference' ? 'manual' : c.source}`, {}, c.source.toUpperCase())),
      h('td', {}, c.source !== 'reference' && !val('SELECT count(*) FROM price_observations WHERE stateroom_category_id = ?', [c.id])
        ? h('button.btn.sm.ghost', { onclick: () => { write('DELETE FROM stateroom_categories WHERE id = ?', [c.id]); refresh(); } }, 'Delete') : null)))),
    h('form.form', { style: { marginTop: '12px' }, onsubmit: e => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target));
      try {
        if (!d.name.trim()) throw new Error('Enter the category name.');
        write(`INSERT INTO stateroom_categories (cruise_line_id, code, name, family, tier, compare_key, rank, description, source)
               VALUES (?,?,?,?,?,?,?,?, 'manual')`, [lid, d.code || null, d.name.trim(), d.family, d.tier || null, d.key || null,
          Number(d.rank) || 500, d.desc || null]);
        toast(`Added to ${line.short_name}.`); refresh();
      } catch (err) { msg.replaceChildren(h('div.err', {}, /UNIQUE/.test(err.message) ? `${line.short_name} already has that category.` : err.message)); }
    } },
    h('h3', { style: { gridColumn: '1/-1' } }, `Add a ${line.short_name} category`),
    field('Name', h('input', { name: 'name', placeholder: 'As the cruise line names it' })),
    field('Code (optional)', h('input', { name: 'code' })),
    field('Type', select('family', Object.entries(FAMILY_LABEL), 'suite')),
    field('Tier (optional)', h('input', { name: 'tier', placeholder: line.code === 'CEL' ? 'e.g. The Retreat' : 'e.g. Royal Suite Class' })),
    field('Compared as', select('key', [['', 'Not paired with other lines'], ...Object.entries(KEY_LABEL).filter(([k]) => /^(inside|oceanview|balcony|suite)\./.test(k))], ''),
      { hint: 'Only pick a class if it really is the same kind of room.' }),
    field('Sort order', h('input', { name: 'rank', type: 'number', value: 500 })),
    field('Description', h('input', { name: 'desc' }), { wide: true }),
    h('div.actions', {}, h('button.btn.pri', { type: 'submit' }, 'Add category'), msg))];
  } else if (st.catTab === 'ships') {
    const ships = all('SELECT s.*, (SELECT count(*) FROM sailings WHERE ship_id = s.id) AS n FROM ships s WHERE cruise_line_id = ? ORDER BY ship_class, name', [lid]);
    const msg = h('div');
    body = [table(['Ship', 'Class', 'Entered service', 'Sailings', 'Source'], ships.map(s => h('tr', {},
      h('td', {}, s.name), h('td', {}, s.ship_class || '—'), h('td.num', {}, s.year_entered_service || '—'), h('td.num', {}, s.n),
      h('td', {}, h(`span.tag.${s.source === 'reference' ? 'manual' : s.source}`, {}, s.source.toUpperCase()))))),
    h('form.form', { style: { marginTop: '12px' }, onsubmit: e => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target));
      try { write(`INSERT INTO ships (cruise_line_id, name, ship_class, year_entered_service, source) VALUES (?,?,?,?, 'manual')`,
        [lid, d.name.trim(), d.cls || null, Number(d.year) || null]); refresh(); }
      catch (err) { msg.replaceChildren(h('div.err', {}, /UNIQUE/.test(err.message) ? 'That ship is already listed.' : err.message)); }
    } },
    h('h3', { style: { gridColumn: '1/-1' } }, `Add a ${line.short_name} ship`),
    field('Name', h('input', { name: 'name', required: true })), field('Class', h('input', { name: 'cls' })),
    field('Year', h('input', { name: 'year', type: 'number' })), h('div.actions', {}, h('button.btn.pri', { type: 'submit' }, 'Add ship'), msg))];
  } else if (st.catTab === 'fares') {
    body = table(['Fare', 'Code', 'Refundable', 'Includes', 'Description'], all('SELECT * FROM fare_types WHERE cruise_line_id = ?', [lid]).map(f => h('tr', {},
      h('td', {}, h('b', {}, f.name)), h('td.mono', {}, f.code), h('td', {}, f.refundable == null ? 'varies' : f.refundable ? 'yes' : 'no'),
      h('td.sub', {}, JSON.parse(f.inclusions || '[]').join(', ') || 'nothing bundled'), h('td.sub', {}, f.description || ''))));
  } else if (st.catTab === 'addons') {
    body = table(['Type', 'Product', 'Usually quoted', 'Compared as', 'Recorded terms', 'Source'],
      all(`SELECT ap.*, p.name AS port FROM addon_products ap LEFT JOIN ports p ON p.id = ap.port_id WHERE cruise_line_id = ?
           ORDER BY product_type, p.name, ap.name`, [lid]).map(a => h('tr', {},
        h('td', {}, ADDON_LABEL[a.product_type]), h('td', {}, h('b', {}, a.name), a.port ? h('div.sub', {}, a.port) : null),
        h('td.sub', {}, a.default_basis ? BASIS_LABEL[a.default_basis] : '—'),
        h('td.sub', {}, a.compare_key ? KEY_LABEL[a.compare_key] || a.compare_key : 'Not paired'),
        h('td.sub', {}, a.attributes ? Object.entries(JSON.parse(a.attributes)).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v ?? 'not recorded'}`).join('; ') : '—'),
        h('td', {}, h(`span.tag.${a.source === 'reference' ? 'manual' : a.source}`, {}, a.source.toUpperCase())))));
  } else {
    body = table(['Promotion', 'Valid', 'Source'], all('SELECT * FROM promotions WHERE cruise_line_id = ? ORDER BY name', [lid]).map(p => h('tr', {},
      h('td', {}, p.name, p.description ? h('div.sub', {}, p.description) : null), h('td.sub', {}, [p.valid_from, p.valid_to].filter(Boolean).join(' – ') || '—'),
      h('td', {}, h(`span.tag.${p.source === 'reference' ? 'manual' : p.source}`, {}, p.source.toUpperCase())))),
    { empty: 'No promotions recorded. They are added when you record a price with a promotion, or by a provider feed.' });
  }
  return h('div.card.section', {},
    h('div.card-h', {}, h('h2', {}, 'Cruise line catalogs'),
      h('div.linesel', {}, ls.map(l => h('button', { class: l.id === lid ? 'on' : '', onclick: () => { st.catLine = l.id; refresh(); } },
        h('i', { style: { background: l.brand_color } }), l.name)))),
    h('p.sub', {}, `Each cruise line keeps its own catalog. Reference entries describe ${line.name}'s product structure (no prices); feeds and you can add to it.`),
    h('div.tabs2', {}, tabs.map(([k, l]) => h('button', { class: st.catTab === k ? 'on' : '', onclick: () => { st.catTab = k; refresh(); } }, l))),
    body);
}

// ------------------------------------------------------------------ backup
function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = h('a', { href: url, download: name }); document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function backup() {
  return h('div.card', {}, h('h2', {}, 'Backup'),
    h('p.muted', {}, 'Your CruiseRadar database lives in this browser. Download it as a SQLite file to keep a copy or move it to another device. Feed tokens are left out unless you include them.'),
    h('div.toolbar', {},
      h('button.btn', { onclick: async () => {
        await persistNow();
        const bytes = exportBytes({ includeSecrets: document.getElementById('incTok').checked });
        download(`cruiseradar-${new Date().toISOString().slice(0, 10)}.sqlite`, bytes, 'application/x-sqlite3');
      } }, 'Download database'),
      h('label.chk', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, h('input', { type: 'checkbox', id: 'incTok' }), 'Include feed tokens'),
      h('label.btn', {}, 'Restore from file…', h('input', { type: 'file', accept: '.sqlite,.db', hidden: true, onchange: async e => {
        const f = e.target.files[0]; if (!f) return;
        if (!confirm('Replace everything in CruiseRadar with this file?')) return;
        try { await importBytes(await f.arrayBuffer()); registerProviders(); toast('Database restored.'); refresh(); }
        catch (err) { toast(err.message, 6000); }
      } })),
      h('button.btn.ghost.danger', { onclick: async () => {
        if (!confirm('Delete every sailing, price, watchlist item and setting in CruiseRadar? This cannot be undone.')) return;
        await resetAll(); registerProviders(); toast('All data deleted.'); location.hash = '#/';
      } }, 'Delete all data')));
}
function sample() {
  const on = hasSample();
  return h('div.card', {}, h('h2', {}, 'Sample data'),
    h('p.muted', {}, 'Load a small illustrative set — two Royal Caribbean and two Celebrity sailings with made-up price histories — to try the dashboard, charts and comparisons. ',
      h('b', {}, 'These are not real prices.'), ' Every sample price is tagged SAMPLE, a banner shows while any is loaded, and it is removed in one click.'),
    on ? h('button.btn', { onclick: () => { removeSample(); toast('Sample data removed.'); refresh(); } }, 'Remove sample data')
      : h('button.btn', { onclick: () => { const n = loadSample(); toast(`${n} sample sailings loaded.`); location.hash = '#/'; } }, 'Load sample data'));
}
