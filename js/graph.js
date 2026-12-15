// Connections between your reflections, found automatically. Nothing here
// asks you for anything: it reads what you already wrote.
//
//   - Days that pin the same verse, or whose verses point to each other by
//     cross-reference (OpenBible.info), or that read the same passage.
//   - Themes: words you keep coming back to across different chapters, and
//     any #tags you typed in a reflection. A theme that shows up often grows
//     into a hub on the map.
//
// Everything runs on the device, offline. A year of entries takes a few ms.

import { parseRef, formatRef } from './refs.js';
import { data } from './data.js';
import { store } from './store.js';
import { ctx } from './ui.js';
import { wrote } from './progress.js';

const STOP = new Set(`about above after again against all also although always among and another any are around because been before being
below between both but cannot could does doing down during each even ever every from further had has have having here hers herself him
himself his how into its itself just like made make many more most much must myself never not now off once only other our ours ourselves
out over own same should some such than that the their theirs them themselves then there these they this those through too under until
very was were what when where which while who whom why will with would you your yours yourself yourselves god jesus lord christ
think thought know knew want wanted really thing things something someone today still maybe going gets got says said seems seem
actually pretty kind sort lot lots week day days time times way ways first last next back well even little yet keep kept part point
come comes came coming goes going gone went everything nothing anything everyone anyone instead whole right sure though
people person look looks looked looking take takes took taken mean means meant need needs needed felt better rather enough`.split(/\s+/));

// short words that can still be a theme
const SHORT = new Set('joy sin law son war cup sea tax oil vow die eye ear ask pay'.split(' '));

/** Rough English stem so serve / serves / serving / served count as one theme. */
export function stem(w) {
  let s = w.toLowerCase().replace(/[’']s$/, '').replace(/[’']/g, '');
  if (s.length > 5 && s.endsWith('ies')) s = `${s.slice(0, -3)}y`;
  else if (s.length > 6 && s.endsWith('ing')) s = s.slice(0, -3);
  else if (s.length > 5 && s.endsWith('ed')) s = s.slice(0, -2);
  else if (s.length > 5 && s.endsWith('es') && !s.endsWith('ses')) s = s.slice(0, -2);
  else if (s.length > 4 && s.endsWith('s') && !s.endsWith('ss')) s = s.slice(0, -1);
  if (s.length > 4 && s.endsWith('e')) s = s.slice(0, -1);
  return s;
}

/** What you wrote (not the pasted Scripture). */
export const myText = (e) => ['line', 'o', 'a', 'p'].map((k) => e[k] ?? '').join(' ');

