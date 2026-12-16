// Per-cruise-line settings. Each line is scraped, rate-limited, blocked and
// reported on its own; nothing from one line is ever filed under the other.

export const LINES = {
  RCI: {
    code: 'RCI', name: 'Royal Caribbean International', feedPath: 'rci',
    origin: 'https://www.royalcaribbean.com',
    sitemap: 'https://www.royalcaribbean.com/sitemap/sitemap_itineraries.xml',
    currency: 'USD',                   // the US English site
  },
  CEL: {
    code: 'CEL', name: 'Celebrity Cruises', feedPath: 'cel',
    origin: 'https://www.celebritycruises.com',
    sitemap: 'https://www.celebritycruises.com/sitemap/sitemap_itineraries.xml',
    currency: 'USD',
  },
};

// What the URL slug says, so pages can be chosen without fetching them:
// /itinerary/3-night-perfect-day-cococay-bahamas-cruise-from-fort-lauderdale-on-oasis-OA3BH183
export function slugInfo(url) {
  const slug = new URL(url).pathname.split('/').pop() || '';
  const m = slug.match(/^(.*)-([A-Z0-9]{6,})$/);
  const words = m ? m[1] : slug, code = m ? m[2] : null;
  const nights = Number((words.match(/^(\d+)-night/) || [])[1]) || null;
  const on = words.lastIndexOf('-on-'), from = words.lastIndexOf('-from-');
  return {
    slug, packageCode: code, nights,
    ship: on >= 0 ? words.slice(on + 4) : null,
    port: from >= 0 ? words.slice(from + 6, on > from ? on : undefined) : null,
  };
}

// cfg: { ships?: string[], ports?: string[], nightsMin?, nightsMax?, match?: string[] }
export function urlMatches(url, cfg = {}) {
  const s = slugInfo(url);
  const has = (list, v) => !list?.length || (v && list.some(x => v.includes(x.toLowerCase().replace(/\s+/g, '-'))));
  if (!has(cfg.ships, s.ship)) return false;
  if (!has(cfg.ports, s.port)) return false;
  if (cfg.nightsMin && (!s.nights || s.nights < cfg.nightsMin)) return false;
  if (cfg.nightsMax && (!s.nights || s.nights > cfg.nightsMax)) return false;
  if (cfg.match?.length && !cfg.match.some(x => s.slug.includes(x.toLowerCase()))) return false;
  return true;
}
