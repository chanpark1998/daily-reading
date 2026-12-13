"""Make a section-a-day plan from a chapter plan, splitting at the BSB's own
section headings (merging very short sections and splitting very long ones).
Also writes each book's verse counts into data/books.json.

Usage: python3 -I tools/make_section_plan.py <base plan id> <new plan id>"""
import json, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = lambda *p: os.path.join(ROOT, 'data', *p)
MIN_V, MAX_V = 6, 16

def chapter_verses(book):
    data = json.load(open(D('bible', 'bsb', f'{book}.json')))
    out = {}
    for c, blocks in data.items():
        out[int(c)] = max([v for b in blocks if b['k'] != 'h' for v, _ in b['s']] or [0])
    return data, out

def sections(data, ch):
    secs, cur = [], []
    for b in data[str(ch)]:
        if b['k'] == 'h':
            if cur: secs.append(cur); cur = []
            continue
        for v, _ in b['s']:
            if v and v not in cur: cur.append(v)
    if cur: secs.append(cur)
    merged = []
    for s in secs:
        if merged and (len(s) < MIN_V or len(merged[-1]) < MIN_V) and len(merged[-1]) + len(s) <= MAX_V: merged[-1] += s
        else: merged.append(s)
    final = []
    for s in merged:
        while len(s) > MAX_V + 4:
            parts = -(-len(s) // MAX_V); n = -(-len(s) // parts)
            final.append(s[:n]); s = s[n:]
        final.append(s)
    return [(s[0], s[-1]) for s in final]

base_id, new_id = sys.argv[1], sys.argv[2]
index = json.load(open(D('plans', 'index.json')))
base = json.load(open(D('plans', next(p['file'] for p in index if p['id'] == base_id))))
books = json.load(open(D('books.json')))
cache = {}
readings = []
for r in base['readings']:
    book, ch = r.split(' '); ch = int(ch)
    if book not in cache: cache[book] = chapter_verses(book)
    data, _ = cache[book]
    readings += [f'{book} {ch}:{a}-{b}' for a, b in sections(data, ch)]
for b in books:
    if b['id'] not in cache: cache[b['id']] = chapter_verses(b['id'])
    counts = cache[b['id']][1]
    b['verses'] = [counts[c] for c in range(1, b['chapters'] + 1)]
json.dump(books, open(D('books.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
plan = {'id': new_id, 'name': f"{base['name']}, a section a day", 'short': f"{base['short']} · a section a day",
        'description': 'The same order as the 5x5x5 plan, one short section a day (about 11 verses, a minute or two), split at the Bible’s own section headings. Tap “Keep going” for more.',
        'source': base.get('source', ''), 'basedOn': base_id, 'daysPerWeek': base.get('daysPerWeek', 5), 'readings': readings}
json.dump(plan, open(D('plans', f'{new_id}.json'), 'w'), ensure_ascii=False, indent=1)
index = [p for p in index if p['id'] != new_id]
index.insert(0, {'id': new_id, 'name': plan['name'], 'short': plan['short'], 'description': plan['description'], 'file': f'{new_id}.json', 'length': len(readings), 'daysPerWeek': plan['daysPerWeek'], 'basedOn': base_id})
json.dump(index, open(D('plans', 'index.json'), 'w'), ensure_ascii=False, indent=1)
print(new_id, len(readings), 'readings')
