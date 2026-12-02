import {
  S, NK, MEALS, dayKey, addDays, parseKey, keyOf, dayStartTs, nextResetTs, mealForTime,
  zeroN, addN, scaleN, roundN, sumEntries, unitsFor, factor, unitText, fmtQ, makeEntry, foodFromEntry, recipeAsFood,
  uid, touch, alive, getDay, ensureDay, weightList, currentKg, replaceAll, flushLocal, mergeFromStorage,
} from './store.js';
import { plan, defaultProfile, ACTIVITY, SPLITS, RATES, LB, IN } from './nutrition.js';
import { lookupCode, searchOnline, sameCode, validGtin, normalizeCode } from './lookup.js';
import { Scanner, scanImageFile, getDetector } from './scanner.js';
import { CLOUD, authMsg, RULES } from './cloud.js';

/* ================= helpers ================= */
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const k0 = n => Math.round(n || 0).toLocaleString();
const g1 = n => { n = n || 0; return n < 10 ? String(Math.round(n * 10) / 10) : String(Math.round(n)); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MACRO = [{ k: 'pro', l: 'Protein', c: 'var(--pro)' }, { k: 'carb', l: 'Carbs', c: 'var(--carb)' }, { k: 'fat', l: 'Fat', c: 'var(--fat)' }, { k: 'fib', l: 'Fiber', c: 'var(--fib)' }];

const I = {
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  scan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><path d="M7 8v8M10 8v8M13 8v8M17 8v8"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  star: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/></svg>',
  starO: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>',
  bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M13 2L5 13h6l-1 9 8-11h-6z"/></svg>',
  pot: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11h16v2a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6z"/><path d="M2 11h20M9 7c0-1.5 1-2 1-3.5M13.5 7c0-1.5 1-2 1-3.5"/></svg>',
  tag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
};

/* ================= state ================= */
const UI = {
  tab: 'today', today: dayKey(), day: dayKey(), meal: null,
  ctx: { mode: 'log' },               // add view: 'log' or 'recipe'
  qtab: 'recent', addTab: 'recent',
  q: '', online: null, onlineQ: '', loading: false, searchErr: null, searchTimer: null, cache: new Map(),
  draft: loadDraft(), range: 30, histMonth: null,
};
function loadDraft() { try { const d = JSON.parse(localStorage.getItem('fuel.draft') || 'null'); return d && d.items ? d : null; } catch (e) { return null; } }
function saveDraft() { try { if (UI.draft) localStorage.setItem('fuel.draft', JSON.stringify(UI.draft)); else localStorage.removeItem('fuel.draft'); } catch (e) { /* ignore */ } }

const profile = () => (alive(S.profile) && S.profile.cm ? S.profile : null);
const P = () => plan(profile(), currentKg());
const isUS = () => !profile() || profile().units !== 'metric';
const wtNum = kg => isUS() ? kg / LB : kg;
const wtU = () => isUS() ? 'lb' : 'kg';
const wt = kg => `${(Math.round(wtNum(kg) * 10) / 10).toFixed(1)} ${wtU()}`;
const dayFor = k => { const exist = getDay(k); return ensureDay(k, (k === UI.today || !exist || exist.tgt == null) && profile() ? P() : null); };
const budgetOf = (k, d) => { const p = P(); const t = (d && d.tgt) || (p && p.target) || 0; return t + (S.settings.eatBack ? exKcal(d) : 0); };
const exKcal = d => ((d && d.x) || []).reduce((s, x) => s + (+x.k || 0), 0);
function dayLabel(k, long) {
  if (k === UI.today) return 'Today';
  if (k === addDays(UI.today, -1)) return 'Yesterday';
  const d = parseKey(k);
  return long ? `${DOW[d.getDay()]}, ${MON[d.getMonth()]} ${d.getDate()}` : `${DOW[d.getDay()]} ${MON[d.getMonth()]} ${d.getDate()}`;
}
const defaultMeal = () => UI.meal != null ? UI.meal : (UI.day === UI.today ? mealForTime() : 3);
const tsFor = (k, m) => k === UI.today ? Date.now() : dayStartTs(k) + [2, 6.5, 12.5, 9][m || 0] * 3600e3;

/* library helpers */
const libFoods = () => Object.values(S.foods).filter(alive);
const libRecipes = () => Object.values(S.recipes).filter(alive);
function foodById(id) {
  if (!id) return null;
  if (id.startsWith('r_')) { const r = S.recipes[id]; return alive(r) ? recipeAsFood(r) : null; }
  const f = S.foods[id]; return alive(f) ? f : null;
}
function remember(food, q, unit, { count = true } = {}) {
  const now = Date.now();
  if (food.isRecipe) {
    const r = S.recipes[food.id]; if (!alive(r)) return;
    if (count) { r.uses = (r.uses || 0) + 1; r.last = now; r.lq = q; r.lu = unit; }
    touch('recipes', r.id); return;
  }
  if (!food.id) food.id = 'c_' + uid();
  const prev = alive(S.foods[food.id]) ? S.foods[food.id] : {};
  const keep = ['id', 'src', 'code', 'name', 'brand', 'sl', 'sg', 'liq', 'portions', 'img', 'generic', 'edited', 'pkg'];
  const f = Object.assign({}, prev);
  for (const k of keep) if (food[k] !== undefined && !(prev.edited && k !== 'id')) f[k] = food[k];
  if (!prev.edited || !prev.n) f.n = roundN(food.n || {});
  if (count) { f.uses = (prev.uses || 0) + 1; f.last = now; f.lq = q; f.lu = unit; }
  delete f.d; S.foods[f.id] = f; touch('foods', f.id);
  return f;
}
// Items for the quick-add lists: {food, q, un}
function quickList(kind) {
  let list = [];
  const foods = libFoods().map(f => ({ f, o: f })), recs = libRecipes().map(r => ({ f: recipeAsFood(r), o: r }));
  if (kind === 'recent') list = [...foods, ...recs].filter(x => x.o.last).sort((a, b) => b.o.last - a.o.last);
  else if (kind === 'fav') list = [...foods, ...recs].filter(x => x.o.fav).sort((a, b) => (b.o.uses || 0) - (a.o.uses || 0));
  else if (kind === 'freq') list = [...foods, ...recs].filter(x => x.o.uses > 1).sort((a, b) => (b.o.uses || 0) - (a.o.uses || 0));
  else if (kind === 'meals') list = recs.sort((a, b) => (b.o.last || 0) - (a.o.last || 0));
  else if (kind === 'mine') list = foods.filter(x => x.o.src === 'custom' || x.o.edited).sort((a, b) => a.f.name.localeCompare(b.f.name));
  return list.slice(0, 40).map(({ f, o }) => {
    const units = unitsFor(f).map(u => u.k);
    const un = units.includes(o.lu) ? o.lu : 'srv';
    return { f, q: un === o.lu && o.lq > 0 ? o.lq : 1, un, fav: !!o.fav };
  });
}

/* ================= toast ================= */
let toastT = null;
function toast(msg, act) {
  const el = $('#toast'), b = $('#toastAct');
  $('#toastMsg').textContent = msg;
  if (act) { b.hidden = false; b.textContent = act.label; b.onclick = () => { el.classList.remove('show'); act.fn(); }; } else b.hidden = true;
  el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), act ? 5000 : 2600);
}

/* ================= routing ================= */
const VIEWS = ['today', 'add', 'meals', 'history', 'me'];
function go(tab, opts = {}) {
  if (!VIEWS.includes(tab)) tab = 'today';
  if (tab !== 'add' && UI.ctx.mode === 'recipe' && !opts.keepCtx) UI.ctx = { mode: 'log' };
  if (opts.meal != null) UI.meal = opts.meal; else if (tab !== 'add') UI.meal = null;
  UI.tab = tab;
  for (const v of VIEWS) $('#v-' + v).hidden = v !== tab;
  for (const b of document.querySelectorAll('#tabs button')) b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false');
  history.replaceState(null, '', '#' + tab);
  render();
  if (!opts.keepScroll) window.scrollTo({ top: 0 });
  if (tab === 'add' && opts.focus) setTimeout(() => { const i = $('#q'); if (i) i.focus(); }, 50);
}
function render() {
  renderHeader();
  ({ today: renderToday, add: renderAdd, meals: renderMeals, history: renderHistory, me: renderMe })[UI.tab]();
}

/* ================= header ================= */
function renderHeader() {
  const showDay = UI.tab === 'today' || (UI.tab === 'add' && UI.ctx.mode === 'log');
  $('#daynav').style.visibility = showDay ? 'visible' : 'hidden';
  $('#dayTitle').textContent = dayLabel(UI.day, true);
  const lab = $('#dayLabel'); lab.classList.toggle('past', UI.day !== UI.today);
  if (UI.day === UI.today) {
    const ms = nextResetTs() - Date.now(); const h = Math.floor(ms / 3600e3), m = Math.floor(ms % 3600e3 / 60e3);
    $('#daySub').textContent = `new day 6:00 AM · ${h}h ${m}m`;
  } else { const d = parseKey(UI.day); $('#daySub').textContent = `${MON[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} · tap for today`; }
  $('#dayNext').disabled = UI.day >= UI.today;
}
$('#dayPrev').addEventListener('click', () => { UI.day = addDays(UI.day, -1); render(); });
$('#dayNext').addEventListener('click', () => { if (UI.day < UI.today) { UI.day = addDays(UI.day, 1); render(); } });
$('#dayLabel').addEventListener('click', () => { if (UI.day !== UI.today) { UI.day = UI.today; render(); } });
$('#tabs').addEventListener('click', e => { const b = e.target.closest('button[data-tab]'); if (!b) return; if (b.dataset.tab === 'add') UI.ctx = { mode: 'log' }; go(b.dataset.tab, { focus: false }); });

