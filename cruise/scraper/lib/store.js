// File store: state.json (latest per package, run log) and observations.jsonl
// (one line per price seen, never rewritten).
import fs from 'node:fs';
import path from 'node:path';

export class Store {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.statePath = path.join(dir, 'state.json');
    this.obsPath = path.join(dir, 'observations.jsonl');
    this.state = fs.existsSync(this.statePath) ? JSON.parse(fs.readFileSync(this.statePath, 'utf8')) : { version: 1, lines: {} };
  }
  line(code) {
    return (this.state.lines[code] ??= { packages: {}, runs: [], sitemap: null, blockedUntil: null, consecutiveBlocks: 0 });
  }
  save() {
    const tmp = this.statePath + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 1));
    fs.renameSync(tmp, this.statePath);
  }
  addObservation(o) { fs.appendFileSync(this.obsPath, JSON.stringify(o) + '\n'); }
  observations(filter = () => true) {
    if (!fs.existsSync(this.obsPath)) return [];
    return fs.readFileSync(this.obsPath, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(filter);
  }
  addRun(code, run) {
    const L = this.line(code);
    L.runs.unshift(run);
    L.runs.length = Math.min(L.runs.length, 50);
  }
}
