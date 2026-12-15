// Daily Reading: boot, routing and the Today screen. The other screens
// (shelf, map…) live in pages.js. Content comes from data.js, your data
// from store.js, and sync.js keeps devices in step.

import { $, esc, dateKey, fromDateKey, timeAgo, debounce } from './util.js';
import { parseRef, formatRef, inRange, bibleAppUrl } from './refs.js';
import { data, prefetchBooks } from './data.js';
import { store } from './store.js';
import { sync } from './sync.js';
import { ctx, toast, celebrate } from './ui.js';
import { renderVine } from './vine.js';
import { relatedToPassage } from './graph.js';
import { isComplete, bound, setBooks, wrote } from './progress.js';
import { renderPage, PAGE_ROUTES } from './pages.js';
import { pendingReview } from './weekly.js';

const FIELDS = ['line', 's', 'o', 'a', 'p'];
const SOAP = ['s', 'o', 'a', 'p'];

const ui = {
  idx: 0,            // plan reading shown on screen
  mode: 'ask',       // 'ask' (reading + notes) or 'done' (finished for today)
  ref: null, notes: [], verses: [], renderSeq: 0, lastEntryId: null,
  chapter: null,     // the loaded chapter, for re-rendering
  from: 1,           // first verse not yet read (after a short day)
  short: false,      // reading just the next section today
  cutAt: null,       // last verse of today's short section
  unfurl: null,      // entry whose new leaf grows in on the done screen
};

// ---------- boot ----------

async function boot() {
  registerServiceWorker();
  const linked = sync.takeLinkFromHash();
  [ctx.books, ctx.plans] = await Promise.all([data.books(), data.planIndex()]);
  ctx.byId = Object.fromEntries(ctx.books.map((b) => [b.id, b]));
  setBooks(ctx.byId);
  // a paragraph a day is now the default; move over once from the older section/chapter plans
  if (!store.seen('plan:paragraphs') && ctx.plans[0].id === 'navigators-5x5x5-paragraphs') {
    if (store.setting('plan', null) !== ctx.plans[0].id) store.setSetting('plan', ctx.plans[0].id);
    store.markSeen('plan:paragraphs');
  }
  await loadPlan(store.setting('plan', ctx.plans[0].id));
  bindEvents();
  openToday();
  renderSync(sync.status());
  sync.onStatus(renderSync);
  store.onChange(onStoreChange);
  addEventListener('hashchange', route);
  route();
  sync.start();
  if (linked) toast('This device is now syncing.');
  celebrate();
  idle(() => prefetchBooks([...new Set(ctx.plan.readings.map((r) => parseRef(r).book))]));
}

async function loadPlan(id) {
  const meta = ctx.plans.find((p) => p.id === id) ?? ctx.plans[0];
  ctx.plan = { ...meta, ...(await data.plan(meta.file)) };
  await carryOverPlace();
  $('planSel').innerHTML = ctx.plans.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  $('planSel').value = ctx.plan.id;
  $('planDesc').textContent = ctx.plan.description;
  $('jumpSel').innerHTML = ctx.plan.readings.map((r, i) => `<option value="${i}">Day ${i + 1} · ${esc(formatRef(r, ctx.byId))}</option>`).join('');
}

// ---------- routing ----------

/** #today (default), or one of the page routes in pages.js. */
function renderNavDots() {
  const a = document.querySelector('.tabs a[data-tab="shelf"]');
  if (a) a.classList.toggle('dot-on', !!pendingReview());
}

