// How two copies of your data are combined during sync.
//
// Every record carries an `updatedAt` time (ms). For each record, the newer
// copy wins. Nothing is ever hard-deleted: a removed entry keeps its id with
// `deleted: true`, and a finished draft is kept as `cleared: true`, so a
// device that was offline can't bring it back.
//
// The same function is copied into backend/Code.gs. tools/check.mjs fails if
// the two copies ever drift apart.

// MERGE-START
function mergeStates(a, b) {
  a = a || {};
  b = b || {};
  const newer = (x, y) => {
    if (!x) return y;
    if (!y) return x;
    return (y.updatedAt || 0) > (x.updatedAt || 0) ? y : x;
  };
  const mergeMap = (x, y) => {
    const out = {};
    const keys = new Set([...Object.keys(x || {}), ...Object.keys(y || {})]);
    for (const k of keys) out[k] = newer((x || {})[k], (y || {})[k]);
    return out;
  };
  // settings is one record; every other top-level key is a map of records by id.
  const out = { v: 1, settings: newer(a.settings, b.settings) || {} };
  const kinds = new Set(['progress', 'entries', 'drafts', 'cards', 'links', 'bound', 'deck', 'structures', 'reviews',
    ...Object.keys(a), ...Object.keys(b)]);
  for (const k of kinds) {
    if (k === 'v' || k === 'settings') continue;
    out[k] = mergeMap(a[k], b[k]);
  }
  return out;
}
// MERGE-END

export { mergeStates };
