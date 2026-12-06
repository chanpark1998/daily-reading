// Sync with your own Apps Script web app (backend/Code.gs), which keeps one
// JSON file in your Google Drive. The app works fully without it; sync just
// keeps devices in step and catches up whenever you're back online.

import { ls, debounce } from './util.js';
import { store } from './store.js';

const CFG = 'daily-reading:sync';
const listeners = new Set();
let status = { state: 'off' };
let running = null;

function setStatus(s) {
  status = { ...s, at: Date.now() };
  for (const fn of listeners) fn(status);
}

export const sync = {
  config() {
    try { return JSON.parse(ls.get(CFG)); } catch { return null; }
  },
  connect(url, key) {
    url = String(url).trim(); key = String(key).trim();
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) throw new Error('That doesn’t look like an Apps Script web app URL (it should end in /exec).');
    if (key.length < 16) throw new Error('The key looks too short. Copy it from the setup step.');
    ls.set(CFG, JSON.stringify({ url, key }));
    return this.now();
  },
  forget() { ls.del(CFG); setStatus({ state: 'off' }); },
  status() { return status; },
  onStatus(fn) { listeners.add(fn); return () => listeners.delete(fn); },

  /** A link that sets up sync on another device in one tap. */
  linkForAnotherDevice() {
    const c = this.config();
    if (!c) return null;
    const token = btoa(JSON.stringify({ u: c.url, k: c.key }));
    return `${location.origin}${location.pathname}#sync=${encodeURIComponent(token)}`;
  },

  /** If the page was opened from a device link, save it and clean the address bar. */
  takeLinkFromHash() {
    const m = /#sync=([^&]+)/.exec(location.hash);
    if (!m) return false;
    history.replaceState(null, '', location.pathname + location.search);
    try {
      const { u, k } = JSON.parse(atob(decodeURIComponent(m[1])));
      this.connect(u, k);
      return true;
    } catch { return false; }
  },

  /** Run one sync now. Safe to call repeatedly; overlapping calls share one request. */
  now() {
    if (running) return running;
    running = run().finally(() => { running = null; });
    return running;
  },

  start() {
    const soon = debounce(() => this.now(), 2000);
    store.onChange((e) => { if (e.local) soon(); });
    addEventListener('online', () => this.now());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.now();
      else soon.flush(); // send pending changes when you switch away
    });
    setInterval(() => { if (document.visibilityState === 'visible') this.now(); }, 5 * 60 * 1000);
    return this.now();
  },
};

async function run() {
  const cfg = sync.config();
  if (!cfg) return setStatus({ state: 'off' });
  if (!navigator.onLine) return setStatus({ state: 'offline' });
  setStatus({ state: 'syncing' });
  const sentAt = Date.now();
  try {
    const res = await fetch(cfg.url, {
      method: 'POST',
      // text/plain keeps this a "simple" request, which Apps Script accepts without a CORS preflight.
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ key: cfg.key, state: store.snapshot() }),
      redirect: 'follow',
    });
    const body = await res.json();
    if (!body.ok) throw new Error(body.error || 'Sync was refused');
    store.absorb(body.state, sentAt);
    setStatus({ state: 'ok' });
  } catch (err) {
    setStatus({ state: navigator.onLine ? 'error' : 'offline', message: String(err.message || err) });
  }
}