function route() {
  renderNavDots();
  const [name, ...rest] = location.hash.replace(/^#/, '').split('/');
  const page = PAGE_ROUTES.includes(name) ? name : 'today';
  for (const a of document.querySelectorAll('.tabs a')) {
    const tab = a.dataset.tab;
    a.setAttribute('aria-current', String(tab === page || (tab === 'shelf' && ['book', 'bind', 'print', 'review', 'week', 'card', 'new-card', 'edit-card', 'structure', 'new-structure', 'cards'].includes(page))));
  }
  $('view-today').hidden = page !== 'today';
  $('view-page').hidden = page === 'today';
  if (page === 'today') { if (ui.mode === 'done') renderDoneExtras(); return; }
  scrollTo(0, 0);
  renderPage(page, rest.map(decodeURIComponent), { todayEntry: () => store.get('entries', ui.lastEntryId) ?? todaysEntry() });
}

/**
 * Starting a plan that's a re-cut of another (e.g. the section-a-day version
 * of 5x5x5): begin where you were in the original instead of at day 1.
 */
async function carryOverPlace() {
  const p = ctx.plan; const root = p.basedOn ?? p.id;
  const progress = store.snapshot().progress ?? {};
  if (progress[p.id]) return;
  // the related plan (same base) you used most recently: chapters, sections or paragraphs
  const from = ctx.plans.filter((x) => x.id !== p.id && (x.id === root || x.basedOn === root) && progress[x.id])
    .sort((x, y) => (progress[y.id].updatedAt ?? 0) - (progress[x.id].updatedAt ?? 0))[0];
  if (!from) return;
  const other = await data.plan(from.file);
  const op = store.pos(from.id) % other.readings.length;
  const at = parseRef(other.readings[op]);
  const res = store.resume(from.id);
  const verse = res && res.idx === op ? res.from : (at.from ?? 1);
  const i = p.readings.findIndex((r) => { const x = parseRef(r); return x.book === at.book && x.chapter === at.chapter && (x.to ?? 999) >= verse; });
  if (i > 0) store.setPos(p.id, i);
}

const planLen = () => ctx.plan.readings.length;
const pos = () => store.pos(ctx.plan.id) % planLen();
const draftKey = (i) => `${ctx.plan.id}|${i}`;
const todaysEntry = () => store.readOn().filter((e) => e.planId === ctx.plan.id).pop();

/** Decide what to show when the app opens or the day changes. */
function openToday() {
  const done = todaysEntry();
  if (done) { ui.lastEntryId = done.id; show(done.idx ?? pos(), 'done'); } else show(pos(), 'ask');
}

// ---------- rendering ----------

async function show(idx, mode) {
  ui.idx = idx; ui.mode = mode;
  const seq = ++ui.renderSeq;
  const ref = parseRef(ctx.plan.readings[idx]);
  ui.ref = ref;
  const book = ctx.byId[ref.book];

  $('date').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  $('ref').textContent = formatRef(ref, ctx.byId);
  $('count').textContent = `${ctx.byId[ref.book].name} · chapter ${ref.chapter} of ${ctx.byId[ref.book].chapters}`;
  $('doneBtn').textContent = `Done with ${formatRef(ref, ctx.byId)}`;
  $('jumpSel').value = String(pos());
  renderWeek(); renderHistory(); renderMode(); renderTranslation();

  const [chapter, notes, guide] = await Promise.all([
    data.chapter(ref.book, ref.chapter).catch(() => null), data.notes(ref.book), data.guide(ref.book),
  ]);
  if (seq !== ui.renderSeq) return; // a newer render started while loading
  ui.chapter = chapter;
  const res = store.resume(ctx.plan.id);
  ui.from = res && res.idx === idx && mode === 'ask' ? res.from : 1;
  ui.short = false;
  renderScripture(chapter, ref);
  renderShort();
  if (ui.from > 1) requestAnimationFrame(() => $('text').querySelector(`.v[data-v="${ui.from}"]`)?.scrollIntoView({ block: 'center' }));
  renderIntro(book, ref, guide);
  const g = guide?.chapters?.[String(ref.chapter)];
  const lastVerse = book.verses?.[ref.chapter - 1];
  const firstPart = ref.from == null || ref.from === 1;
  const lastPart = ref.to == null || !lastVerse || ref.to >= lastVerse;
  // A section plan splits chapters: orient at the chapter's start, explain at its end.
  $('context').hidden = !g?.context || !firstPart;
  $('context').textContent = g?.context ?? '';
  renderExplain(lastPart ? g : null);
  ui.notes = (notes?.[String(ref.chapter)] ?? []).filter(([v]) => v === 0 || inRange(ref, v));
  renderCommentary();
  markVerses();
  renderEchoes();
}

/** The short-day switch and the "picking up where you left off" note. */
function renderShort() {
  const name = ctx.byId[ui.ref.book].name;
  $('resumeNote').hidden = ui.from <= 1 || ui.mode !== 'ask';
  $('resumeNote').textContent = `Picking up at verse ${ui.from}. Verses before it are dimmed.`;
  $('shortRow').hidden = ui.mode !== 'ask' || store.setting('translation', 'bsb') !== 'bsb' || ui.ref.from != null;
  $('shortBtn').textContent = ui.short ? 'Read the whole chapter instead' : 'Short on time? Read just the next section';
  $('doneBtn').textContent = ui.short
    ? `Done for today · ${name} ${ui.ref.chapter}:${ui.from}–${ui.cutAt}`
    : `Done with ${formatRef(ui.ref, ctx.byId)}`;
}

function renderMode() {
  const done = ui.mode === 'done';
  $('ask').hidden = done; $('after').hidden = !done;
  if (done) renderDoneExtras(); else loadDraft();
}

/** The "That's today" card: the vine, next reading, binding a finished book, looking back. */
function renderDoneExtras() {
  // the newest leaf unfurls once, right after you finish; after that it's just there
  const grow = ui.unfurl; ui.unfurl = null;
  renderVine($('vineStrip'), { height: 210, unfurl: grow, tappable: false });
  const nextLabel = formatRef(ctx.plan.readings[pos()], ctx.byId);
  $('moreBtn').textContent = ui.ref?.from != null ? `Keep going · ${nextLabel}` : 'Read the next one anyway';
  $('moreBtn').classList.toggle('primary-btn', ui.ref?.from != null);
  $('moreBtn').classList.toggle('btn', ui.ref?.from != null);
  const res = store.resume(ctx.plan.id);
  $('nextLine').textContent = res && res.idx === pos()
    ? `Next time: ${formatRef(ctx.plan.readings[pos()], ctx.byId)}, from verse ${res.from}`
    : `Tomorrow: ${formatRef(ctx.plan.readings[pos()], ctx.byId)}`;
  const e = store.get('entries', ui.lastEntryId) ?? todaysEntry();
  const wk = pendingReview();
  $('weekCall').hidden = !wk;
  if (wk) $('weekCall').innerHTML = `<p><b>Last week:</b> you wrote on ${wk.entries.length} days. Star the one that mattered most.</p><a class="btn" href="#week">Look back</a>`;
  const book = e ? ctx.byId[parseRef(e.ref).book] : null;
  const call = $('bindCall');
  if (book && isComplete(book) && !bound(book.id)) {
    call.hidden = false;
    call.innerHTML = `<p><b>You've read all of ${esc(book.name)}.</b> Bind it: say what the book is about in your own words, and pick its key verse.</p><a class="btn primary-btn" href="#bind/${book.id}">Bind ${esc(book.name)}</a>`;
  } else call.hidden = true;
}

/** Where a short day should stop: the end of the next section, at least five verses in. */
function sectionEnd(chapter, from) {
  let verse = 0; let last = 0; let pastStart = false; let started = 0;
  for (const block of chapter) {
    if (block.k === 'h') { if (pastStart && verse - started >= 4) return verse; continue; }
    for (const [v] of block.s) { if (v) { verse = v; last = v; if (!pastStart && v >= from) { pastStart = true; started = v; } } }
  }
  if (!pastStart) return last;
  return Math.min(last, Math.max(started + 9, from + 9));
}

function renderScripture(chapter, ref) {
  if (!chapter) { $('text').innerHTML = '<p class="soft">Couldn’t load the text. Check your connection, or use ESV or NLT above.</p>'; return; }
  ui.cutAt = ui.short ? sectionEnd(chapter, ui.from) : null;
  let verse = 0; const out = []; let pendingHead = null; let cutShown = false;
  for (const block of chapter) {
    if (block.k === 'h') { pendingHead = (pendingHead ? `${pendingHead}<br>` : '') + esc(block.t); continue; }
    const segs = [];
    for (const [v, t] of block.s) {
      if (v) verse = v;
      if (!inRange(ref, verse)) continue;
      if (ui.cutAt && verse > ui.cutAt) {
        if (!cutShown) { cutShown = true; if (segs.length) { out.push(block.k === 'q' ? `<div class="q">${segs.join('')}</div>` : `<p>${segs.join('')}</p>`); segs.length = 0; } out.push(`<div class="cut">That's today's section. The rest of the chapter waits for next time.</div>`); }
        continue;
      }
      const past = verse < ui.from ? ' past' : '';
      segs.push(`${v ? `<sup>${v}</sup>` : ''}<span class="v${past}" data-v="${verse}">${esc(t)}</span>`);
    }
    if (cutShown && !segs.length) continue;
    if (!segs.length) continue;
    if (pendingHead) { out.push(`<h5>${pendingHead}</h5>`); pendingHead = null; }
    out.push(block.k === 'q' ? `<div class="q">${segs.join('')}</div>` : `<p>${segs.join('')}</p>`);
  }
  $('text').innerHTML = out.join('');
}

function renderIntro(book, ref, guide) {
  const firstOfBook = ref.chapter === 1 && (ref.from == null || ref.from === 1);
  const box = $('intro');
  box.hidden = false; box.open = false; $('tiBox').open = false;
  $('tiBody').innerHTML = '';
  if (guide?.walk) {
    const words = guide.walk.reduce((n, [, t]) => n + t.split(' ').length, 0);
    const mins = Math.max(1, Math.round(words / 220));
    $('introSum').textContent = firstOfBook ? `New book: ${book.name} · ${mins}-minute walk-through` : `About ${book.name}`;
    $('introBody').innerHTML =
      `<p class="big">${esc(guide.idea)}</p>` +
      `<h3>Walk-through <span class="soft" style="font-weight:400">· about ${mins} min</span></h3>` +
      guide.walk.map(([h, t]) => `<p><b>${esc(h)}.</b> ${esc(t)}</p>`).join('') +
      `<h3>Background</h3><p>${esc(guide.who)}</p>` +
      `<h3>Watch for</h3><ul>${guide.watch.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>`;
  } else {
    $('introSum').textContent = firstOfBook ? `New book: ${book.name}` : `About ${book.name}`;
    $('introBody').innerHTML = '';
  }
}

async function loadTyndaleIntro() {
  const blocks = await data.intro(ui.ref.book);
  const tag = { h: 'h3', s: 'h5', l: 'p class="li"', p: 'p' };
  $('tiBody').innerHTML = blocks?.length
    ? blocks.map(([t, x]) => `<${tag[t]}>${esc(x)}</${tag[t].split(' ')[0]}>`).join('')
    : '<p class="soft">Couldn’t load the introduction.</p>';
}

function renderExplain(g) {
  const ex = g?.explain; const notice = g?.notice;
  $('explain').hidden = !ex && !notice; $('explain').open = false;
  $('explainT').textContent = ex ? 'Explainer' : 'After you read';
  $('explainS').textContent = ex ? '· read after the chapter' : '· one thing worth noticing';
  $('explainBody').innerHTML = ex
    ? `<div class="ex"><p class="ex-title">${esc(ex.title)}</p>${ex.body.map((p) => `<p>${esc(p)}</p>`).join('')}</div>` : '';
  $('noticeWrap').hidden = !notice;
  $('notice').textContent = notice ?? '';
}

function renderCommentary() {
  $('comm').open = false;
  $('commN').textContent = ui.notes.length ? `· Tyndale study notes · ${ui.notes.length}` : '· none for this passage';
  $('commBody').innerHTML = ui.notes.map(([v, r, segs]) =>
    `<div class="cn" data-cv="${v}"><span class="r">${esc(r)}</span>${segs.map(([em, t]) => (em ? `<b>${esc(t)}</b>` : esc(t))).join('')}</div>`).join('');
}

/** Earlier reflections connected to this passage, folded away until you open it. */
async function renderEchoes() {
  const ref = ui.ref; const seq = ui.renderSeq;
  const list = await relatedToPassage(ref, dateKey());
  if (seq !== ui.renderSeq) return;
  $('echo').hidden = !list.length; $('echo').open = false;
  $('echoN').textContent = list.length ? `· ${list.length} earlier ${list.length === 1 ? 'day' : 'days'}` : '';
  $('echoBody').innerHTML = list.map(({ e, why }) =>
    `<a class="mini" href="#book/${encodeURIComponent(parseRef(e.ref).book)}"><b>${esc(e.label ?? e.ref)}</b>${e.line ? `<span>${esc(e.line)}</span>` : ''}<span class="soft small">${esc(why)}</span></a>`).join('');
}

/** Underline verse numbers that have a study note; highlight pinned verses. */
function markVerses() {
  const withNotes = new Set(ui.notes.map(([v]) => v));
  for (const sup of $('text').querySelectorAll('sup')) sup.classList.toggle('has', withNotes.has(Number(sup.textContent)));
  const pinned = new Set(ui.verses);
  for (const s of $('text').querySelectorAll('.v')) s.classList.toggle('pick', pinned.has(Number(s.dataset.v)));
}

function renderTranslation() {
  const tr = store.setting('translation', 'bsb');
  for (const b of document.querySelectorAll('.seg button')) b.setAttribute('aria-pressed', String(b.dataset.tr === tr));
  const out = tr !== 'bsb';
  $('text').hidden = out; $('textSrc').hidden = out; $('outBox').hidden = !out;
  if (out && ui.ref) {
    $('outGo').href = bibleAppUrl(ui.ref, tr);
    $('outGo').textContent = `Open ${formatRef(ui.ref, ctx.byId)} in ${tr.toUpperCase()} ↗`;
  }
  $('f-s').placeholder = out ? `Type or paste the verse from the ${tr.toUpperCase()}…` : 'Pinned verses appear here, or type one.';
}

function renderWeek() {
  const now = new Date(); const start = new Date(now); start.setDate(now.getDate() - now.getDay()); // weeks start Sunday
  const days = new Set(store.entries().map((e) => e.date));
  let html = ''; let n = 0;
  for (let k = 0; k < 7; k++) {
    const d = new Date(start); d.setDate(start.getDate() + k);
    const key = dateKey(d); const on = days.has(key); if (on) n++;
    html += `<div class="day${key === dateKey() ? ' today' : ''}"><span class="dot${on ? ' on' : ''}"></span>${'SMTWTFS'[k]}</div>`;
  }
  $('week').innerHTML = html;
  const goal = ctx.plan.daysPerWeek ?? 7;
  // no target to fall short of: just what you've done, counted up
  $('weekN').textContent = n >= goal ? `${n} days this week. That's a full week.` : n ? `${n} ${n === 1 ? 'day' : 'days'} this week` : '';
}

function renderHistory() {
  const items = store.entries().slice(-100).reverse();
  $('log').innerHTML = items.length ? items.map((e) => {
    const when = fromDateKey(e.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    const lines = (e.line ? `<div class="n one">${esc(e.line)}</div>` : '') +
      SOAP.filter((k) => e[k]).map((k) => `<div class="n"><i>${k.toUpperCase()}</i>${esc(e[k])}</div>`).join('');
    return `<li><b>${esc(e.label ?? e.ref)}</b> <span class="soft">· ${esc(when)}</span>${lines}</li>`;
  }).join('') : '<li class="soft">Nothing yet. Your first reading will show up here.</li>';
}

function renderSync(s) {
  const cfg = sync.config();
  $('syncOff').hidden = !!cfg; $('syncOn').hidden = !cfg;
  const words = {
    off: 'Not set up · saved on this device only',
    syncing: 'Syncing…',
    ok: `Synced ${timeAgo(store.syncedAt())}`,
    offline: `Offline · saved on this device${store.needsPush() ? ', will sync when you’re back online' : ''}`,
    error: `Couldn’t sync · saved on this device. ${s.message ?? ''}`,
  };
  $('syncSum').textContent = cfg ? `· ${s.state === 'ok' ? 'on' : s.state}` : '· off';
  $('syncInfo').textContent = words[s.state] ?? '';
  $('status').textContent = s.state === 'offline' || s.state === 'error' ? words[s.state] : '';
}

// ---------- notes in progress ----------

function loadDraft() {
  const d = store.draft(draftKey(ui.idx)) ?? {};
  for (const k of FIELDS) {
    const t = $(`f-${k}`);
    if (document.activeElement !== t) { t.value = d[k] ?? ''; grow(t); }
  }
  ui.verses = Array.isArray(d.verses) ? d.verses : [];
  $('soapBox').open = SOAP.some((k) => d[k]);
  renderChips(); markVerses(); soapCount();
}
const saveDraft = debounce(() => {
  store.setDraft(draftKey(ui.idx), { ...Object.fromEntries(FIELDS.map((k) => [k, $(`f-${k}`).value])), verses: ui.verses });
}, 600);

function grow(t) {
  const min = t.classList.contains('one') ? 64 : 120;
  t.style.height = 'auto'; t.style.height = `${Math.max(min, t.scrollHeight + 2)}px`;
}
function soapCount() {
  const n = SOAP.filter((k) => $(`f-${k}`).value.trim()).length;
  $('soapN').textContent = n ? `· ${n} of 4 filled` : '· optional';
}

function renderChips() {
  const name = ctx.byId[ui.ref?.book]?.name ?? '';
  $('verseChips').innerHTML = ui.verses.map((v) =>
    `<button class="chip" data-unpin="${v}" aria-label="Unpin ${esc(name)} ${ui.ref.chapter}:${v}">${esc(name)} ${ui.ref.chapter}:${v} <span aria-hidden="true">×</span></button>`).join('');
}

/** Tap a verse: pin it (or unpin it). Pinned verses fill Scripture and connect days on the map. */
function toggleVerse(v) {
  const i = ui.verses.indexOf(v);
  if (i >= 0) ui.verses.splice(i, 1); else ui.verses.push(v);
  ui.verses.sort((a, b) => a - b);
  renderChips(); markVerses(); saveDraft();
  if (i < 0) {
    const has = ui.notes.some(([n]) => n === v);
    toast(`Pinned ${ui.ref.chapter}:${v}`, has ? { label: 'See note', run: () => openNote(v) } : null);
  }
}

function pinnedText() {
  const name = ctx.byId[ui.ref.book].name;
  return ui.verses.map((v) => {
    const words = [...$('text').querySelectorAll(`.v[data-v="${v}"]`)].map((p) => p.textContent).join(' ').replace(/\s+/g, ' ').trim();
    return `${name} ${ui.ref.chapter}:${v} — ${words}`;
  }).join('\n\n');
}

function finish() {
  saveDraft.flush?.();
  const fields = Object.fromEntries(FIELDS.map((k) => [k, $(`f-${k}`).value.trim()]).filter(([, v]) => v));
  if (!fields.s && ui.verses.length && store.setting('translation', 'bsb') === 'bsb') fields.s = pinnedText();
  const verses = ui.verses.map((v) => `${ui.ref.book} ${ui.ref.chapter}:${v}`);
  const name = ctx.byId[ui.ref.book].name;
  const last = ui.chapter ? sectionEnd(ui.chapter, 999) : null;
  const short = ui.short && ui.cutAt && ui.cutAt < last;
  const label = short ? `${name} ${ui.ref.chapter}:${ui.from}–${ui.cutAt}`
    : ui.from > 1 ? `${name} ${ui.ref.chapter}:${ui.from}–${last}` : formatRef(ctx.plan.readings[ui.idx], ctx.byId);
  const span = short ? [ui.from, ui.cutAt] : ui.from > 1 ? [ui.from, last] : null;
  const e = store.addEntry({ planId: ctx.plan.id, idx: ui.idx, ref: ctx.plan.readings[ui.idx], label, verses, ...(short ? { partial: true } : {}), ...(span ? { span } : {}), ...fields });
  ui.lastEntryId = e.id;
  if (wrote(e)) ui.unfurl = e.id;
  store.clearDraft(draftKey(ui.idx));
  if (short) store.setResume(ctx.plan.id, { idx: ui.idx, from: ui.cutAt + 1 });
  else store.setPos(ctx.plan.id, (ui.idx + 1) % planLen()); // also clears any resume point
  ui.mode = 'done'; ui.verses = [];
  renderWeek(); renderHistory(); renderMode(); markVerses();
  $('finish').scrollIntoView({ behavior: 'smooth', block: 'center' });
  celebrate();
}

// ---------- changes from other devices ----------

function onStoreChange(e) {
  renderNavDots();
  if (e.local) { renderSync(sync.status()); return; }
  renderWeek(); renderHistory(); renderTranslation();
  const typing = FIELDS.some((k) => document.activeElement === $(`f-${k}`));
  const hasDraft = !!store.draft(draftKey(ui.idx));
  if (todaysEntry() && ui.mode === 'ask' && !typing && !hasDraft) openToday();
  else if (ui.mode === 'ask' && ui.idx !== pos() && !typing && !hasDraft) show(pos(), 'ask');
  else if (ui.mode === 'ask') loadDraft();
  else renderDoneExtras();
  if (!$('view-page').hidden) route(); // refresh the open page with the new data
  celebrate();
}

// ---------- events ----------

function openNote(v) {
  $('comm').open = true;
  const el = [...$('commBody').querySelectorAll(`.cn[data-cv="${v}"]`)].pop();
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
}

function bindEvents() {
  for (const k of FIELDS) $(`f-${k}`).addEventListener('input', (e) => { grow(e.target); saveDraft(); if (k !== 'line') soapCount(); });
  $('doneBtn').addEventListener('click', finish);
  $('shortBtn').addEventListener('click', () => {
    ui.short = !ui.short;
    renderScripture(ui.chapter, ui.ref); markVerses(); renderShort();
  });
  $('moreBtn').addEventListener('click', () => { show(pos(), 'ask'); scrollTo({ top: 0, behavior: 'smooth' }); });
  $('verseChips').addEventListener('click', (e) => { const b = e.target.closest('[data-unpin]'); if (b) toggleVerse(Number(b.dataset.unpin)); });
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && ui.mode === 'ask' && !$('view-today').hidden) { e.preventDefault(); finish(); }
  });

  $('text').addEventListener('click', (e) => {
    if (ui.mode !== 'ask') return;
    const sup = e.target.closest('sup.has');
    if (sup) return openNote(Number(sup.textContent));
    const v = e.target.closest('.v');
    if (v) toggleVerse(Number(v.dataset.v));
  });

  for (const b of document.querySelectorAll('.seg button')) {
    b.addEventListener('click', () => { store.setSetting('translation', b.dataset.tr); renderTranslation(); if (ui.chapter) renderShort(); });
  }
  $('tiBox').addEventListener('toggle', () => { if ($('tiBox').open && !$('tiBody').innerHTML) loadTyndaleIntro(); });

  $('planSel').addEventListener('change', async (e) => {
    store.setSetting('plan', e.target.value);
    await loadPlan(e.target.value);
    openToday();
  });
  $('jumpBtn').addEventListener('click', () => {
    const i = Number($('jumpSel').value);
    store.setPos(ctx.plan.id, i);
    show(i, 'ask'); scrollTo({ top: 0, behavior: 'smooth' });
  });

  $('syncSave').addEventListener('click', async () => {
    try { await sync.connect($('syncUrl').value, $('syncKey').value); renderSync(sync.status()); }
    catch (err) { $('syncInfo').textContent = err.message; $('status').textContent = err.message; }
  });
  $('syncNow').addEventListener('click', () => sync.now());
  $('syncForget').addEventListener('click', () => { sync.forget(); renderSync(sync.status()); });
  $('syncLink').addEventListener('click', async () => {
    const link = sync.linkForAnotherDevice();
    try { await navigator.clipboard.writeText(link); $('linkOut').textContent = 'Link copied. Open it on your other device (it includes your key, so keep it private).'; }
    catch { $('linkOut').textContent = link; }
  });

  // A new day may have started while the app sat open in the background.
  let lastDay = dateKey();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || dateKey() === lastDay) return;
    lastDay = dateKey();
    const typing = FIELDS.some((k) => $(`f-${k}`).value.trim());
    if (ui.mode === 'done' || !typing) openToday();
  });
}

// ---------- platform ----------

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => { /* offline support unavailable */ }));
}

function idle(fn) { (window.requestIdleCallback ?? ((f) => setTimeout(f, 2500)))(fn); }

boot().catch((err) => {
  console.error(err);
  $('ref').textContent = 'Couldn’t start';
  $('count').textContent = 'Check your connection and reopen the app.';
});
