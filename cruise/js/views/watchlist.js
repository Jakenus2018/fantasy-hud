import { h, lineSelector, selectedLine, lineById } from '../ui.js';
import { watchTable } from './common.js';
import { refresh } from '../app.js';

export function watchlistView() {
  const lid = selectedLine();
  return h('div', {},
    h('div.page-head', {}, h('div', {}, h('h1', {}, 'Watchlist'),
      h('div.muted', {}, lid ? `${lineById(lid).name} only.` : 'Every cruise line.', ' Alerts fire when a newly recorded price drops or reaches your target.')),
    h('div.toolbar', {}, lineSelector(() => refresh()))),
    h('div.card', {}, watchTable(lid)));
}
