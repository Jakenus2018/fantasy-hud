// The standard provider interface every cruise line integration implements.
//
// Neither Royal Caribbean nor Celebrity publishes a public pricing API. A
// provider therefore connects to an *authorized* feed: a partner or
// distribution API reached through a commercial agreement, or a collector
// service you operate under such an agreement, that serves the JSON contract in
// docs/provider-feed.md. Until a feed is configured and answering, the provider
// reports itself as not connected and the app uses only prices you record or
// import, each labelled with where it came from. Nothing is ever fabricated to
// fill the gap.
//
// Each provider instance keeps its own status, capability matrix, job log,
// rate limit and configuration. One provider's success says nothing about
// another's.
import { all, one, val, run, tx, write, now } from '../db.js';
import { recordObservation } from '../prices.js';

export const CAPABILITIES = ['cruise_search', 'ships', 'sailings', 'stateroom_categories', 'stateroom_pricing',
  'beverage', 'excursion', 'dining', 'internet', 'spa', 'gratuities', 'price_history'];
export const CAPABILITY_LABEL = {
  cruise_search: 'Cruise search', ships: 'Ship information', sailings: 'Sailing dates',
  stateroom_categories: 'Stateroom categories', stateroom_pricing: 'Stateroom pricing',
  beverage: 'Beverage packages', excursion: 'Shore excursions', dining: 'Dining packages',
  internet: 'Internet packages', spa: 'Spa packages', gratuities: 'Gratuities', price_history: 'Historical price tracking',
};
const ADDON_CAPS = ['beverage', 'excursion', 'dining', 'internet', 'spa', 'gratuities'];
const BASES = ['per_person', 'per_person_per_day', 'per_device', 'per_device_per_day', 'per_cabin', 'per_booking'];

export class ProviderNotConnected extends Error {
  constructor(provider) {
    super(`${provider.displayName} is not connected. ${provider.accessRequirements}`);
    this.name = 'ProviderNotConnected';
  }
}
class FeedError extends Error {
  constructor(m, status, fatal = false) { super(m); this.name = 'FeedError'; this.status = status; this.fatal = fatal; }
}

export class CruiseLineProvider {
  // ---- set by each cruise line's subclass
  static providerKey = null;          // 'RoyalCaribbeanProvider'
  static displayName = null;
  static lineCode = null;             // cruise_lines.code
  static catalog = null;              // the line's catalog module (category/fare rules)
  static pricingSource = '';          // what "connected" pricing would come from
  static apiLimitations = '';
  static accessRequirements = '';
  static timeoutMs = 20000;

  get providerKey() { return this.constructor.providerKey; }
  get displayName() { return this.constructor.displayName; }
  get lineCode() { return this.constructor.lineCode; }
  get catalog() { return this.constructor.catalog; }
  get accessRequirements() { return this.constructor.accessRequirements; }

  // Create/refresh this provider's own data_providers row and capability matrix.
  register() {
    const lid = val('SELECT id FROM cruise_lines WHERE code = ?', [this.lineCode]);
    if (!lid) throw new Error(`Cruise line ${this.lineCode} is not in cruise_lines`);
    const C = this.constructor;
    run(`INSERT INTO data_providers (cruise_line_id, provider_key, display_name, transport, connection_status, status_detail,
           pricing_source, api_limitations, access_requirements)
         VALUES (?,?,?, 'partner_feed', 'not_configured', ?, ?, ?, ?)
         ON CONFLICT(provider_key) DO UPDATE SET display_name=excluded.display_name, access_requirements=excluded.access_requirements,
           -- keep what a connected feed reported about itself
           pricing_source = CASE WHEN data_providers.connection_status IN ('connected','degraded') THEN data_providers.pricing_source ELSE excluded.pricing_source END,
           api_limitations = CASE WHEN data_providers.connection_status IN ('connected','degraded') THEN data_providers.api_limitations ELSE excluded.api_limitations END`,
      [lid, C.providerKey, C.displayName, 'No authorized feed configured.', C.pricingSource, C.apiLimitations, C.accessRequirements]);
    this.id = val('SELECT id FROM data_providers WHERE provider_key = ?', [C.providerKey]);
    this.lineId = lid;
    run('INSERT OR IGNORE INTO provider_config (provider_id, enabled, updated_at) VALUES (?, 0, ?)', [this.id, now()]);
    for (const cap of CAPABILITIES)
      run(`INSERT OR IGNORE INTO provider_capabilities (provider_id, capability, availability, note) VALUES (?,?,?,?)`,
        [this.id, cap, 'manual_only', 'No feed connected — record or import prices by hand.']);
    if (!this.isConfigured()) this.markDisconnected();
    return this;
  }

