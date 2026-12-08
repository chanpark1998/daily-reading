// The weekly review: once a week, look back at last week's one-liners and
// turn the best one into an idea card. Daily writing stays light; the card
// collection still grows by about one good card a week.

import { dateKey, fromDateKey } from './util.js';
import { store } from './store.js';
import { wrote } from './progress.js';

/** The Sunday that starts the week containing `d`, as YYYY-MM-DD. */
export function weekOf(d = new Date()) {
  const s = new Date(d); s.setDate(d.getDate() - d.getDay());
  return dateKey(s);
}

/** Last week's Sunday, as YYYY-MM-DD. */
export function lastWeek() {
  const s = fromDateKey(weekOf()); s.setDate(s.getDate() - 7);
  return dateKey(s);
}

/** Entries you wrote on during the week starting `sunday`. */
export function entriesInWeek(sunday) {
  const end = fromDateKey(sunday); end.setDate(end.getDate() + 7);
  const endKey = dateKey(end);
  return store.entries().filter((e) => e.date >= sunday && e.date < endKey && wrote(e));
}

/** Last week's review if it's waiting: { week, entries } or null. Needs at least two written days. */
export function pendingReview() {
  const week = lastWeek();
  if (store.get('reviews', week)) return null;
  const entries = entriesInWeek(week);
  return entries.length >= 2 ? { week, entries } : null;
}

export const reviewsDone = () => store.all('reviews').filter((r) => r.cardId).length;
