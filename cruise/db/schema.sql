-- CruiseRadar schema, version 1.
--
-- Written in the SQLite dialect (the browser runs it with sql.js), and kept to
-- portable SQL so it also runs on a server database with minor type changes.
--
-- Every cruise-line-specific record carries cruise_line_id. Triggers at the end
-- refuse any row that links records from two different cruise lines (a Celebrity
-- price against a Royal Caribbean sailing, a Royal Caribbean cabin category on a
-- Celebrity ship, and so on), so the lines can never be mixed by accident.
--
-- Adding a cruise line (Carnival, Norwegian, MSC, Princess, ...) is a new row in
-- cruise_lines plus its provider and catalog modules; no table changes.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version     INTEGER PRIMARY KEY,
  applied_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  key    TEXT PRIMARY KEY,
  value  TEXT
);

-- ---------------------------------------------------------------- cruise lines
CREATE TABLE IF NOT EXISTS cruise_lines (
  id             INTEGER PRIMARY KEY,
  code           TEXT NOT NULL UNIQUE,          -- 'RCI', 'CEL', later 'CCL', 'NCL', ...
  name           TEXT NOT NULL,
  short_name     TEXT NOT NULL,
  parent_company TEXT,
  website        TEXT,
  currency       TEXT NOT NULL DEFAULT 'USD',
  brand_color    TEXT,
  is_enabled     INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
  sort_order     INTEGER NOT NULL DEFAULT 100,
  notes          TEXT
);

-- --------------------------------------------------------------- data providers
-- One row per integration. Status is tracked per provider and never inferred
-- from another provider's status.
CREATE TABLE IF NOT EXISTS data_providers (
  id                    INTEGER PRIMARY KEY,
  cruise_line_id        INTEGER NOT NULL REFERENCES cruise_lines(id),
  provider_key          TEXT NOT NULL UNIQUE,   -- 'RoyalCaribbeanProvider', 'CelebrityCruisesProvider'
  display_name          TEXT NOT NULL,
  transport             TEXT NOT NULL,          -- 'partner_feed', 'manual'
  connection_status     TEXT NOT NULL DEFAULT 'not_configured'
                        CHECK (connection_status IN ('not_configured', 'awaiting_authorization',
                                                     'connected', 'degraded', 'error', 'disabled')),
  status_detail         TEXT,
  pricing_source        TEXT,                   -- where prices come from when connected
  api_limitations       TEXT,                   -- rate limits, coverage gaps, terms
  access_requirements   TEXT,                   -- what is needed before it can connect
  last_checked_at       TEXT,
  last_success_at       TEXT,
  last_error_at         TEXT,
  last_error            TEXT,
  consecutive_failures  INTEGER NOT NULL DEFAULT 0,
  rate_limit_per_hour   INTEGER,
  UNIQUE (cruise_line_id, provider_key)
);

-- Connection settings (feed URL, token). Kept out of backups unless asked.
CREATE TABLE IF NOT EXISTS provider_config (
  provider_id   INTEGER PRIMARY KEY REFERENCES data_providers(id) ON DELETE CASCADE,
  base_url      TEXT,
  api_token     TEXT,
  enabled       INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  poll_minutes  INTEGER NOT NULL DEFAULT 360,
  updated_at    TEXT
);

-- What each provider can actually deliver, per data type.
CREATE TABLE IF NOT EXISTS provider_capabilities (
  provider_id      INTEGER NOT NULL REFERENCES data_providers(id) ON DELETE CASCADE,
  capability       TEXT NOT NULL
                   CHECK (capability IN ('cruise_search', 'ships', 'sailings', 'stateroom_categories',
                                         'stateroom_pricing', 'beverage', 'excursion', 'dining',
                                         'internet', 'spa', 'gratuities', 'price_history')),
  availability     TEXT NOT NULL DEFAULT 'unavailable'
                   CHECK (availability IN ('live', 'manual_only', 'unavailable', 'unknown')),
  last_success_at  TEXT,
  note             TEXT,
  PRIMARY KEY (provider_id, capability)
);

CREATE TABLE IF NOT EXISTS collection_jobs (
  id               INTEGER PRIMARY KEY,
  provider_id      INTEGER NOT NULL REFERENCES data_providers(id),
  cruise_line_id   INTEGER NOT NULL REFERENCES cruise_lines(id),
  job_type         TEXT NOT NULL,                -- 'status', 'ships', 'search', 'pricing', 'addons'
  target           TEXT,
  status           TEXT NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'skipped')),
  started_at       TEXT NOT NULL,
  finished_at      TEXT,
  records_written  INTEGER NOT NULL DEFAULT 0,
  error            TEXT
);
CREATE INDEX IF NOT EXISTS ix_jobs_provider ON collection_jobs (provider_id, started_at);

