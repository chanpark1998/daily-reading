// Your data: reading position, finished readings, drafts and settings.
// It lives on this device (localStorage) and is merged with the copy in
// your Google Drive whenever sync runs. See merge.js for the rules.

import { ls, uid, dateKey } from './util.js';
import { mergeStates } from './merge.js';

const KEY = 'daily-reading:state';
const META = 'daily-reading:meta'; // { dirtyAt, syncedAt } — local only, never synced

const empty = () => ({ v: 1, settings: {}, progress: {}, entries: {}, drafts: {} });

function read(key, fallback) {
  try { return JSON.parse(ls.get(key)) ?? fallback; } catch { return fallback; }
}

let state = mergeStates(empty(), read(KEY, empty()));
let meta = read(META, { dirtyAt: 0, syncedAt: 0 });
const listeners = new Set();

function persist() {
  ls.set(KEY, JSON.stringify(state));
  ls.set(META, JSON.stringify(meta));
}

/** Record a local change: save now and tell sync there is something to send. */
function touch(reason) {
  meta.dirtyAt = Date.now();
  persist();
  for (const fn of listeners) fn({ reason, local: true });
}

export const store = {
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },

  // ---- settings ----
  setting(k, fallback) { return state.settings[k] ?? fallback; },
  setSetting(k, v) {
    if (state.settings[k] === v) return;
    state.settings = { ...state.settings, [k]: v, updatedAt: Date.now() };
    touch('settings');
  },

  // ---- position in each plan ----
  pos(planId) { return state.progress[planId]?.pos ?? 0; },
  setPos(planId, pos) {
    state.progress = { ...state.progress, [planId]: { pos, updatedAt: Date.now() } };
    touch('progress');
  },

  // ---- finished readings ----
  entries() {
    return Object.values(state.entries).filter((e) => !e.deleted).sort((a, b) => a.createdAt - b.createdAt);
  },
  readOn(day = dateKey()) { return this.entries().filter((e) => e.date === day); },
  addEntry(fields) {
    const now = Date.now();
    const e = { id: uid(), date: dateKey(), createdAt: now, updatedAt: now, ...fields };
    state.entries = { ...state.entries, [e.id]: e };
    touch('entry');
    return e;
  },

  // ---- unfinished SOAP notes, one per plan reading ----
  draft(key) { const d = state.drafts[key]; return d && !d.cleared ? d : null; },
  setDraft(key, fields) {
    const any = Object.values(fields).some((v) => v && v.trim());
    const prev = state.drafts[key];
    if (!any && (!prev || prev.cleared)) return;
    state.drafts = { ...state.drafts, [key]: any ? { ...fields, updatedAt: Date.now() } : { cleared: true, updatedAt: Date.now() } };
    touch('draft');
  },
  clearDraft(key) {
    if (!state.drafts[key] || state.drafts[key].cleared) return;
    state.drafts = { ...state.drafts, [key]: { cleared: true, updatedAt: Date.now() } };
    touch('draft');
  },

  // ---- sync support ----
  snapshot() { return state; },
  needsPush() { return meta.dirtyAt > meta.syncedAt; },
  syncedAt() { return meta.syncedAt; },
  /** Merge a copy from the server into local data. */
  absorb(remote, sentAt) {
    const before = JSON.stringify(state);
    state = mergeStates(state, remote);
    // Only clear the dirty flag if nothing changed locally while the request was in flight.
    if (meta.dirtyAt <= sentAt) meta.dirtyAt = 0;
    meta.syncedAt = Date.now();
    persist();
    if (JSON.stringify(state) !== before) for (const fn of listeners) fn({ reason: 'remote', local: false });
  },
};
