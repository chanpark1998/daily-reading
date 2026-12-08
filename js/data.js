// Loads the read-only content in data/. Every file is cached in memory after
// the first fetch; the service worker keeps them available offline.

const cache = new Map();

async function getJSON(path) {
  if (!cache.has(path)) {
    const p = fetch(path).then((r) => {
      if (!r.ok) throw new Error(`${path}: ${r.status}`);
      return r.json();
    });
    cache.set(path, p);
    p.catch(() => cache.delete(path)); // allow a retry after a failure
  }
  return cache.get(path);
}

/** Missing optional content (e.g. no guide for an Old Testament book) resolves to null. */
const optional = (p) => p.catch(() => null);

export const data = {
  books: () => getJSON('data/books.json'),
  planIndex: () => getJSON('data/plans/index.json'),
  plan: (file) => getJSON(`data/plans/${file}`),
  chapter: (book, ch) => getJSON(`data/bible/bsb/${book}.json`).then((b) => b[String(ch)] ?? []),
  notes: (book) => optional(getJSON(`data/tyndale/notes/${book}.json`)),
  intro: (book) => optional(getJSON(`data/tyndale/intros/${book}.json`)),
  guide: (book) => optional(getJSON(`data/guide/${book}.json`)),
  /** Cross-references from a book's verses: { "3:16": ["ROM 5:8", …] }. */
  xref: (book) => optional(getJSON(`data/xref/${book}.json`)).then((x) => x ?? {}),
};

/** Resolves once the service worker controls this page, so fetches get cached. */
function whenControlled() {
  if (!('serviceWorker' in navigator)) return Promise.reject(new Error('no service worker'));
  if (navigator.serviceWorker.controller) return Promise.resolve();
  return new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
}

/** Warm the offline cache for the books a plan uses, a little at a time. */
export async function prefetchBooks(bookIds) {
  try { await whenControlled(); } catch { return; }
  for (const id of bookIds) {
    try {
      await Promise.all([
        fetch(`data/bible/bsb/${id}.json`),
        fetch(`data/tyndale/notes/${id}.json`),
        fetch(`data/tyndale/intros/${id}.json`),
        fetch(`data/guide/${id}.json`).catch(() => null),
        fetch(`data/xref/${id}.json`),
      ]);
    } catch { return; } // offline: try again next launch
    await new Promise((r) => setTimeout(r, 150));
  }
}
