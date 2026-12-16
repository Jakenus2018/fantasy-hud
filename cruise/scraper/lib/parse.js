// Parsing for the cruise lines' public itinerary pages.
//
// Both sites are Next.js apps that stream their page data into the HTML as
// `self.__next_f.push([1, "<chunk>"])` scripts. The itinerary page's data holds
// one `"itinerary":{"packageCode":...}` object with the package, its ship, ports
// and a featured sailing with the lowest advertised price. This reads that
// object straight from the HTML the server sends; nothing else is requested.

export function flightData(html) {
  let out = '';
  const re = /self\.__next_f\.push\((\[[\s\S]*?\])\)<\/script>/g;
  let m;
  while ((m = re.exec(html))) {
    try {
      const arr = JSON.parse(m[1]);
      if (typeof arr[1] === 'string') out += arr[1];
    } catch { /* not a data chunk */ }
  }
  return out;
}

// The balanced JSON object that starts at the first '{' at/after `from`.
function objectAt(s, from) {
  const start = s.indexOf('{', from);
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let k = start; k < s.length; k++) {
    const c = s[k];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) {
      try { return JSON.parse(s.slice(start, k + 1)); } catch { return null; }
    }
  }
  return null;
}

export function extractItinerary(html) {
  const data = flightData(html);
  const key = '"itinerary":{"packageCode"';
  const i = data.indexOf(key);
  if (i < 0) return null;
  return objectAt(data, i + '"itinerary":'.length);
}

// A page the site serves instead of content when it refuses a client.
export function looksBlocked(status, html) {
  return status === 403 || status === 429 || status === 503 || /IS ON VACATION|Access Denied|Request unsuccessful/i.test(html.slice(0, 20000));
}

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// Normalize to what the store keeps. Returns null (with a reason) when the page
// lacks what we need, so a layout change is reported instead of guessed around.
export function normalizeItinerary(it, { url, lineCode }) {
  if (!it) return { error: 'No itinerary data on the page (the page layout may have changed).' };
  const missing = ['packageCode', 'sailDate', 'totalNights', 'ship'].filter(k => it[k] == null);
  if (missing.length) return { error: `Itinerary data is missing ${missing.join(', ')}.` };
  const chapters = Array.isArray(it.chapters) ? it.chapters : [];
  const embark = chapters.find(c => c.activity === 'EMBARK') || chapters[0];
  const calls = chapters.filter(c => c.type === 'LOCATION' && !['EMBARK', 'DEBARK'].includes(c.activity)).map(c => c.name);
  const amount = num(it.lowestPrice?.amount), total = num(it.lowestPrice?.total);
  return {
    record: {
      line: lineCode,
      packageCode: String(it.packageCode),
      groupId: it.groupId || null,
      url,
      name: it.name || null,
      nights: Number(it.totalNights),
      ship: { code: it.ship.code || null, name: it.ship.name || null },
      destination: it.destination?.name || null,
      departurePort: embark ? { code: embark.code || null, name: embark.name || null } : null,
      portsOfCall: [...new Set(calls)],
      sailDate: String(it.sailDate).slice(0, 10),
      totalSailings: num(it.totalSailings),
      voyageType: it.voyageType || null,
      isAllInclusive: typeof it.isAllInclusive === 'boolean' ? it.isAllInclusive : null,
      tags: (it.tags || []).map(t => t.label).filter(Boolean),
      // per person; total is the page's total for the default two guests
      lowestPrice: amount == null ? null : { amount, total },
    },
  };
}