/* ================= TODAY ================= */
function ringSvg(frac, over) {
  const r = 64, c = 2 * Math.PI * r;
  const f = clamp(frac, 0, 1), o = over ? clamp(frac - 1, 0, 1) : 0;
  return `<svg viewBox="0 0 148 148"><circle class="bg" cx="74" cy="74" r="${r}" fill="none" stroke-width="11"/>
    <circle class="fg" cx="74" cy="74" r="${r}" fill="none" stroke-width="11" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - f)}"/>
    ${o > 0 ? `<circle class="ov" cx="74" cy="74" r="${r}" fill="none" stroke-width="11" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - o)}"/>` : ''}</svg>`;
}
function summaryCard(k, d) {
  const p = P();
  const tot = sumEntries(d && d.e), ex = exKcal(d);
  if (!p) {
    return `<div class="card setup"><svg viewBox="0 0 64 64" width="54" height="54" style="margin:0 auto"><circle cx="32" cy="32" r="22" fill="none" stroke="#263027" stroke-width="8"/><path d="M32 10a22 22 0 1 1-21 29" fill="none" stroke="#c8f560" stroke-width="8" stroke-linecap="round"/></svg>
      <h1>Set your daily target</h1><p>Enter your height, weight and a few details and Fuel works out how much to eat to lose 2 lb a week, with protein, carb and fat goals.</p>
      <button class="btn pri" data-act="go" data-tab="me">Set up my plan</button>
      ${tot.kcal ? `<p class="note">Logged so far: <b>${k0(tot.kcal)} kcal</b></p>` : ''}</div>`;
  }
  const budget = budgetOf(k, d), rem = budget - tot.kcal, frac = budget ? tot.kcal / budget : 0, over = rem < 0;
  const goals = p.goals;
  const bars = MACRO.map(m => {
    const v = tot[m.k] || 0, g = goals[m.k] || 1, pct = clamp(v / g * 100, 0, 100);
    const isOver = m.k !== 'pro' && m.k !== 'fib' && v > g * 1.05;
    return `<div class="macro ${isOver ? 'over' : ''}"><span>${m.l}</span><div class="bar"><i style="width:${pct}%;background:${m.c}"></i></div><span class="v">${g1(v)}<small> / ${g}g</small></span></div>`;
  }).join('');
  const sat = tot.sat || 0, sod = tot.sod || 0;
  return `<div class="card"><div class="summary">
    <div class="ring ${over ? 'over' : ''}">${ringSvg(frac, over)}<div class="mid"><b class="num">${k0(Math.abs(rem))}</b><span>${over ? 'over' : 'left'}</span></div></div>
    <div class="stats">
      <div class="eq"><div><b>${k0(budget - (S.settings.eatBack ? ex : 0))}</b><span>Target</span></div><div><b>${k0(tot.kcal)}</b><span>Food</span></div><div><b>${ex ? '+' + k0(ex) : '0'}</b><span>Exercise${S.settings.eatBack ? '' : ' (not added)'}</span></div></div>
      <div class="macros">${bars}</div>
    </div></div>
    <div class="minis"><span>Sugar <b>${g1(tot.sug)}g</b></span><span class="${sat > goals.sat ? 'over' : ''}">Sat fat <b>${g1(sat)} / ${goals.sat}g</b></span><span class="${sod > goals.sod ? 'over' : ''}">Sodium <b>${k0(sod)} / ${k0(goals.sod)}mg</b></span></div>
  </div>`;
}
function quickCard() {
  const tabs = [['recent', 'Recent'], ['fav', 'Favorites'], ['freq', 'Frequent'], ['meals', 'Meals']];
  const list = UI._quick = quickList(UI.qtab);
  const empty = { recent: 'Foods you log show up here for one-tap adding.', fav: 'Star a food (☆ on its card) to pin it here.', freq: 'Foods you log more than once show up here.', meals: 'Build a meal from its ingredients on the Meals tab.' }[UI.qtab];
  return `<div class="card"><h2>Quick add <small>adds to ${MEALS[defaultMeal()]}</small></h2>
    <div class="qtabs">${tabs.map(([k, l]) => `<button data-act="qtab" data-k="${k}" aria-pressed="${UI.qtab === k}">${l}</button>`).join('')}
      <button data-act="scan" style="margin-left:auto;color:var(--acc)" aria-label="Scan a barcode"><span style="display:inline-flex;gap:5px;align-items:center"><span style="width:16px;height:16px;display:inline-block">${I.scan}</span>Scan</span></button></div>
    ${list.length ? `<div class="chips">${list.map((x, i) => {
      const kc = (x.f.n && x.f.n.kcal || 0) * factor(x.f, x.q, x.un);
      return `<div class="qchip" data-i="${i}"><button class="t" data-act="qopen" data-i="${i}"><b>${esc(x.f.name)}</b><span>${esc(unitText(x.f, x.q, x.un))} · ${k0(kc)} kcal</span></button><button class="plus" data-act="qadd" data-i="${i}" aria-label="Add ${esc(x.f.name)}">${I.plus}</button></div>`;
    }).join('')}</div>` : `<p class="muted" style="margin:4px 0 0;font-size:13.5px">${empty}</p>`}
    <form class="quickcal" data-form="quickcal"><input name="nm" placeholder="Quick calories (label optional)" autocomplete="off"><input name="kcal" type="number" inputmode="numeric" placeholder="kcal" min="1" required><button class="btn" type="submit">Add</button></form>
  </div>`;
}
function mealCard(k, d, m) {
  const es = ((d && d.e) || []).filter(e => e.m === m).sort((a, b) => a.t - b.t);
  const tot = sumEntries(es);
  const y = getDay(addDays(k, -1)), yes = ((y && y.e) || []).filter(e => e.m === m);
  const yk = sumEntries(yes).kcal;
  return `<div class="card meal"><div class="meal-h"><div><h3 style="display:inline">${MEALS[m]}</h3>${es.length ? `<span class="k">${k0(tot.kcal)} <small>kcal</small></span>` : ''}</div>
      <div style="display:flex;gap:2px">${es.length ? `<button class="icon-btn" data-act="mealmenu" data-m="${m}" aria-label="${MEALS[m]} options">${I.more}</button>` : ''}<button class="btn sm ghost" data-act="addto" data-m="${m}">${I.plus}Add</button></div></div>
    ${es.length ? `<div class="items">${es.map(e => `<button class="item${e.id === UI.flash ? ' new' : ''}" data-act="entry" data-id="${e.id}"><div style="min-width:0"><div class="nm">${esc(e.nm)}</div><div class="sub">${esc([e.br, e.ul].filter(Boolean).join(' · '))}</div></div><div class="kc">${k0(e.n.kcal)}<small>${g1(e.n.pro)}P ${g1(e.n.carb)}C ${g1(e.n.fat)}F</small></div></button>`).join('')}</div>`
      : (yes.length ? `<div class="meal-f"><button class="link" data-act="copymeal" data-from="${addDays(k, -1)}" data-m="${m}">Copy ${dayLabel(addDays(k, -1)).toLowerCase() === 'yesterday' ? 'yesterday’s' : dayLabel(addDays(k, -1)) + '’s'} ${MEALS[m].toLowerCase()} · ${yes.length} item${yes.length > 1 ? 's' : ''}, ${k0(yk)} kcal</button></div>` : '<div class="empty" style="padding-bottom:14px">Nothing logged</div>')}
  </div>`;
}
function waterCard(d) {
  const p = P(); const goal = p ? p.waterOz : 64, n = Math.round(goal / 8), oz = (d && d.w) || 0, full = Math.floor(oz / 8);
  let gl = ''; for (let i = 0; i < Math.max(n, full); i++) gl += `<button class="glass ${i < full ? 'full' : ''}" data-act="glass" data-i="${i}" aria-label="${(i + 1) * 8} oz"><i></i></button>`;
  return `<div class="card"><h2>Water <small>${oz} / ${goal} oz</small></h2><div class="water">${gl}</div>
    <div class="wrow"><span>Tap a glass · 8 oz each</span><span class="row-btns"><button class="btn sm ghost" data-act="water" data-d="-8">−8</button><button class="btn sm" data-act="water" data-d="8">+8 oz</button></span></div></div>`;
}
function exerciseCard(d) {
  const xs = (d && d.x) || [];
  return `<div class="card"><h2>Exercise <small>${xs.length ? '+' + k0(exKcal(d)) + ' kcal' : S.settings.eatBack ? 'adds to your budget' : 'not added to budget'}</small></h2>
    ${xs.map(x => `<div class="lrow"><span>${esc(x.nm)}${x.min ? ` <span class="muted">· ${x.min} min</span>` : ''}</span><span class="r">${k0(x.k)} kcal<button class="icon-btn" data-act="delx" data-id="${x.id}" aria-label="Remove">${I.close}</button></span></div>`).join('')}
    <button class="btn sm ghost" data-act="exercise" style="margin-top:${xs.length ? 10 : 0}px">${I.plus}Log exercise</button></div>`;
}
function weightCard(k) {
  const list = weightList(), last = list[list.length - 1], pr = profile();
  const onDay = S.weights[k] && alive(S.weights[k]) ? S.weights[k].kg : null;
  const start = pr && pr.startKg ? pr.startKg : (list[0] && list[0].kg);
  const ch = last && start ? last.kg - start : 0;
  return `<div class="card"><h2>Weight <small>${last ? `last ${dayLabel(last.k).toLowerCase() === 'today' ? 'today' : dayLabel(last.k)}` : ''}</small></h2>
    ${last ? `<div class="wt-big"><b class="num">${wtNum(last.kg).toFixed(1)}</b><span>${wtU()}</span>${start && Math.abs(ch) >= 0.05 ? `<span class="${ch < 0 ? 'delta-down' : 'delta-up'}">${ch < 0 ? '▼' : '▲'} ${Math.abs(wtNum(ch)).toFixed(1)} ${wtU()} since start</span>` : ''}</div>` : '<p class="muted" style="margin:0;font-size:13.5px">Weigh in to track progress — your target updates as you lose.</p>'}
    <form class="inline" data-form="weigh"><span class="muted" style="align-self:center;font-size:13.5px">${onDay ? 'Update' : 'Log'} ${dayLabel(k).toLowerCase() === 'today' ? 'today’s' : dayLabel(k) + '’s'} weight</span><input name="w" type="number" step="0.1" inputmode="decimal" placeholder="${wtU()}" value="${onDay ? wtNum(onDay).toFixed(1) : ''}" required><button class="btn" type="submit">Save</button></form></div>`;
}
function renderToday() {
  const k = UI.day, d = getDay(k);
  $('#v-today').innerHTML = `<div id="syncBan"></div>
    ${k !== UI.today ? `<div class="banner"><span>Viewing ${dayLabel(k, true)} — anything you add goes to this day.</span><button class="link" data-act="today">Back to today</button></div>` : ''}
    <div class="cols two"><div>
      ${summaryCard(k, d)}
      ${MEALS.map((_, m) => mealCard(k, d, m)).join('')}
    </div><div>
      ${quickCard()}
      ${waterCard(d)}
      ${exerciseCard(d)}
      ${weightCard(k)}
    </div></div>`;
  UI.flash = null;
  syncBanner();
}
// Warn on Today when changes aren't reaching the account (offline / sync error).
function syncBanner() {
  const el = $('#syncBan'); if (!el) return;
  const off = !CLOUD.user || CLOUD.status === 'error';
  el.innerHTML = off && CLOUD.owner() && (CLOUD.status === 'error' || !navigator.onLine)
    ? `<div class="banner"><span>Not syncing right now — changes are kept on this device and upload when you’re back online.</span></div>`
    : CLOUD.user && CLOUD.needsRules ? `<div class="banner info"><span>One-time setup needed so your log can grow past about a year.</span><button class="link" data-act="showacct">Show me</button></div>` : '';
}
window.addEventListener('online', syncBanner); window.addEventListener('offline', syncBanner);

