# Gridiron HUD

A single-file fantasy football HUD: build any number of teams, watch their PPR points update live from real NFL box scores, and keep a stream playing in the broadcast panel while you do.

Everything lives in `index.html` — no build step, no dependencies, no API key.

## Run it

Open `index.html` in a browser, or host the folder on any static host (GitHub Pages, Netlify, S3). The live feed needs to run outside sandboxed viewers that block outbound requests.

## What it does

- **Teams** — tabs across the top; each team has its own roster, name and scoring rules. Totals on every tab update live.
- **Live scoring** — polls Sleeper's public API every 20 s while games are in progress and diffs each player's stat line. Every point change animates the row (touchdowns get the stamp and spark burst); the wire ticker carries TDs and field goals league-wide plus stat deltas for your players.
- **Search** — type-ahead over every rostered NFL player (name, team code, nickname or position) showing team, opponent, kickoff time or live clock, projection, and injury status.
- **Scoring** — full PPR by default; every rule is editable per team, with Full / Half / Standard presets. Projections are recomputed under your rules.
- **Broadcast panel** — paste a YouTube, Twitch, Kick or Vimeo link; the out-of-town slate underneath shows every game's score, clock and possession.
- **Simulation** — a built-in play-by-play engine used as a fallback (or on demand from App settings) when nothing is on.

## Data

Sleeper, key-less and CORS-open:

| Endpoint | Purpose |
|---|---|
| `/v1/state/nfl` | current season and week |
| `/scores/nfl/{type}/{season}/{week}` | kickoff times, quarter and clock, scores, possession |
| `/projections/nfl/{season}/{week}` | player index and projections |
| `/stats/nfl/{season}/{week}` | live box scores (polled) |

Teams, rosters and rules persist in the browser's `localStorage`, and — once accounts are enabled — in the signed-in user's cloud record.

## Accounts (optional, ~5 minutes)

