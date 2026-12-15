// Every screen except Today: the shelf, a book's notebook, binding a book,
// idea cards, structure notes, the key-verse review, the printable notebook
// and the map. Each render fills #view-page and wires its own events.

import { $, esc, dateKey, fromDateKey } from './util.js';
import { parseRef } from './refs.js';
import { data } from './data.js';
import { store } from './store.js';
import { ctx, toast, verseText, refLabel, celebrate } from './ui.js';
import { bookProgress, isComplete, bound, milestones, wrote } from './progress.js';
import { suggest, linksOf, linkId, degree, HUB_AT, tagIndex, parseTags } from './links.js';
import { groupOf } from './canon.js';
import { renderMap } from './map.js';
import { renderVine } from './vine.js';
import { pendingReview, entriesInWeek, reviewsDone } from './weekly.js';

export const PAGE_ROUTES = ['shelf', 'book', 'bind', 'cards', 'card', 'new-card', 'edit-card', 'structure', 'new-structure', 'edit-structure', 'review', 'print', 'map', 'week'];

const page = () => $('view-page');
const go = (hash) => { location.hash = hash; };
const SOAP = ['s', 'o', 'a', 'p'];
const fmtDate = (k) => fromDateKey(k).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const cardLink = (c) => `#card/${encodeURIComponent(c.id)}`;

/** Books in the active plan, in plan order. */
function planBooks() {
  const seen = new Set(); const out = [];
  for (const r of ctx.plan.readings) { const b = parseRef(r).book; if (!seen.has(b)) { seen.add(b); out.push(ctx.byId[b]); } }
  return out;
}

const SR = [1, 3, 7, 14, 30, 60, 120]; // days between key-verse reviews
const dueVerses = () => store.all('deck').filter((d) => d.due <= dateKey() && bound(d.id));

export function renderPage(name, args, helpers) {
  const fn = {
    shelf: renderShelf, book: renderBook, bind: renderBind, cards: renderCards, card: renderCard,
    'new-card': (a) => renderCardEditor(null, a[0], a[1] === 'week' ? a[2] : null), 'edit-card': (a) => renderCardEditor(a[0]),
    week: renderWeekReview,
    structure: renderStructure, 'new-structure': (a) => renderStructureEditor(null, a[0]), 'edit-structure': (a) => renderStructureEditor(a[0]),
    review: renderReview, print: renderPrint, map: () => renderMap(page()),
  }[name];
  page().onclick = null; page().oninput = null; page().onsubmit = null;
  fn(args);
}

// ---------- shelf ----------

function renderShelf() {
  const books = planBooks();
  const entries = store.entries();
  const cards = store.all('cards');
  const nBound = books.filter((b) => bound(b.id)).length;
  const chaptersRead = books.reduce((n, b) => n + bookProgress(b.id).read.size, 0);
  const total = books.reduce((n, b) => n + b.chapters, 0);
  const due = dueVerses().length;
  const spines = books.map((b) => {
    const p = bookProgress(b.id); const bd = bound(b.id); const g = groupOf(b.id);
    const w = Math.round(22 + Math.min(1, b.chapters / 28) * 34);
    const written = (p.written.size / b.chapters) * 100;
    const readOnly = ((p.read.size - p.written.size) / b.chapters) * 100;
    return `<a class="spine${bd ? ' bound' : ''}" href="#book/${b.id}" style="--w:${w}px;--c:${g.color};--wr:${written}%;--rd:${readOnly}%" title="${esc(b.name)}: ${p.read.size} of ${b.chapters} chapters${bd ? ', bound' : ''}">
      <span class="fill-r"></span><span class="fill-w"></span>${bd ? '<span class="band"></span>' : ''}
      <span class="sname">${esc(b.name)}</span></a>`;
  }).join('');
  const ms = milestones();
  page().innerHTML = `
    <header class="phead"><h1>Your shelf</h1>
      <p class="soft">${nBound} of ${books.length} books bound · ${chaptersRead} of ${total} chapters · ${cards.length} ${cards.length === 1 ? 'card' : 'cards'} · ${entries.filter(wrote).length} written entries</p></header>
    <section class="vineyard" id="vineyard" aria-label="Your vineyard: a leaf for every day you wrote, grapes for every finished book"></section>
    <p class="soft small legend">A leaf for each day you wrote, sized by how much · grapes for each finished book · tap a leaf to read that day</p>
    <div class="shelf">${spines}</div>
    <p class="soft small legend"><span class="key kw"></span>written on <span class="key kr"></span>read <span class="key kb"></span>bound · tap a book to open its notebook</p>
    <div class="grid2">
      <section class="card pad"><h3>Key verses</h3>
        <p>${store.all('deck').length ? `${store.all('deck').length} in your deck. ${due ? `<b>${due} ready to review.</b>` : 'Nothing due today.'}` : 'Each book you bind adds its key verse to your deck.'}</p>
        ${due ? '<a class="btn" href="#review">Review verses</a>' : ''}</section>
      <section class="card pad"><h3>Weekly review</h3>
        ${pendingReview() ? '<p><b>Last week’s review is ready.</b> Pick one line and make it a card.</p><a class="btn primary-btn" href="#week">Start the review</a>'
          : `<p>${reviewsDone() ? `${reviewsDone()} done so far. ` : ''}Each week, turn your best line into a card. The next one opens on Sunday.</p>`}</section>
      <section class="card pad"><h3>Your notebook</h3>
        <p>Everything you've written, book by book, ready to read or print.</p><a class="btn" href="#print">Open the notebook</a></section>
    </div>
    <section class="card pad"><h3>Milestones</h3><ul class="ms">${ms.map((m) => `<li class="${m.done ? 'done' : ''}"><span class="tick">${m.done ? '✓' : ''}</span><span>${esc(m.name)}</span></li>`).join('')}</ul></section>`;
  renderVine($('vineyard'), { height: window.innerWidth >= 1000 ? 320 : 270, bud: !store.readOn().length });
}