-- ------------------------------------------------------------------ reference
CREATE TABLE IF NOT EXISTS ports (
  id        INTEGER PRIMARY KEY,
  code      TEXT UNIQUE,
  name      TEXT NOT NULL UNIQUE,
  country   TEXT,
  region    TEXT
);

CREATE TABLE IF NOT EXISTS ships (
  id                    INTEGER PRIMARY KEY,
  cruise_line_id        INTEGER NOT NULL REFERENCES cruise_lines(id),
  code                  TEXT,
  name                  TEXT NOT NULL,
  ship_class            TEXT,
  year_entered_service  INTEGER,
  status                TEXT NOT NULL DEFAULT 'active',
  source                TEXT NOT NULL DEFAULT 'reference'
                        CHECK (source IN ('reference', 'provider', 'manual', 'sample')),
  notes                 TEXT,
  UNIQUE (cruise_line_id, name)
);

-- Cabin categories are defined per cruise line. `family` is the broad type used
-- for loose comparisons; `compare_key` is a narrower equivalence class, and two
-- categories are only shown as directly comparable when the keys match.
CREATE TABLE IF NOT EXISTS stateroom_categories (
  id              INTEGER PRIMARY KEY,
  cruise_line_id  INTEGER NOT NULL REFERENCES cruise_lines(id),
  code            TEXT,                          -- line-specific code, when known
  name            TEXT NOT NULL,
  family          TEXT NOT NULL CHECK (family IN ('inside', 'oceanview', 'balcony', 'suite', 'other')),
  tier            TEXT,                          -- 'Concierge Class', 'AquaClass', 'The Retreat', ...
  compare_key     TEXT,                          -- 'balcony.standard', 'balcony.enhanced', 'suite.entry', ...
  rank            INTEGER NOT NULL DEFAULT 100,
  ship_classes    TEXT,                          -- JSON array; NULL = offered across the fleet
  inclusions      TEXT,                          -- JSON array of line-defined perks
  description     TEXT,
  source          TEXT NOT NULL DEFAULT 'reference'
                  CHECK (source IN ('reference', 'provider', 'manual', 'sample')),
  UNIQUE (cruise_line_id, name)
);

