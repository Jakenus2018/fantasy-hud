import { all, setting } from '../db.js';
import { money, BASIS_LABEL, ADDON_LABEL } from '../prices.js';
import { compareSailings, findSimilar, INCLUSION_LABEL } from '../compare.js';
import { h, lineBadge, sourceTag, fmtDate, select, toast, lineById } from '../ui.js';
import { refresh } from '../app.js';

const MAX = 4;
const getIds = () => { try { return (JSON.parse(setting('ui.compare') || '[]')).map(Number); } catch { return []; } };
const setIds = ids => setting('ui.compare', JSON.stringify([...new Set(ids)].slice(-MAX)));
export function addToCompare(...ids) { setIds([...getIds().filter(i => !ids.includes(i)), ...ids]); }

export function compareView() {
  let ids = getIds().filter(id => all('SELECT id FROM sailings WHERE id = ?', [id]).length);
  const mode = setting('ui.compare_mode') || 'family';
  const options = all(`SELECT s.id, s.cruise_line_id, sh.name AS ship, s.departure_date, s.nights FROM sailings s JOIN ships sh ON sh.id = s.ship_id
    ORDER BY s.cruise_line_id, s.departure_date`);
  const picker = h('div', { style: { minWidth: '320px' } }, h('select', { onchange: e => { if (e.target.value) { addToCompare(Number(e.target.value)); refresh(); } } },
    h('option', { value: '' }, ids.length >= MAX ? `Up to ${MAX} sailings` : '+ Add a sailing to compare…'),
    [...new Set(options.map(o => o.cruise_line_id))].map(l => h('optgroup', { label: lineById(l).name },
      options.filter(o => o.cruise_line_id === l && !ids.includes(o.id)).map(o => h('option', { value: o.id }, `${o.ship} — ${fmtDate(o.departure_date)} — ${o.nights} nights`))))));

  const head = h('div.page-head', {}, h('div', {}, h('h1', {}, 'Compare across cruise lines'),
    h('div.muted', {}, 'Every price stays labelled with its cruise line, category, fare and source. Products are paired only when they are the same kind of thing.')));

  const chips = h('div.toolbar', { style: { marginBottom: '14px' } },
    ids.map(id => {
      const o = options.find(x => x.id === id);
      return h('span.chip', {}, lineBadge(o.cruise_line_id), `${o.ship} · ${fmtDate(o.departure_date)}`,
        h('button', { 'aria-label': 'Remove', onclick: () => { setIds(ids.filter(x => x !== id)); refresh(); } }, '×'));
    }), picker,
    ids.length === 1 ? h('button.btn.sm', { onclick: () => {
      const sim = findSimilar(ids[0]).slice(0, 2);
      if (!sim.length) return toast('No similar sailing on another cruise line is in the database yet.');
      addToCompare(...sim.map(x => x.sailing.id)); refresh();
    } }, 'Suggest similar on other lines') : null,
    ids.length ? h('button.btn.sm.ghost', { onclick: () => { setIds([]); refresh(); } }, 'Clear') : null);

  if (ids.length < 2) return h('div', {}, head, chips,
    h('div.empty', {}, ids.length ? 'Add at least one more sailing — ideally a similar one on the other cruise line.' : 'Pick two to four sailings to compare, e.g. a Royal Caribbean and a Celebrity Caribbean sailing in the same week.'),
    fareStructures());

  const c = compareSailings(ids, { mode });
  const sailHead = h('tr', {}, h('th', {}, ''), c.sailings.map(s => h('th.sail', {},
    lineBadge(s.cruise_line_id, { full: true }), h('div', { style: { marginTop: '6px' } }, h('a', { href: `#/sailing/${s.id}` }, s.ship_name)),
    h('div.sub', {}, `${fmtDate(s.departure_date)} · ${s.nights} nights${s.port_name ? ' · ' + s.port_name : ''}`),
    s.region ? h('div.sub', {}, s.region) : null)));

  const stateroomRows = c.staterooms.flatMap(row => [
    h('tr', {}, h('td.rowh', {}, row.label), row.cells.map(cell => h('td', {},
      cell.best ? [
        h('div.price', {}, money(cell.best.pp.cents, cell.best.currency), ' ', sourceTag(cell.best)),
        h('div.sub', {}, 'per person', cell.best.pp.computed ? ` (computed: ${cell.best.pp.how})` : '', ` · ${money(cell.perNight, cell.best.currency)}/night`),
        h('div', {}, h('b', {}, `${cell.sailing.line_short} ${cell.best.category_name}`), cell.best.tier ? h('span.sub', {}, ` · ${cell.best.tier}`) : null),
        h('div.sub', {}, cell.best.fare_name || 'Fare not stated', cell.best.taxes_included === 0 ? ' · + taxes & fees' : cell.best.taxes_included ? ' · incl. taxes' : ''),
        cell.inclusions.length ? h('div.sub', {}, 'Fare includes: ' + cell.inclusions.map(i => INCLUSION_LABEL[i] || i).join(', ')) : null,
        cell.adjusted && cell.adjusted.parts.length + cell.adjusted.gaps.length ? h('div', { style: { marginTop: '6px', paddingTop: '6px', borderTop: '1px dashed var(--line)' } },
          h('div.sub', {}, 'Inclusion-adjusted estimate'),
          cell.adjusted.total != null ? h('div', { style: { fontFamily: 'var(--mono)', fontWeight: 600 } }, money(cell.adjusted.total, cell.best.currency)) : null,
          cell.adjusted.parts.map(p => h('div.sub', {}, `+ ${p.label} ${money(p.cents)}${p.how ? ` (${p.how})` : ''}`)),
          cell.adjusted.gaps.length ? h('div.note', {}, `Can't estimate: no recorded price for ${cell.adjusted.gaps.join(', ')}.`) : null) : null,
        h('div.sub', {}, `Seen ${fmtDate(cell.best.observed_at)}`),
      ] : h('span.muted', {}, cell.categories.length ? `No price recorded (${cell.categories.map(x => x.name).join(', ')})` : `${cell.sailing.line_short} has no equivalent category`)))),
    row.notes.length ? h('tr', {}, h('td', {}), h('td', { colspan: c.sailings.length }, row.notes.map(n => h('div.note', {}, '⚠ ', n)))) : null,
  ]);

  const addonRows = c.addons.map(r => h('tr', {},
    h('td.rowh', {}, r.label, h('div.sub', {}, ADDON_LABEL[r.type]),
      !r.compare_key ? h('div.sub', {}, 'Line-specific product — not paired') : null),
    r.cells.map(cell => h('td', {}, cell.items.length ? cell.items.map(a => h('div', { style: { marginBottom: '6px' } },
      h('b', {}, `${cell.sailing.line_short} ${a.addon_name}`),
      h('div', {}, h('span.num', { style: { fontWeight: 600 } }, money(a.price_cents, a.currency)), ' ', h('span.sub', {}, BASIS_LABEL[a.price_basis]), ' ', sourceTag(a)),
      a.pd?.computed ? h('div.sub', {}, `≈ ${money(a.pd.cents, a.currency)} per day (computed)`) : null,
      a.pp?.computed ? h('div.sub', {}, `≈ ${money(a.pp.cents, a.currency)} per person for the cruise (computed: ${a.pp.how})`) : null))
      : h('span.muted', {}, r.compare_key ? `No ${cell.sailing.line_short} price recorded` : '—'))),
  ));
  const addonNotes = c.addons.filter(r => r.paired).map(r => {
    const msgs = [];
    msgs.push(r.sameName ? `Same name on both lines, but defined by each line separately.` : 'Similar products, not identical.');
    for (const d of r.diffs) msgs.push(d.kind === 'unknown'
      ? `“${d.key.replace(/_/g, ' ')}” not recorded for ${r.cells.filter(x => x.items.length).filter((x, i) => d.values[i] === undefined || d.values[i] === null).map(x => x.sailing.line_short).join(', ')}.`
      : `“${d.key.replace(/_/g, ' ')}” differs: ${r.cells.filter(x => x.items.length).map((x, i) => `${x.sailing.line_short} ${JSON.stringify(d.values[i])}`).join(' vs ')}.`);
    return h('div', { style: { marginBottom: '6px' } }, h('b', {}, r.label, ': '), h('span.note', {}, msgs.join(' ')));
  });

  return h('div', {}, head, chips,
    h('div.toolbar', { style: { marginBottom: '12px' } }, h('span.sub', {}, 'Stateroom matching:'),
      h('div.seg', {}, [['family', 'By stateroom type'], ['strict', 'Direct equivalents only']].map(([k, l]) =>
        h('button', { class: mode === k ? 'on' : '', onclick: () => { setting('ui.compare_mode', k); refresh(); } }, l)))),
    h('div.card', {}, h('h2', {}, 'Staterooms — lowest recorded fare per person'),
      h('div.sub', { style: { marginBottom: '8px' } }, mode === 'family'
        ? 'Rows group each line’s own categories by broad type. Warnings flag where the categories or fares are not equivalent.'
        : 'Rows pair only categories defined as equivalent (e.g. a standard balcony with a standard veranda). Celebrity’s Concierge Class, AquaClass and Retreat suites have no Royal Caribbean equivalent and appear on their own rows.'),
      h('div.tw', {}, h('table.cmp', {}, h('thead', {}, sailHead), h('tbody', {}, stateroomRows)))),
    h('div.card.section', {}, h('h2', {}, 'Packages — beverage, internet, dining, spa, gratuities'),
      h('div.sub', { style: { marginBottom: '8px' } }, 'Products are paired only when they are the same kind of package; anything else stays on its own row.'),
      c.addons.length ? h('div.tw', {}, h('table.cmp', {}, h('thead', {}, sailHead.cloneNode(true)), h('tbody', {}, addonRows))) : h('div.empty', {}, 'No package prices recorded for these sailings.'),
      addonNotes.length ? h('div', { style: { marginTop: '10px' } }, addonNotes) : null),
    h('div.card.section', {}, h('h2', {}, 'Shore excursions by port'),
      h('div.sub', { style: { marginBottom: '8px' } }, 'Tours from different cruise lines are never treated as the same product, even at the same port. Compare the activity and duration.'),
      c.excursions.length ? h('div.tw', {}, h('table.cmp', {}, h('thead', {}, sailHead.cloneNode(true)), h('tbody', {}, c.excursions.map(x => h('tr', {},
        h('td.rowh', {}, x.port), x.cells.map(cell => h('td', {}, cell.items.length ? cell.items.map(a => h('div', { style: { marginBottom: '6px' } },
          h('b', {}, `${cell.sailing.line_short}: ${a.addon_name}`),
          h('div.sub', {}, [a.activity, a.duration_hours ? `${a.duration_hours} h` : null].filter(Boolean).join(' · ') || 'activity not recorded'),
          h('div', {}, h('span.num', {}, money(a.price_cents, a.currency)), ' ', h('span.sub', {}, BASIS_LABEL[a.price_basis]), ' ', sourceTag(a))))
          : h('span.muted', {}, '—')))))))) : h('div.empty', {}, 'No excursion prices recorded for these sailings.')),
    fareStructures(c.sailings.map(s => s.cruise_line_id)));
}