export function tagsIn(text) {
  return [...new Set([...String(text).matchAll(/(?:^|\s)#([\p{L}\d][\p{L}\d-]{1,30})/gu)].map((m) => m[1].toLowerCase()))];
}

function words(text) {
  const out = new Map(); // stem -> surface form
  for (const m of String(text).replace(/#[\p{L}\d-]+/gu, ' ').toLowerCase().matchAll(/[a-z][a-z’']{2,}/g)) {
    const w = m[0].replace(/[’']+$/, ''); if (STOP.has(w) || (w.length < 4 && !SHORT.has(w))) continue;
    const s = w.length < 4 ? w : stem(w); if (STOP.has(s) || (s.length < 4 && !SHORT.has(s))) continue;
    if (!out.has(s)) out.set(s, w);
  }
  return out;
}

/** The verses an entry actually covered: { book, chapter, from, to }. */
function passage(e) {
  try {
    const r = parseRef(e.ref);
    const last = ctx.byId[r.book]?.verses?.[r.chapter - 1] ?? 999;
    let from = r.from ?? 1; let to = r.to ?? last;
    if (e.span) [from, to] = e.span;
    return { book: r.book, chapter: r.chapter, from, to };
  } catch { return null; }
}
const inPassage = (p, key) => {
  const m = /^(\S+) (\d+):(\d+)/.exec(key);
  return m && p && m[1] === p.book && Number(m[2]) === p.chapter && Number(m[3]) >= p.from && Number(m[3]) <= p.to;
};
const verseName = (key) => { try { return formatRef(key, ctx.byId); } catch { return key; } };

/**
 * The whole graph: { days, themes, edges }.
 *  days:   [{ id, entry, book, label, starred }]
 *  themes: [{ id, label, count, tag }]
 *  edges:  [{ a, b, kind: 'verse'|'xref'|'passage'|'theme', why }]
 */
export async function buildGraph() {
  const entries = store.entries().filter(wrote);
  const starred = new Set(store.all('reviews').map((r) => r.entryId).filter(Boolean));
  const days = entries.map((e) => ({ id: e.id, entry: e, book: parseRef(e.ref).book, label: e.label ?? e.ref, starred: starred.has(e.id), p: passage(e) }));
  const edges = []; const seen = new Set();
  const add = (a, b, kind, why) => { const k = [a, b].sort().join('~'); if (a === b || seen.has(k)) return; seen.add(k); edges.push({ a, b, kind, why }); };

  // verses and cross-references
  const pins = new Map(); // verse key -> [day ids]
  for (const d of days) for (const v of d.entry.verses ?? []) (pins.get(v) ?? pins.set(v, []).get(v)).push(d.id);
  for (const [v, ids] of pins) for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) add(ids[i], ids[j], 'verse', `both on ${verseName(v)}`);
  const xrefCache = new Map();
  const xrefs = async (book) => { if (!xrefCache.has(book)) xrefCache.set(book, await data.xref(book)); return xrefCache.get(book); };
  for (const d of days) {
    for (const v of d.entry.verses ?? []) {
      const m = /^(\S+) (\d+:\d+)/.exec(v); if (!m) continue;
      const targets = (await xrefs(m[1]))[m[2]] ?? [];
      for (const t of targets) for (const o of days) if (o.id !== d.id && inPassage(o.p, t)) add(d.id, o.id, 'xref', `${verseName(v)} points to ${verseName(t.split('-')[0])}`);
    }
  }
  // same passage read on different days (a second time through the plan)
  for (let i = 0; i < days.length; i++) for (let j = i + 1; j < days.length; j++) {
    const a = days[i].p; const b = days[j].p;
    if (a && b && a.book === b.book && a.chapter === b.chapter && a.from <= b.to && b.from <= a.to && days[i].entry.date !== days[j].entry.date) add(days[i].id, days[j].id, 'passage', 'same passage');
  }

  // themes: #tags, then words that keep coming back across different chapters
  const perDay = days.map((d) => ({ d, w: words(myText(d.entry)), tags: tagsIn(myText(d.entry)) }));
  const df = new Map(); const surface = new Map(); const chapters = new Map();
  for (const { d, w } of perDay) for (const [s, form] of w) {
    df.set(s, (df.get(s) ?? 0) + 1);
    const f = surface.get(s) ?? new Map(); f.set(form, (f.get(form) ?? 0) + 1); surface.set(s, f);
    (chapters.get(s) ?? chapters.set(s, new Set()).get(s)).add(`${d.p?.book} ${d.p?.chapter}`);
  }
  const N = days.length;
  const maxThemes = Math.max(4, Math.min(24, Math.round(N / 6)));
  const tagStems = new Set(perDay.flatMap(({ tags }) => tags.map((t) => stem(t))));
  const wordThemes = [...df].filter(([s]) => !tagStems.has(s)) // a word you also tag is the same theme.filter(([s, n]) => n >= 3 && n <= Math.max(4, 0.25 * N) && chapters.get(s).size >= 2)
    .sort((x, y) => y[1] - x[1]).slice(0, maxThemes).map(([s]) => s);
  const themes = new Map();
  for (const { d, tags } of perDay) for (const t of tags) {
    const th = themes.get(`#${t}`) ?? { id: `t:#${t}`, label: `#${t}`, count: 0, tag: true, days: [] };
    th.count++; th.days.push(d.id); themes.set(`#${t}`, th);
  }
  for (const s of wordThemes) {
    const top = [...surface.get(s)].sort((x, y) => y[1] - x[1])[0][0];
    const label = top[0].toUpperCase() + top.slice(1);
    themes.set(s, { id: `t:${s}`, label, count: 0, tag: false, days: [] });
  }
  const tagByStem = new Map([...themes.values()].filter((t) => t.tag).map((t) => [stem(t.label.slice(1)), t]));
  for (const { d, w } of perDay) for (const s of w.keys()) {
    const th = themes.get(s) ?? tagByStem.get(s); // writing "prayer" also joins #prayer
    if (th && !th.days.includes(d.id)) { th.count++; th.days.push(d.id); }
  }
  for (const th of themes.values()) for (const id of th.days) edges.push({ a: id, b: th.id, kind: 'theme', why: th.label });

  return { days, themes: [...themes.values()], edges };
}

/** Earlier reflections connected to the passage you're reading now (for "From your notes"). */
export async function relatedToPassage(ref, todayKey) {
  const last = ctx.byId[ref.book]?.verses?.[ref.chapter - 1] ?? 999;
  const here = { book: ref.book, chapter: ref.chapter, from: ref.from ?? 1, to: ref.to ?? last };
  const xr = await data.xref(ref.book);
  const outward = []; // cross-references from this passage
  for (const [cv, list] of Object.entries(xr)) {
    const [c, v] = cv.split(':').map(Number);
    if (c === here.chapter && v >= here.from && v <= here.to) for (const t of list) outward.push([`${ref.book} ${cv}`, t]);
  }
  const out = [];
  for (const e of store.entries().filter(wrote)) {
    if (e.date === todayKey) continue;
    const p = passage(e); if (!p) continue;
    if (p.book === here.book && p.chapter === here.chapter && p.from <= here.to && here.from <= p.to) { out.push({ e, why: 'you read this passage before' }); continue; }
    const hit = outward.find(([, t]) => inPassage(p, t));
    if (hit) { out.push({ e, why: `${verseName(hit[0])} points to ${verseName(hit[1].split('-')[0])}` }); continue; }
    for (const v of e.verses ?? []) {
      const m = /^(\S+) (\d+:\d+)/.exec(v); if (!m) continue;
      const t = ((await data.xref(m[1]))[m[2]] ?? []).find((x) => inPassage(here, x));
      if (t) { out.push({ e, why: `${verseName(v)} points here` }); break; }
    }
  }
  return out.slice(-4).reverse();
}