Sign-in and cross-device sync use [Firebase](https://console.firebase.google.com) (free Spark plan; no server to run). Until it's configured the page runs local-only and hides the account button.

1. **Create a project** at console.firebase.google.com (Google Analytics can be off).
2. **Add a Web app** (Project settings → Your apps → `</>`), and copy the `firebaseConfig` values into `FIREBASE_CONFIG` at the top of the script in `index.html`. Only `apiKey`, `authDomain`, `projectId` and `appId` are needed. These are public identifiers, not secrets — access is controlled by the rules below.
3. **Authentication → Sign-in method**: enable **Google** and/or **Email/Password**.
4. **Authentication → Settings → Authorized domains**: add the domain the page is served from (for GitHub Pages, `<user>.github.io`). `localhost` is already there.
5. **Firestore Database → Create database** (production mode, any region), then **Rules** → paste and publish:

   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /users/{uid}/{document=**} {
         allow read, write: if request.auth != null && request.auth.uid == uid;
       }
     }
   }
   ```

Each user can read and write only their own `users/{uid}` document and the documents under it. The document holds their teams for both data sources plus a small name cache for rostered players; Fuel's log lives in the `users/{uid}/fuel/` sub-collection. (The earlier rules matched only `users/{uid}`; Fuel keeps working under them but shows a one-time setup notice until they're replaced.)

**How sync behaves**

- Every change (new team, rename, roster edit, scoring tweak) saves locally at once and to the cloud a moment later; the dot on the account button shows saving / saved / error.
- Signing in on a device with local teams: the cloud copy is loaded, and any local teams the cloud doesn't have are added to it (nothing is thrown away). If the cloud is empty, the local teams are uploaded.
- Edits made on another device appear live.
- Signing out leaves a copy of the teams on the device.

---

# Jeff Launch — `/space`

A second, separate page at [`space/`](space/index.html): a 3D aerial view of every active US launch site, the next rocket on the pad and its countdown, launch-day conditions, and a modelled replay of the flight.

- **Sites & launches** — [Launch Library 2](https://thespacedevs.com/llapi) (The Space Devs, key-less). US launch locations come from the API; the page opens on the active site nearest the visitor (coarse IP location, falling back to the browser's time zone). Responses are cached in `localStorage` to respect LL2's ~15 requests/hour anonymous limit, with the LL2 dev mirror as a fallback.
- **3D terrain** — Esri World Imagery draped over AWS Terrain Tiles elevation, blended across three resolutions around the pad; `MONO` switches to a contour/grid style (also the automatic fallback if imagery is blocked).
- **Vehicles** — procedural models for Falcon 9/Heavy (with Dragon), Starship, New Glenn, Vulcan, Atlas V (with Starliner), Electron, Neutron, New Shepard, plus a generic model sized from LL2's vehicle data.
- **Launch replay** — per-vehicle ascent profiles built from typical webcast timelines (Max-Q, MECO, staging, fairing sep, SECO), launch azimuth from the target orbit and site, booster recovery (drone ship, return-to-launch-site, tower catch) from LL2 landing data, broadcast-style auto camera with a booster-cam inset. If a launch is in progress when the page is open, the model plays in real time from T-0. Telemetry is modelled, not live.
- **Conditions** — [Open-Meteo](https://open-meteo.com) weather now and at T-0, scored against common launch-commit thresholds (ground and upper-level winds, precipitation, lightning potential, cloud, visibility); sun/moon, twilight-plume outlook and whether the launch is visible from the visitor; live ISS position.

Static files only, no build step; three.js loads from jsDelivr.

---

# Fuel — `/fuel`

A third, separate page at [`fuel/`](fuel/index.html): a calorie counter built for steady weight loss. Works on a phone (add it to the home screen) and on a desktop.

- **Plan** — sex, age, height, weight and activity give a resting burn (Mifflin–St Jeor) and maintenance (TDEE); the daily target is maintenance minus 500 kcal per lb/week, so the default 2 lb/week is ~1,000 kcal/day below maintenance. It never goes below 1,200 kcal (women) / 1,500 kcal (men) unless that safety minimum is switched off; when the floor kicks in, the page shows the real weekly rate. Protein/carb/fat goals come from a macro split (high-protein by default), plus fiber, saturated-fat, sodium and water goals. The target recalculates as new weights are logged, and a goal weight gives a projected date.
- **Days start at 6:00 AM** — anything logged between midnight and 5:59 AM counts toward the previous day. The header shows the countdown and the page rolls over on its own.
- **Barcode scanning** — the camera scanner uses the browser's `BarcodeDetector` where there is one (Chrome/Android) and otherwise loads a ZXing-WASM version of the same API ([`barcode-detector`](https://www.npmjs.com/package/barcode-detector), from jsDelivr), so it works on iPhone Safari too. You can also type the number or scan a photo. Codes are looked up in [Open Food Facts](https://world.openfoodfacts.org) and then in [USDA FoodData Central](https://fdc.nal.usda.gov) branded foods. If a product can't be found or has no calorie data, you get a form to fill in from the label, and it's saved with the barcode for next time.
- **Search** — your own foods and meals first, then USDA generic foods (with household portions like "1 medium" or "1 cup") and Open Food Facts / USDA brands. USDA uses the shared `DEMO_KEY` (about 30 searches/hour); a free personal key from api.data.gov can be pasted on the Plan tab.
- **Quick add** — Recent, Favorites, Frequent and Meals chips on the Today screen add a food in one tap at the amount you last used. There's also a quick-calories box, "copy yesterday's breakfast", and **Save as a meal** on any meal.
- **Meal builder** — add every ingredient (search, scan or pick), set how many servings it makes, and optionally the cooked weight. Then log it by the serving or by the gram.
- **Also** — water glasses, exercise (MET-based estimates that count only calories above resting, optionally added to the day's budget), weigh-ins, and editing or undoing any entry.
- **History** — 7/30/90-day stats (average intake vs. target, days on target, estimated fat loss from the logged deficit, weight change, logging streak), a calories-vs-target chart, a weight trend with a 7-day average and projection, a month calendar colored by how each day went, and a list of every logged day. Tap any day to view or edit it.
- **Data** — sign-in is required (the same Firebase account as Gridiron HUD). The log is stored as small documents under `users/{uid}/fuel/` so it never approaches Firestore's 1 MB-per-document limit: `meta` (plan, settings, weigh-ins), one `m-YYYY-MM` per month of days, and the food library and saved meals sharded across `foods-0…15` and `recipes-0…7`. Only changed records are written. This needs the sub-collection rule above. Under the older rules, Fuel falls back to the `fuel` field of `users/{uid}` and shows a setup notice; once the rules are updated, it moves the data over and removes the old field on its own. The browser keeps a copy so the page works offline: a device that has signed in before opens without a connection and uploads its changes when it's back online. If a different account signs in on the same device, that device's copy is cleared first, so two people's logs never mix. Sign-out is refused while changes are still waiting to upload. You can also back up and restore as JSON and export the daily log as CSV.

Static files only, no build step.
