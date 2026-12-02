// Optional account sync — same Firebase project and sign-in as the Gridiron HUD
// page. Fuel's data lives under the `fuel` field of users/{uid}; only changed
// items are written (merge), so the fantasy-team data in the same document is
// never touched.
import { S, dirty, mergeIn, onChange } from './store.js';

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
};
export const authMsg = e => { const c = (e && e.code) || ''; return AUTH_ERRORS[c] || (c ? `Sign-in failed (${c}).` : (e && e.message) || 'Something went wrong.'); };

const loadScript = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('load ' + src)); document.head.appendChild(s); });

export const CLOUD = {
  ready: false, user: null, db: null, unsub: null, timer: null, token: null, status: 'off', msg: '', savedAt: 0,
  listeners: new Set(),
  on(fn) { this.listeners.add(fn); },
  emit(kind) { for (const fn of this.listeners) fn(kind); },
  set(status, msg) { this.status = status; this.msg = msg || ''; if (status === 'saved') this.savedAt = Date.now(); this.emit('status'); },
  async init() {
    onChange(() => this.schedule());
    try {
      const base = 'https://www.gstatic.com/firebasejs/10.14.1/';
      await loadScript(base + 'firebase-app-compat.js');
      await Promise.all([loadScript(base + 'firebase-auth-compat.js'), loadScript(base + 'firebase-firestore-compat.js')]);
      firebase.initializeApp(FIREBASE_CONFIG); this.db = firebase.firestore(); this.ready = true;
      firebase.auth().useDeviceLanguage();
      firebase.auth().getRedirectResult().catch(e => this.set('error', authMsg(e)));
      firebase.auth().onAuthStateChanged(u => this.onAuth(u));
      this.emit('ready');
    } catch (e) { console.warn('Fuel: account service unavailable', e); this.set('error', 'Account service failed to load'); }
  },
  ref() { return this.db.collection('users').doc(this.user.uid); },
  async onAuth(u) {
    this.user = u; if (this.unsub) { this.unsub(); this.unsub = null; }
    this.emit('auth');
    if (!u) { this.set('off'); return; }
    this.set('saving', 'Syncing…');
    try {
      const snap = await this.ref().get();
      const remote = snap.exists ? snap.data().fuel : null;
      const { changed, push } = mergeIn(remote);
      for (const p of push) dirty.add(p);
      if (changed) this.emit('data');
      if (dirty.size) await this.flush(); else this.set('saved');
    } catch (e) { console.warn('Fuel: cloud load failed', e); this.set('error', e.code === 'permission-denied' ? 'Firestore rules are blocking access.' : authMsg(e)); }
    this.unsub = this.ref().onSnapshot(s => {
      if (!s.exists || s.metadata.hasPendingWrites) return;
      const d = s.data(); if (!d.fuel || d.fuelToken === this.token) return;
      const { changed, push } = mergeIn(d.fuel);
      if (changed) this.emit('remote');
      if (push.length) { for (const p of push) dirty.add(p); this.schedule(); }
    }, e => this.set('error', authMsg(e)));
  },
  schedule() {
    if (!this.user || !this.ready || !dirty.size) return;
    clearTimeout(this.timer); this.set('saving', 'Saving…');
    this.timer = setTimeout(() => this.flush(), 1000);
  },
  async flush() {
    if (!this.user || !dirty.size) return;
    const paths = [...dirty]; dirty.clear();
    const fuel = {};
    for (const p of paths) {
      const [sec, key] = p.split('/');
      if (key == null) { if (S[sec]) fuel[sec] = S[sec]; continue; }
      if (!S[sec][key]) continue;
      (fuel[sec] = fuel[sec] || {})[key] = S[sec][key];
    }
    const token = Math.random().toString(36).slice(2); this.token = token;
    try {
      await this.ref().set({ fuel: JSON.parse(JSON.stringify(fuel)), fuelToken: token, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
      this.set(dirty.size ? 'saving' : 'saved');
    } catch (e) {
      for (const p of paths) dirty.add(p);
      console.warn('Fuel: cloud save failed', e);
      this.set('error', e.code === 'permission-denied' ? 'Firestore rules are blocking writes.' : authMsg(e));
    }
  },
  async google() {
    const p = new firebase.auth.GoogleAuthProvider();
    try { await firebase.auth().signInWithPopup(p); }
    catch (e) { if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') return firebase.auth().signInWithRedirect(p); throw e; }
  },
  signIn(email, pw) { return firebase.auth().signInWithEmailAndPassword(email, pw); },
  signUp(email, pw) { return firebase.auth().createUserWithEmailAndPassword(email, pw); },
  reset(email) { return firebase.auth().sendPasswordResetEmail(email); },
  async signOut() { if (dirty.size) await this.flush(); if (this.unsub) { this.unsub(); this.unsub = null; } await firebase.auth().signOut(); },
};
