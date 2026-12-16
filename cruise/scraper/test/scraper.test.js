import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseRobots, rulesFor, isAllowed } from '../lib/robots.js';
import { extractItinerary, normalizeItinerary, looksBlocked, flightData } from '../lib/parse.js';
import { slugInfo, urlMatches } from '../lib/lines.js';
import { Store } from '../lib/store.js';
import { createFeedServer } from '../lib/feed.js';

const fixture = name => JSON.parse(fs.readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
// Wrap an itinerary object the way the sites stream it: inside a Next.js flight chunk.
const page = it => {
  const chunk = `3b:["$","$L40",null,{"children":["$","$L42",null,{"itinerary":${JSON.stringify(it)},"locale":"en"}]}]\n`;
  return `<html><script>self.__next_f.push([1,${JSON.stringify('0:"$Sreact.fragment"\n')}])</script>` +
    `<script>self.__next_f.push([1,${JSON.stringify(chunk)}])</script></html>`;
};

test('robots: the real rules for both sites', () => {
  const rci = rulesFor(parseRobots(`User-agent: DotBot\nDisallow: /\n\nUser-agent: *\nDisallow: /booking/\nDisallow: /room-selection/\nDisallow: /mycruises/\nDisallow: /*/flights/\nAllow: /*/flights/bookFlights\n`), 'CruiseRadar-scraper');
  assert.equal(isAllowed(rci, 'https://www.royalcaribbean.com/itinerary/3-night-x-OA3BH183'), true);
  assert.equal(isAllowed(rci, 'https://www.royalcaribbean.com/booking/x'), false);
  assert.equal(isAllowed(rci, 'https://www.royalcaribbean.com/room-selection/x'), false);
  assert.equal(isAllowed(rci, '/usa/flights/x'), false);
  assert.equal(isAllowed(rci, '/usa/flights/bookFlights'), true);
  const cel = rulesFor(parseRobots(`User-agent: *\nDisallow: /search/\nDisallow: /itinerary-details/\nDisallow: /*/itinerary-details/\nDisallow: /room-selection?\n`), 'CruiseRadar-scraper');
  assert.equal(isAllowed(cel, '/itinerary/4-night-key-west-RF4BH329'), true);
  assert.equal(isAllowed(cel, '/itinerary-details/x'), false);
  assert.equal(isAllowed(cel, '/gb/itinerary-details/x'), false);
  assert.equal(isAllowed(cel, '/search/x'), false);
  assert.equal(isAllowed(cel, '/room-selection?x=1'), false);
  const own = rulesFor(parseRobots('User-agent: *\nAllow: /\n\nUser-agent: cruiseradar-scraper\nDisallow: /\nCrawl-delay: 30'), 'CruiseRadar-scraper');
  assert.equal(isAllowed(own, '/itinerary/x'), false);
  assert.equal(own.crawlDelay, 30);
});

test('slug: ship, port and nights from the URL', () => {
  const s = slugInfo('https://www.royalcaribbean.com/itinerary/3-night-perfect-day-cococay-bahamas-cruise-from-fort-lauderdale-on-oasis-OA3BH183');
  assert.deepEqual([s.packageCode, s.nights, s.ship, s.port], ['OA3BH183', 3, 'oasis', 'fort-lauderdale']);
  const u = 'https://www.celebritycruises.com/itinerary/4-night-key-west-bahamas-from-fort-lauderdale-on-reflection-RF4BH329';
  assert.equal(urlMatches(u, { ships: ['Reflection'], nightsMax: 5 }), true);
  assert.equal(urlMatches(u, { ships: ['beyond'] }), false);
  assert.equal(urlMatches(u, { ports: ['Fort Lauderdale'], nightsMin: 7 }), false);
});

test('parse: Royal Caribbean itinerary page', () => {
  const it = extractItinerary(page(fixture('rci-OA3BH183')));
  const { record } = normalizeItinerary(it, { url: 'u', lineCode: 'RCI' });
  assert.equal(record.packageCode, 'OA3BH183');
  assert.deepEqual(record.ship, { code: 'OA', name: 'Oasis of the Seas' });
  assert.equal(record.sailDate, '2027-01-08');
  assert.equal(record.nights, 3);
  assert.deepEqual(record.departurePort, { code: 'FLL', name: 'Fort Lauderdale, Florida' });
  assert.deepEqual(record.portsOfCall, ['Nassau, Bahamas', 'Perfect Day CocoCay, Bahamas']);
  assert.deepEqual(record.lowestPrice, { amount: 297.81, total: 595.62 });
  assert.ok(record.tags.includes('Last Minute Cruise Deals'));
});

test('parse: Celebrity itinerary page', () => {
  const { record } = normalizeItinerary(extractItinerary(page(fixture('cel-BY3BH300'))), { url: 'u', lineCode: 'CEL' });
  assert.equal(record.line, 'CEL');
  assert.deepEqual(record.ship, { code: 'BY', name: 'Celebrity Beyond' });
  assert.equal(record.destination, 'Bahamas');
  assert.deepEqual(record.lowestPrice, { amount: 382.38, total: 764.76 });
});

test('parse: missing data is reported, not guessed', () => {
  assert.match(normalizeItinerary(extractItinerary('<html>nothing</html>'), { url: 'u', lineCode: 'RCI' }).error, /No itinerary data/);
  const it = fixture('rci-OA3BH183'); delete it.sailDate;
  assert.match(normalizeItinerary(it, { url: 'u', lineCode: 'RCI' }).error, /sailDate/);
  const noPrice = fixture('rci-OA3BH183'); delete noPrice.lowestPrice;
  assert.equal(normalizeItinerary(noPrice, { url: 'u', lineCode: 'RCI' }).record.lowestPrice, null);
  assert.equal(flightData('<script>self.__next_f.push([1,"a"])</script><script>self.__next_f.push([1,"b"])</script>'), 'ab');
});

test('block detection', () => {
  assert.equal(looksBlocked(200, '<h1>OOPS... LOOKS LIKE ROYALCARIBBEAN.COM IS ON VACATION</h1>'), true);
  assert.equal(looksBlocked(429, ''), true);
  assert.equal(looksBlocked(200, '<html>ok</html>'), false);
});

test('feed: serves the CruiseRadar provider contract per line', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crs-'));
  const store = new Store(dir);
  for (const [code, name] of [['RCI', 'rci-OA3BH183'], ['CEL', 'cel-BY3BH300']]) {
    const { record } = normalizeItinerary(fixture(name), { url: `https://x/${name}`, lineCode: code });
    store.line(code).packages[record.packageCode] = { ...record, currency: 'USD', lastScrapedAt: '2026-12-16T12:00:00Z' };
  }
  const server = createFeedServer(store, { token: 't' });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (p, tok = 't') => fetch(base + p, { headers: tok ? { Authorization: `Bearer ${tok}` } : {} });
  try {
    assert.equal((await get('/rci/status', null)).status, 401);
    const st = await (await get('/rci/status')).json();
    assert.equal(st.cruise_line, 'RCI');
    assert.equal(st.capabilities.stateroom_pricing, true);
    assert.equal(st.capabilities.beverage, false);
    assert.equal((await (await get('/cel/status')).json()).cruise_line, 'CEL');
    const rs = (await (await get('/rci/sailings')).json()).sailings;
    assert.equal(rs.length, 1);
    assert.equal(rs[0].ship_name, 'Oasis of the Seas');       // never the other line's ships
    assert.equal(rs[0].ref, 'OA3BH183@2027-01-08');
    const pr = await (await get(`/rci/sailings/${encodeURIComponent(rs[0].ref)}/pricing`)).json();
    assert.deepEqual(pr.staterooms.map(s => [s.category_name, s.price, s.basis]), [['Lowest advertised fare', 297.81, 'per_person']]);
    const moved = await (await get(`/rci/sailings/${encodeURIComponent('OA3BH183@2027-02-05')}/pricing`)).json();
    assert.equal(moved.staterooms.length, 0);                   // featured sailing changed: no price claimed
    assert.equal((await (await get('/cel/sailings?nights_min=5')).json()).sailings.length, 0);
    const pre = await fetch(base + '/rci/status', { method: 'OPTIONS', headers: { Origin: 'https://example.github.io' } });
    assert.equal(pre.headers.get('access-control-allow-private-network'), 'true');
  } finally { server.close(); }
});
