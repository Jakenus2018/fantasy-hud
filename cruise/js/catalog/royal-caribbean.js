// Royal Caribbean International: reference catalog.
//
// This is product *structure* only: fleet, cabin category names, fare types and
// add-on product names, so manual entries and provider feeds can be mapped onto
// Royal Caribbean's own terms. It holds no prices. Names and terms change; a
// connected provider feed overrides this catalog, and every entry can be edited
// from the Data page.

export const LINE = {
  code: 'RCI',
  name: 'Royal Caribbean International',
  short_name: 'Royal Caribbean',
  parent_company: 'Royal Caribbean Group',
  website: 'https://www.royalcaribbean.com',
  currency: 'USD',
  brand_color: '#338ced',
  sort_order: 10,
};

const C = (ship_class, names) => names.map(([name, year]) => ({ name, ship_class, year_entered_service: year }));
export const SHIPS = [
  ...C('Icon', [['Icon of the Seas', 2024], ['Star of the Seas', 2025], ['Legend of the Seas', 2026]]),
  ...C('Oasis', [['Oasis of the Seas', 2009], ['Allure of the Seas', 2010], ['Harmony of the Seas', 2016],
    ['Symphony of the Seas', 2018], ['Wonder of the Seas', 2022], ['Utopia of the Seas', 2024]]),
  ...C('Quantum', [['Quantum of the Seas', 2014], ['Anthem of the Seas', 2015], ['Ovation of the Seas', 2016],
    ['Spectrum of the Seas', 2019], ['Odyssey of the Seas', 2021]]),
  ...C('Freedom', [['Freedom of the Seas', 2006], ['Liberty of the Seas', 2007], ['Independence of the Seas', 2008]]),
  ...C('Voyager', [['Voyager of the Seas', 1999], ['Explorer of the Seas', 2000], ['Adventure of the Seas', 2001],
    ['Navigator of the Seas', 2002], ['Mariner of the Seas', 2003]]),
  ...C('Radiance', [['Radiance of the Seas', 2001], ['Brilliance of the Seas', 2002], ['Serenade of the Seas', 2003],
    ['Jewel of the Seas', 2004]]),
  ...C('Vision', [['Grandeur of the Seas', 1996], ['Enchantment of the Seas', 1997], ['Rhapsody of the Seas', 1997],
    ['Vision of the Seas', 1998]]),
];

// compare_key equivalence classes are shared across lines (see compare.js);
// a key is assigned only where the product really is the same kind of thing.
export const STATEROOM_CATEGORIES = [
  // What the public itinerary page advertises ("from" price). The page doesn't say
  // which category it is for, so it is never paired with a specific room type.
  { name: 'Lowest advertised fare', family: 'other', compare_key: 'lowest.advertised', rank: 1,
    description: 'Lowest per-person price Royal Caribbean’s itinerary page advertises for its featured sailing. Stateroom category not stated.' },
  { name: 'Interior', family: 'inside', compare_key: 'inside.standard', rank: 10 },
  { name: 'Interior with Virtual Balcony', family: 'inside', compare_key: 'inside.virtual_view', rank: 12,
    description: 'Interior room with a floor-to-ceiling screen showing a live view outside.' },
  { name: 'Promenade View Interior', family: 'inside', compare_key: 'inside.view_onboard', rank: 14,
    ship_classes: ['Voyager', 'Freedom', 'Oasis', 'Icon'], description: 'Window onto the Royal Promenade.' },
  { name: 'Central Park View Interior', family: 'inside', compare_key: 'inside.view_onboard', rank: 15,
    ship_classes: ['Oasis', 'Icon'], description: 'Window onto Central Park (Oasis/Icon class).' },
  { name: 'Ocean View', family: 'oceanview', compare_key: 'oceanview.standard', rank: 20 },
  { name: 'Panoramic Ocean View', family: 'oceanview', compare_key: 'oceanview.panoramic', rank: 22,
    ship_classes: ['Quantum', 'Oasis'] },
  { name: 'Balcony', family: 'balcony', compare_key: 'balcony.standard', rank: 30 },
  { name: 'Ocean View Balcony', family: 'balcony', compare_key: 'balcony.standard', rank: 31 },
  { name: 'Central Park View Balcony', family: 'balcony', compare_key: 'balcony.view_onboard', rank: 33,
    ship_classes: ['Oasis', 'Icon'] },
  { name: 'Boardwalk View Balcony', family: 'balcony', compare_key: 'balcony.view_onboard', rank: 34,
    ship_classes: ['Oasis'] },
  { name: 'Surfside Family View Balcony', family: 'balcony', compare_key: 'balcony.view_onboard', rank: 35,
    ship_classes: ['Icon'] },
  { name: 'Junior Suite', family: 'suite', tier: 'Suite', compare_key: 'suite.entry', rank: 40,
    inclusions: ['Priority boarding (varies by sailing)'],
    description: 'Entry suite. Suite perks are lighter than the Royal Suite Class tiers; check the sailing.' },
  { name: 'Grand Suite', family: 'suite', tier: 'Royal Suite Class', compare_key: 'suite.mid', rank: 50,
    description: 'Royal Suite Class tier (Star / Sky / Sea) and perks vary by suite and ship.' },
  { name: "Owner's Suite", family: 'suite', tier: 'Royal Suite Class', compare_key: 'suite.premium', rank: 60 },
  { name: 'Crown Loft Suite', family: 'suite', tier: 'Royal Suite Class', compare_key: 'suite.premium', rank: 62,
    ship_classes: ['Oasis'] },
  { name: 'Royal Loft Suite', family: 'suite', tier: 'Royal Suite Class', compare_key: 'suite.premium', rank: 66,
    ship_classes: ['Oasis', 'Icon'] },
  { name: 'Ultimate Family Suite', family: 'suite', tier: 'Royal Suite Class', compare_key: 'suite.family_premium', rank: 70,
    ship_classes: ['Oasis', 'Icon'] },
  { name: 'Royal Suite', family: 'suite', tier: 'Royal Suite Class', compare_key: 'suite.premium', rank: 72 },
];

