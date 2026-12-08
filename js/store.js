// Your data: reading position, finished readings, drafts, settings, idea
// cards, links between them, bound books, the key-verse deck and structure
// notes. It lives on this device (localStorage) and is merged with the copy in
// your Google Drive whenever sync runs. See merge.js for the rules.
//
// Every kind except `settings` is a map of records by id. Each record has an
// `updatedAt` time; removing one sets `deleted: true` so sync can't revive it.

import { ls, uid, dateKey } from './util.js';
import { mergeStates } from './merge.js';

const KEY = 'daily-reading:state';
const META = 'daily-reading:meta'; // local only, never synced

const empty = () => mergeStates({}, {});

function read(key, fallback) {
  try { return JSON.parse(ls.get(key)) ?? fallback; } catch { return fallback; }
}

let state = mergeStates(empty(), read(KEY, empty()));
let meta = { dirtyAt: 0, syncedAt: 0, seen: {}, ...read(META, {}) };
const listeners = new Set();

function persist() {
  ls.set(KEY, JSON.stringify(state));
  ls.set(META, JSON.stringify(meta));
}

function emit(e) { for (const fn of listeners) fn(e); }

/** Record a local change: save now and tell sync there is something to send. */
function touch(reason) {
  meta.dirtyAt = Date.now();
  persist();
  emit({ reason, local: true });
}

const live = (r) => r && !r.deleted;

export const store = {
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },

  // ---- generic records ----
  all(kind) { return Object.values(state[kind] ?? {}).filter(live); },
  get(kind, id) { const r = state[kind]?.[id]; return live(r) ? r : null; },
  put(kind, rec) {
    const now = Date.now();
    const r = { createdAt: now, ...rec, id: rec.id ?? uid(), updatedAt: now };
    delete r.deleted;
    state[kind] = { ...(state[kind] ?? {}), [r.id]: r };
    touch(kind);
    return r;
  },
  remove(kind, id) {
    const r = state[kind]?.[id];
    if (!live(r)) return;
    state[kind] = { ...state[kind], [id]: { id, deleted: true, updatedAt: Date.now() } };
    touch(kind);
  },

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
  /** Where a short day stopped: { idx, from } (the verse to pick up at), or null. */
  resume(planId) { return state.progress[planId]?.resume ?? null; },
  setResume(planId, resume) {
    const cur = state.progress[planId] ?? { pos: 0 };
    state.progress = { ...state.progress, [planId]: { ...cur, resume, updatedAt: Date.now() } };
    touch('progress');
  },

  // ---- finished readings ----
  entries() { return this.all('entries').sort((a, b) => a.createdAt - b.createdAt); },
  readOn(day = dateKey()) { return this.entries().filter((e) => e.date === day); },
  addEntry(fields) { return this.put('entries', { date: dateKey(), ...fields }); },

  // ---- unfinished notes, one per plan reading ----
  draft(key) { const d = state.drafts[key]; return d && !d.cleared ? d : null; },
  setDraft(key, fields) {
    const any = Object.values(fields).some((v) => (Array.isArray(v) ? v.length : v && String(v).trim()));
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

  // ---- local-only flags (e.g. milestones already celebrated) ----
  seen(key) { return !!meta.seen[key]; },
  markSeen(key) { meta.seen = { ...meta.seen, [key]: Date.now() }; persist(); },

  // ---- sync support ----
  snapshot() { return state; },
  needsPush() { return meta.dirtyAt > meta.syncedAt; },
  syncedAt() { return meta.syncedAt; },
  /** Merge a copy from the server into local data. */
  absorb(remote, sentAt) {
    const before = JSON.stringify(state);
    state = mergeStates(state, remote);
    if (meta.dirtyAt <= sentAt) meta.dirtyAt = 0; // nothing changed while the request was in flight
    meta.syncedAt = Date.now();
    persist();
    if (JSON.stringify(state) !== before) emit({ reason: 'remote', local: false });
  },
};
