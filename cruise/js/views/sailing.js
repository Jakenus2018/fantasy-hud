import { all, one, val, write, tx, run } from '../db.js';
import { latestBySeries, recordObservation, watch, money, BASIS_LABEL, ADDON_TYPES, ADDON_LABEL, FAMILY_LABEL } from '../prices.js';
import { sailingSummary, findSimilar, INCLUSION_LABEL, KEY_LABEL } from '../compare.js';
import { providerForLine } from '../providers/index.js';
import { renderChart, MAX_SERIES } from '../chart.js';
import { h, lineBadge, sourceTag, fmtDate, fmtDateTime, ago, change, table, field, select, dollarsToCents, toast, pill, lineDash } from '../ui.js';
import { addToCompare } from './compare.js';
import { refresh } from '../app.js';

const state = { addonTab: 'beverage', chartSubject: 'stateroom', chartSel: null, chartFor: null };
const parse = s => { try { return s ? JSON.parse(s) : null; } catch { return null; } };

export function sailingView({ args }) {
  const id = Number(args[0]);
  const s = sailingSummary(id);
  if (!s) return h('div.card', {}, h('h2', {}, 'Sailing not found'), h('a', { href: '#/search' }, 'Back to search'));
  if (state.chartFor !== id) Object.assign(state, { chartFor: id, chartSel: null });
  const prov = providerForLine(s.cruise_line_id);
  const calls = parse(s.ports_of_call) || [];
  const watchingSailing = val('SELECT id FROM watchlist_items WHERE sailing_id = ? AND stateroom_category_id IS NULL AND addon_product_id IS NULL', [id]);

  const head = h('div.card', {},
    h('div.card-h', {},
      h('div', {}, h('div', { style: { marginBottom: '6px' } }, lineBadge(s.cruise_line_id, { full: true }), ' ',
        s.is_sample ? h('span.tag.sample', {}, 'SAMPLE SAILING') : h(`span.tag.${s.source === 'provider' ? 'provider' : 'manual'}`, {}, s.source === 'provider' ? 'FROM FEED' : 'ADDED BY HAND')),
      h('h1', {}, s.ship_name), h('div.muted', {}, `${s.ship_class ? s.ship_class + ' class · ' : ''}${s.line_name}`)),
      h('div.toolbar', {},
        h('button.btn', { onclick: () => watchDialog({ sailing: s }) }, watchingSailing ? '★ Watching' : '☆ Watch lowest fare'),
        h('button.btn', { onclick: () => { addToCompare(id); location.hash = '#/compare'; } }, 'Compare'),
        prov && s.external_ref ? h('button.btn', { disabled: !prov.isConfigured(), title: prov.isConfigured() ? '' : `${prov.displayName} is not connected`,
          onclick: async e => { e.target.disabled = true; const r = await prov.collectSailing(id);
            toast(r.errors.length ? r.errors.join(' ') : `Collected ${r.pricing} fares and ${r.addons} add-on prices.`, 5000); refresh(); } }, 'Collect prices now') : null,
        h('button.btn.ghost.danger', { onclick: () => {
          if (!confirm(`Delete this ${s.line_short} sailing and all ${val('SELECT count(*) FROM price_observations WHERE sailing_id = ?', [id])} prices recorded for it?`)) return;
          tx(() => { run('DELETE FROM alerts WHERE observation_id IN (SELECT id FROM price_observations WHERE sailing_id = ?)', [id]);
            run('DELETE FROM price_observations WHERE sailing_id = ?', [id]); run('DELETE FROM watchlist_items WHERE sailing_id = ?', [id]);
            run('DELETE FROM sailings WHERE id = ?', [id]); });
          location.hash = '#/search';
        } }, 'Delete'))),
    h('div.grid.g4', { style: { marginTop: '6px' } },
      kv('Departs', fmtDate(s.departure_date)), kv('Length', `${s.nights} nights`),
      kv('From', s.port_name || '—'), kv('Region', s.region || '—')),
    s.itinerary_name || calls.length ? h('div', { style: { marginTop: '12px' } }, h('b', {}, s.itinerary_name || 'Itinerary'),
      calls.length ? h('div.muted', {}, 'Ports of call: ' + calls.join(' · ')) : null) : null,
    h('div.sub', { style: { marginTop: '10px' } }, s.external_ref ? `Provider reference: ${s.external_ref}. ` : s.is_sample ? 'Sample sailing — illustrative only. ' : 'Entered by hand — no provider reference, so prices for it are recorded by hand or imported. ',
      prov ? [`${prov.providerKey}: `, pill(prov.status().connection_status)] : null));

  return h('div', {}, h('div', { style: { marginBottom: '10px' } }, h('a', { href: '#/search' }, '← Search')),
    head, staterooms(s), addons(s, calls), history(s), similar(s));
}

