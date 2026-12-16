# CruiseRadar provider feed contract

Royal Caribbean and Celebrity Cruises don't publish public pricing APIs. Each cruise line's provider (`RoyalCaribbeanProvider`, `CelebrityCruisesProvider`) connects instead to an **authorized feed**: an HTTPS service that serves the JSON contract below and is backed by data you are allowed to use. That could be a partner or distribution API reached through a commercial agreement, or the CruiseRadar scraper in `cruise/scraper/`, which serves this contract from the lines' public itinerary pages with limited data (see its README).

**Each cruise line needs its own feed.** A provider refuses a feed whose `/status` reports a different `cruise_line`. One provider being connected never marks another as connected.

## Connection

* Base URL: configured per provider on the Integrations page, for example `https://feed.example.com/rci/`.
* Auth: `Authorization: Bearer <token>`, if a token is set.
* CORS: the page calls the feed from the browser, so the feed must send `Access-Control-Allow-Origin` for the site's origin and allow the `Authorization` header.
* `401` / `403` → the provider shows *Awaiting authorization*. `429` → *Degraded*. Three consecutive failures, or a feed for the wrong cruise line → *Error*.

## Endpoints

### `GET /status`

```json
{
  "cruise_line": "RCI",
  "capabilities": {
    "cruise_search": true, "ships": true, "sailings": true, "stateroom_categories": true,
    "stateroom_pricing": true, "beverage": true, "excursion": false, "dining": true,
    "internet": true, "spa": false, "gratuities": true
  },
  "rate_limit_per_hour": 120,
  "pricing_source": "Partner distribution API, US market, USD",
  "limitations": "Excursion pricing not licensed"
}
```

`cruise_line` is the `cruise_lines.code`: `RCI` or `CEL`. A capability that is missing or `false` shows as *Not offered by feed*, and that data stays manual-only. Historical price tracking is available whenever `stateroom_pricing` is.

### `GET /ships`

```json
{ "ships": [ { "code": "WN", "name": "Wonder of the Seas", "ship_class": "Oasis", "year_entered_service": 2022 } ] }
```

### `GET /sailings?from=&to=&ship=&port=&region=&nights_min=&nights_max=`

```json
{ "sailings": [ {
  "ref": "WN20270314", "ship_code": "WN", "ship_name": "Wonder of the Seas",
  "departure_date": "2027-03-14", "nights": 7,
  "departure_port": { "code": "PCV", "name": "Port Canaveral" },
  "region": "Caribbean", "itinerary_name": "7 Night Eastern Caribbean",
  "ports_of_call": ["Philipsburg", "Charlotte Amalie"]
} ] }
```

`ref` is stored as the sailing's `external_ref` and is used for the two calls below.

### `GET /sailings/{ref}/pricing`

```json
{
  "observed_at": "2026-12-16T14:00:00Z", "currency": "USD",
  "staterooms": [
    { "category_code": "4D", "category_name": "Balcony", "fare": "Non-refundable deposit",
      "promotion": "Holiday Sale", "price": 1111.50, "basis": "per_person", "occupancy": 2, "taxes_included": false }
  ]
}
```

* Categories are matched against **that line's** catalog by code, then by name. A name the catalog doesn't know is added to that line and classified with the line's own rules. Royal Caribbean's rules are in `js/catalog/royal-caribbean.js`, Celebrity's (Concierge Class, AquaClass, The Retreat suites) in `js/catalog/celebrity.js`. A name neither set of rules can place is filed as `other` and kept out of comparisons.
* `fare` is matched to the line's fare types. Celebrity feeds may send `"all_included": true` or an `inclusions` list instead of a fare name. An inclusive fare on a Retreat suite is recorded as the Retreat suite fare.
* Royal Caribbean feeds may send `"suite_class": "star" | "sky" | "sea"` for Royal Suite Class suites.
* `basis` is one of `per_person`, `per_person_per_day`, `per_device`, `per_device_per_day`, `per_cabin`, `per_booking`. The default is `per_person`.

### `GET /sailings/{ref}/addons?type=beverage|excursion|dining|internet|spa|gratuities`

```json
{ "addons": [
  { "type": "beverage", "code": "DBP", "name": "Deluxe Beverage Package", "price": 89.99, "basis": "per_person_per_day" },
  { "type": "excursion", "name": "Catamaran snorkel", "port": "Philipsburg", "activity": "snorkel", "duration_hours": 4, "price": 99, "basis": "per_person" }
] }
```

Product names are mapped onto the line's own products, such as Royal Caribbean's *Deluxe Beverage Package* or Celebrity's *Classic* / *Premium* drinks. Products the catalog doesn't know are added to that line and are not paired with another line's products.

## Adding a cruise line

1. Write `js/catalog/<line>.js` with `LINE`, `SHIPS`, `STATEROOM_CATEGORIES`, `FARE_TYPES`, `ADDONS`, `CATEGORY_RULES` and `FARE_RULES`. Use the existing two as the pattern, and give a `compare_key` only where a product really is equivalent to another line's.
2. List it in `js/catalog/index.js`.
3. Write a `CruiseLineProvider` subclass in `js/providers/` for anything line-specific (ship naming, fare parsing, product aliases), and list it in `js/providers/index.js`.
4. Bump `CATALOG_VERSION` in `js/db.js` so existing databases pick up the new line.

No table changes are needed. The selector, search, dashboards, charts, comparisons and integration status all read the list of lines from the `cruise_lines` table.
