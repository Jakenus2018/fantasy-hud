// Data model, day boundaries and persistence for Fuel.
// Everything lives in one object (S) saved to localStorage; the cloud module
// listens for changed paths and mirrors them to Firestore.

export const NUTRIENTS = [
  { k: 'kcal', l: 'Calories', u: 'kcal' },
  { k: 'pro', l: 'Protein', u: 'g' },
  { k: 'carb', l: 'Carbs', u: 'g' },
  { k: 'fat', l: 'Fat', u: 'g' },
  { k: 'fib', l: 'Fiber', u: 'g' },
  { k: 'sug', l: 'Sugar', u: 'g' },
  { k: 'sat', l: 'Saturated fat', u: 'g' },
  { k: 'sod', l: 'Sodium', u: 'mg' },
];
export const NK = NUTRIENTS.map(n => n.k);
export const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snacks'];

/* ---------- days: a day runs 6:00 AM → 5:59 AM ---------- */
export const DAY_START_HOUR = 6;
const pad = n => String(n).padStart(2, '0');
export const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function dayKey(ts = Date.now()) {
  const d = new Date(ts);
  if (d.getHours() < DAY_START_HOUR) d.setDate(d.getDate() - 1);
  return keyOf(d);
}
export function parseKey(k) { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); }
export function addDays(k, n) { const d = parseKey(k); d.setDate(d.getDate() + n); return keyOf(d); }
export function dayStartTs(k) { const d = parseKey(k); d.setHours(DAY_START_HOUR, 0, 0, 0); return d.getTime(); }
export function nextResetTs(ts = Date.now()) { return dayStartTs(addDays(dayKey(ts), 1)); }
export function mealForTime(ts = Date.now()) {
  const h = new Date(ts).getHours();
  return h >= 6 && h < 11 ? 0 : h >= 11 && h < 16 ? 1 : h >= 16 && h < 21 ? 2 : 3;
}

/* ---------- nutrient math ---------- */
export const zeroN = () => Object.fromEntries(NK.map(k => [k, 0]));
export function addN(a, b, f = 1) { for (const k of NK) a[k] = (a[k] || 0) + ((b && b[k]) || 0) * f; return a; }
export function scaleN(n, f) { const o = {}; for (const k of NK) if (n && n[k] != null && isFinite(n[k])) o[k] = n[k] * f; return o; }
export function roundN(n) { const o = {}; for (const k of NK) if (n && n[k] != null && isFinite(n[k])) o[k] = Math.round(n[k] * 10) / 10; return o; }
export function sumEntries(list) { const t = zeroN(); for (const e of list || []) addN(t, e.n); return t; }

/* ---------- foods & units ----------
   A food stores nutrients for ONE serving (n), the serving's label (sl) and,
   when known, its weight in grams/ml (sg). portions: extra household measures
   [{l:'1 cup', g:240}]. liq marks foods measured in ml. */
export const OZ_G = 28.349523, FLOZ_ML = 29.5735;
export function unitsFor(f) {
  const u = [{ k: 'srv', l: f.sl ? `serving · ${f.sl}` : 'serving' }];
  if (f.sg > 0) {
    u.push({ k: 'g', l: f.liq ? 'ml' : 'grams' }, { k: 'oz', l: f.liq ? 'fl oz' : 'ounces' });
    (f.portions || []).forEach((p, i) => { if (p.g > 0) u.push({ k: 'p' + i, l: p.l }); });
  }
  return u;
}
export function factor(f, q, unit) {
  q = +q || 0;
  if (unit === 'g') return f.sg > 0 ? q / f.sg : 0;
  if (unit === 'oz') return f.sg > 0 ? q * (f.liq ? FLOZ_ML : OZ_G) / f.sg : 0;
  if (unit && unit[0] === 'p') { const p = (f.portions || [])[+unit.slice(1)]; return p && f.sg > 0 ? q * p.g / f.sg : 0; }
  return q;
}
export const fmtQ = q => { const r = Math.round(q * 100) / 100; return String(r); };
export function unitText(f, q, unit) {
  const n = fmtQ(q);
  if (unit === 'g') return `${n} ${f && f.liq ? 'ml' : 'g'}`;
  if (unit === 'oz') return `${n} ${f && f.liq ? 'fl oz' : 'oz'}`;
  if (unit && unit[0] === 'p') { const p = f && (f.portions || [])[+unit.slice(1)]; const l = p ? p.l : 'portion'; return +q === 1 ? l : `${n} × ${l}`; }
  return `${n} serving${+q === 1 ? '' : 's'}`;
}
// Build a log entry (also used for recipe ingredients) from a food + amount.
export function makeEntry(f, q, unit, meal, ts) {
  const x = factor(f, q, unit);
  return {
    id: uid(), fid: f.id || null, nm: f.name, br: f.brand || '', q: +q, un: unit, x,
    sg: f.sg || null, liq: f.liq ? 1 : 0, ul: unitText(f, q, unit), m: meal, t: ts || Date.now(),
    n: roundN(scaleN(f.n, x)),
  };
}
// A food definition recovered from an entry, for re-editing when the library copy is gone.
export function foodFromEntry(e) {
  const per = e.x > 0 ? scaleN(e.n, 1 / e.x) : e.n;
  return { id: e.fid, name: e.nm, brand: e.br, n: per, sg: e.sg || null, liq: !!e.liq, sl: e.sg ? `${fmtQ(e.sg)} ${e.liq ? 'ml' : 'g'}` : '' };
}
export function recipeAsFood(r) {
  const tot = sumEntries(r.items);
  const y = Math.max(0.01, +r.yield || 1);
  const sg = r.cookedG > 0 ? r.cookedG / y : null;
  return {
    id: r.id, name: r.name || 'Untitled meal', brand: `Meal · makes ${fmtQ(y)} serving${y == 1 ? '' : 's'}`, isRecipe: true,
    n: scaleN(tot, 1 / y), sg, sl: sg ? `1 of ${fmtQ(y)} (${Math.round(sg)} g)` : `1 of ${fmtQ(y)}`, portions: [],
  };
}

