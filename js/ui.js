// Shared bits of interface: the app context, the toast, verse text lookup
// and milestone celebrations.

import { $ } from './util.js';
import { parseRef, inRange } from './refs.js';
import { data } from './data.js';
import { store } from './store.js';
import { newMilestones } from './progress.js';

/** Loaded once at boot: books, plans and the active plan. */
export const ctx = { books: [], byId: {}, plans: [], plan: null };

let toastTimer = null;
/** Short message at the bottom. `action` = { label, run } adds a button. */
export function toast(msg, action = null, ms = 5000) {
  $('toastT').textContent = msg;
  const b = $('toastB');
  b.hidden = !action;
  if (action) { b.textContent = action.label; b.onclick = () => { $('toast').hidden = true; action.run(); }; }
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, ms);
}

/** Plain text of a reference such as "MRK 1:15" or "ROM 8:38-39". */
export async function verseText(ref) {
  const r = typeof ref === 'string' ? parseRef(ref) : ref;
  const ch = await data.chapter(r.book, r.chapter).catch(() => []);
  let v = 0; const out = [];
  for (const block of ch) {
    if (block.k === 'h') continue;
    for (const [n, t] of block.s) { if (n) v = n; if (inRange(r, v)) out.push(t); }
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

/** "Mark 8:29" from "MRK 8:29". */
export function refLabel(ref) {
  try {
    const r = parseRef(ref); const name = ctx.byId[r.book]?.name ?? r.book;
    if (r.from == null) return `${name} ${r.chapter}`;
    return `${name} ${r.chapter}:${r.from}${r.to && r.to !== r.from ? `–${r.to}` : ''}`;
  } catch { return ref; }
}

/** Celebrate milestones reached since last time (once per device). */
export function celebrate() {
  // the milestone list changed when idea cards were retired: don't announce old progress as new
  if (!store.seen('milestones:v2')) { newMilestones().forEach((m) => store.markSeen(`milestone:${m.id}`)); store.markSeen('milestones:v2'); return; }
  const fresh = newMilestones();
  if (!fresh.length) return;
  fresh.forEach((m) => store.markSeen(`milestone:${m.id}`));
  const m = fresh[fresh.length - 1];
  setTimeout(() => toast(`Milestone: ${m.name}`, { label: 'See shelf', run: () => { location.hash = '#shelf'; } }, 6000), 600);
}