const kv = (k, v) => h('div', {}, h('div.sub', {}, k), h('div', { style: { fontWeight: 600 } }, v));

// ------------------------------------------------------------- staterooms
function staterooms(s) {
  const rows = latestBySeries(s.id, 'stateroom');
  const priced = new Set(rows.map(r => r.stateroom_category_id));
  const catalog = all('SELECT * FROM stateroom_categories WHERE cruise_line_id = ? ORDER BY rank, name', [s.cruise_line_id]);
  const unpriced = catalog.filter(c => !priced.has(c.id) && (!c.ship_classes || (parse(c.ship_classes) || []).includes(s.ship_class)));
  const watched = new Set(all('SELECT stateroom_category_id FROM watchlist_items WHERE sailing_id = ? AND stateroom_category_id IS NOT NULL', [s.id]).map(r => r.stateroom_category_id));
  return h('div.card.section', {},
    h('div.card-h', {}, h('h2', {}, `Staterooms — ${s.line_short} categories`), h('span.sub', {}, 'Latest recorded price per category and fare')),
    table(['Category', 'Fare', { label: 'Price', cls: 'r' }, { label: 'Per night', cls: 'r' }, 'Change', { label: 'Low / high', cls: 'r' }, 'Recorded', ''],
      rows.map(r => {
        const inc = parse(r.fare_inclusions) || [];
        const pn = r.price_basis === 'per_person' ? Math.round(r.price_cents / s.nights) : null;
        return h('tr', {},
          h('td', {}, h('b', {}, r.category_name), h('div.sub', {}, [FAMILY_LABEL[r.family], r.tier].filter(Boolean).join(' · '))),
          h('td', {}, r.fare_name || h('span.muted', {}, 'not stated'), r.promo_name ? h('div.sub', {}, r.promo_name) : null,
            inc.length ? h('div.sub', {}, 'Includes: ' + inc.map(i => INCLUSION_LABEL[i] || i).join(', ')) : null),
          h('td.r.num', {}, money(r.price_cents, r.currency), ' ', sourceTag(r),
            h('div.sub', {}, `${BASIS_LABEL[r.price_basis]}${r.occupancy ? `, ${r.occupancy} guests` : ''}${r.taxes_included === 1 ? ', incl. taxes' : r.taxes_included === 0 ? ', + taxes & fees' : ''}`)),
          h('td.r.num', {}, pn != null ? money(pn, r.currency) : '—'),
          h('td', {}, change(r.price_cents, r.prev, r.currency)),
          h('td.r.num', {}, r.n > 1 ? `${money(r.low, r.currency)} / ${money(r.high, r.currency)}` : '—', h('div.sub', {}, `${r.n} observation${r.n === 1 ? '' : 's'}`)),
          h('td.sub', {}, fmtDateTime(r.observed_at), h('div', {}, ago(r.observed_at))),
          h('td', {}, h('button.btn.sm', { onclick: () => watchDialog({ sailing: s, categoryId: r.stateroom_category_id, name: r.category_name, latest: r.price_cents }) },
            watched.has(r.stateroom_category_id) ? '★' : '☆ Watch')));
      }), { empty: `No stateroom prices recorded for this sailing yet.` }),
    unpriced.length ? h('div.sub', { style: { marginTop: '8px' } }, `${s.line_short} categories with no price yet: `, unpriced.map(c => c.name).join(', ')) : null,
    h('details', { style: { marginTop: '12px' } }, h('summary.btn.sm', {}, '+ Record a stateroom price'), priceForm(s, 'stateroom')),
    observationsList(s, 'stateroom'));
}

