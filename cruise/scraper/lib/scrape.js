// One polite scraping run for one cruise line.
//
// Rules this keeps:
//   - robots.txt is fetched every run and obeyed (and its Crawl-delay, if any);
//   - only the line's own sitemap and its public itinerary pages are requested —
//     no booking, room-selection, account or API endpoints;
//   - one request at a time per site, at least `delaySeconds` apart;
//   - the client says who it is (User-Agent), and nothing tries to look like a
//     browser or get around a refusal: if the site blocks or rate-limits, the run
//     stops, and the line backs off before its next run.
import { parseRobots, rulesFor, isAllowed } from './robots.js';
import { extractItinerary, normalizeItinerary, looksBlocked } from './parse.js';
import { urlMatches } from './lines.js';

// Says what it is. Add contact details with the `contact` config setting if you like.
export const userAgent = cfg => `CruiseRadar-scraper/1.0 (personal price tracker${cfg.contact ? '; ' + cfg.contact : ''})`;
const AGENT_TOKEN = 'CruiseRadar-scraper';
const sleep = ms => new Promise(r => setTimeout(r, ms));

class Blocked extends Error {}

export class LineScraper {
  constructor(line, store, cfg, log = console.log) {
    this.line = line; this.store = store; this.cfg = cfg; this.log = log;
    this.lineCfg = cfg.lines?.[line.code] || {};
    this.last = 0;
  }

  async get(url, { accept = 'text/html' } = {}) {
    const wait = this.delayMs - (Date.now() - this.last);
    if (wait > 0) await sleep(wait + Math.random() * this.delayMs * 0.2);
    this.last = Date.now();
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 45000);
    try {
      const res = await fetch(url, { headers: { 'User-Agent': userAgent(this.cfg), Accept: accept, 'Accept-Language': 'en-US' }, redirect: 'follow', signal: ctl.signal });
      const body = await res.text();
      if (looksBlocked(res.status, body)) throw new Blocked(`${new URL(url).hostname} refused the request (HTTP ${res.status}).`);
      return { status: res.status, body, url: res.url };
    } finally { clearTimeout(t); }
  }

  async run({ max } = {}) {
    const L = this.store.line(this.line.code);
    const run = { startedAt: new Date().toISOString(), pages: 0, saved: 0, failed: 0, skippedByRobots: 0, blocked: false, error: null };
    try {
      if (L.blockedUntil && Date.parse(L.blockedUntil) > Date.now())
        throw new Error(`Backing off after a block until ${L.blockedUntil}.`);
      this.delayMs = Math.max(2, Number(this.cfg.delaySeconds) || 8) * 1000;

      // robots.txt
      const robotsRes = await this.get(`${this.line.origin}/robots.txt`, { accept: 'text/plain' });
      const group = rulesFor(parseRobots(robotsRes.status === 200 ? robotsRes.body : ''), AGENT_TOKEN);
      if (group.crawlDelay) this.delayMs = Math.max(this.delayMs, group.crawlDelay * 1000);
      this.allowed = u => isAllowed(group, u);

      // sitemap (refreshed daily)
      if (!L.sitemap || Date.now() - Date.parse(L.sitemap.fetchedAt) > 24 * 36e5) {
        if (!this.allowed(this.line.sitemap)) throw new Error('robots.txt disallows the itinerary sitemap.');
        const sm = await this.get(this.line.sitemap, { accept: 'application/xml' });
        const urls = [...sm.body.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(m => m[1])
          .filter(u => new URL(u).origin === this.line.origin && /\/itinerary\//.test(new URL(u).pathname));
        if (!urls.length) throw new Error('The itinerary sitemap had no itinerary pages (its format may have changed).');
        L.sitemap = { fetchedAt: new Date().toISOString(), urls };
        this.log(`[${this.line.code}] sitemap: ${urls.length} itinerary pages`);
      }

      // choose pages: matching the config, least recently scraped first. Several
      // sitemap URLs can show the same itinerary; once we know that, only one of
      // them is fetched per run.
      L.pages ??= {};
      const seen = u => Date.parse(L.pages[u]?.lastScrapedAt || 0) || 0;
      const sorted = L.sitemap.urls.filter(u => urlMatches(u, this.lineCfg)).sort((a, b) => seen(a) - seen(b));
      const covered = new Set(), candidates = [];
      for (const u of sorted) {
        const pkg = L.pages[u]?.packageCode;
        if (pkg && covered.has(pkg)) continue;
        if (pkg) covered.add(pkg);
        candidates.push(u);
      }
      const limit = Math.max(1, Number(max ?? this.lineCfg.maxPagesPerRun ?? 40));
      const batch = candidates.slice(0, limit);
      this.log(`[${this.line.code}] ${candidates.length} pages match the filters; scraping ${batch.length}`);

      const doneThisRun = new Set();
      for (const url of batch) {
        if (!this.allowed(url)) { run.skippedByRobots++; continue; }
        run.pages++;
        try {
          const res = await this.get(url);
          if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
          const { record, error } = normalizeItinerary(extractItinerary(res.body), { url, lineCode: this.line.code });
          if (error) throw new Error(error);
          const now = new Date().toISOString();
          L.pages[url] = { lastScrapedAt: now, packageCode: record.packageCode, lastError: null };
          const dupe = doneThisRun.has(record.packageCode);
          doneThisRun.add(record.packageCode);
          L.packages[record.packageCode] = { ...record, url: L.packages[record.packageCode]?.url || url, currency: this.line.currency, lastScrapedAt: now, lastError: null };
          if (dupe) { this.log(`[${this.line.code}] ${url} shows ${record.packageCode}, already read this run`); this.store.save(); continue; }
          if (record.lowestPrice) {
            this.store.addObservation({ line: this.line.code, packageCode: record.packageCode, sailDate: record.sailDate,
              observedAt: now, amount: record.lowestPrice.amount, total: record.lowestPrice.total, currency: this.line.currency,
              tags: record.tags, url });
            run.saved++;
          }
          this.log(`[${this.line.code}] ${record.packageCode} ${record.ship.name} ${record.sailDate}: ${record.lowestPrice ? '$' + record.lowestPrice.amount + ' pp' : 'no price shown'}`);
        } catch (e) {
          if (e instanceof Blocked) throw e;
          run.failed++;
          L.pages[url] = { ...(L.pages[url] || {}), lastScrapedAt: new Date().toISOString(), lastError: e.message };
          this.log(`[${this.line.code}] failed ${url}: ${e.message}`);
        }
        this.store.save();
      }
      L.consecutiveBlocks = 0;
    } catch (e) {
      run.error = e.message;
      if (e instanceof Blocked) {
        run.blocked = true;
        L.consecutiveBlocks = (L.consecutiveBlocks || 0) + 1;
        const hours = Math.min(48, 2 ** L.consecutiveBlocks);   // 2h, 4h, 8h ... up to 48h
        L.blockedUntil = new Date(Date.now() + hours * 36e5).toISOString();
      }
      this.log(`[${this.line.code}] run stopped: ${e.message}`);
    }
    run.finishedAt = new Date().toISOString();
    this.store.addRun(this.line.code, run);
    this.store.save();
    return run;
  }
}
