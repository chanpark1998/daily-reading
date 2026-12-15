// The vineyard: what you've written, drawn as a row of vines in ink wash.
//
// One plant per book of the plan, in Bible order, along one wire. Books of the
// same kind (Gospels, Paul's letters, ...) share a vine with one or more trunks.
// Every day you wrote on is a leaf, sized by how much you wrote; a finished book
// gets a bunch of grapes. Leaves start a fresh light green and settle to a deep
// green over a few months; after a year they turn gold. Nothing ever drops.
//
// The painting is built as an SVG string and shown as an <img>, so the costly
// ink filters are rasterised once. Labels, the verse, today's bud, the newest
// leaf and tap targets live in a plain SVG laid over it.

import { esc, dateKey, fromDateKey } from './util.js';
import { parseRef } from './refs.js';
import { store } from './store.js';
import { ctx } from './ui.js';
import { groupOf } from './canon.js';
import { isComplete, wrote } from './progress.js';

const WIRE = 372, GROUND = 470, VY = 190, VH = 310;
const PAPER = '#F3EEE3', INK = '#2a2825';
const SHORT = { '1CO': '1 Cor', '2CO': '2 Cor', GAL: 'Gal', EPH: 'Eph', PHP: 'Phil', COL: 'Col', '1TH': '1 Thess', '2TH': '2 Thess',
  '1TI': '1 Tim', '2TI': '2 Tim', TIT: 'Titus', PHM: 'Philem', '1PE': '1 Pet', '2PE': '2 Pet', '1JN': '1 John', '2JN': '2 John', '3JN': '3 John', REV: 'Revelation' };

