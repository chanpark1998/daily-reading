// Daily Reading: the page itself. Content comes from data.js, your data from
// store.js, and sync.js keeps devices in step.

import { $, esc, dateKey, fromDateKey, timeAgo, debounce } from './util.js';
import { parseRef, formatRef, inRange, bibleAppUrl } from './refs.js';
import { data, prefetchBooks } from './data.js';
import { store } from './store.js';
import { sync } from './sync.js';

const SOAP = ['s', 'o', 'a', 'p'];

const ui = {
  books: [], byId: {}, plans: [], plan: null,
  idx: 0,            // plan reading shown on screen
  mode: 'ask',       // 'ask' (reading + SOAP) or 'done' (finished for today)
  ref: null, notes: [], renderSeq: 0,
};

// ---------- boot ----------

async function boot() {
  registerServiceWorker();
  const linked = sync.takeLinkFromHash();
  [ui.books, ui.plans] = await Promise.all([data.books(), data.planIndex()]);
  ui.byId = Object.fromEntries(ui.books.map((b) => [b.id, b]));
  await loadPlan(store.setting('plan', ui.plans[0].id));
  bindEvents();
  openToday();
  renderSync(sync.status());
  sync.onStatus(renderSync);
  store.onChange(onStoreChange);
  sync.start();
  if (linked) toast('This device is now syncing.');
  idle(() => prefetchBooks([...new Set(ui.plan.readings.map((r) => parseRef(r).book))]));
}

async function loadPlan(id) {
  const meta = ui.plans.find((p) => p.id === id) ?? ui.plans[0];
  ui.plan = { ...meta, ...(await data.plan(meta.file)) };
  $('planSel').innerHTML = ui.plans.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  $('planSel').value = ui.plan.id;
  $('planDesc').textContent = ui.plan.description;
  $('jumpSel').innerHTML = ui.plan.readings.map((r, i) => `<option value="${i}">Day ${i + 1} · ${esc(formatRef(r, ui.byId))}</option>`).join('');
}

const planLen = () => ui.plan.readings.length;
const pos = () => store.pos(ui.plan.id) % planLen();
const draftKey = (i) => `${ui.plan.id}|${i}`;
const todaysEntry = () => store.readOn().filter((e) => e.planId === ui.plan.id).pop();

/** Decide what to show when the app opens or the day changes. */
function openToday() {
  const done = todaysEntry();
  if (done) { show(done.idx ?? pos(), 'done'); } else { show(pos(), 'ask'); }
}

// ---------- rendering ----------

async function show(idx, mode) {
  ui.idx = idx; ui.mode = mode;
  const seq = ++ui.renderSeq;
  const ref = parseRef(ui.plan.readings[idx]);
  ui.ref = ref;
  const book = ui.byId[ref.book];

  $('date').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  $('ref').textContent = formatRef(ref, ui.byId);
  $('count').textContent = `Day ${idx + 1} of ${planLen()} · ${ui.plan.short}`;
  $('doneBtn').textContent = `Done with ${formatRef(ref, ui.byId)}`;
  $('jumpSel').value = String(pos());
  renderWeek(); renderHistory(); renderMode(); renderTranslation();

  const [chapter, notes, guide] = await Promise.all([
    data.chapter(ref.book, ref.chapter).catch(() => null), data.notes(ref.book), data.guide(ref.book),
  ]);
  if (seq !== ui.renderSeq) return; // a newer render started while loading
  renderScripture(chapter, ref);
  renderIntro(book, ref, guide);
  const g = guide?.chapters?.[String(ref.chapter)];
  $('context').hidden = !g?.context;
  $('context').textContent = g?.context ?? '';
  renderExplain(g);
  ui.notes = (notes?.[String(ref.chapter)] ?? []).filter(([v]) => v === 0 || inRange(ref, v));
  renderCommentary();
  markVersesWithNotes();
}

function renderMode() {
  const done = ui.mode === 'done';
  $('ask').hidden = done; $('after').hidden = !done;
  if (done) $('nextLine').textContent = `Tomorrow: ${formatRef(ui.plan.readings[pos()], ui.byId)}`;
  else loadDraft();
}

