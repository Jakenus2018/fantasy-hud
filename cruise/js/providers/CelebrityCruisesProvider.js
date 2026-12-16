// CelebrityCruisesProvider — Celebrity Cruises.
//
// Implements the standard CruiseLineProvider interface independently of the
// Royal Caribbean provider (a working Royal Caribbean feed says nothing about
// Celebrity). Celebrity-specific handling:
//   - ship names are "Celebrity <Name>";
//   - Concierge Class and AquaClass are veranda staterooms with their own perks,
//     and Sky / Celebrity / Royal / Penthouse suites sit in The Retreat — they are
//     never filed as a plain veranda or matched to a Royal Caribbean suite by name;
//   - fares may be All Included (Classic drinks, basic Wi-Fi, gratuities), cruise
//     only, or a Retreat suite fare; the fare decides what the price covers;
//   - drinks are Classic / Premium / Zero-Proof, Wi-Fi is Basic / Premium.
import { CruiseLineProvider } from './provider.js';
import * as catalog from '../catalog/celebrity.js';
import { val } from '../db.js';

const ADDON_ALIASES = [
  [/premium.*(drink|bev)/i, 'Premium Beverage Package'],
  [/classic.*(drink|bev)/i, 'Classic Beverage Package'],
  [/zero.?proof/i, 'Zero-Proof Package'],
  [/premium.*(wi-?fi|internet|surf)/i, 'Premium Wi-Fi'],
  [/(basic|classic).*(wi-?fi|internet|surf)|^wi-?fi$/i, 'Basic Wi-Fi'],
  [/specialty dining package|dining package/i, 'Specialty Dining Package'],
  [/thermal|persian garden/i, 'SEA Thermal Suite / Persian Garden pass'],
  [/gratuit/i, 'Prepaid gratuities'],
];

export class CelebrityCruisesProvider extends CruiseLineProvider {
  static providerKey = 'CelebrityCruisesProvider';
  static displayName = 'Celebrity Cruises provider';
  static lineCode = 'CEL';
  static catalog = catalog;
  static pricingSource =
    'Not connected. Two ways to connect: (1) an authorized Celebrity Cruises feed under a commercial agreement — All Included, ' +
    'cruise-only and Retreat fares plus add-ons; or (2) the CruiseRadar scraper (cruise/scraper), which reads celebritycruises.com’s ' +
    'public itinerary pages — lowest advertised fare per itinerary only. Until then: prices you record or import, each labelled with its source.';
  static apiLimitations =
    'Celebrity Cruises does not publish a public pricing API, and a Royal Caribbean connection says nothing about Celebrity — it needs ' +
    'its own feed. The scraper sees only one featured sail date per itinerary page and its lowest advertised per-person fare, without ' +
    'the stateroom category or whether the fare is All Included.';
  static accessRequirements =
    'Requires a feed URL serving the CruiseRadar provider contract for Celebrity Cruises: an authorized partner feed, or the ' +
    'CruiseRadar scraper’s /cel/ feed running on your computer.';

  normalizeShipName(name) {
    const n = String(name).trim();
    return /^celebrity\s/i.test(n) ? n : `Celebrity ${n}`;   // 'Edge' → 'Celebrity Edge'
  }

  // Celebrity feeds may describe the fare by flags rather than a fare name.
  fareFromRaw(raw) {
    if (raw.fare) return raw.fare;
    const inc = (raw.inclusions || []).join(' ');
    if (raw.all_included || /drink|bev/i.test(inc) && /wi-?fi|internet/i.test(inc)) return 'ALL_INCLUDED';
    return raw.all_included === false ? 'CRUISE_ONLY' : null;
  }
  normalizeStateroomPrice(raw) {
    const p = super.normalizeStateroomPrice({ ...raw, fare: this.fareFromRaw(raw) });
    if (!p) return null;
    // An inclusive fare on a Retreat suite is the suite fare, whose inclusions are richer.
    const tier = val('SELECT tier FROM stateroom_categories WHERE id = ?', [p.stateroom_category_id]);
    const all = val("SELECT id FROM fare_types WHERE cruise_line_id = ? AND code = 'ALL_INCLUDED'", [this.lineId]);
    if (tier === 'The Retreat' && p.fare_type_id === all)
      p.fare_type_id = val("SELECT id FROM fare_types WHERE cruise_line_id = ? AND code = 'RETREAT'", [this.lineId]);
    return p;
  }

  resolveAddon(raw) {
    if (raw.type !== 'excursion') for (const [re, name] of ADDON_ALIASES) if (re.test(raw.name || '')) { raw = { ...raw, name }; break; }
    return super.resolveAddon(raw);
  }
}