-- Fare structures differ by line (e.g. Celebrity's All Included vs. Cruise Only;
-- Royal Caribbean's standard vs. non-refundable deposit fares).
CREATE TABLE IF NOT EXISTS fare_types (
  id              INTEGER PRIMARY KEY,
  cruise_line_id  INTEGER NOT NULL REFERENCES cruise_lines(id),
  code            TEXT NOT NULL,
  name            TEXT NOT NULL,
  refundable      INTEGER CHECK (refundable IN (0, 1)),
  inclusions      TEXT,                          -- JSON array of inclusion keys bundled into the fare
  description     TEXT,
  source          TEXT NOT NULL DEFAULT 'reference'
                  CHECK (source IN ('reference', 'provider', 'manual', 'sample')),
  UNIQUE (cruise_line_id, code)
);

CREATE TABLE IF NOT EXISTS promotions (
  id              INTEGER PRIMARY KEY,
  cruise_line_id  INTEGER NOT NULL REFERENCES cruise_lines(id),
  name            TEXT NOT NULL,
  description     TEXT,
  valid_from      TEXT,
  valid_to        TEXT,
  terms_url       TEXT,
  source          TEXT NOT NULL DEFAULT 'manual'
                  CHECK (source IN ('reference', 'provider', 'manual', 'sample')),
  UNIQUE (cruise_line_id, name)
);

-- -------------------------------------------------------------------- sailings
CREATE TABLE IF NOT EXISTS sailings (
  id                 INTEGER PRIMARY KEY,
  cruise_line_id     INTEGER NOT NULL REFERENCES cruise_lines(id),
  ship_id            INTEGER NOT NULL REFERENCES ships(id),
  external_ref       TEXT,                       -- the provider's sailing id
  departure_date     TEXT NOT NULL,              -- YYYY-MM-DD
  nights             INTEGER NOT NULL CHECK (nights > 0),
  departure_port_id  INTEGER REFERENCES ports(id),
  region             TEXT,                       -- 'Caribbean', 'Bahamas', 'Alaska', 'Europe', ...
  itinerary_name     TEXT,
  ports_of_call      TEXT,                       -- JSON array of port names
  source             TEXT NOT NULL DEFAULT 'manual'
                     CHECK (source IN ('reference', 'provider', 'manual', 'sample')),
  is_sample          INTEGER NOT NULL DEFAULT 0 CHECK (is_sample IN (0, 1)),
  created_at         TEXT NOT NULL,
  UNIQUE (ship_id, departure_date)
);
CREATE INDEX IF NOT EXISTS ix_sailings_line_date ON sailings (cruise_line_id, departure_date);

-- ------------------------------------------------------------------- add-ons
CREATE TABLE IF NOT EXISTS addon_products (
  id              INTEGER PRIMARY KEY,
  cruise_line_id  INTEGER NOT NULL REFERENCES cruise_lines(id),
  product_type    TEXT NOT NULL
                  CHECK (product_type IN ('beverage', 'excursion', 'dining', 'internet', 'spa', 'gratuities')),
  code            TEXT,
  name            TEXT NOT NULL,
  default_basis   TEXT CHECK (default_basis IN ('per_person', 'per_person_per_day', 'per_device',
                                                'per_device_per_day', 'per_cabin', 'per_booking')),
  compare_key     TEXT,                          -- products are only paired when keys match
  attributes      TEXT,                          -- JSON object: line-defined terms (caps, what's covered)
  port_id         INTEGER REFERENCES ports(id),  -- shore excursions
  activity        TEXT,                          -- excursions: 'beach', 'snorkel', 'tour', ...
  duration_hours  REAL,
  description     TEXT,
  source          TEXT NOT NULL DEFAULT 'reference'
                  CHECK (source IN ('reference', 'provider', 'manual', 'sample')),
  UNIQUE (cruise_line_id, product_type, name, port_id)
);

-- --------------------------------------------------------- price observations
-- One row each time a price is seen. Never edited after the fact except to
-- delete; history is the sequence of observations.
CREATE TABLE IF NOT EXISTS price_observations (
  id                     INTEGER PRIMARY KEY,
  cruise_line_id         INTEGER NOT NULL REFERENCES cruise_lines(id),
  sailing_id             INTEGER NOT NULL REFERENCES sailings(id) ON DELETE CASCADE,
  subject_type           TEXT NOT NULL CHECK (subject_type IN ('stateroom', 'addon')),
  stateroom_category_id  INTEGER REFERENCES stateroom_categories(id),
  addon_product_id       INTEGER REFERENCES addon_products(id),
  fare_type_id           INTEGER REFERENCES fare_types(id),
  promotion_id           INTEGER REFERENCES promotions(id),
  price_cents            INTEGER NOT NULL CHECK (price_cents >= 0),
  currency               TEXT NOT NULL DEFAULT 'USD',
  price_basis            TEXT NOT NULL
                         CHECK (price_basis IN ('per_person', 'per_person_per_day', 'per_device',
                                                'per_device_per_day', 'per_cabin', 'per_booking')),
  occupancy              INTEGER,
  taxes_included         INTEGER CHECK (taxes_included IN (0, 1)),
  observed_at            TEXT NOT NULL,
  provider_id            INTEGER REFERENCES data_providers(id),
  source_kind            TEXT NOT NULL CHECK (source_kind IN ('provider', 'manual', 'import', 'sample')),
  source_detail          TEXT,
  source_url             TEXT,
  is_sample              INTEGER NOT NULL DEFAULT 0 CHECK (is_sample IN (0, 1)),
  created_at             TEXT NOT NULL,
  CHECK ((subject_type = 'stateroom' AND stateroom_category_id IS NOT NULL AND addon_product_id IS NULL)
      OR (subject_type = 'addon' AND addon_product_id IS NOT NULL AND stateroom_category_id IS NULL)),
  CHECK (source_kind <> 'provider' OR provider_id IS NOT NULL),
  CHECK ((source_kind = 'sample') = (is_sample = 1))
);
CREATE INDEX IF NOT EXISTS ix_obs_sailing ON price_observations (sailing_id, subject_type, observed_at);
CREATE INDEX IF NOT EXISTS ix_obs_line ON price_observations (cruise_line_id, observed_at);

-- ------------------------------------------------------------ watchlist/alerts
CREATE TABLE IF NOT EXISTS watchlist_items (
  id                     INTEGER PRIMARY KEY,
  cruise_line_id         INTEGER NOT NULL REFERENCES cruise_lines(id),
  sailing_id             INTEGER NOT NULL REFERENCES sailings(id) ON DELETE CASCADE,
  stateroom_category_id  INTEGER REFERENCES stateroom_categories(id),
  addon_product_id       INTEGER REFERENCES addon_products(id),
  target_price_cents     INTEGER,
  alert_drop_pct         REAL DEFAULT 5,
  notes                  TEXT,
  created_at             TEXT NOT NULL,
  UNIQUE (sailing_id, stateroom_category_id, addon_product_id)
);

CREATE TABLE IF NOT EXISTS alerts (
  id                 INTEGER PRIMARY KEY,
  cruise_line_id     INTEGER NOT NULL REFERENCES cruise_lines(id),
  watchlist_item_id  INTEGER REFERENCES watchlist_items(id) ON DELETE CASCADE,
  observation_id     INTEGER REFERENCES price_observations(id) ON DELETE CASCADE,
  kind               TEXT NOT NULL CHECK (kind IN ('price_drop', 'target_reached', 'price_rise', 'provider')),
  message            TEXT NOT NULL,
  created_at         TEXT NOT NULL,
  read_at            TEXT
);

-- ------------------------------------------------- cross-line integrity guards
CREATE TRIGGER IF NOT EXISTS trg_sailing_line_ins BEFORE INSERT ON sailings
WHEN (SELECT cruise_line_id FROM ships WHERE id = NEW.ship_id) IS NOT NEW.cruise_line_id
BEGIN SELECT RAISE(ABORT, 'sailing.cruise_line_id does not match its ship''s cruise line'); END;

CREATE TRIGGER IF NOT EXISTS trg_sailing_line_upd BEFORE UPDATE OF ship_id, cruise_line_id ON sailings
WHEN (SELECT cruise_line_id FROM ships WHERE id = NEW.ship_id) IS NOT NEW.cruise_line_id
BEGIN SELECT RAISE(ABORT, 'sailing.cruise_line_id does not match its ship''s cruise line'); END;

CREATE TRIGGER IF NOT EXISTS trg_obs_line BEFORE INSERT ON price_observations
WHEN (SELECT cruise_line_id FROM sailings WHERE id = NEW.sailing_id) IS NOT NEW.cruise_line_id
  OR (NEW.stateroom_category_id IS NOT NULL AND
      (SELECT cruise_line_id FROM stateroom_categories WHERE id = NEW.stateroom_category_id) IS NOT NEW.cruise_line_id)
  OR (NEW.addon_product_id IS NOT NULL AND
      (SELECT cruise_line_id FROM addon_products WHERE id = NEW.addon_product_id) IS NOT NEW.cruise_line_id)
  OR (NEW.fare_type_id IS NOT NULL AND
      (SELECT cruise_line_id FROM fare_types WHERE id = NEW.fare_type_id) IS NOT NEW.cruise_line_id)
  OR (NEW.promotion_id IS NOT NULL AND
      (SELECT cruise_line_id FROM promotions WHERE id = NEW.promotion_id) IS NOT NEW.cruise_line_id)
  OR (NEW.provider_id IS NOT NULL AND
      (SELECT cruise_line_id FROM data_providers WHERE id = NEW.provider_id) IS NOT NEW.cruise_line_id)
BEGIN SELECT RAISE(ABORT, 'price observation links records from different cruise lines'); END;

CREATE TRIGGER IF NOT EXISTS trg_watch_line BEFORE INSERT ON watchlist_items
WHEN (SELECT cruise_line_id FROM sailings WHERE id = NEW.sailing_id) IS NOT NEW.cruise_line_id
  OR (NEW.stateroom_category_id IS NOT NULL AND
      (SELECT cruise_line_id FROM stateroom_categories WHERE id = NEW.stateroom_category_id) IS NOT NEW.cruise_line_id)
  OR (NEW.addon_product_id IS NOT NULL AND
      (SELECT cruise_line_id FROM addon_products WHERE id = NEW.addon_product_id) IS NOT NEW.cruise_line_id)
BEGIN SELECT RAISE(ABORT, 'watchlist item links records from different cruise lines'); END;

CREATE TRIGGER IF NOT EXISTS trg_job_line BEFORE INSERT ON collection_jobs
WHEN (SELECT cruise_line_id FROM data_providers WHERE id = NEW.provider_id) IS NOT NEW.cruise_line_id
BEGIN SELECT RAISE(ABORT, 'collection job cruise line does not match its provider'); END;

INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (1, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'));
