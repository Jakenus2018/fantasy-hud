// Celebrity Cruises: reference catalog.
//
// Celebrity's products are structured differently from Royal Caribbean's and are
// kept separate on purpose:
//   - Cabin categories include class tiers with their own inclusions (Concierge
//     Class, AquaClass) and suites inside The Retreat, which bundle dining,
//     lounge access and packages that Royal Caribbean sells separately.
//   - Fares come in an "All Included" form (drinks, Wi-Fi and gratuities bundled)
//     and a cruise-only form; suites in The Retreat bundle more again.
// No prices are stored here. Names and inclusions change and vary by market;
// a connected provider feed overrides this, and every entry is editable.

export const LINE = {
  code: 'CEL',
  name: 'Celebrity Cruises',
  short_name: 'Celebrity',
  parent_company: 'Royal Caribbean Group',
  website: 'https://www.celebritycruises.com',
  currency: 'USD',
  brand_color: '#c9a46b',
  sort_order: 20,
};

const C = (ship_class, names) => names.map(([name, year]) => ({ name, ship_class, year_entered_service: year }));
export const SHIPS = [
  ...C('Edge', [['Celebrity Edge', 2018], ['Celebrity Apex', 2020], ['Celebrity Beyond', 2022],
    ['Celebrity Ascent', 2023], ['Celebrity Xcel', 2025]]),
  ...C('Solstice', [['Celebrity Solstice', 2008], ['Celebrity Equinox', 2009], ['Celebrity Eclipse', 2010],
    ['Celebrity Silhouette', 2011], ['Celebrity Reflection', 2012]]),
  ...C('Millennium', [['Celebrity Millennium', 2000], ['Celebrity Infinity', 2001], ['Celebrity Summit', 2001],
    ['Celebrity Constellation', 2002]]),
  ...C('Galápagos', [['Celebrity Flora', 2019], ['Celebrity Xploration', 2017]]),
];

const RETREAT = ['The Retreat lounge and sundeck', 'Luminae restaurant', 'Suite-level drinks and Wi-Fi (fare dependent)', 'Gratuities (fare dependent)'];

export const STATEROOM_CATEGORIES = [
  // What the public itinerary page advertises ("from" price). The page doesn't say
  // which category it is for, so it is never paired with a specific room type.
  { name: 'Lowest advertised fare', family: 'other', compare_key: 'lowest.advertised', rank: 1,
    description: 'Lowest per-person price Celebrity’s itinerary page advertises for its featured sailing. Stateroom category not stated.' },
  { name: 'Inside', family: 'inside', compare_key: 'inside.standard', rank: 10 },
  { name: 'Ocean View', family: 'oceanview', compare_key: 'oceanview.standard', rank: 20 },
  { name: 'Veranda', family: 'balcony', compare_key: 'balcony.standard', rank: 30 },
  { name: 'Edge Stateroom with Infinite Veranda', family: 'balcony', compare_key: 'balcony.infinite', rank: 32,
    ship_classes: ['Edge'],
    description: 'Edge-class design: the veranda is part of the room behind a window that lowers. Not the same as a conventional balcony.' },
  { name: 'Sunset Veranda', family: 'balcony', compare_key: 'balcony.standard', rank: 34,
    description: 'Aft-facing veranda.' },
  { name: 'Concierge Class', family: 'balcony', tier: 'Concierge Class', compare_key: 'balcony.enhanced', rank: 40,
    inclusions: ['Priority embarkation', 'Upgraded in-room amenities', 'Concierge desk'],
    description: 'Veranda stateroom with Concierge Class perks. Royal Caribbean has no direct equivalent.' },
  { name: 'AquaClass', family: 'balcony', tier: 'AquaClass', compare_key: 'balcony.enhanced', rank: 45,
    inclusions: ['Blu restaurant', 'Thermal suite / Persian Garden access', 'Spa-style amenities'],
    description: 'Veranda stateroom with Blu restaurant and spa thermal access. Royal Caribbean has no direct equivalent.' },
  { name: 'Sky Suite', family: 'suite', tier: 'The Retreat', compare_key: 'suite.retreat_entry', rank: 50, inclusions: RETREAT },
  { name: 'Celebrity Suite', family: 'suite', tier: 'The Retreat', compare_key: 'suite.retreat_mid', rank: 60, inclusions: RETREAT },
  { name: 'Signature Suite', family: 'suite', tier: 'The Retreat', compare_key: 'suite.retreat_mid', rank: 62,
    ship_classes: ['Solstice', 'Millennium'], inclusions: RETREAT },
  { name: 'Royal Suite', family: 'suite', tier: 'The Retreat', compare_key: 'suite.retreat_premium', rank: 70, inclusions: RETREAT },
  { name: 'Penthouse Suite', family: 'suite', tier: 'The Retreat', compare_key: 'suite.retreat_premium', rank: 75, inclusions: RETREAT },
  { name: 'Edge Villa', family: 'suite', tier: 'The Retreat', compare_key: 'suite.retreat_premium', rank: 78,
    ship_classes: ['Edge'], inclusions: RETREAT },
  { name: 'Iconic Suite', family: 'suite', tier: 'The Retreat', compare_key: 'suite.retreat_premium', rank: 80,
    ship_classes: ['Edge'], inclusions: RETREAT },
  { name: 'Reflection Suite', family: 'suite', tier: 'The Retreat', compare_key: 'suite.retreat_premium', rank: 80,
    ship_classes: ['Solstice'], inclusions: RETREAT, description: 'Celebrity Reflection only.' },
];

