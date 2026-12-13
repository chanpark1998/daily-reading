// What you've built so far: chapters read and written on per book, bound
// books, and milestones.

import { parseRef } from './refs.js';
import { store } from './store.js';
import { GROUPS } from './canon.js';
import { degree, HUB_AT } from './links.js';

const SOAP = ['line', 's', 'o', 'a', 'p'];
export const wrote = (e) => SOAP.some((k) => e[k] && String(e[k]).trim());

let BOOKS = {};
/** Called once at boot with books by id (each has `verses`: verse counts per chapter). */
export function setBooks(byId) { BOOKS = byId; }

/**
 * { read: Set<chapter>, written: Set<chapter>, entries: [] } for one book.
 * A chapter counts as read once every verse in it has been read, whether in
 * one sitting or across several sections or short days.
 */
export function bookProgress(bookId) {
  const covered = new Map(); const written = new Set(); const entries = [];
  const counts = BOOKS[bookId]?.verses ?? [];
  for (const e of store.entries()) {
    let r; try { r = parseRef(e.ref); } catch { continue; }
    if (r.book !== bookId) continue;
    entries.push(e);
    if (wrote(e)) written.add(r.chapter);
    const last = counts[r.chapter - 1] ?? 0;
    let from = r.from ?? 1; let to = r.to ?? last;
    if (e.span) [from, to] = e.span; // the verses actually read (short days)
    else if (e.partial) continue;    // older short-day entries without a span
    if (!covered.has(r.chapter)) covered.set(r.chapter, new Set());
    for (let v = from; v <= to; v++) covered.get(r.chapter).add(v);
  }
  const read = new Set([...covered].filter(([c, vs]) => vs.size >= (counts[c - 1] || Infinity) || (!counts.length && vs.size)).map(([c]) => c));
  return { read, written, entries };
}

export function isComplete(book) { return bookProgress(book.id).read.size >= book.chapters; }
export const bound = (bookId) => store.get('bound', bookId);

/** Milestones in story order. `done` is computed from your data. */
export function milestones() {
  const isBound = (ids) => ids.every((id) => bound(id));
  const anyBound = (ids) => ids.some((id) => bound(id));
  const g = Object.fromEntries(GROUPS.map((x) => [x.id, x.books]));
  const cards = store.all('cards');
  const nt = [...g.gospels, ...g.acts, ...g.paul, ...g.general, ...g.rev];
  return [
    { id: 'card-1', name: 'First idea card', done: cards.length >= 1 },
    { id: 'bound-1', name: 'First book bound', done: store.all('bound').length >= 1 },
    { id: 'link-1', name: 'First connection', done: store.all('links').length >= 1 },
    { id: 'gospel-1', name: 'First Gospel bound', done: anyBound(g.gospels) },
    { id: 'card-10', name: '10 idea cards', done: cards.length >= 10 },
    { id: 'hub-1', name: 'First hub: a card with four connections', done: cards.some((c) => degree(c.id) >= HUB_AT) },
    { id: 'structure-1', name: 'First structure note', done: store.all('structures').length >= 1 },
    { id: 'week-1', name: 'First weekly review', done: store.all('reviews').some((r) => r.cardId) },
    { id: 'week-8', name: 'Eight weekly reviews', done: store.all('reviews').filter((r) => r.cardId).length >= 8 },
    { id: 'luke-acts', name: 'Luke–Acts, both volumes', done: isBound(['LUK', 'ACT']) },
    { id: 'gospels', name: 'All four Gospels', done: isBound(g.gospels) },
    { id: 'card-50', name: '50 idea cards', done: cards.length >= 50 },
    { id: 'paul', name: "All of Paul's letters", done: isBound(g.paul) },
    { id: 'general', name: 'All the general letters', done: isBound(g.general) },
    { id: 'card-100', name: '100 idea cards', done: cards.length >= 100 },
    { id: 'nt', name: 'The whole New Testament', done: isBound(nt) },
  ];
}

/** Milestones reached but not yet celebrated on this device. */
export function newMilestones() {
  return milestones().filter((m) => m.done && !store.seen(`milestone:${m.id}`));
}
