#!/usr/bin/env node
// CruiseRadar scraper: reads Royal Caribbean's and Celebrity's public itinerary
// pages and serves what it finds to CruiseRadar as a provider feed.
//
//   node cruiseradar-scraper.js scrape [--line RCI|CEL] [--max N]
//   node cruiseradar-scraper.js serve [--every MINUTES]
//   node cruiseradar-scraper.js status
//   node cruiseradar-scraper.js export-csv [--all] > prices.csv
//
// Settings: scraper.config.json next to this file (see scraper.config.example.json).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LINES } from './lib/lines.js';
import { Store } from './lib/store.js';
import { LineScraper } from './lib/scrape.js';
import { createFeedServer, CATEGORY_NAME } from './lib/feed.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const cmd = args[0];
const opt = name => { const i = args.indexOf(`--${name}`); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true) : undefined; };

function loadConfig() {
  const file = [path.join(here, 'scraper.config.json'), path.join(here, 'scraper.config.example.json')].find(f => fs.existsSync(f));
  const cfg = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  return { delaySeconds: 8, port: 8787, host: '127.0.0.1', dataDir: 'data', lines: {}, ...cfg };
}
const cfg = loadConfig();
const store = new Store(path.resolve(here, cfg.dataDir));
const enabledLines = () => {
  const only = opt('line');
  return Object.values(LINES).filter(l => (only ? l.code === String(only).toUpperCase() : cfg.lines?.[l.code]?.enabled !== false));
};

// Lines run one after the other; each line's run is independent of the other's.
async function scrapeAll() {
  const out = {};
  for (const line of enabledLines()) out[line.code] = await new LineScraper(line, store, cfg).run({ max: opt('max') });
  return out;
}

const csvCell = v => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

switch (cmd) {
  case 'scrape': {
    const r = await scrapeAll();
    for (const [code, run] of Object.entries(r))
      console.log(`${code}: ${run.pages} pages, ${run.saved} prices saved, ${run.failed} failed${run.error ? ` — stopped: ${run.error}` : ''}`);
    process.exitCode = Object.values(r).some(x => x.error) ? 1 : 0;
    break;
  }
  case 'serve': {
    const server = createFeedServer(store, cfg);
    server.listen(cfg.port, cfg.host, () => {
      console.log(`CruiseRadar feeds on http://${cfg.host}:${cfg.port}/rci/ and http://${cfg.host}:${cfg.port}/cel/`);
      if (!cfg.token) console.log('No token set: anything that can reach this port can read the feeds. Set "token" in scraper.config.json.');
    });
    const every = Number(opt('every'));
    if (every) {
      const minutes = Math.max(60, every);
      console.log(`Scraping every ${minutes} minutes.`);
      const tick = () => scrapeAll().catch(e => console.error(e));
      tick(); setInterval(tick, minutes * 60e3);
    }
    break;
  }
  case 'status': {
    for (const line of Object.values(LINES)) {
      const L = store.line(line.code);
      const pk = Object.values(L.packages).filter(p => p.packageCode);
      const r = L.runs[0];
      console.log(`${line.name}: ${pk.length} itineraries, ${store.observations(o => o.line === line.code).length} prices recorded`);
      console.log(`  last run: ${r ? `${r.finishedAt} — ${r.pages} pages, ${r.saved} saved, ${r.failed} failed${r.error ? `, stopped: ${r.error}` : ''}` : 'never'}`);
      if (L.blockedUntil && Date.parse(L.blockedUntil) > Date.now()) console.log(`  paused after a block until ${L.blockedUntil}`);
    }
    break;
  }
  case 'export-csv': {
    // CruiseRadar's import format (Data → Import prices). Latest price per itinerary unless --all.
    const cols = ['cruise_line', 'ship', 'departure_date', 'nights', 'departure_port', 'region', 'item_type', 'item', 'excursion_port',
      'fare', 'price', 'basis', 'occupancy', 'taxes_included', 'currency', 'observed_at', 'source_note', 'source_url'];
    let obs = store.observations();
    if (!opt('all')) {
      const latest = new Map();
      for (const o of obs) latest.set(`${o.line}|${o.packageCode}|${o.sailDate}`, o);
      obs = [...latest.values()];
    }
    const rows = [cols.join(',')];
    for (const o of obs) {
      const p = store.line(o.line).packages[o.packageCode];
      if (!p) continue;
      rows.push([LINES[o.line].name, p.ship?.name, o.sailDate, p.nights, p.departurePort?.name, p.destination, 'stateroom', CATEGORY_NAME, '',
        '', o.amount, 'per_person', 2, '', o.currency, o.observedAt,
        `Scraped from public itinerary page ${o.packageCode}${o.tags?.length ? ` (${o.tags.join(' · ')})` : ''}`, o.url].map(csvCell).join(','));
    }
    process.stdout.write(rows.join('\n') + '\n');
    break;
  }
  default:
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 11).map(l => l.replace(/^\/\/ ?/, '')).join('\n'));
}
