// Reading references used by plans.
//
// A plan reading is a string like "MRK 1" (a whole chapter) or "MAT 5:1-26"
// (part of a chapter). Book ids are the standard USFM codes found in
// data/books.json, which also match the Bible app's links.

const RE = /^([1-3]?[A-Z]{2,3})\s+(\d+)(?::(\d+)(?:-(\d+))?)?$/;

/** @returns {{book:string, chapter:number, from:number|null, to:number|null}} */
export function parseRef(s) {
  const m = RE.exec(String(s).trim());
  if (!m) throw new Error(`Bad reading reference: "${s}"`);
  const from = m[3] ? Number(m[3]) : null;
  const to = m[4] ? Number(m[4]) : from;
  return { book: m[1], chapter: Number(m[2]), from, to };
}

/** "Mark 1", "Matthew 5:1–26" */
export function formatRef(ref, booksById) {
  const r = typeof ref === 'string' ? parseRef(ref) : ref;
  const name = booksById[r.book]?.name ?? r.book;
  if (r.from == null) return `${name} ${r.chapter}`;
  return r.to && r.to !== r.from ? `${name} ${r.chapter}:${r.from}–${r.to}` : `${name} ${r.chapter}:${r.from}`;
}

/** True when verse v falls inside the reference's range. */
export function inRange(ref, v) {
  return ref.from == null || (v >= ref.from && v <= ref.to);
}

const VERSIONS = { esv: [59, 'ESV'], nlt: [116, 'NLT'] };

/** Link that opens the passage in the Bible app (or bible.com). */
export function bibleAppUrl(ref, version) {
  const [id, abbr] = VERSIONS[version] ?? VERSIONS.esv;
  const verses = ref.from == null ? '' : `.${ref.from}${ref.to && ref.to !== ref.from ? `-${ref.to}` : ''}`;
  return `https://www.bible.com/bible/${id}/${ref.book}.${ref.chapter}${verses}.${abbr}`;
}
