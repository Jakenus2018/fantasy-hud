# CruiseRadar scraper

Reads the public itinerary pages on **royalcaribbean.com** and **celebritycruises.com**, keeps a price history, and serves it to CruiseRadar as two provider feeds: `/rci/` for Royal Caribbean and `/cel/` for Celebrity. Node 18+ is required. It has no dependencies.

```sh
cd cruise/scraper
node cruiseradar-scraper.js scrape --max 5      # try it: 5 pages per cruise line
node cruiseradar-scraper.js serve --every 360   # serve the feeds, and scrape every 6 hours
node cruiseradar-scraper.js status
node cruiseradar-scraper.js export-csv > prices.csv   # for CruiseRadar → Data → Import prices
npm test
```

Then open CruiseRadar → **Integrations**. Set the Royal Caribbean provider's feed URL to `http://127.0.0.1:8787/rci/` and the Celebrity provider's to `http://127.0.0.1:8787/cel/`. Add the token if you set one, tick **Enabled**, then click **Test connection** for each. **Search → Search … feed** then adds the sailings it found, with their current advertised fares.

Opening CruiseRadar over https and connecting to the feed on `127.0.0.1` works in Chrome, Edge and Firefox. Safari may refuse it. If it does, use `export-csv` and the import page instead.

## What it collects

From each itinerary page, the scraper reads the data the server already puts in the HTML:

* the package code, itinerary name, ship (code and name), length, destination, departure port and ports of call;
* the one **featured sail date** the page shows, and how many sailings the itinerary has;
* the **lowest advertised fare per person**, and the page's total for two guests;
* promotion tags, such as "75% Off 2nd Guest".

What it **does not** get, because the public pages don't contain it:

* prices per stateroom category, or for every sail date;
* drinks, Wi-Fi, dining, spa and excursion prices, which come from Cruise Planner and need a booking and login;
* whether taxes are included, or whether a Celebrity fare is All Included.

CruiseRadar files these prices under each line's own **"Lowest advertised fare"** category. That category is never matched to a specific stateroom type. When the page's featured sailing moves to another date, the feed stops reporting a price for the old date instead of carrying it over.

## How it behaves

* **robots.txt** is fetched at the start of every run and obeyed, including any `Crawl-delay`. Both sites currently disallow `/booking/`, `/room-selection/`, `/search/`, `/itinerary-details/`, `/mycruises/` and similar paths. The scraper never requests them. It only reads the sitemap and `/itinerary/…` pages.
* **One request at a time per site**, at least `delaySeconds` apart (8 by default), with up to `maxPagesPerRun` pages per line per run (40 by default). Pages are visited least recently first, so repeated runs work through your filtered list. When several sitemap URLs turn out to show the same itinerary, later runs fetch only one of them.
* **It identifies itself** as `CruiseRadar-scraper/1.0` and does not imitate a browser. If a site refuses it (HTTP 403, 429 or 503, or the "on vacation" block page), that line's run stops. That line then pauses for 2, 4, 8 … up to 48 hours. It does not retry or try to get around the block.
* The cruise lines' own APIs (including the website's internal search API) are **not** used.

Automated collection may still conflict with the cruise lines' website terms of use. Run it at your own discretion, for personal use and at a gentle pace.

## Settings

Copy `scraper.config.example.json` to `scraper.config.json`, which is git-ignored:

| Setting | Meaning |
|---|---|
| `delaySeconds` | minimum gap between requests to a site (minimum 2) |
| `port`, `host` | where the feeds are served (`127.0.0.1` keeps them on this computer) |
| `token` | if set, the feeds require `Authorization: Bearer <token>` |
| `allowedOrigins` | CORS origins allowed to read the feeds, e.g. `["https://<you>.github.io"]` |
| `contact` | optional contact details added to the User-Agent |
| `lines.RCI` / `lines.CEL` | per line: `enabled`, `maxPagesPerRun`, and filters on the page URL: `ships` (e.g. `["oasis", "wonder"]`), `ports` (e.g. `["fort-lauderdale"]`), `nightsMin`, `nightsMax`, `match` (any text in the URL) |

Data is kept in `data/`: `state.json` holds the latest result per itinerary and the run log, and `observations.jsonl` holds every price seen.

If either site changes its page layout, the affected pages fail with "No itinerary data on the page". `status` and the run log show those failures, and nothing is guessed. The parser is in `lib/parse.js`, and the tests use trimmed copies of real pages from both sites (`test/fixtures/`).