// ---------------------------------------------------------------- add-ons
function addons(s, calls) {
  const rows = latestBySeries(s.id, 'addon').filter(r => r.product_type === state.addonTab);
  const counts = Object.fromEntries(all(`SELECT ap.product_type AS t, count(DISTINCT ap.id) AS n FROM price_observations o JOIN addon_products ap ON ap.id = o.addon_product_id
    WHERE o.sailing_id = ? GROUP BY ap.product_type`, [s.id]).map(r => [r.t, r.n]));
  return h('div.card.section', {},
    h('div.card-h', {}, h('h2', {}, `Packages & excursions — ${s.line_short} products`)),
    h('div.tabs2', { role: 'tablist' }, ADDON_TYPES.map(t => h('button', { role: 'tab', 'aria-selected': String(t === state.addonTab), class: t === state.addonTab ? 'on' : '',
      onclick: () => { state.addonTab = t; refresh(); } }, ADDON_LABEL[t], counts[t] ? ` (${counts[t]})` : ''))),
    table(['Product', state.addonTab === 'excursion' ? 'Port' : 'Compared as', { label: 'Price', cls: 'r' }, 'Change', 'Recorded', ''],
      rows.map(r => {
        const p = one('SELECT ap.*, po.name AS port FROM addon_products ap LEFT JOIN ports po ON po.id = ap.port_id WHERE ap.id = ?', [r.addon_product_id]);
        return h('tr', {},
          h('td', {}, h('b', {}, r.addon_name), p.activity ? h('div.sub', {}, `${p.activity}${p.duration_hours ? `, ${p.duration_hours} h` : ''}`) : null),
          h('td.sub', {}, state.addonTab === 'excursion' ? p.port || '—' : (p.compare_key ? KEY_LABEL[p.compare_key] || p.compare_key : 'Not paired with other lines')),
          h('td.r.num', {}, money(r.price_cents, r.currency), ' ', sourceTag(r), h('div.sub', {}, BASIS_LABEL[r.price_basis])),
          h('td', {}, change(r.price_cents, r.prev, r.currency)),
          h('td.sub', {}, fmtDateTime(r.observed_at)),
          h('td', {}, h('button.btn.sm', { onclick: () => watchDialog({ sailing: s, addonId: r.addon_product_id, name: r.addon_name, latest: r.price_cents }) }, '☆ Watch')));
      }), { empty: `No ${ADDON_LABEL[state.addonTab].toLowerCase()} prices recorded for this sailing yet.` }),
    h('details', { style: { marginTop: '12px' } }, h('summary.btn.sm', {}, `+ Record a ${ADDON_LABEL[state.addonTab].toLowerCase()} price`), priceForm(s, 'addon', calls)),
    observationsList(s, 'addon'));
}

