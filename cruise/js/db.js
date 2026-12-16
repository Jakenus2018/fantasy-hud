// Database layer: the schema in db/schema.sql, run by SQLite (sql.js, WebAssembly)
// in the browser and saved to IndexedDB after every change.
import { LINE_MODULES } from './catalog/index.js';

const SQLJS_VERSION = '1.17.0';
const SQLJS_BASE = `https://cdn.jsdelivr.net/npm/sql.js@${SQLJS_VERSION}/dist/`;
const IDB_NAME = 'cruiseradar', IDB_STORE = 'kv', IDB_KEY = 'db';
export const CATALOG_VERSION = 1;

let SQL = null, db = null, saveTimer = null;
const listeners = new Set();

export const now = () => new Date().toISOString();

function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.async = true; s.onload = res;
    s.onerror = () => rej(new Error(`Could not load ${src}`));
    document.head.appendChild(s);
  });
}

function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(IDB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(IDB_STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbGet() {
  const d = await idb();
  return new Promise((res, rej) => {
    const r = d.transaction(IDB_STORE).objectStore(IDB_STORE).get(IDB_KEY);
    r.onsuccess = () => res(r.result || null); r.onerror = () => rej(r.error);
  });
}
async function idbPut(bytes) {
  const d = await idb();
  return new Promise((res, rej) => {
    const t = d.transaction(IDB_STORE, 'readwrite');
    t.objectStore(IDB_STORE).put(bytes, IDB_KEY);
    t.oncomplete = res; t.onerror = () => rej(t.error);
  });
}

export async function openDb() {
  if (!window.initSqlJs) await loadScript(SQLJS_BASE + 'sql-wasm.js');
  SQL = await window.initSqlJs({ locateFile: f => SQLJS_BASE + f });
  let saved = null;
  try { saved = await idbGet(); } catch (e) { console.warn('IndexedDB unavailable; data will not persist', e); }
  db = saved ? new SQL.Database(new Uint8Array(saved)) : new SQL.Database();
  const schema = await (await fetch(new URL('../db/schema.sql', import.meta.url))).text();
  db.exec(schema);
  db.exec('PRAGMA foreign_keys = ON');
  seedCatalogs();
  persistNow();
  return db;
}

// ------------------------------------------------------------------ queries
export function all(sql, params = []) {
  const st = db.prepare(sql);
  try {
    st.bind(params);
    const rows = [];
    while (st.step()) rows.push(st.getAsObject());
    return rows;
  } finally { st.free(); }
}
export const one = (sql, params) => all(sql, params)[0] || null;
export const val = (sql, params) => { const r = one(sql, params); return r ? Object.values(r)[0] : null; };

export function run(sql, params = []) {
  db.run(sql, params);
  return { id: val('SELECT last_insert_rowid() AS id'), changes: db.getRowsModified() };
}
export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); changed(); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}
export function write(sql, params) { const r = run(sql, params); changed(); return r; }

export function setting(key, value) {
  if (value === undefined) return val('SELECT value FROM app_settings WHERE key = ?', [key]);
  run('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value]);
  changed();
}

// ------------------------------------------------------------ persistence
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function changed() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persistNow, 250);
  listeners.forEach(f => { try { f(); } catch (e) { console.error(e); } });
}
export async function persistNow() {
  clearTimeout(saveTimer);
  const bytes = db.export();
  db.exec('PRAGMA foreign_keys = ON');   // export() reopens the handle, which resets pragmas
  try { await idbPut(bytes); } catch (e) { console.warn('Save failed', e); }
}
// A copy of the database file. Feed tokens are blanked unless asked for.
export function exportBytes({ includeSecrets = false } = {}) {
  const b = db.export();
  db.exec('PRAGMA foreign_keys = ON');
  if (includeSecrets) return b;
  const tmp = new SQL.Database(b);
  tmp.run('UPDATE provider_config SET api_token = NULL');
  const out = tmp.export(); tmp.close();
  return out;
}
export async function importBytes(bytes) {
  const next = new SQL.Database(new Uint8Array(bytes));
  const ok = next.exec("SELECT count(*) FROM sqlite_master WHERE name IN ('cruise_lines','price_observations')");
  if (!ok.length || ok[0].values[0][0] < 2) { next.close(); throw new Error('That file is not a CruiseRadar database.'); }
  db.close(); db = next;
  db.exec(await (await fetch(new URL('../db/schema.sql', import.meta.url))).text());
  db.exec('PRAGMA foreign_keys = ON');
  seedCatalogs();
  changed();
}
export async function resetAll() {
  db.close(); db = new SQL.Database();
  db.exec(await (await fetch(new URL('../db/schema.sql', import.meta.url))).text());
  db.exec('PRAGMA foreign_keys = ON');
  seedCatalogs();
  changed();
}

