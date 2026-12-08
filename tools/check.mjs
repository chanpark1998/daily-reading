// Sanity checks before committing: node tools/check.mjs
// - the merge function in js/merge.js and backend/Code.gs is identical
// - merge rules behave as expected
// - every plan reading points at a real chapter and verse range
// - every data file parses
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { mergeStates } from '../js/merge.js';
import { parseRef } from '../js/refs.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const block = (s) => s.slice(s.indexOf('// MERGE-START'), s.indexOf('// MERGE-END'));
let failures = 0;
const check = (name, fn) => { try { fn(); console.log('ok  ', name); } catch (e) { failures++; console.log('FAIL', name, '\n     ', e.message); } };

check('merge.js and Code.gs match', () => assert.equal(block(read('js/merge.js')), block(read('backend/Code.gs'))));

check('newer record wins, nothing is dropped', () => {
  const a = { progress: { p: { pos: 3, updatedAt: 10 } }, entries: { x: { id: 'x', updatedAt: 5 } }, settings: { translation: 'esv', updatedAt: 1 } };
  const b = { progress: { p: { pos: 2, updatedAt: 20 } }, entries: { y: { id: 'y', updatedAt: 6 } }, settings: { translation: 'bsb', updatedAt: 2 } };
  const m = mergeStates(a, b);
  assert.equal(m.progress.p.pos, 2);
  assert.deepEqual(Object.keys(m.entries).sort(), ['x', 'y']);
  assert.equal(m.settings.translation, 'bsb');
  assert.deepEqual(mergeStates(m, a), m, 'merging is idempotent');
  assert.deepEqual(mergeStates(a, b), mergeStates(b, a), 'order does not matter when times differ');
});

check('a cleared draft stays cleared', () => {
  const old = { drafts: { k: { s: 'hi', updatedAt: 1 } } };
  const cleared = { drafts: { k: { cleared: true, updatedAt: 2 } } };
  assert.equal(mergeStates(old, cleared).drafts.k.cleared, true);
  assert.equal(mergeStates(cleared, old).drafts.k.cleared, true);
});

check('empty and missing inputs', () => {
  assert.deepEqual(mergeStates(null, undefined), { v: 1, settings: {}, progress: {}, entries: {}, drafts: {}, cards: {}, links: {}, bound: {}, deck: {}, structures: {}, reviews: {} });
});

const books = JSON.parse(read('data/books.json'));
const byId = Object.fromEntries(books.map((b) => [b.id, b]));
check('books.json has 66 books', () => assert.equal(books.length, 66));

const index = JSON.parse(read('data/plans/index.json'));
for (const meta of index) {
  check(`plan ${meta.id}`, () => {
    const plan = JSON.parse(read(`data/plans/${meta.file}`));
    assert.equal(plan.id, meta.id);
    assert.equal(plan.readings.length, meta.length, 'length in index.json');
    for (const r of plan.readings) {
      const ref = parseRef(r);
      const book = byId[ref.book];
      assert.ok(book, `unknown book in "${r}"`);
      assert.ok(ref.chapter >= 1 && ref.chapter <= book.chapters, `no such chapter: "${r}"`);
      if (ref.from != null) {
        const ch = JSON.parse(read(`data/bible/bsb/${ref.book}.json`))[String(ref.chapter)];
        const max = Math.max(...ch.filter((b) => b.s).flatMap((b) => b.s.map(([v]) => v)));
        assert.ok(ref.from >= 1 && ref.to <= max && ref.from <= ref.to, `bad verses: "${r}" (chapter has ${max})`);
      }
    }
  });
}

check('all data files parse', () => {
  const walk = (d) => readdirSync(join(root, d), { withFileTypes: true }).forEach((e) => {
    const p = `${d}/${e.name}`;
    if (e.isDirectory()) walk(p); else if (p.endsWith('.json')) JSON.parse(read(p));
  });
  walk('data');
});

if (failures) { console.log(`\n${failures} check(s) failed`); process.exit(1); }
console.log('\nall checks passed');
