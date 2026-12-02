// Account sync — same Firebase project and sign-in as the Gridiron HUD page.
//
// Storage layout ("split"): many small documents under users/{uid}/fuel/, so no
// single document approaches Firestore's 1 MB limit:
//   meta            profile, settings, weights
//   m-YYYY-MM       one month of days
//   foods-0..15     the food library, sharded by id
//   recipes-0..7    saved meals, sharded by id
// Only changed records are written (merge). The first version kept everything in
// the `fuel` field of users/{uid} ("legacy"); that is still used if the Firestore
// rules don't yet allow the sub-collection, and is moved over and removed once
// they do.
import { S, dirty, mergeIn, onChange, resetLocal, allPaths } from './store.js';

const FOOD_SHARDS = 16, RECIPE_SHARDS = 8;
function shard(id, n) { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0; return h % n; }
function docFor(sec, key) {
  if (key == null || sec === 'weights') return 'meta';
  if (sec === 'days') return 'm-' + key.slice(0, 7);
  if (sec === 'foods') return 'foods-' + shard(key, FOOD_SHARDS);
  return 'recipes-' + shard(key, RECIPE_SHARDS);
}
// Rebuild the store's shape from split documents (all of them, or just changed ones).
function assemble(docs) {
  const r = { profile: null, settings: null, foods: {}, recipes: {}, days: {}, weights: {} };
  for (const d of docs) {
    const id = d.id, x = d.data() || {};
    if (id === 'meta') { if (x.profile) r.profile = x.profile; if (x.settings) r.settings = x.settings; Object.assign(r.weights, x.weights || {}); }
    else if (id.startsWith('m-')) Object.assign(r.days, x.days || {});
    else if (id.startsWith('foods-')) Object.assign(r.foods, x.items || {});
    else if (id.startsWith('recipes-')) Object.assign(r.recipes, x.items || {});
  }
  return r;
}
export const RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{uid}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
  }
}`;

const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCa2M-rHpWNhayexVu_Pmk5JHtMsZjPcZs',
  authDomain: 'fantasy-hud.firebaseapp.com',
  projectId: 'fantasy-hud',
  appId: '1:335052094695:web:4623c84c51940a7dbb7642',
};
const AUTH_ERRORS = {
  'auth/invalid-email': 'That email address doesn’t look right.',
  'auth/invalid-credential': 'Email or password is incorrect.',
  'auth/wrong-password': 'Email or password is incorrect.',
  'auth/user-not-found': 'No account with that email — create one instead.',
  'auth/email-already-in-use': 'That email already has an account — sign in instead.',
  'auth/weak-password': 'Use at least 6 characters for the password.',
  'auth/too-many-requests': 'Too many attempts — wait a minute and try again.',
  'auth/popup-closed-by-user': 'The sign-in window was closed before finishing.',
  'auth/popup-blocked': 'Your browser blocked the sign-in window — allow pop-ups for this site.',
  'auth/unauthorized-domain': 'This site isn’t on the Firebase “Authorized domains” list yet.',
  'auth/network-request-failed': 'No connection — check your network and try again.',
  'fuel/unsynced': 'Some changes haven’t uploaded yet — connect to the internet, wait for “Saved”, then sign out.',
};
export const authMsg = e => { const c = (e && e.code) || ''; return AUTH_ERRORS[c] || (c ? `Sign-in failed (${c}).` : (e && e.message) || 'Something went wrong.'); };

const loadScript = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('load ' + src)); document.head.appendChild(s); });

export const CLOUD = {
  ready: false, loading: false, authKnown: false, user: null, mode: null, needsRules: false, db: null, unsub: null, timer: null, token: null, status: 'off', msg: '', savedAt: 0,
  listeners: new Set(),
  on(fn) { this.listeners.add(fn); },
  emit(kind) { for (const fn of this.listeners) fn(kind); },
  set(status, msg) { this.status = status; this.msg = msg || ''; if (status === 'saved') this.savedAt = Date.now(); this.emit('status'); },
  // The account this device's saved copy belongs to; known = signed in here before.
  owner() { try { return localStorage.getItem('fuel.owner'); } catch (e) { return null; } },
  async init() {
    if (this.ready || this.loading) return;
    if (!this.hooked) { this.hooked = true; onChange(() => this.schedule()); window.addEventListener('online', () => { if (!this.ready) this.init(); else this.schedule(); }); }
    this.loading = true; this.set('off', 'Connecting…');
    try {
      const base = 'https://www.gstatic.com/firebasejs/10.14.1/';
      await loadScript(base + 'firebase-app-compat.js');
      await Promise.all([loadScript(base + 'firebase-auth-compat.js'), loadScript(base + 'firebase-firestore-compat.js')]);
      firebase.initializeApp(FIREBASE_CONFIG); this.db = firebase.firestore(); this.ready = true;
      firebase.auth().useDeviceLanguage();
      firebase.auth().getRedirectResult().catch(e => this.set('error', authMsg(e)));
      firebase.auth().onAuthStateChanged(u => this.onAuth(u));
      this.emit('ready');
    } catch (e) { console.warn('Fuel: account service unavailable', e); this.set('error', 'Can’t reach your account right now'); }
    finally { this.loading = false; }
  },
  ref() { return this.db.collection('users').doc(this.user.uid); },
  col() { return this.ref().collection('fuel'); },
  async onAuth(u) {
    this.user = u; this.authKnown = true; if (this.unsub) { this.unsub(); this.unsub = null; }
    let wiped = false;
    if (u) {
      // this device's copy belongs to someone else: start clean rather than mixing their log into this account
      const owner = this.owner();
      if (owner && owner !== u.uid) { resetLocal(); wiped = true; }
      try { localStorage.setItem('fuel.owner', u.uid); } catch (e) { /* ignore */ }
    }
    this.emit('auth');
    if (wiped) this.emit('data');
    if (!u) { this.set('off'); return; }
    this.set('saving', 'Syncing…');
    try {
      let split = null;
      try { split = await this.col().get(); } catch (e) { if (e.code !== 'permission-denied') throw e; }
      const snap = await this.ref().get();
      const legacy = snap.exists ? snap.data().fuel : null;
      this.mode = split ? 'split' : 'legacy'; this.needsRules = !split;
      let changed = false;
      if (split) {
        const r = mergeIn(assemble(split.docs)); changed = r.changed;
        for (const p of r.push) dirty.add(p);
        if (legacy) {
          // move the old single-document copy over: take anything newer from it, then write everything out
          if (mergeIn(legacy, { partial: true }).changed) changed = true;
          for (const p of allPaths()) dirty.add(p);
        }
      } else {
        const r = mergeIn(legacy); changed = r.changed;
        for (const p of r.push) dirty.add(p);
      }
      if (changed) this.emit('data');
      if (dirty.size) await this.flush(); else this.set('saved');
      if (split && legacy && !dirty.size && this.status !== 'error') {
        try { const del = firebase.firestore.FieldValue.delete(); await this.ref().update({ fuel: del, fuelToken: del }); }
        catch (e) { console.warn('Fuel: could not remove the old copy (will retry next sign-in)', e); }
      }
    } catch (e) { console.warn('Fuel: cloud load failed', e); this.set('error', e.code === 'permission-denied' ? 'Firestore rules are blocking access.' : authMsg(e)); }
    const onErr = e => this.set('error', authMsg(e));
    if (this.mode === 'split') {
      this.unsub = this.col().onSnapshot(qs => {
        if (qs.metadata.hasPendingWrites) return;
        const docs = qs.docChanges().filter(c => c.type !== 'removed').map(c => c.doc);
        if (!docs.length) return;
        const { changed, push } = mergeIn(assemble(docs), { partial: true });
        if (changed) this.emit('remote');
        if (push.length) { for (const p of push) dirty.add(p); this.schedule(); }
      }, onErr);
    } else {
      this.unsub = this.ref().onSnapshot(s => {
        if (!s.exists || s.metadata.hasPendingWrites) return;
        const d = s.data(); if (!d.fuel || d.fuelToken === this.token) return;
        const { changed, push } = mergeIn(d.fuel, { partial: true });
        if (changed) this.emit('remote');
        if (push.length) { for (const p of push) dirty.add(p); this.schedule(); }
      }, onErr);
    }
  },
  schedule() {
    if (!this.user || !this.ready || !dirty.size) return;
    clearTimeout(this.timer); this.set('saving', 'Saving…');
    this.timer = setTimeout(() => this.flush(), 1000);
  },
  async flush() {
    if (!this.user || !dirty.size) return;
    const paths = [...dirty]; dirty.clear();
    try {
      if (this.mode === 'split') await this.writeSplit(paths); else await this.writeLegacy(paths);
      this.set(dirty.size ? 'saving' : 'saved');
    } catch (e) {
      for (const p of paths) dirty.add(p);
      console.warn('Fuel: cloud save failed', e);
      this.set('error', e.code === 'permission-denied' ? 'Firestore rules are blocking writes.' : authMsg(e));
    }
  },
  async writeSplit(paths) {
    const docs = new Map();
    for (const p of paths) {
      const [sec, key] = p.split('/');
      const v = key == null ? S[sec] : S[sec][key]; if (!v) continue;
      const id = docFor(sec, key); const o = docs.get(id) || {}; docs.set(id, o);
      if (key == null) o[sec] = v;
      else { const f = sec === 'weights' ? 'weights' : sec === 'days' ? 'days' : 'items'; (o[f] = o[f] || {})[key] = v; }
    }
    const ids = [...docs.keys()];
    for (let i = 0; i < ids.length; i += 400) {            // batches hold up to 500 writes
      const batch = this.db.batch();
      for (const id of ids.slice(i, i + 400)) batch.set(this.col().doc(id), JSON.parse(JSON.stringify(docs.get(id))), { merge: true });
      await batch.commit();
    }
  },
  async writeLegacy(paths) {
    const fuel = {};
    for (const p of paths) {
      const [sec, key] = p.split('/');
      if (key == null) { if (S[sec]) fuel[sec] = S[sec]; continue; }
      if (!S[sec][key]) continue;
      (fuel[sec] = fuel[sec] || {})[key] = S[sec][key];
    }
    const token = Math.random().toString(36).slice(2); this.token = token;
    await this.ref().set({ fuel: JSON.parse(JSON.stringify(fuel)), fuelToken: token, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
  },
  async google() {
    const p = new firebase.auth.GoogleAuthProvider();
    try { await firebase.auth().signInWithPopup(p); }
    catch (e) { if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') return firebase.auth().signInWithRedirect(p); throw e; }
  },
  signIn(email, pw) { return firebase.auth().signInWithEmailAndPassword(email, pw); },
  signUp(email, pw) { return firebase.auth().createUserWithEmailAndPassword(email, pw); },
  reset(email) { return firebase.auth().sendPasswordResetEmail(email); },
  async signOut() {
    if (dirty.size) await this.flush();
    if (dirty.size) throw Object.assign(new Error('unsynced'), { code: 'fuel/unsynced' });
    if (this.unsub) { this.unsub(); this.unsub = null; }
    await firebase.auth().signOut();
  },
};