// ------------------------------------------------------- record-price form
function priceForm(s, subject, calls = []) {
  const lid = s.cruise_line_id;
  const fares = all('SELECT * FROM fare_types WHERE cruise_line_id = ? ORDER BY id', [lid]);
  const promos = all('SELECT name FROM promotions WHERE cruise_line_id = ? ORDER BY name', [lid]);
  const msg = h('div');
  let subjectField;
  if (subject === 'stateroom') {
    const cats = all('SELECT * FROM stateroom_categories WHERE cruise_line_id = ? ORDER BY rank, name', [lid]);
    subjectField = field(`${s.line_short} stateroom category`, h('select', { name: 'cat', required: true },
      h('option', { value: '' }, 'Choose…'),
      ['inside', 'oceanview', 'balcony', 'suite', 'other'].map(f => {
        const list = cats.filter(c => c.family === f);
        return list.length ? h('optgroup', { label: FAMILY_LABEL[f] }, list.map(c => h('option', { value: c.id }, c.name + (c.tier ? ` — ${c.tier}` : '')))) : null;
      })), { hint: 'Only this cruise line’s own categories. Missing one? Add it on the Data page.' });
  } else {
    const t = state.addonTab;
    const prods = all(`SELECT ap.*, po.name AS port FROM addon_products ap LEFT JOIN ports po ON po.id = ap.port_id
      WHERE ap.cruise_line_id = ? AND ap.product_type = ? ORDER BY po.name, ap.name`, [lid, t]);
    subjectField = [
      field(`${s.line_short} ${ADDON_LABEL[t].toLowerCase()} product`, select('prod', [['', prods.length ? 'Choose…' : '—'], ...prods.map(p => [p.id, p.port ? `${p.port} — ${p.name}` : p.name]), ['new', '+ New product…']], '')),
      field('New product name', h('input', { name: 'newname', placeholder: t === 'excursion' ? 'Tour name as the cruise line lists it' : 'Name as the cruise line lists it' })),
      t === 'excursion' ? [
        field('Port', h('input', { name: 'port', list: 'callsList', placeholder: calls[0] || 'Port name' }), {}),
        h('datalist', { id: 'callsList' }, calls.map(c => h('option', { value: c }))),
        field('Activity', select('activity', [['', '—'], 'beach', 'snorkel', 'dive', 'tour', 'city', 'nature', 'adventure', 'food', 'water', 'private island', 'other'], '')),
        field('Duration (hours)', h('input', { name: 'hours', type: 'number', step: '0.5', min: 0 })),
      ] : null,
    ];
  }
  const defaultBasis = subject === 'stateroom' ? 'per_person' : '';
  const nowLocal = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
  return h('form.form', { style: { marginTop: '12px' }, onsubmit: e => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    try {
      const cents = dollarsToCents(d.price);
      if (cents == null) throw new Error('Enter the price.');
      const o = { sailing_id: s.id, subject_type: subject, price_cents: cents, currency: d.currency || 'USD',
        observed_at: d.observed ? new Date(d.observed).toISOString() : undefined, source_kind: 'manual',
        source_detail: d.note || 'Recorded by hand', source_url: d.url || null };
      tx(() => {
        if (subject === 'stateroom') {
          o.stateroom_category_id = Number(d.cat);
          o.fare_type_id = d.fare ? Number(d.fare) : null;
          o.occupancy = d.occ ? Number(d.occ) : null;
          o.taxes_included = d.taxes === 'yes' ? 1 : d.taxes === 'no' ? 0 : null;
          o.price_basis = d.basis || 'per_person';
          if (d.promo) { run('INSERT OR IGNORE INTO promotions (cruise_line_id, name, source) VALUES (?,?,\'manual\')', [lid, d.promo.trim()]);
            o.promotion_id = val('SELECT id FROM promotions WHERE cruise_line_id = ? AND name = ?', [lid, d.promo.trim()]); }
        } else {
          let pid = d.prod && d.prod !== 'new' ? Number(d.prod) : null;
          if (!pid) {
            if (!d.newname?.trim()) throw new Error('Choose a product or enter a new product name.');
            let portId = null;
            if (state.addonTab === 'excursion') {
              if (!d.port?.trim()) throw new Error('Enter the port for the excursion.');
              run('INSERT OR IGNORE INTO ports (name) VALUES (?)', [d.port.trim()]);
              portId = val('SELECT id FROM ports WHERE name = ?', [d.port.trim()]);
            }
            pid = val('SELECT id FROM addon_products WHERE cruise_line_id = ? AND product_type = ? AND lower(name) = lower(?) AND port_id IS ?',
              [lid, state.addonTab, d.newname.trim(), portId]) ||
              run(`INSERT INTO addon_products (cruise_line_id, product_type, name, default_basis, compare_key, port_id, activity, duration_hours, source)
                   VALUES (?,?,?,?,?,?,?,?, 'manual')`, [lid, state.addonTab, d.newname.trim(), d.basis || 'per_person',
                state.addonTab === 'excursion' && d.activity ? `excursion.${d.activity}` : null, portId, d.activity || null, d.hours ? Number(d.hours) : null]).id;
          }
          o.addon_product_id = pid;
          o.price_basis = d.basis || val('SELECT default_basis FROM addon_products WHERE id = ?', [pid]) || 'per_person';
        }
        recordObservation(o, { inTx: true });
      });
      toast('Price recorded.'); refresh();
    } catch (err) { msg.replaceChildren(h('div.err', {}, err.message)); }
  } },
  subjectField,
  subject === 'stateroom' ? [
    field(`${s.line_short} fare type`, select('fare', [['', 'Not stated'], ...fares.map(f => [f.id, f.name])], ''),
      { hint: s.line_code === 'CEL' ? 'Celebrity: say whether the fare was All Included or cruise only.' : 'Royal Caribbean fares are cruise-only.' }),
    field('Promotion (optional)', h('input', { name: 'promo', list: `promos-${lid}` })),
    h('datalist', { id: `promos-${lid}` }, promos.map(p => h('option', { value: p.name }))),
  ] : null,
  field('Price', h('input', { name: 'price', required: true, inputmode: 'decimal', placeholder: '$0.00' })),
  field('Quoted', select('basis', [...(subject === 'addon' ? [['', 'Product default']] : []), ...Object.entries(BASIS_LABEL)], defaultBasis)),
  subject === 'stateroom' ? [
    field('Guests in cabin', h('input', { name: 'occ', type: 'number', min: 1, max: 8, value: 2 })),
    field('Taxes & fees', select('taxes', [['', 'Not stated'], ['no', 'Not included'], ['yes', 'Included']], 'no')),
  ] : null,
  field('Currency', select('currency', ['USD', 'CAD', 'GBP', 'EUR', 'AUD'], 'USD')),
  field('Seen at', h('input', { name: 'observed', type: 'datetime-local', value: nowLocal })),
  field('Where you saw it', h('input', { name: 'note', placeholder: `e.g. ${s.line_code === 'CEL' ? 'celebritycruises.com' : 'royalcaribbean.com'} quote, travel agent` }), { wide: false }),
  field('Link (optional)', h('input', { name: 'url', type: 'url', placeholder: 'https://' })),
  h('div.actions', {}, h('button.btn.pri', { type: 'submit' }, 'Save price'), msg));
}

