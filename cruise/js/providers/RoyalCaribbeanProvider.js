// RoyalCaribbeanProvider — Royal Caribbean International.
//
// Implements the standard CruiseLineProvider interface. What is specific to
// Royal Caribbean lives here: its ship naming ("... of the Seas"), its cabin
// categories and Royal Suite Class tiers, its cruise-only fare structure, and
// the names it uses for its beverage, Wi-Fi, dining and spa products.
import { CruiseLineProvider } from './provider.js';
import * as catalog from '../catalog/royal-caribbean.js';
import { run } from '../db.js';

// Feed product names → catalog product names (Royal Caribbean wording).
const ADDON_ALIASES = [
  [/deluxe/i, 'Deluxe Beverage Package'],
  [/refreshment/i, 'Refreshment Package'],
  [/soda/i, 'Classic Soda Package'],
  [/surf.*stream|stream/i, 'Surf + Stream (Wi-Fi)'],
  [/surf|voom|wi-?fi|internet/i, 'Surf (Wi-Fi)'],
  [/unlimited dining/i, 'Unlimited Dining Package'],
  [/thermal/i, 'Thermal Suite pass'],
  [/gratuit/i, 'Prepaid gratuities'],
];

export class RoyalCaribbeanProvider extends CruiseLineProvider {
  static providerKey = 'RoyalCaribbeanProvider';
  static displayName = 'Royal Caribbean provider';
  static lineCode = 'RCI';
  static catalog = catalog;
  static pricingSource =
    'Not connected. Two ways to connect: (1) an authorized Royal Caribbean feed (a partner / distribution API under a commercial ' +
    'agreement) — full fares and add-ons; or (2) the CruiseRadar scraper (cruise/scraper), which reads royalcaribbean.com’s public ' +
    'itinerary pages — lowest advertised fare per itinerary only. Until then: prices you record or import, each labelled with its source.';
  static apiLimitations =
    'Royal Caribbean does not publish a public pricing API. The scraper sees only what public itinerary pages show: one featured ' +
    'sail date and its lowest advertised per-person fare (category not stated). Per-category, per-date and Cruise Planner ' +
    '(drinks, Wi-Fi, dining, spa, excursions) prices are not on those pages.';
  static accessRequirements =
    'Requires a feed URL serving the CruiseRadar provider contract for Royal Caribbean: an authorized partner feed, or the ' +
    'CruiseRadar scraper’s /rci/ feed running on your computer.';

  normalizeShipName(name) {
    const n = String(name).trim();
    return /of the seas$/i.test(n) || /\s/.test(n) ? n : `${n} of the Seas`;   // 'Icon' → 'Icon of the Seas'
  }

  // Royal Suite Class: feeds may send the class (Star / Sky / Sea) separately.
  resolveCategory(raw) {
    const id = super.resolveCategory(raw);
    if (id && raw.suite_class && /^(star|sky|sea)$/i.test(raw.suite_class))
      run(`UPDATE stateroom_categories SET tier = ? WHERE id = ? AND source <> 'reference'`,
        [`Royal Suite Class — ${raw.suite_class[0].toUpperCase()}${raw.suite_class.slice(1).toLowerCase()} Class`, id]);
    return id;
  }

  // Royal Caribbean fares do not bundle drinks, Wi-Fi or gratuities; a feed
  // flagging an inclusive fare is recorded as a promotion, not a new fare type.
  normalizeStateroomPrice(raw) {
    const p = super.normalizeStateroomPrice(raw);
    if (p && raw.inclusions?.length && !raw.promotion)
      p.promotion_id = this.resolvePromotion(`Fare includes: ${raw.inclusions.join(', ')}`);
    return p;
  }

  resolveAddon(raw) {
    if (raw.type !== 'excursion') for (const [re, name] of ADDON_ALIASES) if (re.test(raw.name || '')) { raw = { ...raw, name }; break; }
    return super.resolveAddon(raw);
  }
}
