// Minimal robots.txt support: groups, Allow/Disallow with * and $ wildcards,
// longest-match wins (Allow wins a tie), Crawl-delay.

export function parseRobots(text) {
  const groups = [];
  let cur = null, lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const i = line.indexOf(':');
    if (i < 0) continue;
    const key = line.slice(0, i).trim().toLowerCase(), value = line.slice(i + 1).trim();
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) { cur = { agents: [], rules: [], crawlDelay: null }; groups.push(cur); }
      cur.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === 'allow' || key === 'disallow') { if (value) cur.rules.push({ allow: key === 'allow', path: value }); }
    else if (key === 'crawl-delay') cur.crawlDelay = Number(value) || null;
  }
  return groups;
}

function toRegex(path) {
  const anchored = path.endsWith('$');
  const body = (anchored ? path.slice(0, -1) : path).replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp('^' + body + (anchored ? '$' : ''));
}

// The group for our agent token, else the '*' group.
export function rulesFor(groups, agentToken) {
  const t = agentToken.toLowerCase();
  return groups.find(g => g.agents.some(a => a !== '*' && t.includes(a)))
    || groups.find(g => g.agents.includes('*'))
    || { agents: [], rules: [], crawlDelay: null };
}

export function isAllowed(group, urlOrPath) {
  const u = urlOrPath.startsWith('http') ? new URL(urlOrPath) : new URL(urlOrPath, 'https://x');
  const path = u.pathname + u.search;
  let best = null;
  for (const r of group.rules) {
    if (!toRegex(r.path).test(path)) continue;
    const len = r.path.replace(/[*$]/g, '').length;
    if (!best || len > best.len || (len === best.len && r.allow)) best = { len, allow: r.allow };
  }
  return best ? best.allow : true;
}