// ---------- one book's notebook ----------

async function renderBook([id]) {
  const book = ctx.byId[id]; if (!book) return go('#shelf');
  const p = bookProgress(id); const bd = bound(id);
  const byChapter = new Map();
  for (const e of p.entries) { const c = parseRef(e.ref).chapter; if (!byChapter.has(c)) byChapter.set(c, []); byChapter.get(c).push(e); }
  const cards = store.all('cards').filter((c) => (c.refs ?? []).some((r) => { try { return parseRef(r).book === id; } catch { return false; } }));
  const chapters = [...byChapter.keys()].sort((a, b) => a - b).map((c) => {
    const items = byChapter.get(c).map((e) => `
      <div class="entry"><p class="soft small">${esc(fmtDate(e.date))}</p>
        ${e.line ? `<p class="one">${esc(e.line)}</p>` : ''}
        ${SOAP.filter((k) => e[k]).map((k) => `<p class="soapline"><i>${k.toUpperCase()}</i>${esc(e[k])}</p>`).join('')}
        ${!wrote(e) ? '<p class="soft small">Read, no notes.</p>' : ''}</div>`).join('');
    const cc = cards.filter((x) => (x.refs ?? []).some((r) => parseRef(r).chapter === c));
    return `<section class="chap"><h3>${esc(book.name)} ${c}</h3>${items}${cc.map((x) => `<a class="mini" href="${cardLink(x)}"><b>${esc(x.title)}</b></a>`).join('')}</section>`;
  }).join('');
  page().innerHTML = `
    <p><a href="#shelf" class="back">← Shelf</a></p>
    <header class="phead"><h1>${esc(book.name)}</h1>
      <p class="soft">${p.read.size} of ${book.chapters} chapters read · ${p.written.size} written on · ${cards.length} ${cards.length === 1 ? 'card' : 'cards'}${bd ? ` · bound ${esc(fmtDate(dateKey(new Date(bd.boundAt))))}` : ''}</p></header>
    ${bd ? `<section class="bound-sum"><p class="big">${esc(bd.summary)}</p>${bd.keyRef ? `<blockquote><span>${esc(bd.keyText ?? '')}</span><cite>${esc(refLabel(bd.keyRef))}</cite></blockquote>` : ''}<a class="linkish" href="#bind/${id}">Edit</a></section>`
      : isComplete(book) ? `<section class="card pad"><p><b>You've read all of ${esc(book.name)}.</b></p><a class="btn primary-btn" href="#bind/${id}">Bind ${esc(book.name)}</a></section>`
        : `<div class="bar"><span style="width:${(p.read.size / book.chapters) * 100}%"></span></div>`}
    ${chapters || '<p class="soft">Nothing here yet. Your notes on each chapter will collect here.</p>'}`;
}

// ---------- binding a finished book ----------

async function renderBind([id]) {
  const book = ctx.byId[id]; if (!book) return go('#shelf');
  const prev = bound(id); const p = bookProgress(id);
  const guide = await data.guide(id);
  const pinned = [...new Set(p.entries.flatMap((e) => e.verses ?? []))];
  const opts = await Promise.all(pinned.map(async (r) => ({ r, t: await verseText(r) })));
  const lines = p.entries.filter((e) => e.line).map((e) => `<li><span class="soft">${esc(e.label ?? e.ref)}</span> ${esc(e.line)}</li>`).join('');
  page().innerHTML = `
    <p><a href="#book/${id}" class="back">← ${esc(book.name)}</a></p>
    <header class="phead"><h1>Bind ${esc(book.name)}</h1><p class="soft">Two short steps. This becomes the cover of your ${esc(book.name)} notebook.</p></header>
    ${lines ? `<details class="card"><summary>What you wrote along the way<small>· ${p.entries.filter((e) => e.line).length}</small></summary><ul class="plainlist">${lines}</ul></details>` : ''}
    <form id="bindForm" class="card pad">
      <label class="lbl" for="b-sum">1. What is ${esc(book.name)} about, in your own words?</label>
      <p class="soft small">One or two sentences. Not a summary of events. The point of the book, as you'd say it to a friend.</p>
      <textarea id="b-sum" class="serif" required>${esc(prev?.summary ?? '')}</textarea>
      ${guide?.idea ? `<details class="deep"><summary>Compare with the walk-through, after you write yours</summary><p class="big">${esc(guide.idea)}</p></details>` : ''}
      <label class="lbl">2. Its key verse</label>
      <p class="soft small">The one verse you'd keep from this book. It joins your key-verse deck.</p>
      <div class="radios">${opts.map(({ r, t }, i) => `<label class="radio"><input type="radio" name="kv" value="${esc(r)}" ${(prev?.keyRef ?? (i === 0 ? r : '')) === r ? 'checked' : ''}><span><b>${esc(refLabel(r))}</b> ${esc(t)}</span></label>`).join('')}
        <label class="radio"><input type="radio" name="kv" value="__other" ${opts.length === 0 || (prev && !pinned.includes(prev.keyRef)) ? 'checked' : ''}><span>Another verse: <input id="b-other" placeholder="e.g. 10:45" value="${esc(prev && !pinned.includes(prev.keyRef) ? refLabel(prev.keyRef) : '')}"></span></label></div>
      <p class="err" id="b-err"></p>
      <button class="primary" type="submit">${prev ? 'Save' : `Bind ${esc(book.name)}`}</button>
    </form>`;
  page().onsubmit = async (e) => {
    e.preventDefault();
    const summary = $('b-sum').value.trim();
    let keyRef = page().querySelector('input[name=kv]:checked')?.value;
    if (keyRef === '__other') keyRef = parseUserRef($('b-other').value, id, null);
    if (!summary) return ($('b-err').textContent = 'Write a sentence or two first.');
    if (!keyRef) return ($('b-err').textContent = 'Pick a key verse, or type one like 10:45.');
    const keyText = await verseText(keyRef);
    if (!keyText) return ($('b-err').textContent = `Couldn't find ${refLabel(keyRef)}. Check the chapter and verse.`);
    store.put('bound', { id, summary, keyRef, keyText, boundAt: prev?.boundAt ?? Date.now() });
    if (!store.get('deck', id)) store.put('deck', { id, due: dateKey(), step: 0 });
    if (!prev) toast(`${book.name} is bound.`, { label: 'See shelf', run: () => go('#shelf') });
    celebrate();
    go(`#book/${id}`);
  };
}