// Each line's fare definitions, so it's clear what a fare does and doesn't cover.
function fareStructures(lineIds) {
  const ls = all('SELECT * FROM cruise_lines WHERE is_enabled = 1 ORDER BY sort_order').filter(l => !lineIds || lineIds.includes(l.id));
  return h('div.card.section', {}, h('h2', {}, 'Fare structures by cruise line'),
    h('div.grid.g2', { style: { marginTop: '10px' } }, ls.map(l => h('div', {}, lineBadge(l, { full: true }),
      all('SELECT * FROM fare_types WHERE cruise_line_id = ? ORDER BY id', [l.id]).map(f => h('div', { style: { margin: '8px 0' } },
        h('b', {}, f.name), f.refundable === 0 ? h('span.sub', {}, ' · non-refundable deposit') : null,
        h('div.sub', {}, (JSON.parse(f.inclusions || '[]')).length ? 'Includes: ' + JSON.parse(f.inclusions).map(i => INCLUSION_LABEL[i] || i).join(', ') : 'Cruise fare only — packages and gratuities extra'),
        f.description ? h('div.sub', {}, f.description) : null))))),
    h('div.sub', { style: { marginTop: '6px' } }, 'Reference definitions; inclusions vary by market and promotion — check the fare terms for the sailing.'));
}