// Celebrity's fare structure. 'inclusions' are compare.js inclusion keys, used to
// flag that an All Included price already covers what the other line charges for.
export const FARE_TYPES = [
  { code: 'ALL_INCLUDED', name: 'All Included', refundable: 1,
    inclusions: ['beverage.classic', 'internet.basic', 'gratuities'],
    description: 'Fare with a Classic drinks package, basic Wi-Fi and gratuities bundled (inclusions vary by market and promotion; previously marketed as "Always Included").' },
  { code: 'CRUISE_ONLY', name: 'Cruise only', refundable: 1, inclusions: [],
    description: 'Fare without the bundled drinks, Wi-Fi and gratuities.' },
  { code: 'NRD', name: 'Non-refundable deposit', refundable: 0, inclusions: [],
    description: 'Lower fare; the deposit is non-refundable. Record whether it is All Included in the price note.' },
  { code: 'RETREAT', name: 'The Retreat suite fare', refundable: 1,
    inclusions: ['beverage.premium', 'internet.premium', 'gratuities', 'dining.retreat'],
    description: 'Suite fare in The Retreat with suite-level packages (verify inclusions for the sailing).' },
  { code: 'PROMO', name: 'Promotional fare', refundable: null, inclusions: [],
    description: 'Fare tied to a named promotion; terms vary — attach the promotion to the price.' },
];

export const ADDONS = [
  { product_type: 'beverage', name: 'Classic Beverage Package', default_basis: 'per_person_per_day', compare_key: 'beverage.alcoholic',
    attributes: { alcohol: true, soda: true, specialty_coffee: true, per_drink_cap: null, gratuity_in_price: null, tier: 'classic' } },
  { product_type: 'beverage', name: 'Premium Beverage Package', default_basis: 'per_person_per_day', compare_key: 'beverage.alcoholic_premium',
    attributes: { alcohol: true, soda: true, specialty_coffee: true, per_drink_cap: null, gratuity_in_price: null, tier: 'premium' } },
  { product_type: 'beverage', name: 'Zero-Proof Package', default_basis: 'per_person_per_day', compare_key: 'beverage.non_alcoholic',
    attributes: { alcohol: false, soda: true, specialty_coffee: true, mocktails: true } },
  { product_type: 'internet', name: 'Basic Wi-Fi', default_basis: 'per_device_per_day', compare_key: 'internet.basic',
    attributes: { streaming: false } },
  { product_type: 'internet', name: 'Premium Wi-Fi', default_basis: 'per_device_per_day', compare_key: 'internet.streaming',
    attributes: { streaming: true } },
  { product_type: 'dining', name: 'Specialty Dining Package', default_basis: 'per_person', compare_key: 'dining.specialty_multi',
    attributes: { meals: null } },
  { product_type: 'dining', name: 'Specialty Dining (single meal)', default_basis: 'per_person', compare_key: 'dining.specialty_single' },
  { product_type: 'spa', name: 'The Spa treatment', default_basis: 'per_person', compare_key: 'spa.treatment' },
  { product_type: 'spa', name: 'SEA Thermal Suite / Persian Garden pass', default_basis: 'per_person', compare_key: 'spa.thermal_pass',
    attributes: { availability: 'included for AquaClass guests', name_by_ship_class: 'SEA Thermal Suite on Edge class, Persian Garden on others' } },
  { product_type: 'gratuities', name: 'Prepaid gratuities', default_basis: 'per_person_per_day', compare_key: 'gratuities.standard' },
];

// Celebrity naming rules for categories a feed sends that the catalog doesn't
// know. Celebrity's class tiers come before the generic veranda rule so that
// "Concierge Class" or "AquaClass" are never filed as a plain veranda.
export const CATEGORY_RULES = [
  [/iconic|villa|penthouse|royal suite|reflection suite/i, { family: 'suite', tier: 'The Retreat', compare_key: 'suite.retreat_premium' }],
  [/celebrity suite|signature suite/i, { family: 'suite', tier: 'The Retreat', compare_key: 'suite.retreat_mid' }],
  [/sky suite/i, { family: 'suite', tier: 'The Retreat', compare_key: 'suite.retreat_entry' }],
  [/suite/i, { family: 'suite', tier: 'The Retreat', compare_key: null }],
  [/aqua/i, { family: 'balcony', tier: 'AquaClass', compare_key: 'balcony.enhanced' }],
  [/concierge/i, { family: 'balcony', tier: 'Concierge Class', compare_key: 'balcony.enhanced' }],
  [/infinite/i, { family: 'balcony', compare_key: 'balcony.infinite' }],
  [/veranda|balcony/i, { family: 'balcony', compare_key: 'balcony.standard' }],
  [/ocean ?view|window/i, { family: 'oceanview', compare_key: 'oceanview.standard' }],
  [/inside|interior/i, { family: 'inside', compare_key: 'inside.standard' }],
];

export const FARE_RULES = [
  [/retreat/i, 'RETREAT'],
  [/all.?included|always.?included/i, 'ALL_INCLUDED'],
  [/non.?refundable|\bnrd\b/i, 'NRD'],
  [/cruise.?only|fare.?only/i, 'CRUISE_ONLY'],
  [/promo|sale/i, 'PROMO'],
  [/.*/, 'CRUISE_ONLY'],
];
