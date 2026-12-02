// Online food data: Open Food Facts (barcodes + brands, key-less) and
// USDA FoodData Central (generic foods + US branded, free api.data.gov key;
// DEMO_KEY works for light use).

const OFF = 'https://world.openfoodfacts.org';
const FDC = 'https://api.nal.usda.gov/fdc/v1';
const OFF_FIELDS = 'code,product_name,product_name_en,generic_name,brands,serving_size,serving_quantity,serving_quantity_unit,nutriments,quantity,image_front_small_url';

async function getJSON(url, ms = 12000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (r.status === 404) return null;
    if (r.status === 429) throw new Error('rate-limited');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}
const num = v => { const n = typeof v === 'string' ? parseFloat(v) : v; return isFinite(n) ? n : null; };
const tidy = s => String(s || '').replace(/\s+/g, ' ').trim();
const titleCase = s => s.toLowerCase().replace(/(^|[\s(/-])([a-z])/g, (m, a, b) => a + b.toUpperCase());

/* ---------- barcodes ---------- */
export function upceToUpca(e) {
  // 8-digit UPC-E (number system + 6 + check) → 12-digit UPC-A
  if (!/^[01]\d{7}$/.test(e)) return null;
  const ns = e[0], d = e.slice(1, 7), chk = e[7], last = d[5];
  let body;
  if ('012'.includes(last)) body = d.slice(0, 2) + last + '0000' + d.slice(2, 5);
  else if (last === '3') body = d.slice(0, 3) + '00000' + d.slice(3, 5);
  else if (last === '4') body = d.slice(0, 4) + '00000' + d[4];
  else body = d.slice(0, 5) + '0000' + last;
  return ns + body + chk;
}
export function validGtin(code) {
  if (!/^\d{8}$|^\d{12,14}$/.test(code)) return false;
  const ds = code.split('').map(Number), chk = ds.pop();
  let s = 0; ds.reverse().forEach((d, i) => { s += d * (i % 2 === 0 ? 3 : 1); });
  return (10 - (s % 10)) % 10 === chk;
}
export function normalizeCode(raw, format) {
  let c = String(raw || '').replace(/\D/g, '');
  if (format === 'upc_e' || (c.length === 8 && /^[01]/.test(c) && !validGtin(c))) c = upceToUpca(c) || c;
  return c;
}
export function codeVariants(c) {
  const v = new Set([c]);
  const core = c.replace(/^0+/, '');
  if (core.length <= 13) v.add(core.padStart(13, '0'));
  if (core.length <= 12) v.add(core.padStart(12, '0'));
  if (core.length <= 14) v.add(core.padStart(14, '0'));
  if (c.length === 8 && c[0] === '0') { const a = upceToUpca(c); if (a) { v.add(a); v.add('0' + a); } }
  return [...v];
}
export const sameCode = (a, b) => !!a && !!b && String(a).replace(/^0+/, '') === String(b).replace(/^0+/, '');

/* ---------- Open Food Facts ---------- */
function offToFood(p) {
  if (!p) return null;
  const nm = p.nutriments || {};
  const name = tidy(p.product_name || p.product_name_en || p.generic_name);
  if (!name) return null;
  const k = key => num(nm[key]);
  let kcal100 = k('energy-kcal_100g'), kcalS = k('energy-kcal_serving');
  if (kcal100 == null && k('energy_100g') != null && (nm.energy_unit || 'kJ') !== 'kcal') kcal100 = k('energy_100g') / 4.184;
  if (kcalS == null && k('energy_serving') != null && (nm.energy_unit || 'kJ') !== 'kcal') kcalS = k('energy_serving') / 4.184;
  const per100 = {
    kcal: kcal100, pro: k('proteins_100g'), carb: k('carbohydrates_100g'), fat: k('fat_100g'), fib: k('fiber_100g'),
    sug: k('sugars_100g'), sat: k('saturated-fat_100g'), sod: k('sodium_100g') != null ? k('sodium_100g') * 1000 : (k('salt_100g') != null ? k('salt_100g') * 400 : null),
  };
  const perS = {
    kcal: kcalS, pro: k('proteins_serving'), carb: k('carbohydrates_serving'), fat: k('fat_serving'), fib: k('fiber_serving'),
    sug: k('sugars_serving'), sat: k('saturated-fat_serving'), sod: k('sodium_serving') != null ? k('sodium_serving') * 1000 : null,
  };
  let sg = num(p.serving_quantity);
  const unit = String(p.serving_quantity_unit || '').toLowerCase();
  const liq = unit === 'ml' || /\bml\b/i.test(p.serving_size || '') && !/\bg\b/i.test(p.serving_size || '');
  if (unit && !['g', 'ml'].includes(unit)) sg = null;
  let n, sl;
  if (sg > 0 && per100.kcal != null) { n = {}; for (const key in per100) if (per100[key] != null) n[key] = per100[key] * sg / 100; sl = tidy(p.serving_size) || `${sg} ${liq ? 'ml' : 'g'}`; }
  else if (perS.kcal != null) { n = {}; for (const key in perS) if (perS[key] != null) n[key] = perS[key]; sl = tidy(p.serving_size) || '1 serving'; if (!(sg > 0)) sg = null; }
  else if (per100.kcal != null) { n = {}; for (const key in per100) if (per100[key] != null) n[key] = per100[key]; sg = 100; sl = liq ? '100 ml' : '100 g'; }
  else { n = null; sl = tidy(p.serving_size); }
  return {
    id: 'off_' + p.code, src: 'off', code: p.code, name, brand: tidy((p.brands || '').split(',')[0]), sl, sg: sg || null, liq: !!liq,
    n, img: p.image_front_small_url || '', pkg: tidy(p.quantity), portions: [],
  };
}
export async function offByCode(code) {
  for (const c of codeVariants(code)) {
    const j = await getJSON(`${OFF}/api/v2/product/${c}.json?fields=${OFF_FIELDS}`);
    if (j && j.status === 1 && j.product) { const f = offToFood(Object.assign({ code: c }, j.product)); if (f) return f; }
  }
  return null;
}
export async function offSearch(q) {
  const u = `${OFF}/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=20&sort_by=unique_scans_n&fields=${OFF_FIELDS}`;
  const j = await getJSON(u, 15000);
  return ((j && j.products) || []).map(offToFood).filter(f => f && f.n && f.n.kcal != null);
}

/* ---------- USDA FoodData Central ---------- */
const NUTR = { 1008: 'kcal', 1003: 'pro', 1005: 'carb', 1004: 'fat', 1079: 'fib', 2000: 'sug', 1258: 'sat', 1093: 'sod' };
const NUM = { 208: 'kcal', 203: 'pro', 205: 'carb', 204: 'fat', 291: 'fib', 269: 'sug', 606: 'sat', 307: 'sod' };
function fdcToFood(f) {
  const per100 = {}; let kj = null, atwater = null;
  for (const n of f.foodNutrients || []) {
    const id = n.nutrientId, nr = String(n.nutrientNumber || ''), v = num(n.value); const unit = String(n.unitName || '').toUpperCase();
    if (v == null) continue;
    if ((id === 1008 || nr === '208') && unit === 'KCAL') per100.kcal = v;
    else if ((id === 2047 || id === 2048 || nr === '957' || nr === '958') && unit === 'KCAL') atwater = atwater == null ? v : atwater;
    else if (nr === '268' || (id === 1062)) kj = v;
    else { const key = NUTR[id] || NUM[nr]; if (key && per100[key] == null) per100[key] = v; }
  }
  if (per100.kcal == null) per100.kcal = atwater != null ? atwater : kj != null ? kj / 4.184 : (per100.pro != null || per100.carb != null || per100.fat != null) ? 4 * (per100.pro || 0) + 4 * (per100.carb || 0) + 9 * (per100.fat || 0) : null;
  if (per100.kcal == null) return null;
  const branded = f.dataType === 'Branded';
  const su = String(f.servingSizeUnit || '').toLowerCase();
  const liq = su === 'ml' || su === 'mlt';
  let sg = 100, sl = liq ? '100 ml' : '100 g';
  if (branded && num(f.servingSize) > 0 && ['g', 'grm', 'ml', 'mlt'].includes(su)) {
    sg = num(f.servingSize);
    const hh = tidy(f.householdServingFullText);
    sl = hh ? `${hh} (${Math.round(sg * 10) / 10} ${liq ? 'ml' : 'g'})` : `${Math.round(sg * 10) / 10} ${liq ? 'ml' : 'g'}`;
  }
  const n = {}; for (const k in per100) n[k] = per100[k] * sg / 100;
  const portions = [];
  for (const m of f.foodMeasures || []) {
    const g = num(m.gramWeight), l = tidy(m.disseminationText);
    if (g > 0 && l && !/quantity not specified/i.test(l) && portions.length < 8) portions.push({ l, g });
  }
  let name = tidy(f.description);
  if (branded) name = titleCase(name);
  return {
    id: 'fdc_' + f.fdcId, src: 'fdc', code: f.gtinUpc || '', name, brand: branded ? titleCase(tidy(f.brandName || f.brandOwner || '')) : (f.dataType === 'Survey (FNDDS)' ? 'USDA · common food' : 'USDA'),
    sl, sg, liq, n, portions, generic: !branded,
  };
}
const fdcKey = k => encodeURIComponent((k || '').trim() || 'DEMO_KEY');
export async function fdcSearch(q, key, { branded = true, generic = true } = {}) {
  const types = [generic && 'Foundation', generic && 'SR Legacy', generic && 'Survey (FNDDS)', branded && 'Branded'].filter(Boolean).join(',');
  const j = await getJSON(`${FDC}/foods/search?api_key=${fdcKey(key)}&query=${encodeURIComponent(q)}&pageSize=25&dataType=${encodeURIComponent(types)}`, 15000);
  return ((j && j.foods) || []).map(fdcToFood).filter(Boolean);
}
export async function fdcByCode(code, key) {
  const j = await getJSON(`${FDC}/foods/search?api_key=${fdcKey(key)}&query=${encodeURIComponent(code.replace(/^0+/, ''))}&pageSize=10&dataType=Branded`, 12000);
  const hit = ((j && j.foods) || []).find(f => sameCode(f.gtinUpc, code));
  return hit ? fdcToFood(hit) : null;
}

export async function lookupCode(code, key) {
  let err = null, partial = null;
  try { const f = await offByCode(code); if (f && f.n && f.n.kcal != null) return { food: f }; if (f) partial = f; } catch (e) { err = e; }
  try { const f = await fdcByCode(code, key); if (f) return { food: f }; } catch (e) { err = err || e; }
  if (partial) return { food: partial, incomplete: true };
  return { food: null, error: err };
}

export async function searchOnline(q, key) {
  const [fdc, off] = await Promise.allSettled([fdcSearch(q, key), offSearch(q)]);
  const a = fdc.status === 'fulfilled' ? fdc.value : [], b = off.status === 'fulfilled' ? off.value : [];
  const generic = a.filter(f => f.generic), brandFdc = a.filter(f => !f.generic);
  const seen = new Set(), out = [];
  for (const f of [...generic, ...b, ...brandFdc]) {
    const k = (f.name + '|' + f.brand).toLowerCase();
    if (seen.has(k)) continue; seen.add(k); out.push(f);
  }
  const errors = [fdc, off].filter(r => r.status === 'rejected').map(r => r.reason && r.reason.message);
  return { foods: out, errors };
}
