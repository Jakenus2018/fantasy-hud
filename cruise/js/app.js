// CruiseRadar: boot, routing, banners and the background collector.
import { openDb, all, val, setting } from './db.js';
import { registerProviders, providers } from './providers/index.js';
import { unreadAlertCount } from './prices.js';
import { hasSample, removeSample } from './sample.js';
import { h, toast } from './ui.js';
import { dashboardView } from './views/dashboard.js';
import { searchView } from './views/search.js';
import { sailingView } from './views/sailing.js';
import { watchlistView } from './views/watchlist.js';
import { historyView } from './views/history.js';
import { compareView } from './views/compare.js';
import { integrationsView } from './views/integrations.js';
import { dataView } from './views/data.js';

const app = document.getElementById('app');
const ROUTES = {
  '': dashboardView, search: searchView, sailing: sailingView, watchlist: watchlistView, history: historyView,
  compare: compareView, integrations: integrationsView, data: dataView,
};

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const [route = '', ...args] = path.split('/');
  return { route, args, query: new URLSearchParams(qs || '') };
}

let rendering = false;
export function render() {
  if (rendering) return;
  rendering = true;
  try {
    const { route, args, query } = parseHash();
    const view = ROUTES[route] || dashboardView;
    document.querySelectorAll('#nav a').forEach(a =>
      a.classList.toggle('on', a.dataset.r === (route || 'dashboard') || (route === 'sailing' && a.dataset.r === 'search')));
    const nav = document.querySelector('#nav a[data-r="dashboard"]');
    nav.querySelector('.badge')?.remove();
    const unread = unreadAlertCount();
    if (unread) nav.appendChild(h('span.badge', {}, unread > 99 ? '99+' : unread));
    const y = scrollY;
    app.replaceChildren(...banners(), view({ args, query, rerender: render }));
    if (render.keepScroll) scrollTo(0, y);
    render.keepScroll = false;
  } catch (e) {
    console.error(e);
    app.replaceChildren(h('div.card', {}, h('h2', {}, 'Something went wrong'), h('p.err', {}, e.message)));
  } finally { rendering = false; }
}
// Re-render in place (after an edit) without jumping to the top.
export function refresh() { render.keepScroll = true; render(); }

function banners() {
  const out = [];
  if (hasSample())
    out.push(h('div.banner.sample', { role: 'note' },
      h('span.tag.sample', {}, 'SAMPLE'),
      h('div.grow', {}, h('b', {}, 'Sample data is loaded. '),
        'Prices tagged SAMPLE are illustrative only — they are not real Royal Caribbean or Celebrity prices.'),
      h('button.btn.sm', { onclick: () => { removeSample(); toast('Sample data removed.'); refresh(); } }, 'Remove sample data')));
  const live = providers().filter(p => p.status().connection_status === 'connected');
  if (!live.length && setting('ui.hide_feed_banner') !== '1')
    out.push(h('div.banner.info', { role: 'note' },
      h('div.grow', {}, h('b', {}, 'No live pricing feed is connected. '),
        'Royal Caribbean and Celebrity Cruises each need their own feed — an authorized API, or the CruiseRadar scraper for advertised fares. Until one is connected, ',
        'CruiseRadar tracks only prices you record or import, and labels every price with its source.'),
      h('a.btn.sm', { href: '#/integrations' }, 'Integration status'),
      h('button.btn.sm.ghost', { onclick: () => { setting('ui.hide_feed_banner', '1'); refresh(); } }, 'Dismiss')));
  return out;
}

// Background collection: while the page is open, each connected provider polls
// its own watched sailings on its own schedule. A provider that isn't connected
// is simply not polled.
async function collectorTick() {
  let wrote = false;
  for (const p of providers()) {
    const cfg = p.config();
    if (!p.isConfigured()) continue;
    const st = p.status();
    if (!['connected', 'degraded', 'awaiting_authorization'].includes(st.connection_status)) continue;
    const last = setting(`collector.last.${p.providerKey}`);
    if (last && Date.now() - Date.parse(last) < cfg.poll_minutes * 60e3) continue;
    setting(`collector.last.${p.providerKey}`, new Date().toISOString());
    const ids = all(
      `SELECT DISTINCT s.id FROM watchlist_items w JOIN sailings s ON s.id = w.sailing_id
       WHERE s.cruise_line_id = ? AND s.external_ref IS NOT NULL`, [p.lineId]).map(r => r.id);
    for (const id of ids) { try { await p.collectSailing(id); } catch (e) { console.warn(p.displayName, e.message); } }
    wrote = true;
  }
  // Show new prices unless the user is in the middle of filling in a form.
  if (wrote && !document.activeElement?.closest('form')) refresh();
}

async function boot() {
  try {
    await openDb();
  } catch (e) {
    app.replaceChildren(h('div.card', {}, h('h2', {}, 'CruiseRadar could not start'),
      h('p.err', {}, e.message), h('p.muted', {}, 'The database engine (SQLite, WebAssembly) loads from cdn.jsdelivr.net; check the connection and reload.')));
    return;
  }
  registerProviders();
  window.addEventListener('hashchange', () => { render(); scrollTo(0, 0); });
  render();
  setInterval(() => collectorTick().catch(console.warn), 60e3);
  collectorTick().catch(console.warn);
  window.CruiseRadar = { val };   // handy for debugging from the console
}
boot();