  // ---------------------------------------------------------------- status
  config() { return one('SELECT * FROM provider_config WHERE provider_id = ?', [this.id]); }
  isConfigured() { const c = this.config(); return !!(c && c.enabled && c.base_url); }
  status() {
    return {
      ...one('SELECT * FROM data_providers WHERE id = ?', [this.id]),
      capabilities: all('SELECT * FROM provider_capabilities WHERE provider_id = ? ORDER BY rowid', [this.id]),
      failedJobs: val("SELECT count(*) FROM collection_jobs WHERE provider_id = ? AND status = 'failed'", [this.id]),
      failedJobs7d: val("SELECT count(*) FROM collection_jobs WHERE provider_id = ? AND status = 'failed' AND started_at >= ?",
        [this.id, new Date(Date.now() - 7 * 864e5).toISOString()]),
      lastJob: one('SELECT * FROM collection_jobs WHERE provider_id = ? ORDER BY id DESC LIMIT 1', [this.id]),
      config: this.config(),
    };
  }
  saveConfig({ base_url, api_token, enabled, poll_minutes }) {
    const c = this.config();
    if (base_url) {
      let u; try { u = new URL(base_url); } catch { throw new Error('Feed URL is not a valid URL.'); }
      if (u.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(u.hostname)) throw new Error('Feed URL must use https.');
    }
    write(`UPDATE provider_config SET base_url = ?, api_token = ?, enabled = ?, poll_minutes = ?, updated_at = ? WHERE provider_id = ?`,
      [base_url ?? c.base_url, api_token ?? c.api_token, enabled == null ? c.enabled : enabled ? 1 : 0,
        poll_minutes ?? c.poll_minutes, now(), this.id]);
    if (!this.isConfigured()) this.markDisconnected();
    else write(`UPDATE data_providers SET connection_status = 'awaiting_authorization',
        status_detail = 'Feed configured; not yet verified. Run “Test connection”.' WHERE id = ? AND connection_status IN ('not_configured','disabled')`, [this.id]);
  }
  markDisconnected() {
    const c = this.config();
    const st = c && c.base_url && !c.enabled ? 'disabled' : 'not_configured';
    write(`UPDATE data_providers SET connection_status = ?, status_detail = ? WHERE id = ?`,
      [st, st === 'disabled' ? 'Feed configured but switched off.' : 'No authorized feed configured.', this.id]);
    write(`UPDATE provider_capabilities SET availability = 'manual_only', note = 'No feed connected — record or import prices by hand.' WHERE provider_id = ?`, [this.id]);
  }