/** "Mark 8:29", "mrk 8:29", "Rom 8:28-30" or "8:29" (in the default book). Returns "MRK 8:29" or null. */
export function parseUserRef(text, defBook, defChapter) {
  const t = String(text).trim(); if (!t) return null;
  let m = /^(\d+):(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(t);
  if (m && defBook) return `${defBook} ${m[1]}:${m[2]}${m[3] ? `-${m[3]}` : ''}`;
  m = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(t);
  if (m && defBook && defChapter) return `${defBook} ${defChapter}:${m[1]}${m[2] ? `-${m[2]}` : ''}`;
  m = /^([1-3]?\s*[a-z]+\.?)\s*(\d+):(\d+)(?:\s*[-–]\s*(\d+))?$/i.exec(t);
  if (!m) return null;
  const key = m[1].replace(/[\s.]/g, '').toLowerCase();
  const book = ctx.books.find((b) => b.id.toLowerCase() === key) ??
    ctx.books.find((b) => b.name.replace(/\s/g, '').toLowerCase() === key) ??
    ctx.books.find((b) => b.name.replace(/\s/g, '').toLowerCase().startsWith(key));
  if (!book) return null;
  return `${book.id} ${m[2]}:${m[3]}${m[4] ? `-${m[4]}` : ''}`;
}

// ---------- cards ----------

function cardRow(c) {
  const d = degree(c.id);
  return `<a class="crow" href="${cardLink(c)}"><span class="ctitle">${d >= HUB_AT ? '<span class="hub" title="Hub">★</span>' : ''}${esc(c.title)}</span>
    <span class="soft small">${esc((c.refs ?? []).map(refLabel).join(', '))}${d ? ` · ${d} ${d === 1 ? 'link' : 'links'}` : ''}${(c.tags ?? []).length ? ` · ${c.tags.map((t) => `#${esc(t)}`).join(' ')}` : ''}</span></a>`;
}

function renderCards(args) {
  const q0 = args[0] ?? '';
  const due = dueVerses().length;
  const draw = (q) => {
    const term = q.trim().toLowerCase().replace(/^#/, '');
    const tagged = q.trim().startsWith('#');
    const cards = store.all('cards').filter((c) => !term || (tagged ? (c.tags ?? []).includes(term)
      : `${c.title} ${c.body ?? ''} ${(c.tags ?? []).join(' ')} ${(c.refs ?? []).map(refLabel).join(' ')}`.toLowerCase().includes(term)))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const hubs = cards.filter((c) => degree(c.id) >= HUB_AT);
    const structures = store.all('structures').filter((s) => !term || `${s.title} ${s.body}`.toLowerCase().includes(term));
    $('cardResults').innerHTML = `
      ${structures.length ? `<h3>Structure notes</h3>${structures.map((s) => `<a class="crow struct" href="#structure/${encodeURIComponent(s.id)}"><span class="ctitle">${esc(s.title)}</span><span class="soft small">${(s.cardIds ?? []).length} cards</span></a>`).join('')}` : ''}
      ${hubs.length ? `<h3>Hubs</h3>${hubs.map(cardRow).join('')}` : ''}
      <h3>${term ? `${cards.length} matching` : 'All cards'}</h3>
      ${cards.length ? cards.map(cardRow).join('') : `<p class="soft">${term ? 'Nothing matches.' : 'No cards yet. After a reading, tap “Make an idea card” to turn what stood out into one idea in your own words.'}</p>`}`;
  };
  const tags = tagIndex();
  page().innerHTML = `
    <header class="phead row between"><h1>Cards</h1><div class="row"><a class="btn" href="#new-card">New card</a>${due ? `<a class="btn" href="#review">Review ${due} ${due === 1 ? 'verse' : 'verses'}</a>` : ''}</div></header>
    <input id="cardQ" type="search" placeholder="Search your cards, or #tag" value="${esc(q0)}" autocomplete="off">
    ${tags.length ? `<div class="chips tagidx">${tags.map(([t, n]) => `<button class="chip" data-tag="${esc(t)}">#${esc(t)} <span class="soft">${n}</span></button>`).join('')}</div>` : ''}
    <div id="cardResults"></div>`;
  draw(q0);
  page().oninput = (e) => { if (e.target.id === 'cardQ') draw(e.target.value); };
  page().onclick = (e) => { const b = e.target.closest('[data-tag]'); if (b) { $('cardQ').value = `#${b.dataset.tag}`; draw($('cardQ').value); } };
}

async function renderCard([id]) {
  const c = store.get('cards', id); if (!c) return go('#cards');
  const links = linksOf(id); const d = links.length;
  const entry = c.entryId ? store.get('entries', c.entryId) : null;
  const inStruct = store.all('structures').filter((s) => (s.cardIds ?? []).includes(id));
  page().innerHTML = `
    <p><a href="#cards" class="back">← Cards</a></p>
    <article class="cardview" style="--c:${groupOf(parseRef((c.refs ?? [])[0] ?? 'MRK 1').book).color}">
      <h1 class="claim">${d >= HUB_AT ? '<span class="hub">★</span> ' : ''}${esc(c.title)}</h1>
      ${c.body ? `<div class="cbody">${esc(c.body).replace(/\n/g, '<br>')}</div>` : ''}
      <div id="cVerses"></div>
      <p class="soft small">${(c.tags ?? []).map((t) => `<a href="#cards/${encodeURIComponent(`#${t}`)}">#${esc(t)}</a>`).join(' ')}
        ${entry ? ` · from <a href="#book/${parseRef(entry.ref).book}">${esc(entry.label ?? entry.ref)}</a>, ${esc(fmtDate(entry.date))}` : ''}</p>
      <p class="row"><a class="btn" href="#edit-card/${encodeURIComponent(id)}">Edit</a><button class="ghost" id="delCard">Delete</button></p>
    </article>
    ${d >= HUB_AT && !inStruct.length ? `<section class="card pad hubcall"><p><b>This card is becoming a hub.</b> ${d} cards connect to it. What do they say together?</p><a class="btn primary-btn" href="#new-structure/${encodeURIComponent(id)}">Write a structure note</a></section>` : ''}
    ${inStruct.length ? `<p class="soft small">Part of ${inStruct.map((s) => `<a href="#structure/${encodeURIComponent(s.id)}">${esc(s.title)}</a>`).join(', ')}</p>` : ''}
    <section><h3>Connected</h3>
      ${links.length ? links.map(({ link, other }) => `<div class="linkrow"><a class="mini" href="${cardLink(other)}"><b>${esc(other.title)}</b>${link.why ? `<span class="soft small">${esc(link.why)}</span>` : ''}</a><button class="x" data-unlink="${esc(link.id)}" aria-label="Remove link">×</button></div>`).join('') : '<p class="soft small">No connections yet.</p>'}
    </section>
    <section><h3>Might connect</h3><div id="sugg"><p class="soft small">Looking…</p></div>
      <details class="deep"><summary>Link another card</summary><input id="linkQ" type="search" placeholder="Search cards" autocomplete="off"><div id="linkRes"></div></details>
    </section>`;
  // verses with text
  const vs = await Promise.all((c.refs ?? []).map(async (r) => `<blockquote><span>${esc(await verseText(r))}</span><cite>${esc(refLabel(r))}</cite></blockquote>`));
  if ($('cVerses')) $('cVerses').innerHTML = vs.join('');
  const sug = await suggest(c, 4);
  if ($('sugg')) $('sugg').innerHTML = sug.length ? sug.map(({ card, why }) => linkOffer(card, why)).join('')
    : `<p class="soft small">${store.all('cards').length < 3 ? 'Suggestions appear once you have a few more cards.' : 'Nothing obvious. Search below if you see a connection.'}</p>`;

  page().oninput = (e) => {
    if (e.target.id !== 'linkQ') return;
    const q = e.target.value.trim().toLowerCase(); const linked = new Set(links.map((x) => x.other.id));
    $('linkRes').innerHTML = q ? store.all('cards').filter((o) => o.id !== id && !linked.has(o.id) && o.title.toLowerCase().includes(q)).slice(0, 8).map((o) => linkOffer(o, '')).join('') : '';
  };
  page().onclick = (e) => {
    if (e.target.id === 'delCard') {
      if (!e.target.dataset.sure) { e.target.dataset.sure = '1'; e.target.textContent = 'Tap again to delete'; return; }
      links.forEach(({ link }) => store.remove('links', link.id));
      store.remove('cards', id); toast('Card deleted.'); return go('#cards');
    }
    const un = e.target.closest('[data-unlink]');
    if (un) { store.remove('links', un.dataset.unlink); return renderCard([id]); }
    const start = e.target.closest('[data-offer]');
    if (start) { const box = start.closest('.offer'); box.querySelector('.why').hidden = false; box.querySelector('input').focus(); start.hidden = true; return; }
    const save = e.target.closest('[data-link]');
    if (save) {
      const other = save.dataset.link; const why = save.closest('.offer').querySelector('input').value.trim();
      store.put('links', { id: linkId(id, other), a: id, b: other, why });
      celebrate();
      if (degree(id) === HUB_AT || degree(other) === HUB_AT) toast('A hub is forming. Four cards connect here.');
      renderCard([id]);
    }
  };
}

function linkOffer(card, why) {
  return `<div class="offer"><div class="row between"><a class="mini" href="${cardLink(card)}"><b>${esc(card.title)}</b>${why ? `<span class="soft small">${esc(why)}</span>` : ''}</a><button class="ghost sm" data-offer>Link</button></div>
    <div class="why" hidden><input placeholder="Why do they connect? (optional, one line)"><button class="btn sm" data-link="${esc(card.id)}">Save link</button></div></div>`;
}

async function renderCardEditor(id, entryId, reviewWeek = null) {
  const editing = id ? store.get('cards', id) : null;
  if (id && !editing) return go('#cards');
  const entry = editing?.entryId ? store.get('entries', editing.entryId)
    : entryId ? store.get('entries', entryId) : null;
  const ctxRef = entry ? parseRef(entry.ref) : null;
  const refs = editing?.refs ?? (entry?.verses?.length ? entry.verses : ctxRef ? [`${ctxRef.book} ${ctxRef.chapter}`] : []);
  const title = editing?.title ?? (entry?.line && entry.line.length <= 90 ? entry.line : '');
  const body = editing?.body ?? (entry && !(entry.line && entry.line.length <= 90) ? [entry.line, entry.o].filter(Boolean).join('\n\n') : (entry?.o ?? ''));
  page().innerHTML = `
    <p><a href="${editing ? cardLink(editing) : '#cards'}" class="back">← ${editing ? 'Card' : 'Cards'}</a></p>
    <header class="phead"><h1>${editing ? 'Edit card' : 'New idea card'}</h1>
      ${entry && !editing ? `<p class="soft">From ${esc(entry.label ?? entry.ref)}${entry.line ? `: “${esc(entry.line)}”` : ''}</p>` : '<p class="soft">One idea, in your own words.</p>'}</header>
    <form id="cardForm" class="card pad">
      <label class="lbl" for="c-title">The idea, as a claim</label>
      <input id="c-title" class="claim-in" required placeholder="e.g. Jesus wins by losing" value="${esc(title)}">
      <label class="lbl" for="c-body">In your own words <span class="soft">(optional)</span></label>
      <textarea id="c-body" placeholder="Why it's true, what it changes, a question it raises…">${esc(body)}</textarea>
      <label class="lbl">Verses</label>
      <div class="chips" id="c-refs"></div>
      <div class="row"><input id="c-addref" placeholder="Add a verse: 8:29, Rom 8:28" autocomplete="off"><button class="ghost" type="button" id="c-add">Add</button></div>
      <label class="lbl" for="c-tags">Tags <span class="soft">(optional)</span></label>
      <input id="c-tags" placeholder="prayer, suffering" value="${esc((editing?.tags ?? []).join(', '))}" autocomplete="off">
      <div class="chips" id="c-tagsugg">${tagIndex().slice(0, 12).map(([t]) => `<button type="button" class="chip" data-addtag="${esc(t)}">#${esc(t)}</button>`).join('')}</div>
      <p class="err" id="c-err"></p>
      <button class="primary" type="submit">${editing ? 'Save' : 'Save card'}</button>
    </form>`;
  const list = [...refs];
  const drawRefs = () => { $('c-refs').innerHTML = list.map((r, i) => `<button type="button" class="chip" data-rm="${i}">${esc(refLabel(r))} ×</button>`).join('') || '<span class="soft small">No verse yet.</span>'; };
  drawRefs();
  const add = () => {
    const r = parseUserRef($('c-addref').value, ctxRef?.book, ctxRef?.chapter);
    if (!r) { $('c-err').textContent = 'Couldn’t read that verse. Try “8:29” or “Romans 8:28”.'; return; }
    if (!list.includes(r)) list.push(r);
    $('c-addref').value = ''; $('c-err').textContent = ''; drawRefs();
  };
  page().onclick = (e) => {
    if (e.target.id === 'c-add') return add();
    const rm = e.target.closest('[data-rm]'); if (rm) { list.splice(Number(rm.dataset.rm), 1); return drawRefs(); }
    const t = e.target.closest('[data-addtag]');
    if (t) { const cur = parseTags($('c-tags').value); if (!cur.includes(t.dataset.addtag)) $('c-tags').value = [...cur, t.dataset.addtag].join(', '); }
  };
  $('c-addref').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  page().onsubmit = (e) => {
    e.preventDefault();
    const t = $('c-title').value.trim(); if (!t) return;
    const rec = store.put('cards', { ...(editing ?? {}), title: t, body: $('c-body').value.trim(), refs: list, tags: parseTags($('c-tags').value), entryId: editing?.entryId ?? entry?.id ?? null });
    if (reviewWeek) { store.put('reviews', { id: reviewWeek, cardId: rec.id }); toast('Weekly review done.'); }
    celebrate();
    go(cardLink(rec));
  };
}

// ---------- structure notes ----------

function renderStructure([id]) {
  const s = store.get('structures', id); if (!s) return go('#cards');
  const cards = (s.cardIds ?? []).map((cid) => store.get('cards', cid)).filter(Boolean);
  page().innerHTML = `
    <p><a href="#cards" class="back">← Cards</a></p>
    <article class="cardview struct"><p class="soft small">Structure note</p><h1 class="claim">${esc(s.title)}</h1>
      <div class="cbody serifbody">${esc(s.body ?? '').replace(/\n/g, '<br>')}</div>
      <p class="row"><a class="btn" href="#edit-structure/${encodeURIComponent(id)}">Edit</a></p></article>
    <section><h3>Built from ${cards.length} cards</h3>${cards.map(cardRow).join('')}</section>`;
}

function renderStructureEditor(id, hubId) {
  const editing = id ? store.get('structures', id) : null;
  const seed = new Set(editing?.cardIds ?? []);
  if (hubId) { seed.add(hubId); linksOf(hubId).forEach(({ other }) => seed.add(other.id)); }
  const near = new Set(seed);
  for (const cid of seed) linksOf(cid).forEach(({ other }) => near.add(other.id));
  const pool = [...near].map((cid) => store.get('cards', cid)).filter(Boolean);
  const hub = hubId ? store.get('cards', hubId) : null;
  page().innerHTML = `
    <p><a href="${hub ? cardLink(hub) : '#cards'}" class="back">← Back</a></p>
    <header class="phead"><h1>${editing ? 'Edit structure note' : 'Structure note'}</h1>
      <p class="soft">These cards keep connecting. Say what they add up to: a short essay in your own words, built from your own reading.</p></header>
    <form class="card pad" id="stForm">
      <label class="lbl" for="st-title">Title</label>
      <input id="st-title" required placeholder="e.g. What I've learned about suffering" value="${esc(editing?.title ?? '')}">
      <label class="lbl">Cards it draws on</label>
      <div class="checks">${pool.map((c) => `<label class="radio"><input type="checkbox" value="${esc(c.id)}" ${seed.has(c.id) ? 'checked' : ''}><span><b>${esc(c.title)}</b> <span class="soft small">${esc((c.refs ?? []).map(refLabel).join(', '))}</span></span></label>`).join('')}</div>
      <label class="lbl" for="st-body">What they say together</label>
      <textarea id="st-body" class="serif tall" placeholder="Start with the thread you see. Then walk through how each card adds to it.">${esc(editing?.body ?? '')}</textarea>
      <button class="primary" type="submit">Save</button>
    </form>`;
  page().onsubmit = (e) => {
    e.preventDefault();
    const cardIds = [...page().querySelectorAll('.checks input:checked')].map((x) => x.value);
    const rec = store.put('structures', { ...(editing ?? {}), title: $('st-title').value.trim(), body: $('st-body').value.trim(), cardIds });
    celebrate();
    go(`#structure/${encodeURIComponent(rec.id)}`);
  };
}

// ---------- key-verse review ----------

function renderReview() {
  const queue = dueVerses();
  const next = () => {
    const d = queue.shift();
    if (!d) {
      page().innerHTML = `<p><a href="#shelf" class="back">← Shelf</a></p><section class="center-box"><h1>All caught up.</h1><p class="soft">Your key verses will come back for review over the coming weeks.</p><a class="btn" href="#shelf">Back to the shelf</a></section>`;
      return;
    }
    const b = bound(d.id); const book = ctx.byId[d.id];
    page().innerHTML = `
      <p><a href="#shelf" class="back">← Shelf</a></p>
      <section class="flash-card" style="--c:${groupOf(d.id).color}">
        <p class="soft small">${esc(book.name)} · ${queue.length + 1} left</p>
        <h1>${esc(refLabel(b.keyRef))}</h1>
        <p class="soft">Say it to yourself, then check.</p>
        <button class="primary" id="reveal">Show the verse</button>
        <div id="ans" hidden><blockquote><span>${esc(b.keyText)}</span></blockquote>
          <p class="soft small">Why you chose ${esc(book.name)}: ${esc(b.summary)}</p>
          <div class="row center"><button class="ghost" data-grade="0">Not yet</button><button class="primary-btn btn" data-grade="1">Got it</button></div></div>
      </section>`;
    page().onclick = (e) => {
      if (e.target.id === 'reveal') { $('ans').hidden = false; e.target.hidden = true; return; }
      const g = e.target.closest('[data-grade]'); if (!g) return;
      const step = g.dataset.grade === '1' ? Math.min(d.step + 1, SR.length - 1) : 0;
      const due = new Date(); due.setDate(due.getDate() + SR[step]);
      store.put('deck', { ...d, step, due: dateKey(due) });
      next();
    };
  };
  next();
}

// ---------- the printable notebook ----------

function renderPrint() {
  const books = planBooks().filter((b) => bookProgress(b.id).entries.length || bound(b.id));
  const all = store.all('cards');
  const body = books.map((b) => {
    const p = bookProgress(b.id); const bd = bound(b.id);
    const cards = all.filter((c) => (c.refs ?? []).some((r) => parseRef(r).book === b.id));
    return `<section class="nb-book"><h2>${esc(b.name)}</h2>
      ${bd ? `<p class="big">${esc(bd.summary)}</p>${bd.keyRef ? `<blockquote><span>${esc(bd.keyText ?? '')}</span><cite>${esc(refLabel(bd.keyRef))}</cite></blockquote>` : ''}` : ''}
      ${p.entries.filter(wrote).map((e) => `<div class="nb-entry"><h4>${esc(e.label ?? e.ref)} <span class="soft">· ${esc(fmtDate(e.date))}</span></h4>${e.line ? `<p class="one">${esc(e.line)}</p>` : ''}${SOAP.filter((k) => e[k]).map((k) => `<p class="soapline"><i>${k.toUpperCase()}</i>${esc(e[k])}</p>`).join('')}</div>`).join('')}
      ${cards.length ? `<h3>Idea cards</h3>${cards.map((c) => `<div class="nb-card"><b>${esc(c.title)}</b>${c.body ? `<p>${esc(c.body)}</p>` : ''}<p class="soft small">${esc((c.refs ?? []).map(refLabel).join(', '))}</p></div>`).join('')}` : ''}
    </section>`;
  }).join('');
  const structs = store.all('structures');
  page().innerHTML = `
    <p class="noprint"><a href="#shelf" class="back">← Shelf</a> <button class="ghost" id="printBtn">Print or save as PDF</button></p>
    <header class="phead"><h1>My New Testament notebook</h1><p class="soft">${esc(new Date().toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }))}</p></header>
    ${body || '<p class="soft">Your notebook fills in as you read and write.</p>'}
    ${structs.length ? `<section class="nb-book"><h2>Structure notes</h2>${structs.map((s) => `<div class="nb-entry"><h4>${esc(s.title)}</h4><p>${esc(s.body ?? '').replace(/\n/g, '<br>')}</p></div>`).join('')}</section>` : ''}`;
  page().onclick = (e) => { if (e.target.id === 'printBtn') window.print(); };
}

// ---------- weekly review ----------

function renderWeekReview() {
  const p = pendingReview();
  if (!p) {
    page().innerHTML = `<p><a href="#shelf" class="back">← Shelf</a></p><section class="center-box"><h1>Nothing to review</h1>
      <p class="soft">Each Sunday, last week's lines wait here. It needs at least two days with something written.</p><a class="btn" href="#today">Back to today</a></section>`;
    return;
  }
  const start = fromDateKey(p.week); const end = new Date(start); end.setDate(start.getDate() + 6);
  const span = `${start.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${end.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  page().innerHTML = `
    <p><a href="#today" class="back">← Today</a></p>
    <header class="phead"><h1>Last week</h1><p class="soft">${esc(span)} · ${p.entries.length} days written. Which line is worth keeping as an idea?</p></header>
    <form id="weekForm">
      <div class="radios">${p.entries.map((e, i) => `<label class="radio"><input type="radio" name="pick" value="${esc(e.id)}" ${i === 0 ? 'checked' : ''}>
        <span><span class="soft small">${esc(e.label ?? e.ref)} · ${esc(fromDateKey(e.date).toLocaleDateString(undefined, { weekday: 'short' }))}</span><br>
        <span class="one-inline">${esc(e.line || e.o || e.a || e.s || '')}</span></span></label>`).join('')}</div>
      <p class="row"><button class="primary-btn btn" type="submit">Make it a card</button><button class="ghost" type="button" id="skipWeek">Skip this week</button></p>
    </form>`;
  page().onsubmit = (e) => {
    e.preventDefault();
    const id = page().querySelector('input[name=pick]:checked')?.value;
    if (id) go(`#new-card/${encodeURIComponent(id)}/week/${p.week}`);
  };
  page().onclick = (e) => {
    if (e.target.id === 'skipWeek') { store.put('reviews', { id: p.week, skipped: true }); toast('Skipped. See you next Sunday.'); go('#today'); }
  };
}
