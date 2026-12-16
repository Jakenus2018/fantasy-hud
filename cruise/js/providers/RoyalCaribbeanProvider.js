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
    'Not connected. When connected: fares and add-on prices from an authorized Royal Caribbean feed (a travel-partner / ' +
    'distribution API under a commercial agreement, or your own collector operating under one), mapped to Royal Caribbean’s ' +
    'own categories. Until then: prices you record or import, each labelled with its source.';
  static apiLimitations =
    'Royal Caribbean does not publish a public pricing API. Its consumer website is not an API and is not used. ' +
    'Partner feeds typically limit request rates, markets and currencies; the limits reported by your feed are shown here once connected.';
  static accessRequirements =
    'Requires authorized API access to Royal Caribbean pricing (partner or distribution agreement) and a feed URL + token ' +
    'serving the CruiseRadar provider contract.';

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