// ---------- small helpers ----------

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
/** Deterministic random numbers, so a leaf is drawn the same way every time. */
function rng(seed) {
  let a = typeof seed === 'string' ? hash(seed) : seed >>> 0;
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (lo, hi) => lo + (hi - lo) * next();
  next.normal = () => { let u = 0, v = 0; while (!u) u = next(); while (!v) v = next(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  next.pick = (arr) => arr[Math.floor(next() * arr.length)];
  return next;
}
const f1 = (n) => (Math.round(n * 10) / 10).toString();
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

function mix(a, b, t) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return '#' + pa.map((x, i) => Math.round(x + (pb[i] - x) * clamp(t, 0, 1)).toString(16).padStart(2, '0')).join('');
}
function ramp(stops, t) {
  const x = clamp(t, 0, 1) * (stops.length - 1); const i = Math.min(Math.floor(x), stops.length - 2);
  return mix(stops[i], stops[i + 1], x - i);
}

/** A five-lobed grape leaf; `ang` is the direction its tip points. */
function leafPath(cx, cy, r, ang, n = 64) {
  const a = ang + Math.PI / 2; const ca = Math.cos(a), sa = Math.sin(a);
  let d = '';
  for (let i = 0; i < n; i++) {
    const p = -Math.PI + (2 * Math.PI * i) / n;
    let rr = 0.82 + 0.2 * Math.cos(5 * p) + 0.03 * Math.cos(25 * p);
    rr *= 1 - 0.38 * Math.exp(-(((Math.abs(p) - Math.PI) / 0.28) ** 2));
    const lx = Math.sin(p) * rr, ly = -Math.cos(p) * rr;
    d += (i ? 'L' : 'M') + f1(cx + r * (lx * ca - ly * sa)) + ',' + f1(cy + r * (lx * sa + ly * ca));
  }
  return d + 'Z';
}
function local(L, lx, ly) {
  const a = L.ang + Math.PI / 2;
  return [L.cx + L.r * (lx * Math.cos(a) - ly * Math.sin(a)), L.cy + L.r * (lx * Math.sin(a) + ly * Math.cos(a))];
}
function veins(L) {
  const [bx, by] = local(L, 0, 0.55);
  return [0, (2 * Math.PI) / 5, (-2 * Math.PI) / 5].map((p, k) => {
    const rr = k ? 0.8 : 0.86; const [tx, ty] = local(L, Math.sin(p) * rr, -Math.cos(p) * rr);
    const f = k ? 0.6 : 0.75;
    return `M${f1(bx)},${f1(by)}L${f1(bx + (tx - bx) * f)},${f1(by + (ty - by) * f)}`;
  }).join('');
}

// ---------- colour by age ----------

const FIRST_YEAR = ['#ABB68E', '#93A27D', '#7F8F70', '#74846A', '#6C7C60']; // new → settled
const LATER = ['#6C7C60', '#9C9F74', '#B6A57C', '#AE9273'];             // a year on → gold → amber
function leafColour(date, today) {
  const days = Math.max(0, (fromDateKey(today) - fromDateKey(date)) / 864e5);
  if (days < 365) return ramp(FIRST_YEAR, days / 120);
  return ramp(LATER, (days - 365) / 365);
}

/** Roughly how much was written: the one-line takeaway and the O/A/P fields
 *  count fully; the Scripture box counts a little (it's often pasted verses). */
function amountWritten(e) {
  const n = (k) => (e[k] ? String(e[k]).trim().length : 0);
  return n('line') + n('o') + n('a') + n('p') + 0.25 * n('s');
}

// ---------- layout ----------

const DEFS = `<defs>
<filter id="paper"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 0.35 0 0 0 0 0.32 0 0 0 0 0.28 0 0 0 0.07 0"/></filter>
<filter id="brush" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence baseFrequency="0.06" numOctaves="2" seed="2"/><feDisplacementMap in="SourceGraphic" scale="3"/></filter>
<filter id="wash2" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence baseFrequency="0.05" numOctaves="2" seed="7"/><feDisplacementMap in="SourceGraphic" scale="1.8"/><feGaussianBlur stdDeviation="0.3"/></filter>
<filter id="fine" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence baseFrequency="0.03" numOctaves="1" seed="4"/><feDisplacementMap in="SourceGraphic" scale="0.7"/></filter>
<filter id="rim" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="0.7"/></filter>
<filter id="inkgrape" x="-15%" y="-15%" width="130%" height="130%"><feTurbulence type="fractalNoise" baseFrequency="0.12" numOctaves="4" seed="21" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="1.2" result="src"/><feColorMatrix in="n" values="0 0 0 0 0.2  0 0 0 0 0.15  0 0 0 0 0.23  2.8 0 0 0 -1.15" result="dark"/><feComposite in="dark" in2="src" operator="in" result="darkin"/><feColorMatrix in="n" values="0 0 0 0 0.74  0 0 0 0 0.69  0 0 0 0 0.75  -1.8 0 0 0 0.55" result="light"/><feComposite in="light" in2="src" operator="in" result="lightin"/><feMerge><feMergeNode in="src"/><feMergeNode in="darkin"/><feMergeNode in="lightin"/></feMerge></filter>
<filter id="mist" x="-10%" y="-50%" width="120%" height="200%"><feTurbulence type="fractalNoise" baseFrequency="0.003 0.012" numOctaves="2" seed="9"/><feDisplacementMap in="SourceGraphic" scale="10"/><feGaussianBlur stdDeviation="12"/></filter>
<linearGradient id="hg0" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a4640" stop-opacity="0.1"/><stop offset="0.55" stop-color="#4a4640" stop-opacity="0.035"/><stop offset="1" stop-color="#4a4640" stop-opacity="0"/></linearGradient>
<linearGradient id="hg1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a4640" stop-opacity="0.14"/><stop offset="0.55" stop-color="#4a4640" stop-opacity="0.05"/><stop offset="1" stop-color="#4a4640" stop-opacity="0"/></linearGradient>
</defs>`;

/** Books of the plan in Bible order, with their place along the wire. */
function layoutBooks() {
  const inPlan = new Set(ctx.plan.readings.map((r) => parseRef(r).book));
  const books = ctx.books.filter((b) => inPlan.has(b.id));
  let x = 70; const plants = [];
  books.forEach((b, i) => {
    const w = 20 + 2.4 * b.chapters;
    const g = groupOf(b.id).id;
    if (i && plants[i - 1].g !== g) x += 16;
    plants.push({ id: b.id, name: b.name, ch: b.chapters, w, cx: x + w / 2, g });
    x += w + 6;
  });
  return { plants, W: Math.max(x + 64, 560) };
}

/**
 * Everything needed to draw the vineyard for the current data.
 * `exclude`: an entry id whose leaf is left out of the painting (it's drawn
 * separately so it can unfurl).
 */
export function buildVineyard({ exclude = null } = {}) {
  const today = dateKey();
  const { plants, W } = layoutBooks();
  const byBook = new Map(plants.map((p) => [p.id, p]));
  for (const e of store.entries()) {
    let r; try { r = parseRef(e.ref); } catch { continue; }
    const p = byBook.get(r.book); if (!p) continue;
    (p.entries ??= []).push(e);
  }
  const curBook = (() => { try { return parseRef(ctx.plan.readings[store.pos(ctx.plan.id)]).book; } catch { return null; } })();

  const s = [];
  s.push(`<rect x="0" y="0" width="${W}" height="520" fill="${PAPER}"/><rect width="${W}" height="520" filter="url(#paper)"/>`);
  // distant hills, mist, and the low sun over the book you're reading now
  [[250, 70, 1], [300, 45, 2]].forEach(([base, amp, seed], layer) => {
    const R = rng(seed * 7919); let d = `M-10,${GROUND}`;
    for (let k = 0; k <= W + 20; k += 20) {
      const y = base - amp * (0.5 + 0.5 * Math.sin(k / (170 + 60 * layer) + seed)) * (0.6 + 0.4 * Math.sin(k / 63 + seed * 2)) + R.range(-3, 3);
      d += `L${k - 10},${f1(y)}`;
    }
    s.push(`<path d="${d}L${W + 10},${GROUND}Z" fill="url(#hg${layer})"/>`);
  });
  const cur = byBook.get(curBook) ?? plants[0];
  s.push(`<circle cx="${f1(cur.cx)}" cy="215" r="34" fill="#C9A98A" opacity="0.28" filter="url(#wash2)"/>`);
  for (const [y, op] of [[330, 0.55], [250, 0.4]]) s.push(`<rect x="-50" y="${y - 14}" width="${W + 100}" height="28" fill="${PAPER}" opacity="${op}" filter="url(#mist)"/>`);
  // ground, posts, wire
  s.push(`<path d="M10,${GROUND} C${W * 0.3},${GROUND - 4} ${W * 0.7},${GROUND - 2} ${W - 10},${GROUND + 3}" stroke="#3a3632" stroke-width="1.5" fill="none" opacity="0.4" filter="url(#brush)"/>`);
  for (let k = 0; k <= plants.length; k += 5) {
    const px = k < plants.length ? plants[k].cx - plants[k].w / 2 - 3 : plants.at(-1).cx + plants.at(-1).w / 2 + 4;
    s.push(`<rect x="${f1(px - 3)}" y="${WIRE - 14}" width="6" height="${GROUND - WIRE + 14}" fill="#CFC8BB" opacity="0.7" filter="url(#brush)"/>`);
  }
  s.push(`<line x1="${f1(plants[0].cx - plants[0].w / 2 - 10)}" y1="${WIRE}" x2="${f1(plants.at(-1).cx + plants.at(-1).w / 2 + 10)}" y2="${WIRE}" stroke="#6b665e" stroke-width="0.7" opacity="0.5"/>`);

  // leaves, canes, grapes per planted book
  const leaves = []; const canes = []; const bunches = [];
  for (const p of plants) {
    const written = (p.entries ?? []).filter(wrote);
    p.planted = (p.entries ?? []).length > 0;
    p.complete = isComplete(ctx.byId[p.id]);
    p.leafCount = written.length;
    if (!p.planted) continue;
    const n = written.length;
    const spread = Math.max(0.4, Math.sqrt(Math.min(1, n / p.ch)));
    const hgt = 30 + 13 * Math.sqrt(Math.max(n, 4));
    const R = rng('canes:' + p.id);
    for (let k = 0; k < Math.max(1, Math.floor(n / 6)); k++) {
      const bx = p.cx + R.range(-1, 1) * (p.w / 2 - 4) * 0.8 * spread;
      canes.push(`<path d="M${f1(bx)},${WIRE}q${f1(R.range(-6, 6))},${f1(-hgt * 0.5)} ${f1(R.range(-10, 10))},${f1(-hgt * 0.85)}" fill="none" stroke="${INK}" stroke-width="0.9"/>`);
    }
    for (const e of written) {
      const L = rng(e.id);
      const u = L.range(-1, 1); const vv = L() ** 0.7;
      const cx = p.cx + u * (p.w / 2 + 6) * spread;
      const cy = WIRE + 14 - vv * hgt * Math.sqrt(Math.max(0.05, 1 - u * u * 0.6));
      const amount = amountWritten(e);
      // a few words make a small leaf; growth tapers off after about a paragraph
      const grow = 0.72 + 0.5 * (1 - Math.exp(-amount / 220));
      const r = 10.5 * clamp(Math.exp(L.normal() * 0.14), 0.8, 1.25) * grow;
      const ang = -Math.PI / 2 + L.range(-0.9, 0.9);
      const depth = (cy - (WIRE - 110)) / 125;
      let col = leafColour(e.date, today);
      col = mix(col, '#3E4A38', Math.max(0, 0.36 - 0.42 * depth) + L() * 0.1);
      col = mix(col, '#E7E9D2', Math.max(0, depth - 0.45) * 0.3 + L() * 0.12);
      leaves.push({ id: e.id, book: p.id, cx, cy, r, ang, col, date: e.date });
    }
    if (p.complete) {
      const R2 = rng('grapes:' + p.id);
      const rows = p.ch >= 13 ? [3, 3, 2, 2, 1] : p.ch >= 4 ? [3, 2, 2, 1] : [2, 2, 1];
      bunches.push({ book: p.id, hx: p.cx + R2.range(-0.12, 0.12) * p.w, hy: WIRE + 4, rows, R: R2 });
    }
  }

  // one vine per kind of book: trunks spaced along each section, drawn where something grows
  const trunks = []; const arms = [];
  const runs = [];
  for (const p of plants) { if (!runs.length || runs.at(-1)[0].g !== p.g) runs.push([p]); else runs.at(-1).push(p); }
  for (const run of runs) {
    const x0 = run[0].cx - run[0].w / 2, x1 = run.at(-1).cx + run.at(-1).w / 2;
    const nt = Math.max(1, Math.round((x1 - x0) / 190)); const seg = (x1 - x0) / nt;
    for (let t = 0; t < nt; t++) {
      const a0 = x0 + seg * t, a1 = a0 + seg;
      if (!run.some((p) => p.planted && p.cx >= a0 - 1 && p.cx <= a1 + 1)) continue;
      const cx = a0 + seg / 2; const pl = []; const pr = [];
      for (let k = 0; k <= 20; k++) {
        const tt = k / 20; const y = GROUND - (GROUND - WIRE) * tt;
        const xx = cx + 4 * Math.sin(tt * 5 + cx) + 2.5 * Math.sin(tt * 13 + cx * 0.3); const ww = 7.5 * (1.2 - 0.35 * tt);
        pl.push(`${f1(xx - ww / 2)},${f1(y)}`); pr.unshift(`${f1(xx + ww / 2)},${f1(y)}`);
      }
      trunks.push(`<path d="M${pl.join('L')}L${pr.join('L')}Z"/>`);
      trunks.push(`<path d="M${f1(cx - 7)},${WIRE + 4}Q${f1(cx)},${WIRE - 4} ${f1(cx + 7)},${WIRE + 4}L${f1(cx + 3)},${WIRE + 7}Q${f1(cx)},${WIRE + 3} ${f1(cx - 3)},${WIRE + 7}Z"/>`);
      arms.push(`<path d="M${f1(a0 + 3)},${WIRE - 0.5}Q${f1(cx)},${WIRE - 5} ${f1(a1 - 3)},${WIRE - 0.5}L${f1(a1 - 3)},${WIRE + 1.2}Q${f1(cx)},${WIRE - 1.5} ${f1(a0 + 3)},${WIRE + 2.2}Z"/>`);
    }
  }
  s.push(`<g filter="url(#wash2)" fill="#5E564E" opacity="0.72">${trunks.join('')}</g>`);
  s.push(`<g filter="url(#brush)" fill="${INK}">${arms.join('')}</g><g filter="url(#brush)">${canes.join('')}</g>`);

  leaves.sort((a, b) => a.cy - b.cy);
  for (const L of leaves) if (L.id !== exclude) s.push(leafSVG(L));
  for (const b of bunches) s.push(bunchSVG(b));

  return { W, plants, leaves, bunches, cur, art: s.join('') };
}

export function leafSVG(L) {
  const d = leafPath(L.cx, L.cy, L.r, L.ang);
  return `<path d="${d}" transform="translate(1 1.8)" fill="${INK}" opacity="0.34" filter="url(#rim)"/>`
    + `<path d="${d}" fill="${L.col}" filter="url(#wash2)"/>`
    + `<g filter="url(#brush)" fill="none" stroke="${INK}"><path d="${d}" stroke-width="0.6" opacity="0.8"/><path d="${veins(L)}" stroke-width="0.4" opacity="0.5"/></g>`;
}

function bunchSVG({ hx, hy, rows, R }) {
  const rad = 3; const berries = [];
  rows.forEach((cnt, k) => { for (let j = 0; j < cnt; j++) berries.push([hx + (j - (cnt - 1) / 2) * rad * 1.75 + R.range(-0.4, 0.4), hy + 7 + k * rad * 1.55, rad * R.range(0.92, 1.06)]); });
  berries.sort((a, b) => a[1] - b[1]);
  let out = `<path d="M${f1(hx - 4)},${WIRE + 0.5}q1,${f1((hy - WIRE) * 0.6 + 3)} 4,${f1(hy - WIRE + 7)}" fill="none" stroke="${INK}" stroke-width="0.9" filter="url(#brush)"/>`;
  out += `<g filter="url(#brush)">${berries.map(([x, y, r]) => `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r + 1.2)}" fill="#EEE8DD"/>`).join('')}</g>`;
  for (const [x, y, r] of berries) {
    const tone = R.pick(['#8E8292', '#817585', '#897D8C', '#928698', '#857988']);
    out += `<g filter="url(#fine)"><circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r)}" fill="#E9E3D9"/><circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r - 0.15)}" fill="${tone}" filter="url(#inkgrape)"/><circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r)}" fill="none" stroke="${INK}" stroke-width="0.55" opacity="0.85"/></g>`;
  }
  return out;
}