function observationsList(s, subject) {
  const obs = all(`SELECT o.*, sc.name AS cat, ap.name AS addon, ft.name AS fare, dp.display_name AS provider_name FROM price_observations o
    LEFT JOIN stateroom_categories sc ON sc.id = o.stateroom_category_id LEFT JOIN addon_products ap ON ap.id = o.addon_product_id
    LEFT JOIN fare_types ft ON ft.id = o.fare_type_id LEFT JOIN data_providers dp ON dp.id = o.provider_id
    WHERE o.sailing_id = ? AND o.subject_type = ? ORDER BY o.observed_at DESC LIMIT 500`, [s.id, subject]);
  if (!obs.length) return null;
  return h('details', { style: { marginTop: '10px' } }, h('summary.sub', { style: { cursor: 'pointer' } }, `All ${obs.length} recorded prices`),
    table(['Seen', 'What', 'Fare', { label: 'Price', cls: 'r' }, 'Source', ''], obs.map(o => h('tr', {},
      h('td.sub', {}, fmtDateTime(o.observed_at)), h('td', {}, o.cat || o.addon), h('td.sub', {}, o.fare || '—'),
      h('td.r.num', {}, money(o.price_cents, o.currency), h('div.sub', {}, BASIS_LABEL[o.price_basis])),
      h('td.sub', {}, sourceTag(o), ' ', o.provider_name || o.source_detail || '', o.source_url ? [' ', h('a', { href: o.source_url, target: '_blank', rel: 'noopener noreferrer' }, 'link')] : null),
      h('td', {}, h('button.btn.sm.ghost', { onclick: () => {
        tx(() => { run('DELETE FROM alerts WHERE observation_id = ?', [o.id]); run('DELETE FROM price_observations WHERE id = ?', [o.id]); }); refresh();
      } }, 'Delete'))))));
}

// ------------------------------------------------------------------ history
function history(s) {
  const obs = all(`SELECT o.*, sc.name AS cat, sc.rank, ap.name AS addon, ft.name AS fare FROM price_observations o
    LEFT JOIN stateroom_categories sc ON sc.id = o.stateroom_category_id LEFT JOIN addon_products ap ON ap.id = o.addon_product_id
    LEFT JOIN fare_types ft ON ft.id = o.fare_type_id WHERE o.sailing_id = ? AND o.subject_type = ? ORDER BY sc.rank, ap.name, o.observed_at`,
  [s.id, state.chartSubject]);
  const series = new Map();
  for (const o of obs) {
    const key = `${s.id}|${o.stateroom_category_id || 'a' + o.addon_product_id}|${o.fare_type_id}|${o.price_basis}|${o.occupancy}`;
    if (!series.has(key)) series.set(key, { key, line: s.line_short, dash: lineDash(s.cruise_line_id), currency: o.currency,
      label: `${o.cat || o.addon}${o.fare ? ' · ' + o.fare : ''}${o.price_basis !== 'per_person' ? ' · ' + BASIS_LABEL[o.price_basis] : ''}`, points: [] });
    series.get(key).points.push({ t: Date.parse(o.observed_at), v: o.price_cents, sample: !!o.is_sample, source: o.source_detail });
  }
  const list = [...series.values()];
  if (!state.chartSel) state.chartSel = new Set(list.slice(0, 4).map(x => x.key));
  const shown = list.filter(x => state.chartSel.has(x.key));
  const host = h('div');
  requestAnimationFrame(() => renderChart(host, shown, { title: `${s.line_short} ${s.ship_name} price history` }));
  return h('div.card.section', {},
    h('div.card-h', {}, h('h2', {}, 'Price history'),
      h('div.seg', {}, [['stateroom', 'Staterooms'], ['addon', 'Packages & excursions']].map(([k, l]) =>
        h('button', { class: state.chartSubject === k ? 'on' : '', onclick: () => { state.chartSubject = k; state.chartSel = null; refresh(); } }, l)))),
    list.length > 1 ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '4px 14px', marginBottom: '10px' } }, list.map(x =>
      h('label.chk', { style: { display: 'flex', gap: '6px', alignItems: 'center', fontSize: '12px' } },
        h('input', { type: 'checkbox', checked: state.chartSel.has(x.key), onchange: e => {
          if (e.target.checked) { if (state.chartSel.size >= MAX_SERIES) { e.target.checked = false; toast(`Up to ${MAX_SERIES} lines at once.`); return; } state.chartSel.add(x.key); }
          else state.chartSel.delete(x.key);
          refresh();
        } }), x.label))) : null,
    host);
}

