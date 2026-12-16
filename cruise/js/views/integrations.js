import { all } from '../db.js';
import { providers } from '../providers/index.js';
import { CAPABILITY_LABEL } from '../providers/provider.js';
import { h, lineBadge, pill, fmtDateTime, ago, table, field, toast } from '../ui.js';
import { refresh } from '../app.js';

export function integrationsView({ query }) {
  const focus = query.get('p');
  return h('div', {},
    h('div.page-head', {}, h('div', {}, h('h1', {}, 'Integrations'),
      h('div.muted', {}, 'Each cruise line has its own provider, with its own connection, data availability, schedule and job log.'))),
    h('div.card', { style: { marginBottom: '14px' } },
      h('h3', {}, 'Connecting a provider'),
      h('p.muted', { style: { margin: '8px 0 0' } },
        'Neither Royal Caribbean nor Celebrity Cruises offers a public pricing API. Each provider connects to a feed that serves the CruiseRadar ',
        'provider contract (cruise/docs/provider-feed.md), one per cruise line:'),
      h('ul.muted', { style: { margin: '6px 0 0', paddingLeft: '20px' } },
        h('li', {}, h('b', {}, 'An authorized feed'), ' — a partner or distribution API under a commercial agreement: full fares and packages.'),
        h('li', {}, h('b', {}, 'The CruiseRadar scraper'), ' (cruise/scraper) on your computer: reads the lines’ public itinerary pages, obeying robots.txt, ',
          'and serves http://127.0.0.1:8787/rci/ and /cel/. It only sees each itinerary’s lowest advertised fare for one featured sail date. ',
          'Automated collection may conflict with the cruise lines’ website terms; run it at your own discretion and at a gentle pace.')),
      h('p.muted', { style: { margin: '8px 0 0' } }, 'Until a provider is connected, every price in CruiseRadar is one you recorded or imported, labelled as such.')),
    h('div.grid.g2', {}, providers().map(p => panel(p, focus === p.providerKey))));
}

function panel(p, focused) {
  const s = p.status();
  const cfg = s.config || {};
  const jobs = all('SELECT * FROM collection_jobs WHERE provider_id = ? ORDER BY id DESC LIMIT 15', [p.id]);
  const msg = h('div');
  const busy = async (btn, fn) => {
    btn.disabled = true;
    try { await fn(); } catch (e) { toast(`${p.displayName}: ${e.message}`, 6000); }
    refresh();
  };
  return h('div.card.prov', { id: p.providerKey, style: focused ? { borderColor: 'var(--acc)' } : {} },
    h('div.card-h', {}, h('div', {}, lineBadge(p.lineId, { full: true }), h('h2', { style: { marginTop: '6px' } }, p.providerKey)), pill(s.connection_status)),
    h('dl', {},
      h('dt', {}, 'Connection status'), h('dd', {}, s.status_detail || '—'),
      h('dt', {}, 'Last checked'), h('dd', {}, s.last_checked_at ? `${fmtDateTime(s.last_checked_at)} (${ago(s.last_checked_at)})` : 'Never'),
      h('dt', {}, 'Last successful update'), h('dd', {}, s.last_success_at ? `${fmtDateTime(s.last_success_at)} (${ago(s.last_success_at)})` : 'Never'),
      h('dt', {}, 'Failed collection jobs'), h('dd', {}, `${s.failedJobs7d} in the last 7 days, ${s.failedJobs} in total`,
        s.consecutive_failures ? h('div.err', {}, `${s.consecutive_failures} consecutive failure${s.consecutive_failures === 1 ? '' : 's'}`) : null),
      h('dt', {}, 'Last error'), h('dd', {}, s.last_error ? [s.last_error, h('div.sub', {}, fmtDateTime(s.last_error_at))] : '—'),
      h('dt', {}, 'Pricing source'), h('dd', {}, s.pricing_source),
      h('dt', {}, 'API limitations'), h('dd', {}, s.api_limitations, s.rate_limit_per_hour ? h('div', {}, `Rate limit: ${s.rate_limit_per_hour} requests/hour`) : null),
      h('dt', {}, 'Access required'), h('dd', {}, s.access_requirements)),

    h('h3', { style: { marginTop: '6px' } }, 'Data availability'),
    table(['Data', 'Availability', 'Last success'], s.capabilities.map(c => h('tr', {},
      h('td', {}, CAPABILITY_LABEL[c.capability]), h('td', {}, pill(c.availability)), h('td.sub', {}, c.last_success_at ? ago(c.last_success_at) : '—')))),

    h('h3', { style: { marginTop: '6px' } }, 'Feed connection'),
    h('form.form', { onsubmit: e => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target));
      try {
        p.saveConfig({ base_url: d.base_url.trim() || null, api_token: d.api_token || null, enabled: e.target.enabled.checked,
          poll_minutes: Math.max(15, Number(d.poll) || 360) });
        toast('Saved.'); refresh();
      } catch (err) { msg.replaceChildren(h('div.err', {}, err.message)); }
    } },
    field('Feed URL', h('input', { name: 'base_url', type: 'url', value: cfg.base_url || '', placeholder: 'https://your-authorized-feed.example/rci/' }), { wide: true }),
    field('API token', h('input', { name: 'api_token', type: 'password', value: cfg.api_token || '', autocomplete: 'off' }),
      { hint: 'Stored only in this browser’s database and left out of backups by default.' }),
    field('Poll every (minutes)', h('input', { name: 'poll', type: 'number', min: 15, value: cfg.poll_minutes || 360 })),
    h('label.chk', {}, h('input', { type: 'checkbox', name: 'enabled', checked: !!cfg.enabled }), 'Enabled'),
    h('div.actions', {}, h('button.btn.pri', { type: 'submit' }, 'Save'),
      h('button.btn', { type: 'button', disabled: !p.isConfigured(), onclick: e => busy(e.target, async () => { await p.testConnection(); toast(`${p.displayName}: connected.`); }) }, 'Test connection'),
      h('button.btn', { type: 'button', disabled: !p.isConfigured(), onclick: e => busy(e.target, async () => { const n = await p.syncShips(); toast(`${n} ships synced.`); }) }, 'Sync ships'),
      h('button.btn', { type: 'button', disabled: !p.isConfigured(), onclick: e => busy(e.target, async () => {
        const ids = all(`SELECT DISTINCT s.id FROM watchlist_items w JOIN sailings s ON s.id = w.sailing_id
          WHERE s.cruise_line_id = ? AND s.external_ref IS NOT NULL`, [p.lineId]).map(r => r.id);
        if (!ids.length) throw new Error('No watched sailings from this feed yet. Find sailings with the feed search first.');
        let n = 0; for (const id of ids) { const r = await p.collectSailing(id); n += r.pricing + r.addons; }
        toast(`${n} prices collected.`);
      }) }, 'Collect watched sailings'),
      msg)),

    h('h3', { style: { marginTop: '6px' } }, 'Collection jobs'),
    table(['Started', 'Job', 'Status', { label: 'Records', cls: 'r' }, 'Detail'], jobs.map(j => h('tr', {},
      h('td.sub', {}, fmtDateTime(j.started_at)), h('td', {}, j.job_type, j.target ? h('div.sub', {}, j.target.slice(0, 60)) : null),
      h('td', {}, h(`span.pill.${{ succeeded: 'connected', failed: 'error', skipped: 'not_configured', running: 'degraded', queued: 'degraded' }[j.status]}`, {}, j.status)),
      h('td.r.num', {}, j.records_written), h('td.sub', {}, j.error || ''))),
    { empty: 'No collection jobs have run for this provider.' }));
}
