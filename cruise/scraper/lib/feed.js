// Serves scraped data in the CruiseRadar provider feed contract
// (cruise/docs/provider-feed.md): one feed per cruise line, at /rci/ and /cel/.
import http from 'node:http';
import { LINES } from './lines.js';

export const CATEGORY_NAME = 'Lowest advertised fare';
const sep = '@';
export const refOf = p => `${p.packageCode}${sep}${p.sailDate}`;

export function sailingOf(p) {
  return {
    ref: refOf(p), ship_code: p.ship?.code, ship_name: p.ship?.name, departure_date: p.sailDate, nights: p.nights,
    departure_port: p.departurePort, region: p.destination, itinerary_name: p.name, ports_of_call: p.portsOfCall,
  };
}

export function createFeedServer(store, cfg) {
  const origins = cfg.allowedOrigins?.length ? cfg.allowedOrigins : ['*'];
  return http.createServer((req, res) => {
    const origin = req.headers.origin;
    const allow = origins.includes('*') ? '*' : origins.includes(origin) ? origin : null;
    if (allow) {
      res.setHeader('Access-Control-Allow-Origin', allow);
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Accept');
      res.setHeader('Access-Control-Allow-Private-Network', 'true');   // https page → localhost (Chrome)
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
    const send = (code, obj) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(obj)); };
    if (req.method !== 'GET') return send(405, { error: 'GET only' });
    if (cfg.token && req.headers.authorization !== `Bearer ${cfg.token}`) return send(401, { error: 'Bad or missing token' });

    const u = new URL(req.url, 'http://localhost');
    const [feedPath, ...rest] = u.pathname.split('/').filter(Boolean);
    const line = Object.values(LINES).find(l => l.feedPath === feedPath);
    if (!line) return send(404, { error: 'Use /rci/ or /cel/', feeds: Object.values(LINES).map(l => `/${l.feedPath}/`) });
    const L = store.line(line.code);
    const pkgs = Object.values(L.packages).filter(p => p.packageCode && p.sailDate);
    const route = rest.join('/');

    if (route === 'status') {
      const lastRun = L.runs[0] || null, lastGood = L.runs.find(r => !r.error && r.pages > 0) || null;
      return send(200, {
        cruise_line: line.code,
        capabilities: {
          cruise_search: true, ships: true, sailings: true, stateroom_categories: false, stateroom_pricing: true,
          beverage: false, excursion: false, dining: false, internet: false, spa: false, gratuities: false,
        },
        rate_limit_per_hour: null,
        pricing_source: `Public itinerary pages on ${new URL(line.origin).hostname}, read by the CruiseRadar scraper ` +
          `(lowest advertised fare per person for each itinerary's featured sailing, ${line.currency}). ` +
          `${pkgs.length} itineraries scraped${lastGood ? `; last good run ${lastGood.finishedAt}` : ''}.`,
        limitations: 'Only the lowest advertised fare that the itinerary page shows, for the one sailing date the page features. ' +
          'The page does not say which stateroom category the price is for, or whether taxes and fees are included. ' +
          'No per-category, per-date, package, excursion, dining, internet or spa prices (those load from booking systems the scraper does not use). ' +
          (L.blockedUntil && Date.parse(L.blockedUntil) > Date.now() ? `The site refused the scraper; paused until ${L.blockedUntil}.` : ''),
        scraper: { last_run: lastRun, blocked_until: L.blockedUntil, itineraries: pkgs.length },
      });
    }
    if (route === 'ships') {
      const ships = new Map();
      for (const p of pkgs) if (p.ship?.name) ships.set(p.ship.code || p.ship.name, { code: p.ship.code, name: p.ship.name });
      return send(200, { ships: [...ships.values()] });
    }
    if (route === 'sailings') {
      const q = Object.fromEntries(u.searchParams);
      const list = pkgs.filter(p =>
        (!q.from || p.sailDate >= q.from) && (!q.to || p.sailDate <= q.to) &&
        (!q.ship || p.ship?.code === q.ship) && (!q.region || p.destination === q.region) &&
        (!q.port || p.departurePort?.code === q.port) &&
        (!q.nights_min || p.nights >= Number(q.nights_min)) && (!q.nights_max || p.nights <= Number(q.nights_max)));
      return send(200, { sailings: list.map(sailingOf) });
    }
    const m = route.match(/^sailings\/([^/]+)\/(pricing|addons)$/);
    if (m) {
      if (m[2] === 'addons') return send(200, { addons: [] });
      const [code, date] = decodeURIComponent(m[1]).split(sep);
      const p = L.packages[code];
      if (!p) return send(404, { error: 'Unknown sailing' });
      // The page only prices its featured sailing; if that has moved to another
      // date, there is no current price for this one.
      if (p.sailDate !== date || !p.lowestPrice)
        return send(200, { observed_at: p.lastScrapedAt, currency: p.currency, staterooms: [],
          note: p.sailDate !== date ? `The itinerary page now features ${p.sailDate}, not ${date}.` : 'The page showed no price.' });
      return send(200, {
        observed_at: p.lastScrapedAt, currency: p.currency,
        staterooms: [{ category_name: CATEGORY_NAME, price: p.lowestPrice.amount, basis: 'per_person', occupancy: 2,
          promotion: p.tags?.length ? p.tags.join(' · ') : undefined }],
      });
    }
    return send(404, { error: 'Not found' });
  });
}