// ---------- on the page ----------

/**
 * Draw the vineyard into `el`.
 *  height:  rendered height in CSS px
 *  unfurl:  entry id whose leaf should grow in (just finished)
 *  bud:     show today's bud on the current book (nothing written today yet)
 *  tappable: tap a leaf to see that day, or a bunch to see the book
 */
export function renderVine(el, { height = 220, unfurl = null, bud = false, tappable = true } = {}) {
  const v = buildVineyard({ exclude: unfurl });
  const scale = height / VH; const width = v.W * scale;
  const artSVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${VY} ${v.W} ${VH}" width="${Math.round(width)}" height="${height}">${DEFS}${v.art}</svg>`;
  const blob = new Blob([artSVG], { type: 'image/svg+xml' });
  if (el.dataset.url) URL.revokeObjectURL(el.dataset.url);
  const url = URL.createObjectURL(blob); el.dataset.url = url;

  const labels = v.plants.map((p, i) => {
    const y = GROUND + 16 + (i % 2 && p.w < 50 ? 11 : 0);
    return `<text x="${f1(p.cx)}" y="${y}" class="vl${p.planted ? '' : ' future'}">${esc(SHORT[p.id] ?? p.name)}</text>`;
  }).join('');
  const newLeaf = unfurl && v.leaves.find((L) => L.id === unfurl);
  let budSVG = '';
  if (bud) {
    const bx = v.cur.cx + 18, by = WIRE - 52;
    budSVG = `<g class="vbud"><path d="M${f1(bx - 10)},${WIRE - 2}q4,-30 10,${by - WIRE + 4}" fill="none" stroke="${INK}" stroke-width="0.8"/><ellipse cx="${f1(bx)}" cy="${by}" rx="3.2" ry="4.6" fill="#B9C79A" stroke="${INK}" stroke-width="0.6"/><circle cx="${f1(bx)}" cy="${by}" r="10" fill="none" stroke="#6b665e" stroke-width="0.6" stroke-dasharray="2 2" opacity="0.6"/></g>`;
  }
  el.innerHTML = `
    <div class="vine-scroll"><div class="vine-canvas" style="width:${Math.round(width)}px;height:${height}px">
      <img src="${url}" alt="" draggable="false">
      <svg class="vine-ui" viewBox="0 ${VY} ${v.W} ${VH}" preserveAspectRatio="none">
        ${newLeaf ? DEFS : ''}
        <text x="24" y="218" class="vverse">I am the vine; you are the branches.</text><text x="24" y="232" class="vref">JOHN 15:5</text>
        ${labels}${budSVG}
        ${newLeaf ? `<g class="unfurl" style="transform-origin:${f1(newLeaf.cx)}px ${f1(newLeaf.cy + newLeaf.r * 0.5)}px">${leafSVG(newLeaf)}</g>` : ''}
        <circle class="vsel" r="0" cx="0" cy="0"/>
      </svg></div></div>
    <div class="vine-note" hidden></div>`;
  // where blob images aren't allowed, put the painting inline instead (slower, same look)
  const img = el.querySelector('img');
  img.addEventListener('error', () => { img.insertAdjacentHTML('afterend', artSVG.replace('<svg ', '<svg class="vine-art" ')); img.remove(); }, { once: true });
  const scroller = el.querySelector('.vine-scroll');
  const centre = (newLeaf?.cx ?? v.cur.cx) * scale;
  requestAnimationFrame(() => { scroller.scrollLeft = Math.max(0, centre - scroller.clientWidth / 2); });

  if (!tappable) return v;
  const svg = el.querySelector('.vine-ui'); const note = el.querySelector('.vine-note'); const sel = el.querySelector('.vsel');
  let down = null;
  svg.addEventListener('pointerdown', (ev) => { down = [ev.clientX, ev.clientY]; });
  svg.addEventListener('pointerup', (ev) => {
    if (!down || Math.hypot(ev.clientX - down[0], ev.clientY - down[1]) > 8) return; // a scroll, not a tap
    const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
    const q = pt.matrixTransform(svg.getScreenCTM().inverse());
    let best = null; let bd = Infinity;
    for (const L of v.leaves) { const d = Math.hypot(L.cx - q.x, L.cy - q.y) - L.r; if (d < bd) { bd = d; best = L; } }
    const bunch = v.bunches.find((b) => Math.abs(b.hx - q.x) < 9 && q.y > WIRE && q.y < WIRE + 30);
    if (bunch && (!best || bd > 2)) return showBook(bunch.book);
    if (!best || bd > 8) { note.hidden = true; sel.setAttribute('r', 0); return; }
    sel.setAttribute('cx', f1(best.cx)); sel.setAttribute('cy', f1(best.cy)); sel.setAttribute('r', f1(best.r + 4));
    const e = store.get('entries', best.id);
    note.hidden = false;
    note.innerHTML = `<p class="soft small">${esc(fromDateKey(e.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }))} · ${esc(e.label ?? e.ref)}</p>
      ${e.line ? `<p class="one">${esc(e.line)}</p>` : ''}${!e.line && (e.a || e.o) ? `<p>${esc((e.a || e.o).slice(0, 220))}</p>` : ''}
      <a class="linkish" href="#book/${best.book}">Open ${esc(ctx.byId[best.book].name)}</a>`;
  });
  function showBook(id) {
    const p = v.plants.find((x) => x.id === id);
    sel.setAttribute('r', 0); note.hidden = false;
    note.innerHTML = `<p><b>${esc(p.name)}</b>, finished. ${p.leafCount} ${p.leafCount === 1 ? 'day' : 'days'} written.</p><a class="linkish" href="#book/${id}">Open the notebook</a>`;
  }
  return v;
}
