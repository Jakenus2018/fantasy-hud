// Optional sample data, for trying the app before any real prices are recorded.
//
// Everything here is ILLUSTRATIVE, NOT REAL PRICING. Each sample sailing and
// price is stored with source 'sample' / is_sample = 1, shown with a SAMPLE tag
// wherever it appears, announced by a banner while any of it exists, and
// removed in one step. It is never loaded unless the user asks for it.
import { all, one, val, run, tx, now } from './db.js';
import { recordObservation } from './prices.js';

export const hasSample = () => val('SELECT count(*) FROM sailings WHERE is_sample = 1') > 0;

export function removeSample() {
  tx(() => {
    run('DELETE FROM alerts WHERE observation_id IN (SELECT id FROM price_observations WHERE is_sample = 1)');
    run('DELETE FROM price_observations WHERE is_sample = 1');
    run('DELETE FROM watchlist_items WHERE sailing_id IN (SELECT id FROM sailings WHERE is_sample = 1)');
    run('DELETE FROM sailings WHERE is_sample = 1');
    run("DELETE FROM addon_products WHERE source = 'sample'");
  });
}

// deterministic pseudo-random walk so the sample looks the same every time
function rng(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

const SAILINGS = [
  { line: 'RCI', ship: 'Utopia of the Seas', dep: '2027-03-12', nights: 3, port: 'Port Canaveral', region: 'Bahamas',
    name: '3 Night Bahamas Getaway (sample)', calls: ['Nassau', 'Perfect Day at CocoCay'], base: 52000 },
  { line: 'RCI', ship: 'Wonder of the Seas', dep: '2027-03-14', nights: 7, port: 'Port Canaveral', region: 'Caribbean',
    name: '7 Night Eastern Caribbean (sample)', calls: ['Philipsburg', 'Charlotte Amalie', 'Perfect Day at CocoCay'], base: 98000 },
  { line: 'CEL', ship: 'Celebrity Beyond', dep: '2027-03-13', nights: 7, port: 'Fort Lauderdale', region: 'Caribbean',
    name: '7 Night Eastern Caribbean (sample)', calls: ['Philipsburg', 'Charlotte Amalie', 'Puerto Plata'], base: 112000 },
  { line: 'CEL', ship: 'Celebrity Apex', dep: '2027-03-21', nights: 6, port: 'Fort Lauderdale', region: 'Caribbean',
    name: '6 Night Western Caribbean (sample)', calls: ['Cozumel', 'Costa Maya', 'Key West'], base: 89000 },
];
const CATS = {
  RCI: [['Interior', 1], ['Ocean View', 1.18], ['Balcony', 1.42], ['Junior Suite', 2.3], ['Grand Suite', 3.4]],
  CEL: [['Inside', 1], ['Ocean View', 1.15], ['Veranda', 1.35], ['Concierge Class', 1.62], ['AquaClass', 1.85], ['Sky Suite', 3.1]],
};
const ADD = {
  RCI: [['Deluxe Beverage Package', 'per_person_per_day', 8900], ['Refreshment Package', 'per_person_per_day', 4200],
    ['Surf (Wi-Fi)', 'per_device_per_day', 1700], ['Surf + Stream (Wi-Fi)', 'per_device_per_day', 2300],
    ['Unlimited Dining Package', 'per_person_per_day', 5000], ['Thermal Suite pass', 'per_person', 9900],
    ['Prepaid gratuities', 'per_person_per_day', 1850]],
  CEL: [['Classic Beverage Package', 'per_person_per_day', 7900], ['Premium Beverage Package', 'per_person_per_day', 9900],
    ['Basic Wi-Fi', 'per_device_per_day', 1700], ['Premium Wi-Fi', 'per_device_per_day', 2600],
    ['Specialty Dining Package', 'per_person', 15900], ['SEA Thermal Suite / Persian Garden pass', 'per_person', 19900],
    ['Prepaid gratuities', 'per_person_per_day', 1850]],
};
const EXC = {
  Philipsburg: [['RCI', 'Sample: Beach break and snorkel', 'snorkel', 4, 7900], ['CEL', 'Sample: Island highlights and beach', 'beach', 4.5, 8900]],
  'Charlotte Amalie': [['RCI', 'Sample: Magens Bay beach shuttle', 'beach', 3.5, 5500], ['CEL', 'Sample: Catamaran snorkel', 'snorkel', 4, 9900]],
};

export function loadSample() {
  if (hasSample()) return;
  const r = rng(42), DAY = 864e5, start = Date.now() - 75 * DAY;
  tx(() => {
    for (const s of SAILINGS) {
      const lid = val('SELECT id FROM cruise_lines WHERE code = ?', [s.line]);
      const ship = val('SELECT id FROM ships WHERE cruise_line_id = ? AND name = ?', [lid, s.ship]);
      if (!ship) continue;
      run('INSERT OR IGNORE INTO ports (name) VALUES (?)', [s.port]);
      const port = val('SELECT id FROM ports WHERE name = ?', [s.port]);
      if (val('SELECT id FROM sailings WHERE ship_id = ? AND departure_date = ?', [ship, s.dep])) continue;
      const sid = run(`INSERT INTO sailings (cruise_line_id, ship_id, departure_date, nights, departure_port_id, region, itinerary_name,
          ports_of_call, source, is_sample, created_at) VALUES (?,?,?,?,?,?,?,?, 'sample', 1, ?)`,
      [lid, ship, s.dep, s.nights, port, s.region, s.name, JSON.stringify(s.calls), now()]).id;
      const fare = val(`SELECT id FROM fare_types WHERE cruise_line_id = ? AND code = ?`, [lid, s.line === 'CEL' ? 'ALL_INCLUDED' : 'STD']);
      const retreat = val(`SELECT id FROM fare_types WHERE cruise_line_id = ? AND code = 'RETREAT'`, [lid]);
      for (const [name, mult] of CATS[s.line]) {
        const cat = one('SELECT id, tier FROM stateroom_categories WHERE cruise_line_id = ? AND name = ?', [lid, name]);
        if (!cat) continue;
        let price = s.base * mult;
        for (let i = 0; i < 7; i++) {
          price *= 1 + (r() - 0.55) * 0.08;
          recordObservation({ sailing_id: sid, subject_type: 'stateroom', stateroom_category_id: cat.id,
            fare_type_id: cat.tier === 'The Retreat' && retreat ? retreat : fare,
            price_cents: Math.round(price / 100) * 100, price_basis: 'per_person', occupancy: 2, taxes_included: 0,
            observed_at: new Date(start + i * 11 * DAY + r() * DAY).toISOString(), source_kind: 'sample',
            source_detail: 'Sample data — illustrative, not a real price' }, { inTx: true });
        }
      }
      for (const [name, basis, cents] of ADD[s.line]) {
        const a = val('SELECT id FROM addon_products WHERE cruise_line_id = ? AND name = ? AND port_id IS NULL', [lid, name]);
        if (!a) continue;
        let price = cents;
        for (let i = 0; i < 3; i++) {
          price = Math.round(price * (1 + (r() - 0.6) * 0.1) / 100) * 100 - 1;
          recordObservation({ sailing_id: sid, subject_type: 'addon', addon_product_id: a, price_cents: Math.max(price, 99), price_basis: basis,
            observed_at: new Date(start + i * 25 * DAY + r() * DAY).toISOString(), source_kind: 'sample',
            source_detail: 'Sample data — illustrative, not a real price' }, { inTx: true });
        }
      }
      for (const port of s.calls) for (const [line, name, activity, hours, cents] of EXC[port] || []) {
        if (line !== s.line) continue;
        run('INSERT OR IGNORE INTO ports (name) VALUES (?)', [port]);
        const pid = val('SELECT id FROM ports WHERE name = ?', [port]);
        let a = val('SELECT id FROM addon_products WHERE cruise_line_id = ? AND product_type = ? AND name = ? AND port_id = ?', [lid, 'excursion', name, pid]);
        if (!a) a = run(`INSERT INTO addon_products (cruise_line_id, product_type, name, default_basis, compare_key, port_id, activity, duration_hours, source)
                         VALUES (?, 'excursion', ?, 'per_person', ?, ?, ?, ?, 'sample')`, [lid, name, `excursion.${activity}`, pid, activity, hours]).id;
        recordObservation({ sailing_id: sid, subject_type: 'addon', addon_product_id: a, price_cents: cents - 1, price_basis: 'per_person',
          observed_at: new Date(start + 30 * DAY).toISOString(), source_kind: 'sample', source_detail: 'Sample data — illustrative, not a real price' }, { inTx: true });
      }
    }
  });
  return all('SELECT id FROM sailings WHERE is_sample = 1').length;
}
