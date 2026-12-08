// The map: your idea cards as dots, your links as lines. A simple force
// layout (no library) pulls linked cards together so clusters can emerge.
// Drag to pan, pinch or scroll to zoom, tap a dot to open the card.

import { esc } from './util.js';
import { parseRef } from './refs.js';
import { store } from './store.js';
import { degree, HUB_AT } from './links.js';
import { GROUPS, groupOf } from './canon.js';

function hash(s) { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; }

function layout(nodes, edges) {
  // Seeded start positions so the map looks the same each time you open it.
  for (const n of nodes) { const a = hash(n.id) * Math.PI * 2; const r = 80 + hash(`${n.id}r`) * 220; n.x = Math.cos(a) * r; n.y = Math.sin(a) * r; n.vx = 0; n.vy = 0; }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const E = edges.map((e) => [byId.get(e.a), byId.get(e.b)]).filter(([a, b]) => a && b);
  for (let it = 0; it < 360; it++) {
    const t = 1 - it / 360;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i]; const b = nodes[j];
        let dx = a.x - b.x; let dy = a.y - b.y; let d2 = dx * dx + dy * dy || 0.01;
        if (d2 > 250000) continue;
        const f = 3200 / d2; const d = Math.sqrt(d2); dx /= d; dy /= d;
        a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
      }
    }
    for (const [a, b] of E) {
      const dx = b.x - a.x; const dy = b.y - a.y; const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = (d - 95) * 0.02; a.vx += (dx / d) * f; a.vy += (dy / d) * f; b.vx -= (dx / d) * f; b.vy -= (dy / d) * f;
    }
    for (const n of nodes) {
      n.vx -= n.x * 0.004; n.vy -= n.y * 0.004; // gentle pull to the centre
      n.x += Math.max(-20, Math.min(20, n.vx)) * t; n.y += Math.max(-20, Math.min(20, n.vy)) * t;
      n.vx *= 0.6; n.vy *= 0.6;
    }
  }
  return E;
}

export function renderMap(root) {
  const cards = store.all('cards');
  const links = store.all('links');
  if (cards.length < 3) {
    root.innerHTML = `<header class="phead"><h1>Map</h1></header>
      <section class="center-box"><p>Your map draws itself from your idea cards and the links between them.</p>
      <p class="soft">With a few dozen cards, clusters start to form across books you never planned to connect. You have ${cards.length} so far.</p>
      <a class="btn" href="#new-card">Make a card</a></section>`;
    return;
  }
  const nodes = cards.map((c) => {
    let book = 'MRK'; try { book = parseRef((c.refs ?? [])[0]).book; } catch { /* no verse */ }
    return { id: c.id, title: c.title, deg: degree(c.id), color: groupOf(book).color };
  });
  const E = layout(nodes, links);
  const xs = nodes.map((n) => n.x); const ys = nodes.map((n) => n.y);
  const pad = 60;
  let vb = { x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, w: Math.max(...xs) - Math.min(...xs) + pad * 2, h: Math.max(...ys) - Math.min(...ys) + pad * 2 };
  const used = new Set(nodes.map((n) => n.color));
  root.innerHTML = `
    <header class="phead row between"><h1>Map</h1><span class="soft small">${cards.length} cards · ${links.length} links · ${nodes.filter((n) => n.deg >= HUB_AT).length} hubs</span></header>
    <div class="legend-row">${GROUPS.filter((g) => used.has(g.color)).map((g) => `<span><i style="background:${g.color}"></i>${esc(g.name)}</span>`).join('')}<span><i class="ring"></i>hub</span></div>
    <div class="mapbox"><svg id="mapSvg" role="img" aria-label="Map of your idea cards">
      <g class="edges">${E.map(([a, b]) => `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`).join('')}</g>
      <g class="nodes">${nodes.map((n) => {
        const r = 6 + Math.min(10, n.deg * 2);
        return `<g class="node" data-id="${esc(n.id)}" transform="translate(${n.x},${n.y})">
          ${n.deg >= HUB_AT ? `<circle r="${r + 6}" class="halo" style="stroke:${n.color}"/>` : ''}
          <circle r="${r}" style="fill:${n.color}"/>
          <text y="${r + 14}" class="${n.deg >= HUB_AT ? 'hubl' : ''}">${esc(n.title.length > 34 ? `${n.title.slice(0, 32)}…` : n.title)}</text></g>`;
      }).join('')}</g></svg>
      <div class="zoom"><button data-z="0.8" aria-label="Zoom in">+</button><button data-z="1.25" aria-label="Zoom out">−</button></div>
    </div>
    <p class="soft small">Drag to move, pinch or scroll to zoom (zoom in to see every title), tap a dot to open it. Bigger dots have more links.</p>`;

  const svg = root.querySelector('#mapSvg');
  const startW = vb.w;
  const apply = () => { svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`); svg.classList.toggle('zoomed', vb.w < startW * 0.7); };
  apply();
  const zoom = (k, cx = vb.x + vb.w / 2, cy = vb.y + vb.h / 2) => {
    const w = Math.max(120, Math.min(6000, vb.w * k)); const s = w / vb.w;
    vb = { x: cx - (cx - vb.x) * s, y: cy - (cy - vb.y) * s, w, h: vb.h * s }; apply();
  };
  const toSvg = (cx, cy) => { const r = svg.getBoundingClientRect(); return [vb.x + ((cx - r.left) / r.width) * vb.w, vb.y + ((cy - r.top) / r.height) * vb.h]; };

  const pts = new Map(); let moved = 0; let pinch = null; let downOn = null;
  svg.addEventListener('pointerdown', (e) => { downOn = e.target.closest('.node'); svg.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; });
  svg.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    const prev = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
    const r = svg.getBoundingClientRect();
    if (pts.size === 1) {
      const dx = ((e.clientX - prev[0]) / r.width) * vb.w; const dy = ((e.clientY - prev[1]) / r.height) * vb.h;
      moved += Math.abs(e.clientX - prev[0]) + Math.abs(e.clientY - prev[1]);
      vb.x -= dx; vb.y -= dy; apply();
    } else if (pts.size === 2) {
      const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) { const [cx, cy] = toSvg((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); zoom(pinch / d, cx, cy); }
      pinch = d; moved = 99;
    }
  });
  const end = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; };
  svg.addEventListener('pointerup', (e) => {
    const was = moved; end(e);
    if (was < 6) { const n = downOn; if (n) location.hash = `#card/${encodeURIComponent(n.dataset.id)}`; }
  });
  svg.addEventListener('pointercancel', end);
  svg.addEventListener('wheel', (e) => { e.preventDefault(); const [cx, cy] = toSvg(e.clientX, e.clientY); zoom(e.deltaY > 0 ? 1.1 : 0.9, cx, cy); }, { passive: false });
  root.querySelector('.zoom').addEventListener('click', (e) => { const z = e.target.closest('[data-z]'); if (z) zoom(Number(z.dataset.z)); });
}