// ------------------------------------------------------------------ similar
function similar(s) {
  const list = findSimilar(s.id);
  return h('div.card.section', {},
    h('div.card-h', {}, h('h2', {}, 'Similar sailings on other cruise lines'),
      h('span.sub', {}, 'Within 30 days and 2 nights; region, departure port and shared ports raise the match.')),
    table(['Cruise line', 'Sailing', 'Why it’s similar', 'Differences', ''], list.map(x => h('tr', {},
      h('td', {}, lineBadge(x.sailing.cruise_line_id)),
      h('td', {}, h('a', { href: `#/sailing/${x.sailing.id}` }, x.sailing.ship_name), h('div.sub', {}, `${fmtDate(x.sailing.departure_date)} · ${x.sailing.nights} nights`)),
      h('td.sub', {}, x.reasons.join(' · ')), h('td.sub', {}, x.diffs.join(' · ') || '—'),
      h('td', {}, h('button.btn.sm', { onclick: () => { addToCompare(s.id, x.sailing.id); location.hash = '#/compare'; } }, 'Compare')))),
    { empty: 'No sailings on another cruise line within a month and two nights of this one are in the database yet.' }));
}

// ------------------------------------------------------------ watch dialog
function watchDialog({ sailing, categoryId = null, addonId = null, name, latest }) {
  const ex = one('SELECT * FROM watchlist_items WHERE sailing_id = ? AND stateroom_category_id IS ? AND addon_product_id IS ?', [sailing.id, categoryId, addonId]);
  const dlg = h('dialog', {},
    h('form', { method: 'dialog', class: 'form', onsubmit: e => {
      const d = Object.fromEntries(new FormData(e.target));
      if (e.submitter?.value === 'remove') { write('DELETE FROM watchlist_items WHERE id = ?', [ex.id]); }
      else if (e.submitter?.value === 'save') watch({ sailing_id: sailing.id, stateroom_category_id: categoryId, addon_product_id: addonId,
        target_price_cents: dollarsToCents(d.target), alert_drop_pct: Number(d.pct) || 0, notes: d.notes || null });
      refresh();
    } },
    h('h2.wide', { style: { gridColumn: '1/-1' } }, 'Watch ', name || 'lowest stateroom fare'),
    h('div.wide.muted', { style: { gridColumn: '1/-1' } }, lineBadge(sailing.cruise_line_id), ` ${sailing.ship_name} · ${fmtDate(sailing.departure_date)}`,
      latest != null ? ` · latest ${money(latest)}` : ''),
    field('Alert when price is at or below', h('input', { name: 'target', inputmode: 'decimal', placeholder: '$ (optional)', value: ex?.target_price_cents != null ? (ex.target_price_cents / 100).toFixed(2) : '' })),
    field('Alert on a drop of at least (%)', h('input', { name: 'pct', type: 'number', step: '0.5', min: 0, value: ex?.alert_drop_pct ?? 5 })),
    field('Notes', h('input', { name: 'notes', value: ex?.notes || '' }), { wide: true }),
    h('div.actions', {}, h('button.btn.pri', { value: 'save' }, ex ? 'Update' : 'Watch'),
      ex ? h('button.btn.danger', { value: 'remove' }, 'Stop watching') : null, h('button.btn.ghost', { value: 'cancel' }, 'Cancel'))));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.appendChild(dlg); dlg.showModal();
}
