// Offline support.
//
// - The app shell (page, styles, scripts, fonts, plans, guides) is stored on
//   install, so the app opens with no connection.
// - Bible text and study notes are stored the first time they're used, and the
//   app warms the cache for every book in your plan in the background.
// - Everything is served from the cache first and refreshed in the background
//   (stale-while-revalidate), so corrections arrive on the next launch.
//
// VERSION and SHELL below are rewritten by tools/stamp.py; don't edit them by hand.

const VERSION = '6edb06fd1e';
const SHELL = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "css/app.css",
  "data/books.json",
  "data/plans/index.json",
  "js/app.js",
  "js/canon.js",
  "js/data.js",
  "js/graph.js",
  "js/links.js",
  "js/map.js",
  "js/merge.js",
  "js/pages.js",
  "js/progress.js",
  "js/refs.js",
  "js/store.js",
  "js/sync.js",
  "js/ui.js",
  "js/util.js",
  "js/vine.js",
  "js/weekly.js",
  "fonts/inter-latin-400-normal.woff2",
  "fonts/inter-latin-500-normal.woff2",
  "fonts/inter-latin-600-normal.woff2",
  "fonts/literata-latin-400-normal.woff2",
  "fonts/literata-latin-600-normal.woff2",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "data/plans/navigators-5x5x5-paragraphs.json",
  "data/plans/navigators-5x5x5-sections.json",
  "data/plans/navigators-5x5x5.json",
  "data/guide/1CO.json",
  "data/guide/1JN.json",
  "data/guide/1PE.json",
  "data/guide/1TH.json",
  "data/guide/1TI.json",
  "data/guide/2CO.json",
  "data/guide/2JN.json",
  "data/guide/2PE.json",
  "data/guide/2TH.json",
  "data/guide/2TI.json",
  "data/guide/3JN.json",
  "data/guide/ACT.json",
  "data/guide/COL.json",
  "data/guide/EPH.json",
  "data/guide/GAL.json",
  "data/guide/HEB.json",
  "data/guide/JAS.json",
  "data/guide/JHN.json",
  "data/guide/JUD.json",
  "data/guide/LUK.json",
  "data/guide/MAT.json",
  "data/guide/MRK.json",
  "data/guide/PHM.json",
  "data/guide/PHP.json",
  "data/guide/REV.json",
  "data/guide/ROM.json",
  "data/guide/TIT.json"
];
// STAMP-END

const SHELL_CACHE = `shell-${VERSION}`;
const DATA_CACHE = 'data-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((c) => c.addAll(SHELL.map((p) => new Request(p, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('shell-') && key !== SHELL_CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // sync requests go straight to the network

  if (req.mode === 'navigate') {
    event.respondWith(staleWhileRevalidate(new Request(new URL('./', self.registration.scope)), SHELL_CACHE));
    return;
  }
  const isData = url.pathname.includes('/data/bible/') || url.pathname.includes('/data/tyndale/') || url.pathname.includes('/data/xref/');
  event.respondWith(staleWhileRevalidate(req, isData ? DATA_CACHE : SHELL_CACHE));
});

async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req, { ignoreSearch: true });
  const network = fetch(req).then((res) => {
    if (res.ok) cache.put(req, res.clone());
    return res;
  }).catch(() => null);
  if (cached) { void network; return cached; } // refresh in the background
  const res = await network;
  return res ?? new Response('Offline and not saved yet', { status: 503, statusText: 'Offline' });
}