/* ================= ADD ================= */
function localMatches(q) {
  const t = q.toLowerCase().split(/\s+/).filter(Boolean); if (!t.length) return [];
  const hit = s => t.every(w => s.includes(w));
  const out = [];
  for (const r of libRecipes()) if (hit((r.name || '').toLowerCase())) out.push({ f: recipeAsFood(r), w: (r.uses || 0) + 5 });
  for (const f of libFoods()) if (hit(`${f.name} ${f.brand || ''}`.toLowerCase())) out.push({ f, w: f.uses || 0 });
  return out.sort((a, b) => b.w - a.w).slice(0, 25).map(x => x.f);
}
function resRow(f, act = 'pick', idx, extra = '') {
  const kc = f.n && f.n.kcal != null ? k0(f.n.kcal) : '—';
  const lib = f.isRecipe ? S.recipes[f.id] : S.foods[f.id];
  const fav = alive(lib) && lib.fav;
  const th = f.img ? `<img src="${esc(f.img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : f.isRecipe ? `<span style="width:20px;height:20px">${I.pot}</span>` : esc((f.name || '?')[0].toUpperCase());
  return `<button class="res" data-act="${act}" data-i="${idx}"${extra}><span class="th ${f.isRecipe ? 'r' : ''}">${th}</span><span style="min-width:0"><span class="nm">${fav ? `<span class="star">★</span> ` : ''}${esc(f.name)}</span><span class="sub">${esc([f.brand, f.sl].filter(Boolean).join(' · ') || ' ')}</span></span><span class="kc">${kc}<small>kcal</small></span></button>`;
}
function addBodyHtml() {
  const recipe = UI.ctx.mode === 'recipe';
  const q = UI.q.trim();
  let body = '';
  UI._res = [];
  const push = f => { UI._res.push(f); return UI._res.length - 1; };
  if (!q) {
    const tabs = [['recent', 'Recent'], ['fav', 'Favorites'], ['freq', 'Frequent'], ['meals', 'My meals'], ['mine', 'My foods']].filter(t => !(recipe && t[0] === 'meals'));
    if (recipe && UI.addTab === 'meals') UI.addTab = 'recent';
    const list = quickList(UI.addTab);
    body = `<div class="tiles">
        ${recipe ? '' : `<button class="tile" data-act="quickcal">${I.bolt}Quick calories</button>`}
        <button class="tile" data-act="newfood">${I.tag}Create a food</button>
        ${recipe ? '' : `<button class="tile" data-act="go" data-tab="meals">${I.pot}Build a meal</button>`}
      </div>
      <div class="qtabs" style="margin-top:14px">${tabs.map(([k, l]) => `<button data-act="addtab" data-k="${k}" aria-pressed="${UI.addTab === k}">${l}</button>`).join('')}</div>
      ${list.length ? `<div class="res-list">${list.map(x => resRow(x.f, 'pick', push(x.f))).join('')}</div>` : `<p class="muted" style="font-size:14px">${{ recent: 'Nothing yet — search above or scan a barcode.', fav: 'No favorites yet. Tap ☆ on any food to pin it.', freq: 'Foods you log more than once appear here.', meals: 'No saved meals yet.', mine: 'Foods you create or edit appear here.' }[UI.addTab]}</p>`}`;
  } else {
    const local = localMatches(q);
    const localIds = new Set(local.map(f => f.id));
    body = local.length ? `<div class="group-h">In your foods</div><div class="res-list">${local.map(f => resRow(f, 'pick', push(f))).join('')}</div>` : '';
    body += `<div class="group-h">Online · USDA &amp; Open Food Facts</div>`;
    if (UI.loading && UI.onlineQ === q) body += `<div class="status"><span class="spin"></span>Searching…</div>`;
    else if (UI.online && UI.onlineQ === q) {
      const list = UI.online.foods.map(f => alive(S.foods[f.id]) ? S.foods[f.id] : f).filter(f => !localIds.has(f.id));
      body += list.length ? `<div class="res-list">${list.map(f => resRow(f, 'pick', push(f))).join('')}</div>` : `<div class="status">${UI.online.errors.length ? 'Couldn’t reach the food databases — check your connection.' : 'No matches online.'}</div>`;
      if (UI.online.errors.some(e => /rate|429/.test(e || ''))) body += `<p class="note">The USDA demo key hit its hourly limit. Add your own free key on the Plan tab for unlimited searches.</p>`;
    } else body += `<div class="status">Press Enter to search online</div>`;
    body += `<p class="note">Can’t find it? <button class="link" data-act="newfood">Create “${esc(q)}”</button></p>`;
  }
  return body;
}
function renderAdd() {
  const recipe = UI.ctx.mode === 'recipe';
  const body = addBodyHtml();
  const r = recipe && UI.draft;
  $('#v-add').innerHTML = `
    ${recipe ? `<div class="banner info"><span>Adding ingredients to <b>${esc((r && r.name) || 'your meal')}</b> · ${(r && r.items.length) || 0} so far</span><button class="link" data-act="go" data-tab="meals">Done</button></div>`
      : `<div class="target-line"><span>Add to ${dayLabel(UI.day).toLowerCase() === 'today' ? 'today' : dayLabel(UI.day)}</span><div class="seg acc">${MEALS.map((m, i) => `<button data-act="setmeal" data-m="${i}" aria-pressed="${defaultMeal() === i}">${m}</button>`).join('')}</div></div>`}
    <form class="searchbar" data-form="search"><div class="in">${I.search}<input id="q" type="search" placeholder="Search foods, brands, your meals…" value="${esc(UI.q)}" autocomplete="off" enterkeyhint="search"></div><button type="button" class="scanbtn" data-act="scan">${I.scan}<span>Scan</span></button></form>
    <div id="addBody">${body}</div>`;
}
function rerenderAddBody() {
  // swap only the results so the search box (and the phone keyboard) stay put
  const b = $('#addBody'); if (b) b.innerHTML = addBodyHtml(); else renderAdd();
}
async function runSearch(q) {
  q = q.trim(); if (q.length < 2) return;
  if (UI.cache.has(q.toLowerCase())) { UI.online = UI.cache.get(q.toLowerCase()); UI.onlineQ = q; UI.loading = false; if (UI.tab === 'add') rerenderAddBody(); return; }
  UI.loading = true; UI.onlineQ = q; if (UI.tab === 'add') rerenderAddBody();
  const res = await searchOnline(q, S.settings.fdcKey);
  if (!res.errors.length || res.foods.length) UI.cache.set(q.toLowerCase(), res);
  if (UI.onlineQ !== q) return;
  UI.online = res; UI.loading = false;
  if (UI.tab === 'add') rerenderAddBody();
}

/* ================= sheets ================= */
const sheetWrap = $('#sheetWrap'), sheet = $('#sheet');
let sheetClose = null;
function openSheet(html, mount, onClose) {
  // fresh inner node each time, so listeners from a previous sheet never fire again
  const box = document.createElement('div'); box.innerHTML = `<div class="grab"></div>${html}`;
  sheet.replaceChildren(box); sheetWrap.hidden = false; sheetClose = onClose || null;
  document.body.style.overflow = 'hidden';
  if (mount) mount(box);
}
function closeSheet() { sheetWrap.hidden = true; sheet.innerHTML = ''; document.body.style.overflow = ''; const f = sheetClose; sheetClose = null; if (f) f(); }
sheetWrap.addEventListener('click', e => { if (e.target === sheetWrap) closeSheet(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('#scanner').hidden) closeScanner(); else if (!sheetWrap.hidden) closeSheet(); } });

function factsHtml(n) {
  const row = (l, v, u, cls = '', dot) => `<div class="fr ${cls}"><span>${dot ? `<i class="dot" style="background:${dot}"></i>` : ''}${l}</span><span>${v == null ? '—' : g1(v) + u}</span></div>`;
  return `<div class="big"><span>Calories</span><b class="num">${n.kcal == null ? '—' : k0(n.kcal)}<small>kcal</small></b></div>
    ${row('Protein', n.pro, ' g', '', 'var(--pro)')}${row('Carbs', n.carb, ' g', '', 'var(--carb)')}${row('Fiber', n.fib, ' g', 'sub')}${row('Sugar', n.sug, ' g', 'sub')}
    ${row('Fat', n.fat, ' g', '', 'var(--fat)')}${row('Saturated', n.sat, ' g', 'sub')}<div class="fr"><span>Sodium</span><span>${n.sod == null ? '—' : k0(n.sod) + ' mg'}</span></div>`;
}
function stepsFor(unit, f) {
  if (unit === 'g') return f.liq ? [100, 250, 330, 500] : [25, 50, 100, 150, 200];
  if (unit === 'oz') return [1, 2, 4, 6, 8];
  return [0.25, 0.5, 1, 1.5, 2, 3];
}
/* Portion sheet: choose an amount of a food and add it (log / recipe), or edit an entry. */
function openPortion(food, opts = {}) {
  if (!food.n || food.n.kcal == null) { openFoodEditor(food, { then: f => openPortion(f, opts) }); return; }
  const mode = opts.mode || (UI.ctx.mode === 'recipe' ? 'ingredient' : 'log');
  const units = unitsFor(food);
  const lib = food.isRecipe ? S.recipes[food.id] : S.foods[food.id];
  let q = opts.q != null ? opts.q : (alive(lib) && lib.lq > 0 ? lib.lq : 1);
  let unit = opts.un && units.some(u => u.k === opts.un) ? opts.un : (alive(lib) && units.some(u => u.k === lib.lu) ? lib.lu : 'srv');
  if (opts.un && !units.some(u => u.k === opts.un) && opts.x != null) { unit = 'srv'; q = Math.round(opts.x * 100) / 100; }
  if (!opts.q && !(alive(lib) && lib.lq > 0) && food.sg > 0 && unit === 'srv' && food.sl === '100 g') { unit = 'g'; q = 100; }
  let meal = opts.meal != null ? opts.meal : defaultMeal();
  const fav = alive(lib) && lib.fav;
  const isEdit = mode === 'edit' || mode === 'editIng';
  const btnLabel = () => mode === 'ingredient' ? 'Add to meal' : isEdit ? 'Save' : `Add to ${MEALS[meal]}`;
  openSheet(`
    <div class="sh-head"><div style="min-width:0"><h3>${esc(food.name)}</h3><div class="sub">${esc([food.brand, food.sl && `serving: ${food.sl}`].filter(Boolean).join(' · '))}</div></div>
      ${food.img ? `<img src="${esc(food.img)}" alt="" referrerpolicy="no-referrer">` : ''}
      <button class="icon-btn" data-sh="fav" aria-label="Favorite" style="color:var(--warn)">${fav ? I.star : I.starO}</button></div>
    <div class="amount"><input id="pq" type="number" inputmode="decimal" step="any" min="0" value="${fmtQ(q)}" aria-label="Amount"><select id="pu" aria-label="Unit">${units.map(u => `<option value="${u.k}" ${u.k === unit ? 'selected' : ''}>${esc(u.l)}</option>`).join('')}</select></div>
    <div class="steps" id="psteps"></div>
    <div class="facts" id="pfacts"></div>
    ${mode === 'log' || mode === 'edit' ? `<div class="seg meal-pick" id="pmeal">${MEALS.map((m, i) => `<button data-m="${i}" aria-pressed="${i === meal}">${m}</button>`).join('')}</div>` : ''}
    <div class="sh-foot"><button class="btn ghost" data-sh="${isEdit ? 'del' : 'cancel'}">${isEdit ? I.trash + 'Remove' : 'Cancel'}</button><button class="btn pri" data-sh="ok" id="pok">${btnLabel()}</button></div>
    <div class="sh-actions">${food.isRecipe ? `<button class="link" data-sh="editrecipe">Edit this meal</button>` : `<button class="link" data-sh="editfood">Edit nutrition facts</button>`}
      ${mode === 'edit' && UI.day !== UI.today ? `<button class="link" data-sh="copytoday">Copy to today</button>` : ''}
      ${mode === 'edit' ? `<button class="link" data-sh="again">Log again</button>` : ''}</div>`, el => {
    const qi = el.querySelector('#pq'), ui = el.querySelector('#pu');
    const upd = () => {
      q = parseFloat(qi.value) || 0; unit = ui.value;
      el.querySelector('#pfacts').innerHTML = factsHtml(scaleN(food.n, factor(food, q, unit)));
      el.querySelector('#psteps').innerHTML = stepsFor(unit, food).map(s => `<button data-step="${s}">${s === 0.25 ? '¼' : s === 0.5 ? '½' : s === 1.5 ? '1½' : s}</button>`).join('');
      el.querySelector('#pok').disabled = !(q > 0);
    };
    qi.addEventListener('input', upd);
    ui.addEventListener('change', () => {
      // keep roughly the same amount when switching units
      const x = factor(food, q, unit); unit = ui.value; const per = factor(food, 1, unit);
      if (per > 0 && x > 0) { const nq = x / per; qi.value = fmtQ(unit === 'g' ? Math.round(nq) : Math.round(nq * 4) / 4 || Math.round(nq * 100) / 100); }
      upd();
    });
    el.addEventListener('click', e => {
      const st = e.target.closest('[data-step]'); if (st) { qi.value = st.dataset.step; upd(); return; }
      const mb = e.target.closest('#pmeal button'); if (mb) { meal = +mb.dataset.m; el.querySelectorAll('#pmeal button').forEach(b => b.setAttribute('aria-pressed', b === mb)); el.querySelector('#pok').textContent = btnLabel(); return; }
      const a = e.target.closest('[data-sh]'); if (!a) return;
      const act = a.dataset.sh;
      if (act === 'cancel') closeSheet();
      else if (act === 'fav') {
        let o = food.isRecipe ? S.recipes[food.id] : S.foods[food.id];
        if (!alive(o) && !food.isRecipe) o = remember(food, q, unit, { count: false });
        if (!alive(o)) return;
        o.fav = !o.fav; touch(food.isRecipe ? 'recipes' : 'foods', o.id);
        a.innerHTML = o.fav ? I.star : I.starO; toast(o.fav ? 'Added to favorites' : 'Removed from favorites');
      } else if (act === 'ok') {
        if (!(q > 0)) return;
        closeSheet();
        if (mode === 'log') logFood(food, q, unit, meal);
        else if (mode === 'ingredient') addIngredient(food, q, unit);
        else if (mode === 'edit') saveEntryEdit(opts.entry, food, q, unit, meal);
        else if (mode === 'editIng') saveIngredientEdit(opts.entry, food, q, unit);
      } else if (act === 'del') {
        closeSheet();
        if (mode === 'edit') deleteEntry(opts.entry); else removeIngredient(opts.entry.id);
      } else if (act === 'editfood') openFoodEditor(food, { then: f => openPortion(f, Object.assign({}, opts, { q, un: unit, meal })) });
      else if (act === 'editrecipe') { closeSheet(); editRecipe(food.id); }
      else if (act === 'copytoday') { closeSheet(); copyEntries([opts.entry], UI.today, null); toast('Copied to today'); }
      else if (act === 'again') { closeSheet(); logFood(food, q, unit, meal, UI.today); }
    });
    upd();
  });
}

function logFood(food, q, unit, meal, day) {
  const k = day || UI.day;
  remember(food, q, unit);
  const e = makeEntry(food, q, unit, meal, tsFor(k, meal));
  const d = dayFor(k); d.e.push(e); touch('days', k);
  UI.flash = e.id; UI.meal = null;
  if (k !== UI.day) UI.day = k;
  go('today');
  toast(`Added ${food.name} · ${k0(e.n.kcal)} kcal`, { label: 'Undo', fn: () => { const dd = getDay(k); dd.e = dd.e.filter(x => x.id !== e.id); touch('days', k); render(); } });
}
function findEntry(id) { const d = getDay(UI.day); return d ? d.e.find(e => e.id === id) : null; }
function openEntry(id) {
  const e = findEntry(id); if (!e) return;
  if (!e.fid) { openQuickCal(e); return; }
  const f = foodById(e.fid) || foodFromEntry(e);
  openPortion(f, { mode: 'edit', entry: e, q: e.q, un: e.un, x: e.x, meal: e.m });
}
function saveEntryEdit(e, food, q, unit, meal) {
  const ne = makeEntry(food, q, unit, meal, e.t); ne.id = e.id;
  const d = getDay(UI.day); const i = d.e.findIndex(x => x.id === e.id); if (i < 0) return;
  d.e[i] = ne; touch('days', UI.day); UI.flash = e.id; render();
}
function deleteEntry(e) {
  const k = UI.day, d = getDay(k); const i = d.e.findIndex(x => x.id === e.id); if (i < 0) return;
  const [old] = d.e.splice(i, 1); touch('days', k); render();
  toast(`Removed ${old.nm}`, { label: 'Undo', fn: () => { const dd = dayFor(k); dd.e.splice(i, 0, old); touch('days', k); render(); } });
}
function copyEntries(list, toDay, meal) {
  const d = dayFor(toDay);
  const added = list.map(e => Object.assign({}, e, { id: uid(), t: tsFor(toDay, meal != null ? meal : e.m), m: meal != null ? meal : e.m }));
  d.e.push(...added); touch('days', toDay);
  return added;
}

/* Quick calories (no food record) */
function openQuickCal(entry) {
  const e = entry || null; let meal = e ? e.m : defaultMeal();
  openSheet(`<div class="sh-head"><div><h3>${e ? 'Edit quick add' : 'Quick calories'}</h3><div class="sub">Log calories without looking up a food. Macros are optional.</div></div><button class="icon-btn" data-sh="x" aria-label="Close">${I.close}</button></div>
    <form id="qcf" class="form-grid">
      <div class="field full"><label>Label</label><input name="nm" value="${esc(e ? e.nm : '')}" placeholder="e.g. Office birthday cake"></div>
      <div class="field full"><label>Calories</label><input name="kcal" type="number" inputmode="numeric" min="0" required value="${e ? Math.round(e.n.kcal) : ''}"></div>
      <div class="field"><label>Protein (g)</label><input name="pro" type="number" inputmode="decimal" step="any" min="0" value="${e && e.n.pro != null ? e.n.pro : ''}"></div>
      <div class="field"><label>Carbs (g)</label><input name="carb" type="number" inputmode="decimal" step="any" min="0" value="${e && e.n.carb != null ? e.n.carb : ''}"></div>
      <div class="field"><label>Fat (g)</label><input name="fat" type="number" inputmode="decimal" step="any" min="0" value="${e && e.n.fat != null ? e.n.fat : ''}"></div>
      <div class="field full"><div class="seg" id="qmeal">${MEALS.map((m, i) => `<button type="button" data-m="${i}" aria-pressed="${i === meal}">${m}</button>`).join('')}</div></div>
      <div class="full sh-foot ${e ? '' : 'one'}" style="margin-top:4px">${e ? `<button type="button" class="btn ghost" data-sh="del">${I.trash}Remove</button>` : ''}<button class="btn pri" type="submit">${e ? 'Save' : 'Add'}</button></div>
    </form>`, el => {
    el.addEventListener('click', ev => {
      const mb = ev.target.closest('#qmeal button'); if (mb) { meal = +mb.dataset.m; el.querySelectorAll('#qmeal button').forEach(b => b.setAttribute('aria-pressed', b === mb)); }
      const a = ev.target.closest('[data-sh]'); if (!a) return;
      if (a.dataset.sh === 'x') closeSheet();
      if (a.dataset.sh === 'del') { closeSheet(); deleteEntry(e); }
    });
    el.querySelector('#qcf').addEventListener('submit', ev => {
      ev.preventDefault(); const fd = new FormData(ev.target);
      const n = { kcal: +fd.get('kcal') || 0 }; for (const k of ['pro', 'carb', 'fat']) if (fd.get(k) !== '') n[k] = +fd.get(k);
      closeSheet(); addQuick(fd.get('nm'), n, meal, e);
    });
    if (!e) setTimeout(() => el.querySelector('[name=kcal]').focus(), 60);
  });
}
function addQuick(nm, n, meal, e) {
  const k = UI.day, d = dayFor(k);
  if (e) { Object.assign(e, { nm: (nm || '').trim() || 'Quick add', n: roundN(n), m: meal }); touch('days', k); UI.flash = e.id; render(); return; }
  const ne = { id: uid(), fid: null, nm: (nm || '').trim() || 'Quick add', br: '', q: 1, un: 'srv', x: 1, ul: 'quick calories', m: meal, t: tsFor(k, meal), n: roundN(n) };
  d.e.push(ne); touch('days', k); UI.flash = ne.id;
  go('today');
  toast(`Added ${k0(n.kcal)} kcal to ${MEALS[meal]}`, { label: 'Undo', fn: () => { const dd = getDay(k); dd.e = dd.e.filter(x => x.id !== ne.id); touch('days', k); render(); } });
}

/* Food editor: create a custom food or fix a scanned one */
function openFoodEditor(food, opts = {}) {
  const f = food ? Object.assign({}, food, { n: Object.assign({}, food.n || {}) }) : { name: opts.name || '', brand: '', n: {}, sl: '1 serving', sg: null, code: opts.code || '' };
  const isNew = !food || !alive(S.foods[food.id]);
  const nv = k => f.n && f.n[k] != null ? Math.round(f.n[k] * 10) / 10 : '';
  openSheet(`<div class="sh-head"><div><h3>${food && food.name ? 'Nutrition facts' : 'Create a food'}</h3><div class="sub">${opts.code || f.code ? `Barcode ${esc(opts.code || f.code)} · ` : ''}Values for one serving, straight from the label.</div></div><button class="icon-btn" data-sh="x" aria-label="Close">${I.close}</button></div>
    ${food && (!food.n || food.n.kcal == null) ? `<div class="warnbox" style="margin:0 0 12px">${opts.notFound === 'error' ? 'Couldn’t reach the food databases.' : opts.notFound ? 'This barcode isn’t in the food databases yet.' : 'This product is missing calorie data.'} Fill in the label and it’s saved for next time.</div>` : ''}
    <form id="fef" class="form-grid">
      <div class="field full"><label>Name</label><input name="name" required value="${esc(f.name)}" placeholder="e.g. Greek yogurt, plain"></div>
      <div class="field full"><label>Brand (optional)</label><input name="brand" value="${esc(f.brand || '')}"></div>
      <div class="field"><label>Serving</label><input name="sl" value="${esc(f.sl || '')}" placeholder="1 cup"></div>
      <div class="field"><label>Serving weight (g or ml)</label><input name="sg" type="number" inputmode="decimal" step="any" min="0" value="${f.sg || ''}" placeholder="optional"></div>
      <div class="field full"><label>Calories</label><input name="kcal" type="number" inputmode="decimal" step="any" min="0" required value="${nv('kcal')}"></div>
      <div class="field"><label>Protein (g)</label><input name="pro" type="number" inputmode="decimal" step="any" min="0" value="${nv('pro')}"></div>
      <div class="field"><label>Carbs (g)</label><input name="carb" type="number" inputmode="decimal" step="any" min="0" value="${nv('carb')}"></div>
      <div class="field"><label>Fat (g)</label><input name="fat" type="number" inputmode="decimal" step="any" min="0" value="${nv('fat')}"></div>
      <div class="field"><label>Fiber (g)</label><input name="fib" type="number" inputmode="decimal" step="any" min="0" value="${nv('fib')}"></div>
      <div class="field"><label>Sugar (g)</label><input name="sug" type="number" inputmode="decimal" step="any" min="0" value="${nv('sug')}"></div>
      <div class="field"><label>Sat fat (g)</label><input name="sat" type="number" inputmode="decimal" step="any" min="0" value="${nv('sat')}"></div>
      <div class="field"><label>Sodium (mg)</label><input name="sod" type="number" inputmode="decimal" step="any" min="0" value="${nv('sod')}"></div>
      <div class="field"><label>Barcode</label><input name="code" inputmode="numeric" value="${esc(opts.code || f.code || '')}" placeholder="optional"></div>
      <label class="switch full" style="border:0;padding:4px 0"><span><b>Liquid</b><small>Measure in ml / fl oz</small></span><input type="checkbox" name="liq" ${f.liq ? 'checked' : ''}></label>
      <div class="full sh-foot ${!isNew && food && food.id ? '' : 'one'}">${!isNew && food && food.id ? `<button type="button" class="btn danger" data-sh="del">${I.trash}Delete</button>` : ''}<button class="btn pri" type="submit">Save food</button></div>
    </form>`, el => {
    el.addEventListener('click', ev => {
      const a = ev.target.closest('[data-sh]'); if (!a) return;
      if (a.dataset.sh === 'x') closeSheet();
      if (a.dataset.sh === 'del' && confirm(`Delete “${f.name}” from your foods? Past log entries stay.`)) { S.foods[food.id] = { d: 1 }; touch('foods', food.id); closeSheet(); render(); toast('Food deleted'); }
    });
    el.querySelector('#fef').addEventListener('submit', ev => {
      ev.preventDefault(); const fd = new FormData(ev.target);
      const n = {}; for (const k of NK) { const v = fd.get(k); if (v !== '' && v != null) n[k] = +v; }
      const out = Object.assign({}, f, {
        id: f.id || 'c_' + uid(), src: f.src || 'custom', name: fd.get('name').trim(), brand: fd.get('brand').trim(),
        sl: fd.get('sl').trim() || '1 serving', sg: +fd.get('sg') > 0 ? +fd.get('sg') : null, liq: !!fd.get('liq'), code: fd.get('code').replace(/\D/g, ''), n,
      });
      if (out.src !== 'custom') out.edited = 1;
      if (!(out.sg > 0)) out.portions = [];
      const prev = alive(S.foods[out.id]) ? S.foods[out.id] : null;
      const saved = Object.assign({}, prev || {}, out, { n: roundN(n) }); delete saved.d;
      S.foods[saved.id] = saved; touch('foods', saved.id);
      closeSheet();
      if (opts.then) opts.then(saved); else { render(); toast('Food saved'); }
    });
  });
}

/* Exercise */
const ACTS = [['Walking', 3.5], ['Brisk walk', 4.3], ['Running', 9.8], ['Cycling', 7.5], ['Weight training', 5], ['HIIT', 8], ['Swimming', 7], ['Elliptical', 5], ['Hiking', 6], ['Yoga', 2.5], ['Sports', 7], ['Yard work', 4]];
function openExercise() {
  const kg = currentKg() || 80;
  openSheet(`<div class="sh-head"><div><h3>Log exercise</h3><div class="sub">Estimates count only the calories above resting, so nothing is double-counted.</div></div><button class="icon-btn" data-sh="x" aria-label="Close">${I.close}</button></div>
    <form id="xf" class="form-grid">
      <div class="field full"><label>Activity</label><select name="a">${ACTS.map((a, i) => `<option value="${i}">${a[0]}</option>`).join('')}<option value="-1">Other (enter calories)</option></select></div>
      <div class="field"><label>Minutes</label><input name="min" type="number" inputmode="numeric" min="0" value="30"></div>
      <div class="field"><label>Calories burned</label><input name="k" type="number" inputmode="numeric" min="0" required></div>
      <div class="full sh-foot one"><button class="btn pri" type="submit">Add exercise</button></div></form>`, el => {
    const f = el.querySelector('#xf');
    let manual = false;
    const est = () => { if (manual) return; const a = ACTS[+f.a.value]; if (!a) return; f.k.value = Math.round((a[1] - 1) * kg * (+f.min.value || 0) / 60); };
    f.a.addEventListener('change', () => { manual = +f.a.value < 0; if (manual) { f.k.value = ''; f.k.focus(); } else est(); });
    f.min.addEventListener('input', est); f.k.addEventListener('input', () => { manual = true; });
    el.querySelector('[data-sh=x]').addEventListener('click', closeSheet);
    f.addEventListener('submit', ev => {
      ev.preventDefault();
      const a = ACTS[+f.a.value]; const d = dayFor(UI.day);
      d.x.push({ id: uid(), nm: a ? a[0] : 'Exercise', min: +f.min.value || 0, k: +f.k.value || 0 }); touch('days', UI.day);
      closeSheet(); render(); toast(`Exercise added · +${k0(+f.k.value)} kcal`);
    });
    est();
  });
}

/* Meal menu (copy / save as meal / clear) */
function openMealMenu(m) {
  const k = UI.day, d = getDay(k); const es = ((d && d.e) || []).filter(e => e.m === m);
  const y = addDays(k, -1);
  openSheet(`<div class="sh-head"><div><h3>${MEALS[m]}</h3><div class="sub">${es.length} item${es.length === 1 ? '' : 's'} · ${k0(sumEntries(es).kcal)} kcal</div></div><button class="icon-btn" data-sh="x" aria-label="Close">${I.close}</button></div>
    <div style="display:grid;gap:8px">
      <button class="btn ghost wide" data-sh="save">${I.pot}Save as a meal for one-tap logging</button>
      ${k !== UI.today ? `<button class="btn ghost wide" data-sh="today">Copy to today’s ${MEALS[m].toLowerCase()}</button>` : `<button class="btn ghost wide" data-sh="tomorrow">Copy from ${dayLabel(y).toLowerCase()}</button>`}
      <button class="btn danger wide" data-sh="clear">${I.trash}Clear ${MEALS[m].toLowerCase()}</button>
    </div>`, el => el.addEventListener('click', ev => {
    const a = ev.target.closest('[data-sh]'); if (!a) return; const act = a.dataset.sh; closeSheet();
    if (act === 'save') {
      const r = { id: 'r_' + uid(), name: `${MEALS[m]} · ${dayLabel(k)}`, yield: 1, cookedG: 0, items: es.map(e => Object.assign({}, e, { id: uid() })) };
      UI.draft = r; saveDraft(); go('meals'); toast('Name your meal and save it');
    } else if (act === 'today') { copyEntries(es, UI.today, m); toast(`Copied to today’s ${MEALS[m].toLowerCase()}`); }
    else if (act === 'tomorrow') { const yd = getDay(y); const ys = ((yd && yd.e) || []).filter(e => e.m === m); if (!ys.length) { toast(`Nothing in ${dayLabel(y).toLowerCase()}’s ${MEALS[m].toLowerCase()}`); return; } copyEntries(ys, k, m); render(); }
    else if (act === 'clear') {
      const before = d.e.slice(); d.e = d.e.filter(e => e.m !== m); touch('days', k); render();
      toast(`${MEALS[m]} cleared`, { label: 'Undo', fn: () => { const dd = dayFor(k); dd.e = before; touch('days', k); render(); } });
    }
  }));
}

/* ================= MEALS (meal builder) ================= */
function newDraft() { return { id: 'r_' + uid(), name: '', yield: 4, cookedG: 0, items: [], isNew: true }; }
function editRecipe(id) { const r = S.recipes[id]; if (!alive(r)) return; UI.draft = JSON.parse(JSON.stringify(r)); saveDraft(); go('meals'); }
function addIngredient(food, q, unit) {
  if (!UI.draft) UI.draft = newDraft();
  remember(food, q, unit, { count: false });
  const e = makeEntry(food, q, unit, null); delete e.m; delete e.t;
  UI.draft.items.push(e); saveDraft();
  UI.q = ''; UI.online = null;
  go('meals', { keepCtx: false });
  toast(`Added ${food.name} · ${k0(e.n.kcal)} kcal`);
}
function saveIngredientEdit(e, food, q, unit) {
  const ne = makeEntry(food, q, unit, null); ne.id = e.id; delete ne.m; delete ne.t;
  const i = UI.draft.items.findIndex(x => x.id === e.id); if (i >= 0) UI.draft.items[i] = ne; saveDraft(); render();
}
function removeIngredient(id) { UI.draft.items = UI.draft.items.filter(x => x.id !== id); saveDraft(); render(); }
function totalsHtml(n, label) {
  return `<div class="flabel">${label}</div><div class="totals"><div><b>${k0(n.kcal)}</b><span>kcal</span></div><div><b style="color:var(--pro)">${g1(n.pro)}</b><span>protein</span></div><div><b style="color:var(--carb)">${g1(n.carb)}</b><span>carbs</span></div><div><b style="color:var(--fat)">${g1(n.fat)}</b><span>fat</span></div></div>`;
}
function renderMeals() {
  const r = UI.draft;
  if (r) {
    const tot = sumEntries(r.items), y = Math.max(0.01, +r.yield || 1), per = scaleN(tot, 1 / y);
    $('#v-meals').innerHTML = `<div class="cols two"><div>
      <div class="card"><h2>${r.isNew ? 'New meal' : 'Edit meal'} <small>add every ingredient, then split into servings</small></h2>
        <div class="builder-top">
          <div class="field"><label>Name</label><input data-dr="name" value="${esc(r.name)}" placeholder="e.g. Turkey chili"></div>
          <div class="field"><label>Makes (servings)</label><input data-dr="yield" type="number" inputmode="decimal" step="any" min="0.25" value="${r.yield}"></div>
          <div class="field"><label>Cooked weight (g)</label><input data-dr="cookedG" type="number" inputmode="decimal" step="any" min="0" value="${r.cookedG || ''}" placeholder="optional"></div>
        </div>
        <p class="note" style="margin-top:6px">Weigh the finished dish (optional) to log it by the gram — handy when servings aren’t equal.</p>
      </div>
      <div class="card meal"><div class="meal-h"><div><h3 style="display:inline">Ingredients</h3><span class="k">${r.items.length}</span></div>
        <div class="row-btns"><button class="btn sm ghost" data-act="ingscan">${I.scan}Scan</button><button class="btn sm" data-act="ingadd">${I.plus}Add</button></div></div>
        ${r.items.length ? `<div class="items">${r.items.map(e => `<button class="item" data-act="ingedit" data-id="${e.id}"><div style="min-width:0"><div class="nm">${esc(e.nm)}</div><div class="sub">${esc([e.br, e.ul].filter(Boolean).join(' · '))}</div></div><div class="kc">${k0(e.n.kcal)}<small>${g1(e.n.pro)}P ${g1(e.n.carb)}C ${g1(e.n.fat)}F</small></div></button>`).join('')}</div>` : '<div class="empty" style="padding-bottom:16px">Search, scan or pick from your foods to add ingredients.</div>'}
      </div>
    </div><div>
      <div class="card">${totalsHtml(per, `Per serving · 1 of ${fmtQ(y)}${r.cookedG > 0 ? ` (${Math.round(r.cookedG / y)} g)` : ''}`)}<div style="height:14px"></div>${totalsHtml(tot, 'Whole recipe')}</div>
      <div class="card"><div style="display:grid;gap:8px">
        <button class="btn pri wide" data-act="rsave" ${r.items.length ? '' : 'disabled'}>Save meal</button>
        <button class="btn wide" data-act="rsavelog" ${r.items.length ? '' : 'disabled'}>Save &amp; log a serving</button>
        <div class="row-btns" style="justify-content:space-between"><button class="btn ghost sm" data-act="rcancel">${r.isNew ? 'Discard' : 'Cancel'}</button>${!r.isNew && alive(S.recipes[r.id]) ? `<button class="btn danger sm" data-act="rdelete">${I.trash}Delete meal</button>` : ''}</div>
      </div></div>
    </div></div>`;
    return;
  }
  const list = libRecipes().sort((a, b) => (b.last || 0) - (a.last || 0) || (a.name || '').localeCompare(b.name || ''));
  $('#v-meals').innerHTML = `
    <div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap"><div><h2 style="margin:0 0 4px">Meal builder</h2><div class="muted" style="font-size:13.5px">Add all the ingredients of a recipe once, then log it by the serving.</div></div><button class="btn pri" data-act="rnew">${I.plus}New meal</button></div>
    ${list.length ? `<div class="cols half">${list.map(r => {
      const f = recipeAsFood(r), n = f.n;
      return `<div class="card recipe-card"><div style="min-width:0"><div class="nm">${r.fav ? '<span class="star" style="color:var(--warn)">★</span> ' : ''}${esc(r.name || 'Untitled')}</div><div class="sub">${r.items.length} ingredient${r.items.length === 1 ? '' : 's'} · makes ${fmtQ(r.yield)}${r.cookedG > 0 ? ` · ${Math.round(r.cookedG / r.yield)} g each` : ''}</div>
        <div class="pills"><span class="pill">${k0(n.kcal)} kcal</span><span class="pill p">${g1(n.pro)}g P</span><span class="pill c">${g1(n.carb)}g C</span><span class="pill f">${g1(n.fat)}g F</span></div></div>
        <div style="display:grid;gap:6px"><button class="btn sm pri" data-act="rlog" data-id="${r.id}">Log</button><button class="btn sm ghost" data-act="redit" data-id="${r.id}">Edit</button></div></div>`;
    }).join('')}</div>` : `<div class="card setup"><h1 style="font-size:24px">No meals yet</h1><p>Chili, overnight oats, a smoothie you make every morning — build it once and it’s one tap from then on.</p></div>`}`;
}
function saveRecipe() {
  const r = UI.draft; if (!r) return null;
  const out = { id: r.id, name: (r.name || '').trim() || 'Untitled meal', yield: Math.max(0.25, +r.yield || 1), cookedG: +r.cookedG > 0 ? +r.cookedG : 0, items: r.items };
  const prev = alive(S.recipes[r.id]) ? S.recipes[r.id] : {};
  S.recipes[r.id] = Object.assign({}, prev, out); delete S.recipes[r.id].d; delete S.recipes[r.id].isNew;
  touch('recipes', r.id); UI.draft = null; saveDraft();
  return S.recipes[r.id];
}

/* ================= HISTORY ================= */
function dayStats(k) {
  const d = getDay(k), logged = !!(d && d.e && d.e.length);
  const tot = sumEntries(d && d.e), ex = exKcal(d), budget = budgetOf(k, d);
  const p = P(); const tdee = (d && d.tdee) || (p && p.tdee) || 0;
  return { k, d, logged, tot, ex, budget, tdee, deficit: logged ? tdee + ex - tot.kcal : 0 };
}
function statusOf(s) { if (!s.logged || !s.budget) return ''; const r = s.tot.kcal / s.budget; return r <= 1.0 ? 'under' : r <= 1.1 ? 'near' : 'over'; }
function niceStep(max) { const raw = max / 4, p = Math.pow(10, Math.floor(Math.log10(raw))); for (const m of [1, 2, 2.5, 5, 10]) if (raw <= m * p) return m * p; return 10 * p; }
function calChart(stats) {
  const W = 640, H = 210, L = 38, B = 22, T = 8, n = stats.length;
  const maxV = Math.max(500, ...stats.map(s => Math.max(s.tot.kcal, s.budget))) * 1.08;
  const step = niceStep(maxV), y = v => T + (H - T - B) * (1 - v / maxV);
  const bw = (W - L) / n;
  let g = '';
  for (let v = 0; v <= maxV; v += step) g += `<line class="grid" x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 3}" text-anchor="end">${v >= 1000 ? (v / 1000) + 'k' : v}</text>`;
  const col = { under: 'var(--acc)', near: 'var(--warn)', over: 'var(--over)' };
  let bars = '', line = '', labels = '';
  stats.forEach((s, i) => {
    const x = L + i * bw;
    if (s.logged) { const h = (H - T - B) - (y(s.tot.kcal) - T); bars += `<rect x="${x + bw * 0.16}" y="${y(s.tot.kcal)}" width="${Math.max(1.5, bw * 0.68)}" height="${Math.max(0, h)}" rx="${Math.min(3, bw * 0.2)}" fill="${col[statusOf(s)] || 'var(--ink-4)'}"><title>${dayLabel(s.k)}: ${k0(s.tot.kcal)} / ${k0(s.budget)} kcal</title></rect>`; }
    if (s.budget) line += `${line ? 'L' : 'M'}${x},${y(s.budget)}H${x + bw}`;
    const d = parseKey(s.k);
    const lab = n <= 7 ? DOW[d.getDay()].slice(0, 2) : n <= 31 ? (i % 5 === 0 || i === n - 1 ? `${d.getMonth() + 1}/${d.getDate()}` : '') : (d.getDate() === 1 ? MON[d.getMonth()] : '');
    if (lab) labels += `<text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle">${lab}</text>`;
    if (s.k === UI.today) bars += `<rect x="${x}" y="${T}" width="${bw}" height="${H - T - B}" fill="rgba(200,245,96,.05)"/>`;
  });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Calories per day versus target">${g}${bars}<path d="${line}" fill="none" stroke="var(--ink-2)" stroke-width="1.5" stroke-dasharray="4 3"/>${labels}</svg>`;
}
function weightChart() {
  const list = weightList(); const p = P(), pr = profile();
  if (list.length < 1) return '<p class="muted" style="font-size:14px;margin:0">Log your weight on the Today tab (or in Plan) to see your trend here.</p>';
  const W = 640, H = 210, L = 38, B = 22, T = 10;
  const t0 = parseKey(list[0].k).getTime();
  const lastT = parseKey(list[list.length - 1].k).getTime();
  const goal = pr && pr.goalKg > 0 ? pr.goalKg : null;
  // projection: from the latest weigh-in at the plan's weekly rate, up to 12 weeks or the goal
  let proj = null;
  if (p && p.effRate > 0) {
    const lastKg = list[list.length - 1].kg, rateKg = p.effRate * LB;
    let weeks = 12; if (goal && goal < lastKg) weeks = Math.min(weeks, (lastKg - goal) / rateKg);
    proj = { t: lastT + weeks * 7 * 864e5, kg: lastKg - weeks * rateKg };
  }
  const tMax = Math.max(lastT + 864e5 * 3, proj ? proj.t : 0);
  const ws = list.map(w => w.kg).concat(goal ? [goal] : [], proj ? [proj.kg] : []);
  let lo = Math.min(...ws), hi = Math.max(...ws); const pad = Math.max(0.5, (hi - lo) * 0.12); lo -= pad; hi += pad;
  const X = t => L + (W - L - 6) * (t - t0) / Math.max(864e5, tMax - t0);
  const Y = kg => T + (H - T - B) * (1 - (kg - lo) / (hi - lo));
  let g = ''; const st = niceStep(wtNum(hi) - wtNum(lo));
  for (let v = Math.ceil(wtNum(lo) / st) * st; v <= wtNum(hi); v += st) { const kg = isUS() ? v * LB : v; g += `<line class="grid" x1="${L}" x2="${W}" y1="${Y(kg)}" y2="${Y(kg)}"/><text x="${L - 6}" y="${Y(kg) + 3}" text-anchor="end">${Math.round(v * 10) / 10}</text>`; }
  // 7-day trailing average
  const ma = list.map((w, i) => { const t = parseKey(w.k).getTime(); const win = list.filter(o => { const ot = parseKey(o.k).getTime(); return ot <= t && ot > t - 7 * 864e5; }); return { t, kg: win.reduce((s, o) => s + o.kg, 0) / win.length }; });
  const pts = list.map(w => `<circle cx="${X(parseKey(w.k).getTime())}" cy="${Y(w.kg)}" r="3" fill="var(--ink-2)"><title>${dayLabel(w.k)}: ${wt(w.kg)}</title></circle>`).join('');
  const maPath = ma.map((m, i) => `${i ? 'L' : 'M'}${X(m.t)},${Y(m.kg)}`).join('');
  const projPath = proj ? `<path d="M${X(lastT)},${Y(list[list.length - 1].kg)}L${X(proj.t)},${Y(proj.kg)}" stroke="var(--acc)" stroke-width="1.5" stroke-dasharray="5 4" fill="none" opacity=".7"/>` : '';
  const goalLine = goal ? `<line x1="${L}" x2="${W}" y1="${Y(goal)}" y2="${Y(goal)}" stroke="var(--good)" stroke-dasharray="2 4"/><text x="${W - 4}" y="${Y(goal) - 5}" text-anchor="end" style="fill:var(--good)">goal ${wtNum(goal).toFixed(0)}</text>` : '';
  const months = []; { const d = new Date(t0); d.setDate(1); d.setMonth(d.getMonth() + 1); while (d.getTime() < tMax) { months.push(d.getTime()); d.setMonth(d.getMonth() + 1); } }
  const xl = (months.length ? months : [t0, lastT]).map(t => { const d = new Date(t); return `<text x="${X(t)}" y="${H - 6}" text-anchor="middle">${months.length ? MON[d.getMonth()] : `${d.getMonth() + 1}/${d.getDate()}`}</text>`; }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Weight trend">${g}${goalLine}${projPath}<path d="${maPath}" fill="none" stroke="var(--acc)" stroke-width="2.5" stroke-linejoin="round"/>${pts}${xl}</svg>
    <div class="legend"><span><i style="background:var(--ink-2);border-radius:50%"></i>Weigh-ins</span><span><i style="background:var(--acc)"></i>7-day average</span>${proj ? `<span><i style="background:transparent;border-top:2px dashed var(--acc);height:0;border-radius:0"></i>Projected at ${p.effRate.toFixed(1)} lb/wk</span>` : ''}</div>`;
}
function calendar() {
  const [yy, mm] = (UI.histMonth || UI.today.slice(0, 7)).split('-').map(Number);
  const first = new Date(yy, mm - 1, 1), days = new Date(yy, mm, 0).getDate();
  let cells = DOW.map(d => `<div class="dow">${d[0]}</div>`).join('');
  for (let i = 0; i < first.getDay(); i++) cells += '<button class="blank" tabindex="-1" aria-hidden="true"></button>';
  for (let dd = 1; dd <= days; dd++) {
    const k = keyOf(new Date(yy, mm - 1, dd)); const s = dayStats(k);
    cells += `<button class="${statusOf(s)} ${k === UI.today ? 'today' : ''} ${k > UI.today ? 'future' : ''}" data-act="openday" data-k="${k}" aria-label="${dayLabel(k, true)}${s.logged ? `, ${k0(s.tot.kcal)} calories` : ''}">${dd}${s.logged ? `<small>${k0(s.tot.kcal)}</small>` : ''}</button>`;
  }
  const canNext = `${yy}-${String(mm).padStart(2, '0')}` < UI.today.slice(0, 7);
  return `<div class="cal-h"><button class="icon-btn" data-act="month" data-d="-1" aria-label="Previous month"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M15 5l-7 7 7 7"/></svg></button><b>${MONTH[mm - 1]} ${yy}</b><button class="icon-btn" data-act="month" data-d="1" aria-label="Next month" ${canNext ? '' : 'disabled style="opacity:.25"'}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M9 5l7 7-7 7"/></svg></button></div>
    <div class="cal">${cells}</div>
    <div class="legend"><span><i style="background:rgba(127,224,168,.5)"></i>At or under target</span><span><i style="background:rgba(255,177,61,.5)"></i>Up to 10% over</span><span><i style="background:rgba(255,98,87,.5)"></i>Over</span></div>`;
}
function renderHistory() {
  const n = UI.range, stats = []; for (let i = n - 1; i >= 0; i--) stats.push(dayStats(addDays(UI.today, -i)));
  const logged = stats.filter(s => s.logged);
  const avg = logged.length ? logged.reduce((a, s) => a + s.tot.kcal, 0) / logged.length : 0;
  const avgB = logged.length ? logged.reduce((a, s) => a + s.budget, 0) / logged.length : 0;
  const onT = logged.filter(s => s.tot.kcal <= s.budget).length;
  const lost = logged.reduce((a, s) => a + s.deficit, 0) / 3500;
  let streak = 0; { let k = getDay(UI.today) && getDay(UI.today).e.length ? UI.today : addDays(UI.today, -1); while (true) { const d = getDay(k); if (d && d.e && d.e.length) { streak++; k = addDays(k, -1); } else break; } }
  const wl = weightList().filter(w => w.k >= addDays(UI.today, -(n - 1)));
  const wch = wl.length > 1 ? wl[wl.length - 1].kg - wl[0].kg : null;
  const p = P();
  const all = Object.keys(S.days).filter(k => { const d = getDay(k); return d && d.e && d.e.length; }).sort().reverse();
  $('#v-history').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px"><div class="seg" style="min-width:260px">${[7, 30, 90].map(r => `<button data-act="range" data-r="${r}" aria-pressed="${UI.range === r}">${r} days</button>`).join('')}</div><span class="muted" style="font-size:13px">${logged.length} of ${n} days logged</span></div>
    <div class="kpis" style="margin-bottom:12px">
      <div class="kpi"><span>Avg calories</span><b>${logged.length ? k0(avg) : '—'}</b><small>${logged.length ? `target ${k0(avgB)} · ${avg <= avgB ? `${k0(avgB - avg)} under` : `${k0(avg - avgB)} over`}` : 'no days logged'}</small></div>
      <div class="kpi"><span>On target</span><b>${logged.length ? `${onT}/${logged.length}` : '—'}</b><small>days at or under budget</small></div>
      <div class="kpi"><span>Est. fat loss</span><b>${logged.length && p ? `${lost >= 0 ? '' : '+'}${Math.abs(isUS() ? lost : lost * LB).toFixed(1)}` : '—'}<span style="display:inline;font-size:14px;letter-spacing:0;text-transform:none"> ${wtU()}</span></b><small>from logged deficit vs. maintenance</small></div>
      <div class="kpi"><span>${wch != null ? 'Weight change' : 'Logging streak'}</span><b>${wch != null ? `${wch <= 0 ? '−' : '+'}${Math.abs(wtNum(wch)).toFixed(1)}<span style="display:inline;font-size:14px;letter-spacing:0;text-transform:none"> ${wtU()}</span>` : `${streak} day${streak === 1 ? '' : 's'}`}</b><small>${wch != null ? `streak: ${streak} day${streak === 1 ? '' : 's'}` : 'consecutive days logged'}</small></div>
    </div>
    <div class="cols two"><div>
      <div class="card"><h2>Calories <small>bars = eaten · dashed = target</small></h2>${calChart(stats)}</div>
      <div class="card"><h2>Weight</h2>${weightChart()}</div>
    </div><div>
      <div class="card">${calendar()}</div>
      <div class="card"><h2>Past days <small>${all.length} logged</small></h2><div class="dlist">${all.slice(0, UI.showAll ? 1000 : 21).map(k => {
        const s = dayStats(k), dt = parseKey(k), t = s.tot, mk = (t.pro * 4 + t.carb * 4 + t.fat * 9) || 1, st = statusOf(s);
        return `<button class="drow" data-act="openday" data-k="${k}"><div class="dd"><b>${dt.getDate()}</b><span>${DOW[dt.getDay()]}</span></div><div style="min-width:0"><div style="font-weight:500">${k === UI.today ? 'Today' : `${MON[dt.getMonth()]} ${dt.getDate()}`}${dt.getFullYear() !== new Date().getFullYear() ? ', ' + dt.getFullYear() : ''} <span class="muted" style="font-size:12.5px">· ${s.d.e.length} item${s.d.e.length === 1 ? '' : 's'}</span></div>
          <div class="mb"><i style="width:${t.pro * 4 / mk * 100}%;background:var(--pro)"></i><i style="width:${t.carb * 4 / mk * 100}%;background:var(--carb)"></i><i style="width:${t.fat * 9 / mk * 100}%;background:var(--fat)"></i></div></div>
          <div class="k" style="color:${st === 'over' ? 'var(--over)' : st === 'near' ? 'var(--warn)' : 'var(--ink)'}">${k0(t.kcal)}<small class="muted">of ${k0(s.budget)}</small></div></button>`;
      }).join('') || '<p class="muted" style="font-size:14px;margin:0">Days you log appear here.</p>'}</div>
      ${all.length > 21 && !UI.showAll ? `<button class="btn ghost sm wide" style="margin-top:10px" data-act="showall">Show all ${all.length} days</button>` : ''}</div>
    </div></div>`;
}

/* ================= ME / PLAN ================= */
function renderMe() {
  const pr = profile(); const draft = UI.pdraft || (pr ? Object.assign({}, pr) : Object.assign(defaultProfile(), { units: 'us' }));
  UI.pdraft = draft;
  const us = draft.units !== 'metric';
  const kgNow = pr ? currentKg() : draft.kg;
  const p = plan(draft, kgNow);
  const ft = Math.floor(draft.cm / IN / 12), inch = Math.round(draft.cm / IN - ft * 12);
  const wv = kg => kg > 0 ? (us ? Math.round(kg / LB * 10) / 10 : Math.round(kg * 10) / 10) : '';
  const u = CLOUD.user;
  const planHtml = `
    <div class="card" id="planCard">${planInner(p, draft)}</div>
    <div class="card" id="acctCard">${acctCardInner()}</div>`;
  const formHtml = `
    <form class="card" id="pform"><h2>About you</h2>
      <div class="form-grid">
        <div class="field full"><div class="seg"><button type="button" data-pf="units" data-v="us" aria-pressed="${us}">US (lb, ft)</button><button type="button" data-pf="units" data-v="metric" aria-pressed="${!us}">Metric (kg, cm)</button></div></div>
        <div class="field full"><label>Sex (for the energy formula)</label><div class="seg"><button type="button" data-pf="sex" data-v="m" aria-pressed="${draft.sex !== 'f'}">Male</button><button type="button" data-pf="sex" data-v="f" aria-pressed="${draft.sex === 'f'}">Female</button></div></div>
        <div class="field"><label>Age</label><input name="age" type="number" inputmode="numeric" min="13" max="100" value="${draft.age}"></div>
        <div class="field"><label>Height</label>${us ? `<div class="pair"><input name="ft" type="number" inputmode="numeric" min="3" max="8" value="${ft}" aria-label="feet" placeholder="ft"><input name="in" type="number" inputmode="numeric" min="0" max="11" value="${inch}" aria-label="inches" placeholder="in"></div>` : `<input name="cm" type="number" inputmode="numeric" min="100" max="250" value="${Math.round(draft.cm)}">`}</div>
        <div class="field"><label>Current weight (${us ? 'lb' : 'kg'})</label><input name="kg" type="number" inputmode="decimal" step="0.1" value="${wv(kgNow)}"></div>
        <div class="field"><label>Goal weight (${us ? 'lb' : 'kg'})</label><input name="goalKg" type="number" inputmode="decimal" step="0.1" value="${wv(draft.goalKg)}" placeholder="optional"></div>
        <div class="field full"><label>Activity (not counting logged exercise)</label><select name="act">${ACTIVITY.map(a => `<option value="${a.f}" ${a.f === +draft.act ? 'selected' : ''}>${a.l} — ${a.d}</option>`).join('')}</select></div>
        <div class="field full"><label>Weekly goal</label><div class="seg acc">${RATES.map(r => `<button type="button" data-pf="rate" data-v="${r}" aria-pressed="${+draft.rate === r}">${r} lb${us ? '' : ` <small style="opacity:.7">(${(r * LB).toFixed(2).replace(/0$/, '')} kg)</small>`}</button>`).join('')}</div></div>
        <div class="field full"><label>Macro split</label><div class="seg">${Object.entries(SPLITS).map(([k, s]) => `<button type="button" data-pf="split" data-v="${k}" aria-pressed="${draft.split === k}" title="${s.p}/${s.c}/${s.f}">${s.l}</button>`).join('')}</div><div class="hint">${SPLITS[draft.split].p}% protein · ${SPLITS[draft.split].c}% carbs · ${SPLITS[draft.split].f}% fat</div></div>
        <div class="field full"><label>Custom calorie target</label><input name="custom" type="number" inputmode="numeric" min="0" value="${draft.custom || ''}" placeholder="leave blank to use the calculated target"></div>
        <label class="switch full"><span><b>Safety minimum</b><small>Never set the target below ${draft.sex === 'f' ? '1,200' : '1,500'} kcal</small></span><input type="checkbox" name="floor" ${draft.floor !== false ? 'checked' : ''}></label>
      </div>
      ${pr ? '' : `<button class="btn pri wide" type="submit" style="margin-top:14px">Save my plan</button>`}
    </form>`;
  const restHtml = `
    <div class="card"><h2>Settings</h2>
      <label class="switch"><span><b>Add exercise to my budget</b><small>Calories from logged exercise raise that day’s target</small></span><input type="checkbox" data-set="eatBack" ${S.settings.eatBack ? 'checked' : ''}></label>
      <div class="field" style="margin-top:10px"><label>USDA FoodData Central API key</label><input data-set="fdcKey" value="${esc(S.settings.fdcKey || '')}" placeholder="optional — uses DEMO_KEY (30 searches/hour)" autocomplete="off"><div class="hint">Free and instant at api.data.gov/signup — removes the search limit.</div></div>
    </div>
    <div class="card"><h2>Your data</h2>
      <div class="row-btns"><button class="btn sm ghost" data-act="export">Backup (JSON)</button><button class="btn sm ghost" data-act="csv">Daily log (CSV)</button><label class="btn sm ghost">Restore<input type="file" accept="application/json,.json" id="importFile" hidden></label><button class="btn sm danger" data-act="erase">Erase everything</button></div>
      <p class="note">Stored in your account, with a copy on this device for offline use.</p>
    </div>`;
  // first visit: the form comes first; afterwards the plan leads
  $('#v-me').innerHTML = pr ? `<div class="cols two"><div>${planHtml}</div><div>${formHtml}${restHtml}</div></div>`
    : `<div class="cols two"><div>${formHtml}</div><div>${planHtml}${restHtml}</div></div>`;
}
function planInner(p, draft) {
  const goalDate = p.weeksToGoal ? new Date(Date.now() + p.weeksToGoal * 7 * 864e5) : null;
  return `<h2>Your plan</h2>
      <div class="plan-big"><b class="num">${k0(p.target)}</b><span>kcal a day</span></div>
      <p class="note" style="margin-top:6px">${p.custom ? 'Custom target' : `To lose <b>${p.effRate.toFixed(1)} lb a week</b>`} · maintenance is about ${k0(Math.round(p.tdee / 10) * 10)} kcal</p>
      ${p.floored ? `<div class="warnbox">${draft.rate} lb/week would put you at ${k0(p.tdee - p.deficit)} kcal, under the ${k0(p.minK)} kcal minimum most guidelines recommend without medical supervision. Your target is held at ${k0(p.minK)}, which works out to about <b>${p.effRate.toFixed(1)} lb/week</b>. Adding activity raises it back toward ${draft.rate} lb.</div>` : ''}
      <div class="plan-rows" style="margin-top:12px">
        <div class="lrow"><span>Resting burn (BMR)</span><span class="r">${k0(p.bmr)} kcal</span></div>
        <div class="lrow"><span>Maintenance (TDEE)</span><span class="r">${k0(p.tdee)} kcal</span></div>
        <div class="lrow"><span>Daily deficit</span><span class="r">${k0(p.tdee - p.target)} kcal</span></div>
        <div class="lrow"><span>Protein · carbs · fat</span><span class="r"><span style="color:var(--pro)">${p.goals.pro}g</span>·<span style="color:var(--carb)">${p.goals.carb}g</span>·<span style="color:var(--fat)">${p.goals.fat}g</span></span></div>
        <div class="lrow"><span>Fiber · sodium</span><span class="r">${p.goals.fib}g · ≤${k0(p.goals.sod)}mg</span></div>
        <div class="lrow"><span>Water</span><span class="r">${p.waterOz} oz</span></div>
        <div class="lrow"><span>BMI</span><span class="r">${p.bmi.toFixed(1)}</span></div>
        ${goalDate ? `<div class="lrow"><span>Goal weight by</span><span class="r">${MON[goalDate.getMonth()]} ${goalDate.getDate()}, ${goalDate.getFullYear()} · ${Math.ceil(p.weeksToGoal)} wk</span></div>` : ''}
      </div>
      <p class="note">Mifflin–St Jeor resting rate × activity, minus 500 kcal a day per lb/week (≈3,500 kcal per lb). Your target recalculates as you log new weights.</p>`;
}
function readProfileForm() {
  const f = $('#pform'); if (!f) return;
  const d = UI.pdraft, us = d.units !== 'metric';
  const num = n => { const el = f.elements[n]; return el && el.value !== '' ? +el.value : null; };
  if (num('age')) d.age = clamp(num('age'), 13, 100);
  if (us) { const ft = num('ft'), inch = num('in') || 0; if (ft) d.cm = (ft * 12 + inch) * IN; } else if (num('cm')) d.cm = num('cm');
  const w = num('kg'); if (w) d.kg = us ? w * LB : w;
  const g = num('goalKg'); d.goalKg = g ? (us ? g * LB : g) : 0;
  d.act = +f.elements.act.value; d.custom = num('custom') || 0; d.floor = f.elements.floor.checked;
}
function commitProfile(rerender = true) {
  const d = UI.pdraft; if (!d || !d.cm || !d.age || !d.kg) return;
  const had = profile();
  const prevKg = had ? currentKg() : 0;
  const out = Object.assign({}, d); if (!out.startKg) out.startKg = d.kg; if (!out.since) out.since = UI.today;
  S.profile = out; touch('profile');
  if (!had || Math.abs(prevKg - d.kg) > 0.04) { S.weights[UI.today] = { kg: Math.round(d.kg * 100) / 100 }; touch('weights', UI.today); }
  // refresh today's snapshot
  const t = getDay(UI.today); if (t) { const p = P(); t.tgt = p.target; t.tdee = Math.round(p.tdee); touch('days', UI.today); }
  if (rerender) render();
}
function acctCardInner() { return `<h2>Account <small>${CLOUD.user ? 'synced' : ''}</small></h2>${acctHtml()}`; }
function acctHtml() {
  const u = CLOUD.user;
  if (!u) return `<p class="note" style="margin:0">${CLOUD.status === 'error' ? esc(CLOUD.msg) + ' — changes are kept on this device and upload once you’re back online.' : 'Connecting…'}</p>`;
  {
    const age = CLOUD.savedAt ? Math.round((Date.now() - CLOUD.savedAt) / 1000) : null;
    const line = { saved: age == null ? 'Synced' : age < 10 ? 'Saved just now' : age < 60 ? `Saved ${age}s ago` : `Saved ${Math.floor(age / 60)}m ago`, saving: 'Saving…', error: CLOUD.msg || 'Sync problem', off: 'Connecting…' }[CLOUD.status];
    return `<div class="me-acct"><span class="av">${u.photoURL ? `<img src="${esc(u.photoURL)}" alt="" referrerpolicy="no-referrer">` : esc((u.displayName || u.email || '?')[0].toUpperCase())}</span><div style="min-width:0;flex:1"><b>${esc(u.displayName || (u.email || '').split('@')[0])}</b><div class="muted" style="font-size:13px;overflow:hidden;text-overflow:ellipsis">${esc(u.email || '')}</div></div><button class="btn sm ghost" data-act="signout">Sign out</button></div>
      <p class="note" style="color:${CLOUD.status === 'error' ? 'var(--over)' : 'var(--good)'}">${esc(line)}</p><p class="note">Same account as Gridiron HUD. Your log is stored in your account and follows you to any device.</p>${CLOUD.needsRules ? rulesHtml() : ''}`;
  }
}
// Shown until the Firestore rules allow Fuel's per-month storage (users/{uid}/fuel/...).
function rulesHtml() {
  return `<div class="warnbox"><b>One-time setup needed for long-term storage.</b> Your log is syncing, but it’s all in one account record, which Firebase caps at 1 MB (roughly a year of logging). To lift the limit, open the <a href="https://console.firebase.google.com/project/fantasy-hud/firestore/rules" target="_blank" rel="noopener" style="color:var(--acc)">Firebase console → Firestore → Rules</a>, replace the rules with the ones below and press <b>Publish</b>, then reload this page. Fuel moves your data over by itself.</div>
    <pre class="mono" style="margin:10px 0 0;padding:10px 12px;background:var(--bg-2);border:1px solid var(--line);border-radius:10px;font-size:11.5px;white-space:pre-wrap;color:var(--ink-2)">${esc(RULES)}</pre>
    <button class="btn sm ghost" data-act="copyrules" style="margin-top:8px">Copy rules</button>`;
}
function signInHtml() {
  const up = UI.acctMode === 'signup';
  return `
    <button class="btn wide" data-act="google"><svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.3l7.9 6.1C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z"/><path fill="#FBBC05" d="M10.5 28.6A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.1.8-4.6l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.2-13.5-10l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>Continue with Google</button>
    <div class="or">or email</div>
    <form id="aform" style="display:grid;gap:8px"><input name="em" type="email" placeholder="Email" autocomplete="email" required><input name="pw" type="password" placeholder="${up ? 'Choose a password (6+ characters)' : 'Password'}" autocomplete="${up ? 'new-password' : 'current-password'}" minlength="6" required><button class="btn pri" type="submit">${up ? 'Create account' : 'Sign in'}</button></form>
    <div style="display:flex;justify-content:space-between;margin-top:10px"><button class="link" data-act="acctmode">${up ? 'I have an account' : 'Create an account'}</button>${up ? '' : '<button class="link" data-act="forgot">Forgot password?</button>'}</div>
    <p class="amsg" id="amsg"></p>`;
}
/* Sign-in is required: the gate covers the app until an account is signed in.
   A device that was signed in before keeps working offline if the account service can't be reached. */
function renderGate() {
  const g = $('#gate'), known = !!CLOUD.owner();
  let html = null;
  if (CLOUD.user) html = null;
  else if (CLOUD.ready && CLOUD.authKnown) html = `<h1>${UI.acctMode === 'signup' ? 'Create your account' : 'Sign in to Fuel'}</h1><p class="lead">Your log, meals and weigh-ins are stored in your account, so nothing is lost if you clear your browser or switch phones. Same account as Gridiron HUD.</p><div class="card">${signInHtml()}</div>`;
  else if (known) html = null;                     // returning device: open while the account reconnects
  else if (CLOUD.status === 'error') html = `<h1>Can’t reach sign-in</h1><p class="lead">Fuel needs your account to store your log. Check your connection and try again.</p><button class="btn pri wide" data-act="retry">Try again</button>`;
  else html = `<div class="status"><span class="spin"></span>Connecting…</div>`;
  if (html == null) { if (!g.hidden) { g.hidden = true; g.innerHTML = ''; document.body.style.overflow = ''; } return; }
  const keepEm = g.querySelector('[name=em]'), em = keepEm ? keepEm.value : '';
  g.innerHTML = `<div class="gate-card"><div class="gate-brand"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="22" fill="none" stroke="#263027" stroke-width="8"/><path d="M32 10a22 22 0 1 1-21 29" fill="none" stroke="#c8f560" stroke-width="8" stroke-linecap="round"/></svg><b>FUEL</b></div>${html}</div>`;
  const ne = g.querySelector('[name=em]'); if (ne && em) ne.value = em;
  g.hidden = false; document.body.style.overflow = 'hidden';
}
function renderAcctBtn() {
  const b = $('#acctBtn'); if (!CLOUD.ready) return; b.hidden = false;
  const u = CLOUD.user;
  $('#acctAv').innerHTML = u ? (u.photoURL ? `<img src="${esc(u.photoURL)}" alt="" referrerpolicy="no-referrer">` : esc((u.displayName || u.email || '?')[0].toUpperCase())) : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8.5" r="4"/><path d="M4.5 20c1.2-3.6 4-5.5 7.5-5.5s6.3 1.9 7.5 5.5"/></svg>';
  $('#acctDot').className = 'dot ' + (u ? CLOUD.status : '');
  b.title = u ? (CLOUD.msg || 'Synced') : 'Not signed in';
}

/* ================= scanner ================= */
const scanner = new Scanner($('#scanVideo'));
let scanCtx = null;
function scanMsg(t, err) { const m = $('#scanMsg'); m.textContent = t; m.classList.toggle('err', !!err); }
async function openScanner() {
  scanCtx = { mode: UI.ctx.mode };
  $('#scanner').hidden = false; document.body.style.overflow = 'hidden';
  $('#scanCode').value = ''; $('#scanTorch').hidden = true; $('#reticle').hidden = false;
  scanMsg('Starting camera…');
  try {
    await scanner.start(onScanned);
    scanMsg('Line the barcode up inside the frame');
    $('#scanTorch').hidden = !scanner.torchSupported();
  } catch (e) {
    console.warn('Fuel: camera', e);
    $('#reticle').hidden = true;
    const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
    scanMsg(denied ? 'Camera access is blocked — allow it in your browser settings, or type the number below.' : e && e.code === 'nocam' ? 'No camera here — type the barcode number below or use a photo.' : 'Couldn’t start the camera — type the number below or use a photo.', true);
  }
}
function closeScanner() { scanner.stop(); $('#scanner').hidden = true; document.body.style.overflow = ''; torchOn = false; }
let torchOn = false;
$('#scanTorch').addEventListener('click', async () => { torchOn = !torchOn; await scanner.torch(torchOn); $('#scanTorch').style.background = torchOn ? 'var(--acc)' : ''; $('#scanTorch').style.color = torchOn ? 'var(--acc-ink)' : ''; });
$('#scanClose').addEventListener('click', closeScanner);
$('#scanManual').addEventListener('submit', e => {
  e.preventDefault(); const c = normalizeCode($('#scanCode').value);
  if (c.length < 6) { scanMsg('Enter the full number under the barcode.', true); return; }
  scanner.stop(); onScanned(c);
});
$('#scanFile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  scanMsg('Reading photo…');
  try { const c = await scanImageFile(f); if (c) { scanner.stop(); onScanned(c); } else scanMsg('No barcode found in that photo — try closer, flatter and in focus.', true); }
  catch (err) { scanMsg('Couldn’t read that photo.', true); }
});
async function onScanned(code) {
  if (navigator.vibrate) try { navigator.vibrate(40); } catch (e) { /* ignore */ }
  $('#reticle').hidden = true;
  scanMsg(`Found ${code} — looking it up…`);
  const local = libFoods().find(f => sameCode(f.code, code));
  const done = f => { closeScanner(); if (scanCtx.mode === 'recipe') UI.ctx = { mode: 'recipe' }; openPortion(f, { mode: scanCtx.mode === 'recipe' ? 'ingredient' : 'log' }); };
  if (local) { done(local); return; }
  const res = await lookupCode(code, S.settings.fdcKey);
  if ($('#scanner').hidden) return;
  if (res.food && !res.incomplete) { done(res.food); return; }
  if (res.food && res.incomplete) { closeScanner(); if (scanCtx.mode === 'recipe') UI.ctx = { mode: 'recipe' }; openFoodEditor(res.food, { code, then: f => openPortion(f, { mode: scanCtx.mode === 'recipe' ? 'ingredient' : 'log' }) }); return; }
  if (res.error && !navigator.onLine) { scanMsg('You’re offline — connect and try again, or enter the label yourself.', true); return; }
  closeScanner();
  if (scanCtx.mode === 'recipe') UI.ctx = { mode: 'recipe' };
  openFoodEditor({ name: '', brand: '', n: null, code, sl: '1 serving' }, { code, notFound: res.error ? 'error' : true, then: f => openPortion(f, { mode: scanCtx.mode === 'recipe' ? 'ingredient' : 'log' }) });
}