// ---------------------------------------------------------- catalog seeding
const j = v => (v == null ? null : JSON.stringify(v));

export function lineId(code) { return val('SELECT id FROM cruise_lines WHERE code = ?', [code]); }

// Insert-or-update one cruise line and its reference catalog. Rows created by a
// provider feed or by hand are never overwritten.
export function seedLine(mod) {
  const L = mod.LINE;
  run(`INSERT INTO cruise_lines (code, name, short_name, parent_company, website, currency, brand_color, sort_order)
       VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT(code) DO UPDATE SET name=excluded.name, short_name=excluded.short_name,
         parent_company=excluded.parent_company, website=excluded.website, brand_color=excluded.brand_color,
         sort_order=excluded.sort_order`,
    [L.code, L.name, L.short_name, L.parent_company, L.website, L.currency, L.brand_color, L.sort_order]);
  const lid = lineId(L.code);
  for (const s of mod.SHIPS)
    run(`INSERT INTO ships (cruise_line_id, name, ship_class, year_entered_service, source) VALUES (?,?,?,?, 'reference')
         ON CONFLICT(cruise_line_id, name) DO UPDATE SET ship_class=excluded.ship_class,
           year_entered_service=excluded.year_entered_service WHERE ships.source = 'reference'`,
      [lid, s.name, s.ship_class, s.year_entered_service]);
  for (const c of mod.STATEROOM_CATEGORIES)
    run(`INSERT INTO stateroom_categories (cruise_line_id, code, name, family, tier, compare_key, rank, ship_classes, inclusions, description, source)
         VALUES (?,?,?,?,?,?,?,?,?,?, 'reference')
         ON CONFLICT(cruise_line_id, name) DO UPDATE SET family=excluded.family, tier=excluded.tier,
           compare_key=excluded.compare_key, rank=excluded.rank, ship_classes=excluded.ship_classes,
           inclusions=excluded.inclusions, description=excluded.description WHERE stateroom_categories.source = 'reference'`,
      [lid, c.code || null, c.name, c.family, c.tier || null, c.compare_key || null, c.rank ?? 100,
        j(c.ship_classes), j(c.inclusions), c.description || null]);
  for (const f of mod.FARE_TYPES)
    run(`INSERT INTO fare_types (cruise_line_id, code, name, refundable, inclusions, description, source)
         VALUES (?,?,?,?,?,?, 'reference')
         ON CONFLICT(cruise_line_id, code) DO UPDATE SET name=excluded.name, refundable=excluded.refundable,
           inclusions=excluded.inclusions, description=excluded.description WHERE fare_types.source = 'reference'`,
      [lid, f.code, f.name, f.refundable, j(f.inclusions), f.description || null]);
  for (const a of mod.ADDONS) {
    const ex = one(`SELECT id, source FROM addon_products WHERE cruise_line_id=? AND product_type=? AND name=? AND port_id IS NULL`,
      [lid, a.product_type, a.name]);
    if (!ex) run(`INSERT INTO addon_products (cruise_line_id, product_type, name, default_basis, compare_key, attributes, description, source)
                  VALUES (?,?,?,?,?,?,?, 'reference')`,
      [lid, a.product_type, a.name, a.default_basis, a.compare_key || null, j(a.attributes), a.description || null]);
    else if (ex.source === 'reference')
      run('UPDATE addon_products SET default_basis=?, compare_key=?, attributes=?, description=? WHERE id=?',
        [a.default_basis, a.compare_key || null, j(a.attributes), a.description || null, ex.id]);
  }
  return lid;
}

function seedCatalogs() {
  if (Number(setting('catalog_version')) === CATALOG_VERSION &&
      val('SELECT count(*) FROM cruise_lines') >= LINE_MODULES.length) return;
  db.exec('BEGIN');
  try {
    for (const m of LINE_MODULES) seedLine(m);
    run('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      ['catalog_version', String(CATALOG_VERSION)]);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