/* ---------- ids ---------- */
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------- state ---------- */
const LSKEY = 'fuel.v1';
function blank() {
  return { v: 1, profile: null, settings: { eatBack: true, fdcKey: '', u: 0 }, foods: {}, recipes: {}, days: {}, weights: {} };
}
function load() {
  try {
    const raw = localStorage.getItem(LSKEY);
    if (raw) { const s = JSON.parse(raw); const b = blank(); for (const k of Object.keys(b)) if (s[k] == null) s[k] = b[k]; return s; }
  } catch (e) { console.warn('Fuel: could not read saved data', e); }
  return blank();
}
export const S = load();

let saveTimer = null;
export const dirty = new Set();          // "section" or "section/key"
const listeners = new Set();
export function onChange(fn) { listeners.add(fn); }
export function flushLocal() { if (saveTimer) saveLocal(); }
export function saveLocal() {
  clearTimeout(saveTimer); saveTimer = null;
  try { localStorage.setItem(LSKEY, JSON.stringify(S)); } catch (e) { console.warn('Fuel: save failed', e); }
}
// Mark something changed: stamp it, persist, and let the cloud know.
export function touch(section, key) {
  const now = Date.now();
  if (key == null) { if (S[section]) S[section].u = now; dirty.add(section); }
  else { const o = S[section][key]; if (o) o.u = now; dirty.add(section + '/' + key); }
  clearTimeout(saveTimer); saveTimer = setTimeout(saveLocal, 150);
  for (const fn of listeners) fn();
}
export function replaceAll(data) {
  const b = blank(), now = Date.now();
  for (const k of Object.keys(b)) S[k] = data[k] != null ? data[k] : b[k];
  // restored items count as the newest copy everywhere they sync to
  for (const sec of ['profile', 'settings']) if (S[sec]) S[sec].u = now;
  for (const sec of ['foods', 'recipes', 'days', 'weights']) for (const v of Object.values(S[sec])) if (v) v.u = now;
  saveLocal();
  for (const sec of ['profile', 'settings']) dirty.add(sec);
  for (const sec of ['foods', 'recipes', 'days', 'weights']) for (const k of Object.keys(S[sec])) dirty.add(sec + '/' + k);
  for (const fn of listeners) fn();
}

// Forget this device's copy (used when a different account signs in here).
export function resetLocal() {
  const b = blank(); for (const k of Object.keys(b)) S[k] = b[k];
  dirty.clear(); saveLocal();
}

// Merge another copy (cloud) into S, newest-wins per item. Returns {changed, push:[paths local wins]}.
// Another tab saved: take its newer items.
export function mergeFromStorage(raw) {
  try { return mergeIn(JSON.parse(raw)).changed; } catch (e) { return false; }
}
// partial: remote holds only some records (a live update), so missing ones aren't "local-only".
export function mergeIn(remote, { partial = false } = {}) {
  let changed = false; const push = [];
  remote = remote || {};   // nothing in the cloud yet: everything here gets uploaded
  for (const sec of ['profile', 'settings']) {
    const r = remote[sec], l = S[sec];
    if (r && (!l || (r.u || 0) > (l.u || 0))) { S[sec] = r; changed = true; }
    else if (l && (r ? (l.u || 0) > (r.u || 0) : !partial)) push.push(sec);
  }
  for (const sec of ['foods', 'recipes', 'days', 'weights']) {
    const r = remote[sec] || {}, l = S[sec];
    for (const k of Object.keys(r)) {
      if (!r[k]) continue;
      if (!l[k] || (r[k].u || 0) > (l[k].u || 0)) { l[k] = r[k]; changed = true; }
    }
    for (const k of Object.keys(l)) if (r[k] ? (l[k].u || 0) > (r[k].u || 0) : !partial) push.push(sec + '/' + k);
  }
  if (changed) saveLocal();
  return { changed, push };
}
// Every record, as dirty paths (used to copy everything to a new storage layout).
export function allPaths() {
  const out = [];
  for (const sec of ['profile', 'settings']) if (S[sec]) out.push(sec);
  for (const sec of ['foods', 'recipes', 'days', 'weights']) for (const k of Object.keys(S[sec])) out.push(sec + '/' + k);
  return out;
}

/* ---------- convenience accessors ---------- */
export const alive = o => o && !o.d;
export function getDay(k) { const d = S.days[k]; return alive(d) ? d : null; }
export function ensureDay(k, snap) {
  let d = S.days[k];
  if (!alive(d)) { d = S.days[k] = { e: [], x: [], w: 0 }; }
  d.e = d.e || []; d.x = d.x || [];
  if (snap) { d.tgt = snap.target; d.tdee = Math.round(snap.tdee); }
  return d;
}
export function weightList() {
  return Object.entries(S.weights).filter(([, w]) => alive(w) && w.kg > 0).map(([k, w]) => ({ k, kg: w.kg })).sort((a, b) => a.k < b.k ? -1 : 1);
}
export function currentKg() {
  const w = weightList();
  return w.length ? w[w.length - 1].kg : (S.profile && S.profile.kg) || 0;
}