function renderScripture(chapter, ref) {
  if (!chapter) { $('text').innerHTML = '<p class="soft">Couldn’t load the text. Check your connection, or use ESV or NLT above.</p>'; return; }
  let verse = 0; const out = []; let pendingHead = null;
  for (const block of chapter) {
    if (block.k === 'h') { pendingHead = (pendingHead ? pendingHead + '<br>' : '') + esc(block.t); continue; }
    const segs = [];
    for (const [v, t] of block.s) {
      if (v) verse = v;
      if (!inRange(ref, verse)) continue;
      segs.push(`${v ? `<sup>${v}</sup>` : ''}<span class="v" data-v="${verse}">${esc(t)}</span>`);
    }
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
  const tag = { h: 'h3', s: 'h5', l: 'p style="padding-left:1em"', p: 'p' };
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

function markVersesWithNotes() {
  const withNotes = new Set(ui.notes.map(([v]) => v));
  for (const sup of $('text').querySelectorAll('sup')) if (withNotes.has(Number(sup.textContent))) sup.classList.add('has');
}

function renderTranslation() {
  const tr = store.setting('translation', 'bsb');
  for (const b of document.querySelectorAll('.seg button')) b.setAttribute('aria-pressed', String(b.dataset.tr === tr));
  const out = tr !== 'bsb';
  $('text').hidden = out; $('textSrc').hidden = out; $('outBox').hidden = !out;
  if (out && ui.ref) {
    $('outGo').href = bibleAppUrl(ui.ref, tr);
    $('outGo').textContent = `Open ${formatRef(ui.ref, ui.byId)} in ${tr.toUpperCase()} ↗`;
  }
  $('f-s').placeholder = out ? `Type or paste the verse from the ${tr.toUpperCase()}…` : 'Tap a verse, or type it here…';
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
  const goal = ui.plan.daysPerWeek ?? 7;
  $('weekN').textContent = n >= goal ? `${goal} of ${goal} this week. Done for the week.` : `${n} of ${goal} this week`;
}

function renderHistory() {
  const items = store.entries().slice(-100).reverse();
  $('log').innerHTML = items.length ? items.map((e) => {
    const when = fromDateKey(e.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    const lines = SOAP.filter((k) => e[k]).map((k) => `<div class="n"><i>${k.toUpperCase()}</i>${esc(e[k])}</div>`).join('');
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

// ---------- SOAP drafts ----------

function loadDraft() {
  const d = store.draft(draftKey(ui.idx)) ?? {};
  for (const k of SOAP) {
    const t = $(`f-${k}`);
    if (document.activeElement !== t) { t.value = d[k] ?? ''; grow(t); }
  }
}
const saveDraft = debounce(() => {
  store.setDraft(draftKey(ui.idx), Object.fromEntries(SOAP.map((k) => [k, $(`f-${k}`).value])));
}, 600);
function grow(t) { t.style.height = 'auto'; t.style.height = `${Math.max(t.classList.contains('serif') ? 130 : 120, t.scrollHeight + 2)}px`; }

function finish() {
  saveDraft.flush?.();
  const fields = Object.fromEntries(SOAP.map((k) => [k, $(`f-${k}`).value.trim()]).filter(([, v]) => v));
  store.addEntry({ planId: ui.plan.id, idx: ui.idx, ref: ui.plan.readings[ui.idx], label: formatRef(ui.plan.readings[ui.idx], ui.byId), ...fields });
  store.clearDraft(draftKey(ui.idx));
  store.setPos(ui.plan.id, (ui.idx + 1) % planLen());
  ui.mode = 'done';
  renderWeek(); renderHistory(); renderMode();
  $('finish').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// ---------- changes from other devices ----------

function onStoreChange(e) {
  if (e.local) { renderSync(sync.status()); return; }
  renderWeek(); renderHistory(); renderTranslation();
  const typing = SOAP.some((k) => document.activeElement === $(`f-${k}`));
  if (todaysEntry() && ui.mode === 'ask' && !typing && !store.draft(draftKey(ui.idx))) return openToday();
  if (ui.mode === 'ask' && ui.idx !== pos() && !typing && !store.draft(draftKey(ui.idx))) return show(pos(), 'ask');
  if (ui.mode === 'ask') loadDraft();
  else $('nextLine').textContent = `Tomorrow: ${formatRef(ui.plan.readings[pos()], ui.byId)}`;
}

// ---------- events ----------

let toastTimer = null;
function toast(msg, noteVerse) {
  $('toastT').textContent = msg;
  const has = noteVerse != null && ui.notes.some(([v]) => v === noteVerse);
  $('toastB').hidden = !has;
  $('toastB').onclick = () => { $('toast').hidden = true; openNote(noteVerse); };
  $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5000);
}

function openNote(v) {
  $('comm').open = true;
  const el = [...$('commBody').querySelectorAll(`.cn[data-cv="${v}"]`)].pop();
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
}

function addVerseToScripture(v) {
  const parts = [...$('text').querySelectorAll(`.v[data-v="${v}"]`)];
  parts.forEach((p) => p.classList.add('pick'));
  const words = parts.map((p) => p.textContent).join(' ').replace(/\s+/g, ' ').trim();
  const name = ui.byId[ui.ref.book].name;
  const f = $('f-s');
  f.value = `${f.value.trim() ? `${f.value.trim()}\n\n` : ''}${name} ${ui.ref.chapter}:${v} — ${words}`;
  grow(f); saveDraft();
  toast(`Added ${ui.ref.chapter}:${v} to Scripture`, v);
}

function bindEvents() {
  for (const k of SOAP) $(`f-${k}`).addEventListener('input', (e) => { grow(e.target); saveDraft(); });
  $('doneBtn').addEventListener('click', finish);
  $('moreBtn').addEventListener('click', () => { show(pos(), 'ask'); scrollTo({ top: 0, behavior: 'smooth' }); });
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && ui.mode === 'ask') { e.preventDefault(); finish(); }
  });

  $('text').addEventListener('click', (e) => {
    if (ui.mode !== 'ask') return;
    const sup = e.target.closest('sup.has');
    if (sup) return openNote(Number(sup.textContent));
    const v = e.target.closest('.v');
    if (v) addVerseToScripture(Number(v.dataset.v));
  });

  for (const b of document.querySelectorAll('.seg button')) {
    b.addEventListener('click', () => { store.setSetting('translation', b.dataset.tr); renderTranslation(); });
  }
  $('tiBox').addEventListener('toggle', () => { if ($('tiBox').open && !$('tiBody').innerHTML) loadTyndaleIntro(); });

  $('planSel').addEventListener('change', async (e) => {
    store.setSetting('plan', e.target.value);
    await loadPlan(e.target.value);
    openToday();
  });
  $('jumpBtn').addEventListener('click', () => {
    const i = Number($('jumpSel').value);
    store.setPos(ui.plan.id, i);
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
    const typing = SOAP.some((k) => $(`f-${k}`).value.trim());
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