// Royal Caribbean fares are cruise-only: drinks, Wi-Fi and gratuities are add-ons.
export const FARE_TYPES = [
  { code: 'STD', name: 'Standard fare', refundable: 1, inclusions: [],
    description: 'Refundable deposit under the standard cancellation schedule.' },
  { code: 'NRD', name: 'Non-refundable deposit', refundable: 0, inclusions: [],
    description: 'Lower fare; the deposit is non-refundable.' },
  { code: 'PROMO', name: 'Promotional fare', refundable: null, inclusions: [],
    description: 'Fare tied to a named promotion; terms vary — attach the promotion to the price.' },
];

// attributes use keys shared with compare.js so definitions can be diffed.
export const ADDONS = [
  { product_type: 'beverage', name: 'Classic Soda Package', default_basis: 'per_person_per_day', compare_key: 'beverage.soda',
    attributes: { alcohol: false, soda: true, specialty_coffee: false } },
  { product_type: 'beverage', name: 'Refreshment Package', default_basis: 'per_person_per_day', compare_key: 'beverage.non_alcoholic',
    attributes: { alcohol: false, soda: true, specialty_coffee: true, fresh_juice: true } },
  { product_type: 'beverage', name: 'Deluxe Beverage Package', default_basis: 'per_person_per_day', compare_key: 'beverage.alcoholic',
    attributes: { alcohol: true, soda: true, specialty_coffee: true, fresh_juice: true, per_drink_cap: null, gratuity_in_price: null } },
  { product_type: 'internet', name: 'Surf (Wi-Fi)', default_basis: 'per_device_per_day', compare_key: 'internet.basic',
    attributes: { streaming: false } },
  { product_type: 'internet', name: 'Surf + Stream (Wi-Fi)', default_basis: 'per_device_per_day', compare_key: 'internet.streaming',
    attributes: { streaming: true } },
  { product_type: 'dining', name: 'Unlimited Dining Package', default_basis: 'per_person_per_day', compare_key: 'dining.specialty_unlimited',
    attributes: { specialty_restaurants: 'participating restaurants, varies by ship' } },
  { product_type: 'dining', name: 'Specialty Dining (single meal)', default_basis: 'per_person', compare_key: 'dining.specialty_single' },
  { product_type: 'spa', name: 'Vitality Spa treatment', default_basis: 'per_person', compare_key: 'spa.treatment' },
  { product_type: 'spa', name: 'Thermal Suite pass', default_basis: 'per_person', compare_key: 'spa.thermal_pass',
    attributes: { availability: 'ships with a thermal suite only' } },
  { product_type: 'gratuities', name: 'Prepaid gratuities', default_basis: 'per_person_per_day', compare_key: 'gratuities.standard' },
];

// Royal Caribbean naming rules for inferring a family when a feed sends a
// category this catalog doesn't know. Order matters: first match wins.
export const CATEGORY_RULES = [
  [/loft|owner|royal suite|ultimate family|villa/i, { family: 'suite', tier: 'Royal Suite Class', compare_key: 'suite.premium' }],
  [/grand suite/i, { family: 'suite', tier: 'Royal Suite Class', compare_key: 'suite.mid' }],
  [/junior suite/i, { family: 'suite', tier: 'Suite', compare_key: 'suite.entry' }],
  [/suite/i, { family: 'suite', tier: 'Suite', compare_key: null }],
  [/(central park|boardwalk|surfside).*balcony/i, { family: 'balcony', compare_key: 'balcony.view_onboard' }],
  [/balcony/i, { family: 'balcony', compare_key: 'balcony.standard' }],
  [/panoramic/i, { family: 'oceanview', compare_key: 'oceanview.panoramic' }],
  [/ocean ?view/i, { family: 'oceanview', compare_key: 'oceanview.standard' }],
  [/virtual/i, { family: 'inside', compare_key: 'inside.virtual_view' }],
  [/(promenade|central park).*interior|interior.*(promenade|central park)/i, { family: 'inside', compare_key: 'inside.view_onboard' }],
  [/interior|inside/i, { family: 'inside', compare_key: 'inside.standard' }],
];

export const FARE_RULES = [
  [/non.?refundable|\bnrd\b/i, 'NRD'],
  [/promo|sale|kids sail|bogo/i, 'PROMO'],
  [/.*/, 'STD'],
];