  // -------------------------------------------------------------- transport
  #calls = [];
  async request(path, params = {}) {
    if (!this.isConfigured()) throw new ProviderNotConnected(this);
    const c = this.config(), p = one('SELECT rate_limit_per_hour FROM data_providers WHERE id = ?', [this.id]);
    const hourAgo = Date.now() - 36e5;
    this.#calls = this.#calls.filter(t => t > hourAgo);
    if (p.rate_limit_per_hour && this.#calls.length >= p.rate_limit_per_hour)
      throw new FeedError(`Rate limit reached (${p.rate_limit_per_hour} requests/hour). Try again later.`, 429);
    this.#calls.push(Date.now());
    const url = new URL(path.replace(/^\//, ''), c.base_url.endsWith('/') ? c.base_url : c.base_url + '/');
    for (const [k, v] of Object.entries(params)) if (v != null && v !== '') url.searchParams.set(k, v);
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), this.constructor.timeoutMs);
    let res;
    try {
      res = await fetch(url, { headers: { Accept: 'application/json', ...(c.api_token ? { Authorization: `Bearer ${c.api_token}` } : {}) },
        signal: ctl.signal });
    } catch (e) {
      throw new FeedError(e.name === 'AbortError' ? 'The feed did not answer in time.'
        : 'Could not reach the feed (network error, or the feed does not allow requests from this site — CORS).');
    } finally { clearTimeout(t); }
    if (res.status === 401 || res.status === 403) throw new FeedError('The feed refused the credentials (HTTP ' + res.status + ').', res.status);
    if (res.status === 429) throw new FeedError('The feed is rate-limiting requests (HTTP 429).', 429);
    if (!res.ok) throw new FeedError(`The feed answered HTTP ${res.status}.`, res.status);
    try { return await res.json(); } catch { throw new FeedError('The feed did not return JSON.'); }
  }

  // Run one collection job, recording its outcome against this provider only.
  async job(type, target, fn) {
    const started = now();
    if (!this.isConfigured()) {
      write(`INSERT INTO collection_jobs (provider_id, cruise_line_id, job_type, target, status, started_at, finished_at, error)
             VALUES (?,?,?,?, 'skipped', ?, ?, ?)`, [this.id, this.lineId, type, target, started, now(), 'Provider not connected']);
      throw new ProviderNotConnected(this);
    }
    const jobId = write(`INSERT INTO collection_jobs (provider_id, cruise_line_id, job_type, target, status, started_at)
                         VALUES (?,?,?,?, 'running', ?)`, [this.id, this.lineId, type, target, started]).id;
    try {
      const n = await fn();
      tx(() => {
        run(`UPDATE collection_jobs SET status = 'succeeded', finished_at = ?, records_written = ? WHERE id = ?`, [now(), n || 0, jobId]);
        run(`UPDATE data_providers SET connection_status = 'connected', status_detail = ?, last_checked_at = ?, last_success_at = ?,
               consecutive_failures = 0 WHERE id = ?`, [`Last ${type} job succeeded.`, now(), now(), this.id]);
      });
      return n;
    } catch (e) {
      const fails = val('SELECT consecutive_failures FROM data_providers WHERE id = ?', [this.id]) + 1;
      tx(() => {
        run(`UPDATE collection_jobs SET status = 'failed', finished_at = ?, error = ? WHERE id = ?`, [now(), e.message, jobId]);
        run(`UPDATE data_providers SET connection_status = ?, status_detail = ?, last_checked_at = ?, last_error_at = ?, last_error = ?,
               consecutive_failures = ? WHERE id = ?`,
        [e.status === 401 || e.status === 403 ? 'awaiting_authorization' : e.fatal || fails >= 3 ? 'error' : 'degraded',
          e.message, now(), now(), e.message, fails, this.id]);
      });
      throw e;
    }
  }

  // ------------------------------------------------------- the interface
  // GET /status → { cruise_line, capabilities: {cap: bool}, rate_limit_per_hour?, pricing_source?, limitations? }
  async testConnection() {
    return this.job('status', null, async () => {
      const r = await this.request('status');
      if (r.cruise_line && r.cruise_line !== this.lineCode)
        throw new FeedError(`This feed serves cruise line "${r.cruise_line}", not ${this.lineCode}. Each cruise line needs its own feed.`, null, true);
      const caps = r.capabilities || {};
      tx(() => {
        for (const cap of CAPABILITIES) {
          const live = cap === 'price_history' ? !!caps.stateroom_pricing : !!caps[cap];
          run(`UPDATE provider_capabilities SET availability = ?, note = ?, last_success_at = CASE WHEN ? THEN ? ELSE last_success_at END
               WHERE provider_id = ? AND capability = ?`,
          [live ? 'live' : 'unavailable', live ? 'Reported available by the feed.' : 'The feed does not offer this — record it by hand.',
            live ? 1 : 0, now(), this.id, cap]);
        }
        run(`UPDATE data_providers SET rate_limit_per_hour = ?, pricing_source = COALESCE(?, pricing_source),
             api_limitations = COALESCE(?, api_limitations) WHERE id = ?`,
        [Number(r.rate_limit_per_hour) || null, r.pricing_source || null, r.limitations || null, this.id]);
      });
      return 0;
    });
  }

  capability(cap) { return val('SELECT availability FROM provider_capabilities WHERE provider_id = ? AND capability = ?', [this.id, cap]); }
  // Checked before a job runs, so a feed that simply lacks a data type isn't
  // counted as a failure. (Unconfigured providers fall through to job(), which
  // logs the skipped run.)
  requireCapability(cap) {
    if (!this.isConfigured()) return;
    const a = this.capability(cap);
    if (a !== 'live') throw new FeedError(`${this.displayName}: the connected feed does not provide ${CAPABILITY_LABEL[cap].toLowerCase()}.`);
  }
  touchCapability(cap) {
    run('UPDATE provider_capabilities SET last_success_at = ? WHERE provider_id = ? AND capability = ?', [now(), this.id, cap]);
  }

  // GET /ships → { ships: [{ code?, name, ship_class?, year_entered_service? }] }
  async syncShips() {
    this.requireCapability('ships');
    return this.job('ships', null, async () => {
      const r = await this.request('ships');
      if (!Array.isArray(r.ships)) throw new FeedError('Feed /ships: expected { ships: [...] }.');
      return tx(() => {
        let n = 0;
        for (const s of r.ships) { if (!s.name) continue; this.upsertShip(s); n++; }
        this.touchCapability('ships');
        return n;
      });
    });
  }

  // GET /sailings?... → { sailings: [Sailing] }; stored locally and returned as sailing ids.
  async searchCruises(q = {}) {
    let ids = [];
    this.requireCapability('cruise_search');
    await this.job('search', JSON.stringify(q), async () => {
      const r = await this.request('sailings', {
        from: q.from, to: q.to, ship: q.shipCode, port: q.portCode, region: q.region,
        nights_min: q.nightsMin, nights_max: q.nightsMax,
      });
      if (!Array.isArray(r.sailings)) throw new FeedError('Feed /sailings: expected { sailings: [...] }.');
      ids = tx(() => r.sailings.map(s => this.upsertSailing(s)).filter(Boolean));
      tx(() => { this.touchCapability('cruise_search'); this.touchCapability('sailings'); });
      return ids.length;
    });
    return ids;
  }

  // GET /sailings/{ref}/pricing → { observed_at?, currency?, staterooms: [StateroomPrice] }
  async collectPricing(sailingId) {
    const s = this.sailingFor(sailingId);
    this.requireCapability('stateroom_pricing');
    return this.job('pricing', s.external_ref, async () => {
      const r = await this.request(`sailings/${encodeURIComponent(s.external_ref)}/pricing`);
      if (!Array.isArray(r.staterooms)) throw new FeedError('Feed pricing: expected { staterooms: [...] }.');
      return tx(() => {
        let n = 0;
        for (const raw of r.staterooms) {
          const p = this.normalizeStateroomPrice(raw, r);
          if (!p) continue;
          if (this.recordOnce({ ...p, sailing_id: s.id, subject_type: 'stateroom', provider_id: this.id, source_kind: 'provider',
            observed_at: r.observed_at || now(), currency: r.currency || p.currency || 'USD',
            source_detail: `${this.displayName} feed` })) n++;
        }
        this.touchCapability('stateroom_pricing'); this.touchCapability('stateroom_categories'); this.touchCapability('price_history');
        return n;
      });
    });
  }

  // GET /sailings/{ref}/addons?type=beverage → { addons: [AddonPrice] }
  async collectAddons(sailingId, type) {
    const s = this.sailingFor(sailingId);
    this.requireCapability(type);
    return this.job(`addons:${type}`, s.external_ref, async () => {
      const r = await this.request(`sailings/${encodeURIComponent(s.external_ref)}/addons`, { type });
      if (!Array.isArray(r.addons)) throw new FeedError('Feed add-ons: expected { addons: [...] }.');
      return tx(() => {
        let n = 0;
        for (const raw of r.addons) {
          const p = this.normalizeAddonPrice({ ...raw, type: raw.type || type });
          if (!p) continue;
          if (this.recordOnce({ ...p, sailing_id: s.id, subject_type: 'addon', provider_id: this.id, source_kind: 'provider',
            observed_at: r.observed_at || now(), currency: r.currency || p.currency || 'USD',
            source_detail: `${this.displayName} feed` })) n++;
        }
        this.touchCapability(type);
        return n;
      });
    });
  }

  // Collect everything the feed offers for one sailing.
  async collectSailing(sailingId) {
    const out = { pricing: 0, addons: 0, errors: [] };
    if (this.capability('stateroom_pricing') === 'live')
      try { out.pricing = await this.collectPricing(sailingId); } catch (e) { out.errors.push(e.message); }
    for (const t of ADDON_CAPS)
      if (this.capability(t) === 'live')
        try { out.addons += await this.collectAddons(sailingId, t); } catch (e) { out.errors.push(e.message); }
    return out;
  }

  // A feed answering again with the same reading (same time, same price) is not a new observation.
  recordOnce(o) {
    const dup = val(`SELECT id FROM price_observations WHERE provider_id = ? AND sailing_id = ? AND stateroom_category_id IS ?
        AND addon_product_id IS ? AND fare_type_id IS ? AND price_basis = ? AND observed_at = ? AND price_cents = ?`,
    [this.id, o.sailing_id, o.stateroom_category_id ?? null, o.addon_product_id ?? null, o.fare_type_id ?? null, o.price_basis,
      o.observed_at, o.price_cents]);
    if (dup) return false;
    recordObservation(o, { inTx: true });
    return true;
  }

  // ----------------------------------------------------- normalization
  sailingFor(id) {
    const s = one('SELECT * FROM sailings WHERE id = ?', [id]);
    if (!s) throw new Error('Unknown sailing.');
    if (s.cruise_line_id !== this.lineId) throw new Error(`${this.displayName} cannot collect prices for another cruise line's sailing.`);
    if (!s.external_ref) throw new Error('This sailing has no provider reference (it was entered by hand). Find it through provider search first.');
    return s;
  }

  upsertShip(s) {
    run(`INSERT INTO ships (cruise_line_id, code, name, ship_class, year_entered_service, source) VALUES (?,?,?,?,?, 'provider')
         ON CONFLICT(cruise_line_id, name) DO UPDATE SET code = COALESCE(excluded.code, ships.code),
           ship_class = COALESCE(excluded.ship_class, ships.ship_class),
           year_entered_service = COALESCE(excluded.year_entered_service, ships.year_entered_service)`,
      [this.lineId, s.code || null, this.normalizeShipName(s.name), s.ship_class || null, s.year_entered_service || null]);
    return val('SELECT id FROM ships WHERE cruise_line_id = ? AND name = ?', [this.lineId, this.normalizeShipName(s.name)]);
  }
  normalizeShipName(name) { return String(name).trim(); }

  upsertPort(p) {
    if (!p) return null;
    const name = typeof p === 'string' ? p : p.name;
    if (!name) return null;
    run('INSERT OR IGNORE INTO ports (code, name, country) VALUES (?,?,?)', [p.code || null, name, p.country || null]);
    return val('SELECT id FROM ports WHERE name = ?', [name]);
  }

  // Sailing: { ref, ship_code?, ship_name, departure_date, nights, departure_port, region?, itinerary_name?, ports_of_call? }
  upsertSailing(x) {
    if (!x.ref || !x.departure_date || !x.nights || !(x.ship_name || x.ship_code)) return null;
    let shipId = x.ship_code ? val('SELECT id FROM ships WHERE cruise_line_id = ? AND code = ?', [this.lineId, x.ship_code]) : null;
    if (!shipId) shipId = this.upsertShip({ name: x.ship_name || x.ship_code, code: x.ship_code });
    const portId = this.upsertPort(x.departure_port);
    const calls = (x.ports_of_call || []).map(p => (typeof p === 'string' ? p : p.name)).filter(Boolean);
    run(`INSERT INTO sailings (cruise_line_id, ship_id, external_ref, departure_date, nights, departure_port_id, region,
           itinerary_name, ports_of_call, source, created_at)
         VALUES (?,?,?,?,?,?,?,?,?, 'provider', ?)
         ON CONFLICT(ship_id, departure_date) DO UPDATE SET external_ref = excluded.external_ref, nights = excluded.nights,
           departure_port_id = COALESCE(excluded.departure_port_id, sailings.departure_port_id),
           region = COALESCE(excluded.region, sailings.region), itinerary_name = COALESCE(excluded.itinerary_name, sailings.itinerary_name),
           ports_of_call = COALESCE(excluded.ports_of_call, sailings.ports_of_call)`,
      [this.lineId, shipId, String(x.ref), x.departure_date.slice(0, 10), Number(x.nights), portId, x.region || null,
        x.itinerary_name || null, calls.length ? JSON.stringify(calls) : null, now()]);
    return val('SELECT id FROM sailings WHERE ship_id = ? AND departure_date = ?', [shipId, x.departure_date.slice(0, 10)]);
  }

  // Map a feed's category onto this line's own catalog. Unknown names are added
  // as new categories of this line using the line's naming rules; a name the
  // rules can't place is filed as 'other' and kept out of comparisons.
  resolveCategory({ category_code, category_name }) {
    const byCode = category_code && one('SELECT id FROM stateroom_categories WHERE cruise_line_id = ? AND code = ?', [this.lineId, category_code]);
    if (byCode) return byCode.id;
    const name = (category_name || category_code || '').trim();
    if (!name) return null;
    const byName = one('SELECT id, code FROM stateroom_categories WHERE cruise_line_id = ? AND lower(name) = lower(?)', [this.lineId, name]);
    if (byName) {
      if (category_code && !byName.code) run('UPDATE stateroom_categories SET code = ? WHERE id = ?', [category_code, byName.id]);
      return byName.id;
    }
    const rule = this.classifyCategory(name);
    return run(`INSERT INTO stateroom_categories (cruise_line_id, code, name, family, tier, compare_key, rank, source)
                VALUES (?,?,?,?,?,?,?, 'provider')`,
      [this.lineId, category_code || null, name, rule.family, rule.tier || null, rule.compare_key || null, 500]).id;
  }
  classifyCategory(name) {
    for (const [re, r] of this.catalog.CATEGORY_RULES) if (re.test(name)) return r;
    return { family: 'other', compare_key: null };
  }
  resolveFare(raw) {
    if (!raw) return null;
    const code = this.fareCodeFor(raw);
    return val('SELECT id FROM fare_types WHERE cruise_line_id = ? AND code = ?', [this.lineId, code]);
  }
  fareCodeFor(raw) {
    const s = String(raw);
    const exact = val('SELECT code FROM fare_types WHERE cruise_line_id = ? AND (code = ? OR lower(name) = lower(?))', [this.lineId, s, s]);
    if (exact) return exact;
    for (const [re, code] of this.catalog.FARE_RULES) if (re.test(s)) return code;
    return null;
  }
  resolvePromotion(name) {
    if (!name) return null;
    run(`INSERT OR IGNORE INTO promotions (cruise_line_id, name, source) VALUES (?,?, 'provider')`, [this.lineId, name]);
    return val('SELECT id FROM promotions WHERE cruise_line_id = ? AND name = ?', [this.lineId, name]);
  }
  resolveAddon(raw) {
    const type = raw.type;
    if (!ADDON_CAPS.includes(type) || !raw.name) return null;
    const portId = type === 'excursion' ? this.upsertPort(raw.port) : null;
    const ex = one(`SELECT id FROM addon_products WHERE cruise_line_id = ? AND product_type = ? AND (code = ? OR lower(name) = lower(?)) AND port_id IS ?`,
      [this.lineId, type, raw.code || '\u0000', raw.name, portId]);
    if (ex) return ex.id;
    return run(`INSERT INTO addon_products (cruise_line_id, product_type, code, name, default_basis, compare_key, attributes, port_id,
                  activity, duration_hours, description, source) VALUES (?,?,?,?,?,?,?,?,?,?,?, 'provider')`,
      [this.lineId, type, raw.code || null, raw.name, BASES.includes(raw.basis) ? raw.basis : null,
        this.addonCompareKey(raw), raw.attributes ? JSON.stringify(raw.attributes) : null, portId,
        raw.activity || null, raw.duration_hours || null, raw.description || null]).id;
  }
  // Products from a feed are only paired with the other line's when the line's
  // own mapping says so; by default an unknown product gets no compare key.
  addonCompareKey(raw) { return raw.type === 'excursion' && raw.activity ? `excursion.${raw.activity}` : null; }

  // StateroomPrice: { category_code?, category_name, fare?, promotion?, price, basis?, occupancy?, taxes_included? }
  normalizeStateroomPrice(raw) {
    const cat = this.resolveCategory(raw);
    const price = Number(raw.price);
    if (!cat || !Number.isFinite(price) || price < 0) return null;
    return {
      stateroom_category_id: cat, fare_type_id: this.resolveFare(raw.fare), promotion_id: this.resolvePromotion(raw.promotion),
      price_cents: Math.round(price * 100), price_basis: BASES.includes(raw.basis) ? raw.basis : 'per_person',
      occupancy: raw.occupancy ?? 2, taxes_included: raw.taxes_included == null ? null : raw.taxes_included ? 1 : 0,
    };
  }
  // AddonPrice: { type, code?, name, price, basis?, port?, activity?, duration_hours? }
  normalizeAddonPrice(raw) {
    const id = this.resolveAddon(raw);
    const price = Number(raw.price);
    if (!id || !Number.isFinite(price) || price < 0) return null;
    const def = val('SELECT default_basis FROM addon_products WHERE id = ?', [id]);
    return { addon_product_id: id, price_cents: Math.round(price * 100),
      price_basis: BASES.includes(raw.basis) ? raw.basis : def || 'per_person' };
  }
}
