// Finding connections between your idea cards, and between your cards and
// the passage you're reading. Everything here runs on the device, offline.

import { parseRef } from './refs.js';
import { data } from './data.js';
import { store } from './store.js';

const STOP = new Set(`about above after again against all also although always among and another any are around because been before being
below between both but cannot could does doing down during each even ever every from further had has have having here hers herself him
himself his how into its itself just like made make many more most much must myself never not now off once only other our ours ourselves
out over own same should some such than that the their theirs them themselves then there these they this those through too under until
very was were what when where which while who whom why will with would you your yours yourself yourselves god jesus lord christ`.split(/\s+/));

function tokens(text) {
  return new Set(String(text).toLowerCase().match(/[a-z']{4,}/g)?.filter((w) => !STOP.has(w)) ?? []);
}

/** "MRK 8:29" for a ref's first verse, or null if it has no verse. */
function verseKey(r) {
  try { const p = parseRef(r); return p.from == null ? null : `${p.book} ${p.chapter}:${p.from}`; } catch { return null; }
}
function chapterKey(r) {
  try { const p = parseRef(r); return `${p.book} ${p.chapter}`; } catch { return null; }
}

/** All verses a card's refs point to, plus their cross-references. */
async function reach(card) {
  const verses = new Set(); const xrefs = new Set();
  for (const r of card.refs ?? []) {
    const k = verseKey(r); if (!k) continue;
    verses.add(k);
    const [book, cv] = k.split(' ');
    for (const t of (await data.xref(book))[cv] ?? []) xrefs.add(t);
  }
  return { verses, xrefs };
}

export function linkId(a, b) { return [a, b].sort().join('~'); }

export function linksOf(cardId) {
  return store.all('links').filter((l) => l.a === cardId || l.b === cardId)
    .map((l) => ({ link: l, other: store.get('cards', l.a === cardId ? l.b : l.a) }))
    .filter((x) => x.other);
}

export function degree(cardId) { return linksOf(cardId).length; }
export const HUB_AT = 4;

/** Up to `n` cards worth linking to `card`, each with a short reason. */
export async function suggest(card, n = 3) {
  const linked = new Set(linksOf(card.id).map((x) => x.other.id));
  const mine = await reach(card);
  const myChapters = new Set((card.refs ?? []).map(chapterKey));
  const myWords = tokens(`${card.title} ${card.body ?? ''}`);
  const myTags = new Set(card.tags ?? []);
  const out = [];
  for (const other of store.all('cards')) {
    if (other.id === card.id || linked.has(other.id)) continue;
    let score = 0; const why = [];
    const theirs = await reach(other);
    if ([...theirs.verses].some((v) => mine.verses.has(v))) { score += 5; why.push('same verse'); }
    else if ((other.refs ?? []).some((r) => myChapters.has(chapterKey(r)))) { score += 2; why.push('same chapter'); }
    if ([...theirs.verses].some((v) => mine.xrefs.has(v)) || [...mine.verses].some((v) => theirs.xrefs.has(v))) { score += 4; why.push('cross-reference'); }
    const shared = (other.tags ?? []).filter((t) => myTags.has(t));
    if (shared.length) { score += 3 * shared.length; why.push(shared.map((t) => `#${t}`).join(' ')); }
    const w = tokens(`${other.title} ${other.body ?? ''}`);
    const inter = [...w].filter((x) => myWords.has(x)).length;
    const jac = inter / Math.max(1, new Set([...w, ...myWords]).size);
    if (inter >= 2 && jac > 0.08) { score += Math.min(4, jac * 20); why.push('similar wording'); }
    if (score >= 2) out.push({ card: other, score, why: why.join(' · ') });
  }
  return out.sort((x, y) => y.score - x.score).slice(0, n);
}

/** Your cards connected to the passage you're reading. */
export async function echoes(ref) {
  const xr = await data.xref(ref.book);
  const targets = new Set();
  for (const [cv, list] of Object.entries(xr)) {
    const [c, v] = cv.split(':').map(Number);
    if (c === ref.chapter && (ref.from == null || (v >= ref.from && v <= ref.to))) list.forEach((t) => targets.add(t));
  }
  const out = [];
  for (const card of store.all('cards')) {
    let here = false; let linked = false;
    for (const r of card.refs ?? []) {
      let p; try { p = parseRef(r); } catch { continue; }
      if (p.book === ref.book && p.chapter === ref.chapter) here = true;
      if (targets.has(verseKey(r))) linked = true;
    }
    if (!here && !linked) {
      const theirs = await reach(card);
      linked = [...theirs.xrefs].some((t) => {
        const p = parseRef(t);
        return p.book === ref.book && p.chapter === ref.chapter && (ref.from == null || (p.from >= ref.from && p.from <= ref.to));
      });
    }
    if (here || linked) out.push({ card, why: here ? 'written on this chapter' : 'connected by cross-reference' });
  }
  return out;
}

/** Tags in use, most used first. */
export function tagIndex() {
  const n = new Map();
  for (const c of store.all('cards')) for (const t of c.tags ?? []) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]);
}

export function parseTags(text) {
  return [...new Set(String(text).toLowerCase().split(/[\s,#]+/).map((t) => t.replace(/[^a-z0-9-]/g, '')).filter(Boolean))];
}