/* ================= events ================= */
const ACT = {
  go: el => go(el.dataset.tab),
  today: () => { UI.day = UI.today; render(); },
  qtab: el => { UI.qtab = el.dataset.k; renderToday(); },
  addtab: el => { UI.addTab = el.dataset.k; renderAdd(); },
  qopen: el => { const x = UI._quick[+el.dataset.i]; if (x) openPortion(x.f, { q: x.q, un: x.un, mode: 'log' }); },
  qadd: el => {
    const x = UI._quick[+el.dataset.i]; if (!x) return;
    const meal = defaultMeal(), k = UI.day;
    remember(x.f, x.q, x.un);
    const e = makeEntry(x.f, x.q, x.un, meal, tsFor(k, meal)); dayFor(k).e.push(e); touch('days', k);
    UI.flash = e.id; render();
    toast(`${x.f.name} → ${MEALS[meal]} · ${k0(e.n.kcal)} kcal`, { label: 'Undo', fn: () => { const dd = getDay(k); dd.e = dd.e.filter(z => z.id !== e.id); touch('days', k); render(); } });
  },
  addto: el => { UI.ctx = { mode: 'log' }; go('add', { meal: +el.dataset.m, focus: true }); },
  setmeal: el => { UI.meal = +el.dataset.m; renderAdd(); },
  entry: el => openEntry(el.dataset.id),
  mealmenu: el => openMealMenu(+el.dataset.m),
  copymeal: el => {
    const from = getDay(el.dataset.from), m = +el.dataset.m; if (!from) return;
    const added = copyEntries(from.e.filter(e => e.m === m), UI.day, m); render();
    toast(`Copied ${added.length} item${added.length === 1 ? '' : 's'}`, { label: 'Undo', fn: () => { const d = getDay(UI.day); const ids = new Set(added.map(a => a.id)); d.e = d.e.filter(e => !ids.has(e.id)); touch('days', UI.day); render(); } });
  },
  glass: el => { const d = dayFor(UI.day), i = +el.dataset.i; d.w = d.w === (i + 1) * 8 ? i * 8 : (i + 1) * 8; touch('days', UI.day); renderToday(); },
  water: el => { const d = dayFor(UI.day); d.w = Math.max(0, (d.w || 0) + +el.dataset.d); touch('days', UI.day); renderToday(); },
  exercise: () => openExercise(),
  delx: el => { const d = getDay(UI.day); const i = d.x.findIndex(x => x.id === el.dataset.id); if (i < 0) return; const [old] = d.x.splice(i, 1); touch('days', UI.day); render(); toast('Exercise removed', { label: 'Undo', fn: () => { dayFor(UI.day).x.splice(i, 0, old); touch('days', UI.day); render(); } }); },
  scan: () => openScanner(),
  pick: el => { const f = UI._res[+el.dataset.i]; if (f) openPortion(f); },
  quickcal: () => openQuickCal(),
  newfood: () => openFoodEditor(null, { name: UI.q.trim(), then: f => openPortion(f) }),
  rnew: () => { UI.draft = newDraft(); saveDraft(); renderMeals(); setTimeout(() => { const i = document.querySelector('[data-dr=name]'); if (i) i.focus(); }, 50); },
  redit: el => editRecipe(el.dataset.id),
  rlog: el => { const r = S.recipes[el.dataset.id]; if (alive(r)) { UI.ctx = { mode: 'log' }; openPortion(recipeAsFood(r), { mode: 'log' }); } },
  ingadd: () => { UI.ctx = { mode: 'recipe' }; UI.q = ''; UI.online = null; go('add', { keepCtx: true, focus: true }); },
  ingscan: () => { UI.ctx = { mode: 'recipe' }; openScanner(); },
  ingedit: el => { const e = UI.draft.items.find(x => x.id === el.dataset.id); if (!e) return; const f = foodById(e.fid) || foodFromEntry(e); openPortion(f, { mode: 'editIng', entry: e, q: e.q, un: e.un, x: e.x }); },
  rsave: () => { const r = saveRecipe(); if (r) { render(); toast(`Saved “${r.name}”`); } },
  rsavelog: () => { const r = saveRecipe(); if (r) { render(); UI.ctx = { mode: 'log' }; openPortion(recipeAsFood(r), { mode: 'log', q: 1, un: 'srv' }); } },
  rcancel: () => { if (UI.draft && UI.draft.isNew && UI.draft.items.length && !confirm('Discard this meal?')) return; UI.draft = null; saveDraft(); render(); },
  rdelete: () => { const r = UI.draft; if (!r || !confirm(`Delete “${r.name || 'this meal'}”? Past log entries stay.`)) return; S.recipes[r.id] = { d: 1 }; touch('recipes', r.id); UI.draft = null; saveDraft(); render(); toast('Meal deleted'); },
  range: el => { UI.range = +el.dataset.r; renderHistory(); },
  month: el => { const [y, m] = (UI.histMonth || UI.today.slice(0, 7)).split('-').map(Number); const d = new Date(y, m - 1 + +el.dataset.d, 1); UI.histMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; renderHistory(); },
  openday: el => { UI.day = el.dataset.k; go('today'); },
  showall: () => { UI.showAll = true; renderHistory(); },
  export: () => download(`fuel-backup-${UI.today}.json`, JSON.stringify(S, null, 1), 'application/json'),
  csv: () => {
    const rows = [['date', 'calories', 'target', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g', 'sugar_g', 'sodium_mg', 'exercise_kcal', 'water_oz', `weight_${wtU()}`]];
    const keys = [...new Set([...Object.keys(S.days).filter(k => getDay(k)), ...weightList().map(w => w.k)])].sort();
    for (const k of keys) { const s = dayStats(k), w = S.weights[k]; rows.push([k, Math.round(s.tot.kcal), s.budget, g1(s.tot.pro), g1(s.tot.carb), g1(s.tot.fat), g1(s.tot.fib), g1(s.tot.sug), Math.round(s.tot.sod), s.ex, (s.d && s.d.w) || 0, alive(w) ? wtNum(w.kg).toFixed(1) : '']); }
    download(`fuel-log-${UI.today}.csv`, rows.map(r => r.join(',')).join('\n'), 'text/csv');
  },
  erase: () => {
    if (!confirm('Erase all foods, meals, logs, weights and your plan' + (CLOUD.user ? ' — on every synced device' : '') + '? This can’t be undone.')) return;
    for (const sec of ['foods', 'recipes', 'days', 'weights']) for (const k of Object.keys(S[sec])) { S[sec][k] = { d: 1 }; touch(sec, k); }
    S.profile = { d: 1 }; touch('profile'); UI.pdraft = null; UI.draft = null; saveDraft();
    go('today'); toast('Everything erased');
  },
  google: async () => { try { await CLOUD.google(); toast('Signed in'); } catch (e) { const m = $('#amsg'); if (m) m.textContent = authMsg(e); } },
  acctmode: () => { UI.acctMode = UI.acctMode === 'signup' ? 'signin' : 'signup'; renderGate(); },
  retry: () => { CLOUD.init(); renderGate(); },
  showacct: () => showAcct(),
  copyrules: async () => { try { await navigator.clipboard.writeText(RULES); toast('Rules copied'); } catch (e) { toast('Select the rules text and copy it'); } },
  forgot: async () => { const em = $('#aform').em.value.trim(), m = $('#amsg'); if (!em) { m.textContent = 'Enter your email first.'; return; } try { await CLOUD.reset(em); m.textContent = 'Reset email sent — check your inbox.'; m.classList.add('ok'); } catch (e) { m.textContent = authMsg(e); } },
  signout: async () => { try { await CLOUD.signOut(); toast('Signed out'); } catch (e) { toast(authMsg(e)); } },
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el || el.closest('#sheet')) return;
  const fn = ACT[el.dataset.act]; if (fn) { e.preventDefault(); fn(el, e); }
});
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

