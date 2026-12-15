// The map: every day you wrote is a dot, and the themes you keep coming back to
// are labelled hubs. Connections are found for you (see graph.js).
//
// Layout works like Obsidian's graph: every dot pushes the others away, every
// connection pulls like a rubber band, and a gentle pull keeps it centred. It
// keeps simulating while it settles, so you can drag a dot and watch what's
// attached to it follow. Tap a dot to focus it and its neighbours.

import { esc, fromDateKey } from './util.js';
import { ctx } from './ui.js';
import { GROUPS, groupOf } from './canon.js';
import { buildGraph } from './graph.js';

const REPEL = 900, LINK = 0.05, REST = 46, THEME_REST = 64, CENTRE = 0.012, DAMP = 0.62;

function seeded(s) { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; }

let running = null; // the animation of the map currently on screen

export async function renderMap(root) {
  if (running) { cancelAnimationFrame(running); running = null; }
  root.innerHTML = '<header class="phead"><h1>Map</h1></header><p class="soft">Drawing your map…</p>';
  const g = await buildGraph();
  if (g.days.length < 3) {
    root.innerHTML = `<header class="phead"><h1>Map</h1></header>
      <section class="center-box"><p>Your map draws itself from what you write.</p>
      <p class="soft">Each day you write becomes a dot. Days connect when their verses point to each other, and the themes you keep returning to grow into hubs. You've written on ${g.days.length} ${g.days.length === 1 ? 'day' : 'days'} so far.</p>
      <a class="btn" href="#today">Today's reading</a></section>`;
    return;
  }

  // ---- nodes and links ----
  const nodes = [
    ...g.days.map((d) => ({ id: d.id, kind: 'day', d, label: d.label, color: groupOf(d.book).color })),
    ...g.themes.map((t) => ({ id: t.id, kind: 'theme', t, label: t.label })),
  ];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const links = g.edges.map((e) => ({ ...e, s: byId.get(e.a), t: byId.get(e.b) })).filter((l) => l.s && l.t);
  for (const n of nodes) { n.deg = 0; n.nb = new Set(); }
  for (const l of links) { l.s.deg++; l.t.deg++; l.s.nb.add(l.t.id); l.t.nb.add(l.s.id); }
  for (const n of nodes) {
    n.r = n.kind === 'theme' ? 7 + Math.sqrt(n.t.count) * 2.4 : 3.6 + Math.min(5, Math.sqrt(n.deg) * 1.3);
    const a = seeded(n.id) * Math.PI * 2; const rr = 40 + seeded(`${n.id}r`) * 200;
    n.x = Math.cos(a) * rr; n.y = Math.sin(a) * rr; n.vx = 0; n.vy = 0;
  }

  // ---- physics ----
  let heat = 1;
  function tick() {
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        let dx = a.x - b.x; let dy = a.y - b.y; let d2 = dx * dx + dy * dy;
        if (d2 > 160000) continue;
        if (d2 < 1) { dx = seeded(a.id + b.id) - 0.5; dy = 0.5 - seeded(b.id + a.id); d2 = 1; }
        const f = (REPEL * (a.kind === 'theme' && b.kind === 'theme' ? 9 : a.kind === 'theme' || b.kind === 'theme' ? 1.6 : 1)) / d2; const d = Math.sqrt(d2);
        a.vx += (dx / d) * f; a.vy += (dy / d) * f; b.vx -= (dx / d) * f; b.vy -= (dy / d) * f;
      }
    }
    for (const l of links) {
      const dx = l.t.x - l.s.x; const dy = l.t.y - l.s.y; const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const rest = l.kind === 'theme' ? THEME_REST : REST;
      const f = (d - rest) * LINK * (l.kind === 'theme' ? 0.6 : 1);
      l.s.vx += (dx / d) * f; l.s.vy += (dy / d) * f; l.t.vx -= (dx / d) * f; l.t.vy -= (dy / d) * f;
    }
    for (const n of nodes) {
      n.vx -= n.x * CENTRE; n.vy -= n.y * CENTRE;
      if (n.fixed) { n.vx = n.vy = 0; continue; }
      n.x += Math.max(-12, Math.min(12, n.vx)) * heat; n.y += Math.max(-12, Math.min(12, n.vy)) * heat;
      n.vx *= DAMP; n.vy *= DAMP;
    }
  }
  for (let i = 0; i < 160; i++) tick(); // open nearly settled; the rest settles on screen
  heat = 0.5;

  // ---- drawing ----
  const days = g.days.length; const used = new Set(nodes.filter((n) => n.kind === 'day').map((n) => n.color));
  root.innerHTML = `
    <header class="phead row between"><h1>Map</h1><span class="soft small">${days} days · ${g.themes.length} themes · ${links.filter((l) => l.kind !== 'theme').length} connections</span></header>
    <div class="legend-row">${GROUPS.filter((x) => used.has(x.color)).map((x) => `<span><i style="background:${x.color}"></i>${esc(x.name)}</span>`).join('')}<span><i class="themekey"></i>theme</span><span><i class="ring"></i>starred</span></div>
    <div class="mapbox"><svg id="mapSvg" role="img" aria-label="Map of your reflections">
      <g class="edges">${links.map((l, i) => `<line data-i="${i}" class="${l.kind}"/>`).join('')}</g>
      <g class="nodes">${nodes.map((n) => n.kind === 'theme'
        ? `<g class="node theme" data-id="${esc(n.id)}"><circle r="${n.r.toFixed(1)}"/><text y="${(n.r + 11).toFixed(1)}">${esc(n.label)}</text></g>`
        : `<g class="node day${n.d.starred ? ' starred' : ''}" data-id="${esc(n.id)}">${n.d.starred ? `<circle class="halo" r="${(n.r + 3.5).toFixed(1)}" style="stroke:${n.color}"/>` : ''}<circle r="${n.r.toFixed(1)}" style="fill:${n.color}"/><text y="${(n.r + 9).toFixed(1)}">${esc(n.label)}</text></g>`).join('')}</g></svg>
      <div class="zoom"><button data-z="0.8" aria-label="Zoom in">+</button><button data-z="1.25" aria-label="Zoom out">−</button></div>
    </div>
    <div class="map-note card pad" id="mapNote" hidden></div>
    <p class="soft small">Each dot is a day you wrote. Days connect when their verses point to each other; themes are words you keep coming back to, or #tags you typed. Drag to move, pinch or scroll to zoom, tap to focus.</p>`;

  const svg = root.querySelector('#mapSvg');
  const lineEls = [...svg.querySelectorAll('.edges line')];
  const nodeEls = new Map([...svg.querySelectorAll('.node')].map((el) => [el.dataset.id, el]));
  const xs = nodes.map((n) => n.x); const ys = nodes.map((n) => n.y);
  let vb = { x: Math.min(...xs) - 40, y: Math.min(...ys) - 40, w: Math.max(...xs) - Math.min(...xs) + 80, h: Math.max(...ys) - Math.min(...ys) + 80 };
  const box = svg.getBoundingClientRect(); const aspect = box.width / Math.max(1, box.height);
  if (vb.w / vb.h < aspect) { const w = vb.h * aspect; vb.x -= (w - vb.w) / 2; vb.w = w; } else { const h = vb.w / aspect; vb.y -= (h - vb.h) / 2; vb.h = h; }
  const startW = vb.w;
  const apply = () => {
    svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    // day labels fade in as you zoom in; theme labels always show
    svg.style.setProperty('--day-label', String(Math.max(0, Math.min(1, (startW * 0.75 - vb.w) / (startW * 0.3)))));
  };
  const draw = () => {
    for (let i = 0; i < links.length; i++) { const l = links[i]; const el = lineEls[i]; el.setAttribute('x1', l.s.x.toFixed(1)); el.setAttribute('y1', l.s.y.toFixed(1)); el.setAttribute('x2', l.t.x.toFixed(1)); el.setAttribute('y2', l.t.y.toFixed(1)); }
    for (const n of nodes) nodeEls.get(n.id).setAttribute('transform', `translate(${n.x.toFixed(1)},${n.y.toFixed(1)})`);
  };
  apply(); draw();
  const frame = () => {
    tick(); draw(); heat *= 0.985;
    running = heat > 0.02 && document.body.contains(svg) ? requestAnimationFrame(frame) : null;
  };
  const reheat = (to = 0.35) => { heat = Math.max(heat, to); if (!running) running = requestAnimationFrame(frame); };
  running = requestAnimationFrame(frame);

  // ---- focus ----
  const note = root.querySelector('#mapNote');
  const fmt = (k) => fromDateKey(k).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  function focus(id) {
    const n = byId.get(id);
    svg.classList.toggle('focused', !!n);
    for (const [nid, el] of nodeEls) el.classList.toggle('lit', !!n && (nid === id || n.nb.has(nid)));
    links.forEach((l, i) => lineEls[i].classList.toggle('lit', !!n && (l.s.id === id || l.t.id === id)));
    if (!n) { note.hidden = true; return; }
    note.hidden = false;
    if (n.kind === 'day') {
      const e = n.d.entry;
      const why = links.filter((l) => l.kind !== 'theme' && (l.s.id === id || l.t.id === id))
        .map((l) => { const o = l.s.id === id ? l.t : l.s; return `<li><button class="linkish" data-focus="${esc(o.id)}">${esc(o.label)}</button> <span class="soft">· ${esc(l.why)}</span></li>`; });
      const themes = [...n.nb].map((x) => byId.get(x)).filter((x) => x.kind === 'theme');
      note.innerHTML = `<p class="soft small">${esc(fmt(e.date))} · ${esc(n.label)}${n.d.starred ? ' · ★ starred' : ''}</p>
        ${e.line ? `<p class="one">${esc(e.line)}</p>` : ''}${!e.line && (e.a || e.o) ? `<p>${esc((e.a || e.o).slice(0, 240))}</p>` : ''}
        ${why.length ? `<ul class="whylist">${why.join('')}</ul>` : ''}
        ${themes.length ? `<p class="small">${themes.map((t) => `<button class="chip" data-focus="${esc(t.id)}">${esc(t.label)}</button>`).join(' ')}</p>` : ''}
        <a class="linkish" href="#book/${esc(n.d.book)}">Open ${esc(ctx.byId[n.d.book]?.name ?? '')}</a>`;
    } else {
      const ds = n.t.days.map((x) => byId.get(x)).filter(Boolean).sort((a, b) => a.d.entry.date.localeCompare(b.d.entry.date));
      note.innerHTML = `<p><b>${esc(n.label)}</b> <span class="soft">· ${n.t.count} ${n.t.count === 1 ? 'day' : 'days'}${n.t.tag ? ', tagged by you' : ''}</span></p>
        <ul class="whylist">${ds.map((d) => `<li><button class="linkish" data-focus="${esc(d.id)}">${esc(d.label)}</button> <span class="soft">· ${esc(d.d.entry.line ?? '').slice(0, 90)}${(d.d.entry.line ?? '').length > 90 ? '…' : ''}</span></li>`).join('')}</ul>`;
    }
  }
  note.addEventListener('click', (e) => { const b = e.target.closest('[data-focus]'); if (b) focus(b.dataset.focus); });

  // ---- pan, zoom, drag ----
  const zoom = (k, cx = vb.x + vb.w / 2, cy = vb.y + vb.h / 2) => {
    const w = Math.max(80, Math.min(8000, vb.w * k)); const s = w / vb.w;
    vb = { x: cx - (cx - vb.x) * s, y: cy - (cy - vb.y) * s, w, h: vb.h * s }; apply();
  };
  const toSvg = (cx, cy) => { const r = svg.getBoundingClientRect(); return [vb.x + ((cx - r.left) / r.width) * vb.w, vb.y + ((cy - r.top) / r.height) * vb.h]; };
  const pts = new Map(); let moved = 0; let pinch = null; let grabbed = null;
  svg.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.node'); grabbed = el ? byId.get(el.dataset.id) : null;
    svg.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0;
  });
  svg.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    const prev = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
    const r = svg.getBoundingClientRect();
    if (pts.size === 1) {
      moved += Math.abs(e.clientX - prev[0]) + Math.abs(e.clientY - prev[1]);
      if (grabbed && moved > 4) { // drag a dot; its neighbours follow
        const [x, y] = toSvg(e.clientX, e.clientY); grabbed.x = x; grabbed.y = y; grabbed.fixed = true; reheat(); draw();
      } else if (!grabbed) {
        vb.x -= ((e.clientX - prev[0]) / r.width) * vb.w; vb.y -= ((e.clientY - prev[1]) / r.height) * vb.h; apply();
      }
    } else if (pts.size === 2) {
      const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) { const [cx, cy] = toSvg((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); zoom(pinch / d, cx, cy); }
      pinch = d; moved = 99; if (grabbed) { grabbed.fixed = false; grabbed = null; }
    }
  });
  const end = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; };
  svg.addEventListener('pointerup', (e) => {
    const was = moved; end(e);
    if (grabbed) { grabbed.fixed = false; if (was <= 4) focus(grabbed.id); grabbed = null; return; }
    if (was < 6) focus(null);
  });
  svg.addEventListener('pointercancel', (e) => { end(e); if (grabbed) grabbed.fixed = false; grabbed = null; });
  svg.addEventListener('wheel', (e) => { e.preventDefault(); const [cx, cy] = toSvg(e.clientX, e.clientY); zoom(e.deltaY > 0 ? 1.1 : 0.9, cx, cy); }, { passive: false });
  root.querySelector('.zoom').addEventListener('click', (e) => { const z = e.target.closest('[data-z]'); if (z) zoom(Number(z.dataset.z)); });
}