// forms
document.addEventListener('submit', e => {
  const f = e.target, kind = f.dataset.form || f.id;
  if (kind === 'quickcal') {
    e.preventDefault(); const kcal = +f.kcal.value; if (!(kcal > 0)) return;
    addQuick(f.nm.value, { kcal }, defaultMeal());
  } else if (kind === 'weigh') {
    e.preventDefault(); const v = +f.w.value; if (!(v > 0)) return;
    const kg = isUS() ? v * LB : v, k = UI.day;
    S.weights[k] = { kg: Math.round(kg * 100) / 100 }; touch('weights', k);
    if (profile()) { S.profile.kg = currentKg(); touch('profile'); UI.pdraft = null; const t = getDay(UI.today); if (t) { const p = P(); t.tgt = p.target; t.tdee = Math.round(p.tdee); touch('days', UI.today); } }
    render(); toast(`Weight saved · ${wt(kg)}`);
  } else if (kind === 'search') {
    e.preventDefault(); clearTimeout(UI.searchTimer); runSearch($('#q').value); $('#q').blur();
  } else if (kind === 'pform') {
    e.preventDefault(); readProfileForm(); commitProfile(); toast('Plan saved'); go('today');
  } else if (kind === 'aform') {
    e.preventDefault(); const m = $('#amsg'); m.textContent = '';
    const up = UI.acctMode === 'signup';
    (up ? CLOUD.signUp(f.em.value.trim(), f.pw.value) : CLOUD.signIn(f.em.value.trim(), f.pw.value)).then(() => toast(up ? 'Account created' : 'Signed in')).catch(err => { m.textContent = authMsg(err); });
  }
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.closest && t.closest('#pform')) { readProfileForm(); refreshPlanCard(); return; }
  if (t.id === 'q') {
    UI.q = t.value; clearTimeout(UI.searchTimer);
    rerenderAddBody();
    if (t.value.trim().length >= 3) UI.searchTimer = setTimeout(() => runSearch(t.value), 900);
  } else if (t.dataset.dr && UI.draft) {
    UI.draft[t.dataset.dr] = t.dataset.dr === 'name' ? t.value : (+t.value || 0); saveDraft();
    clearTimeout(UI.drT); UI.drT = setTimeout(() => { const a = document.activeElement, id = a && a.dataset.dr, pos = a && a.selectionStart; renderMeals(); if (id) { const i = document.querySelector(`[data-dr=${id}]`); i.focus(); try { i.setSelectionRange(pos, pos); } catch (er) { /* number input */ } } }, 400);
  } else if (t.dataset.set === 'fdcKey') {
    S.settings.fdcKey = t.value.trim(); clearTimeout(UI.setT); UI.setT = setTimeout(() => touch('settings'), 500);
  }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.set === 'eatBack') { S.settings.eatBack = t.checked; touch('settings'); }
  else if (t.closest('#pform')) { readProfileForm(); if (profile()) commitProfile(false); refreshPlanCard(); }
  else if (t.id === 'importFile') {
    const file = t.files[0]; t.value = ''; if (!file) return;
    file.text().then(txt => {
      const d = JSON.parse(txt);
      if (!d || typeof d !== 'object' || !d.days || !d.foods) throw new Error('not a Fuel backup');
      if (!confirm('Replace everything on this device with the backup?')) return;
      replaceAll(d); UI.pdraft = null; UI.draft = null; saveDraft(); go('today'); toast('Backup restored');
    }).catch(() => toast('That file isn’t a Fuel backup'));
  }
});
// profile segmented buttons
document.addEventListener('click', e => {
  const b = e.target.closest('[data-pf]'); if (!b) return;
  readProfileForm();
  const d = UI.pdraft, k = b.dataset.pf, v = b.dataset.v;
  d[k] = k === 'rate' ? +v : v;
  if (profile()) commitProfile(false);
  renderMe();
});
function refreshPlanCard() {
  // update only the numbers, never the form being typed in
  const c = $('#planCard'); if (!c || !UI.pdraft) return;
  const pr = profile(); c.innerHTML = planInner(plan(UI.pdraft, pr ? currentKg() : UI.pdraft.kg), UI.pdraft);
}
function showAcct() { go('me'); setTimeout(() => { const c = $('#acctCard'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60); }
$('#acctBtn').addEventListener('click', showAcct);

/* ================= clock: 6 AM rollover ================= */
setInterval(() => {
  const t = dayKey();
  if (t !== UI.today) {
    const wasToday = UI.day === UI.today; UI.today = t; if (wasToday) UI.day = t;
    if (sheetWrap.hidden && $('#scanner').hidden) render(); else renderHeader();
    toast('6:00 AM — a new day has started');
  } else renderHeader();
}, 20000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { const t = dayKey(); if (t !== UI.today) { const was = UI.day === UI.today; UI.today = t; if (was) UI.day = t; } render(); } });

/* ================= cloud hooks ================= */
CLOUD.on(kind => {
  renderAcctBtn();
  if (kind === 'data' || kind === 'remote') { UI.pdraft = null; if (sheetWrap.hidden) render(); }
  else if ((kind === 'auth' || kind === 'ready' || kind === 'status') && UI.tab === 'me') { const c = $('#acctCard'); if (c) c.innerHTML = acctCardInner(); }
  if (kind !== 'status' || !CLOUD.user) renderGate();
  if (kind === 'status' && UI.tab === 'today') syncBanner();
});
window.addEventListener('pagehide', () => flushLocal());
window.addEventListener('storage', e => { if (e.key === 'fuel.v1' && e.newValue && mergeFromStorage(e.newValue)) { UI.pdraft = null; if (sheetWrap.hidden) render(); } });

window.addEventListener('hashchange', () => { const t = location.hash.slice(1); if (VIEWS.includes(t) && t !== UI.tab) go(t); });
/* ================= boot ================= */
const startTab = (location.hash || '').slice(1);
go(VIEWS.includes(startTab) ? startTab : 'today');
renderGate();
CLOUD.init();
// warm up the barcode engine on devices without a native one, so the first scan is quick
if (!('BarcodeDetector' in window)) setTimeout(() => getDetector().catch(() => {}), 2500);
