"""Make a paragraph-a-day plan from a chapter plan, splitting at the BSB's own
paragraph breaks: usually 3-6 verses, about a minute to read. Very short
paragraphs merge with the next one in the same section; long ones split.

Usage: python3 -I tools/make_paragraph_plan.py <base plan id> <new plan id>"""
import json, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = lambda *p: os.path.join(ROOT, 'data', *p)
MIN_V, MAX_V = 3, 7

def paragraphs(blocks):
    """[[verses]] per paragraph, plus where the section headings fall."""
    paras, cur, seen, breaks = [], [], set(), set()
    for b in blocks:
        if b['k'] == 'h':
            if cur: paras.append(cur); cur = []
            breaks.add(len(paras))  # a heading starts the paragraph at this index
            continue
        new = [v for v, _ in b['s'] if v and v not in seen]
        seen.update(new)
        if b['k'] == 'p' and cur and new and b['s'][0][0]:  # a new prose paragraph
            paras.append(cur); cur = []
        cur += new  # poetry lines continue the paragraph they sit in
    if cur: paras.append(cur)
    return paras, breaks

def readings_for(blocks):
    paras, breaks = paragraphs(blocks)
    merged, starts = [], []
    for i, p in enumerate(paras):
        same_section = merged and i not in breaks
        if same_section and ((len(merged[-1]) < MIN_V or len(p) < MIN_V) and len(merged[-1]) + len(p) <= MAX_V - 1 or len(p) == 1):
            merged[-1] += p  # a lone closing verse always stays with its story
        else:
            merged.append(p)
    out = []
    for s in merged:
        while len(s) > MAX_V:
            parts = -(-len(s) // MAX_V); n = -(-len(s) // parts)
            out.append(s[:n]); s = s[n:]
        out.append(s)
    return [(s[0], s[-1]) for s in out]

base_id, new_id = sys.argv[1], sys.argv[2]
index = json.load(open(D('plans', 'index.json')))
base = json.load(open(D('plans', next(p['file'] for p in index if p['id'] == base_id))))
cache = {}
readings = []
for r in base['readings']:
    book, ch = r.split(' ')
    if book not in cache: cache[book] = json.load(open(D('bible', 'bsb', f'{book}.json')))
    readings += [f'{book} {ch}:{a}-{b}' if a != b else f'{book} {ch}:{a}' for a, b in readings_for(cache[book][ch])]
plan = {'id': new_id, 'name': f"{base['name']}, a paragraph a day", 'short': f"{base['short']} · a paragraph a day",
        'description': 'The same order as the 5x5x5 plan, one paragraph a day: usually three to six verses, about a minute. Read it, write a line if something stood out, and you’re done. Tap “Keep going” any day you want more.',
        'source': base.get('source', ''), 'basedOn': base_id, 'daysPerWeek': base.get('daysPerWeek', 5), 'readings': readings}
json.dump(plan, open(D('plans', f'{new_id}.json'), 'w'), ensure_ascii=False, indent=1)
index = [p for p in index if p['id'] != new_id]
index.insert(0, {'id': new_id, 'name': plan['name'], 'short': plan['short'], 'description': plan['description'], 'file': f'{new_id}.json',
                 'length': len(readings), 'daysPerWeek': plan['daysPerWeek'], 'basedOn': base_id})
json.dump(index, open(D('plans', 'index.json'), 'w'), ensure_ascii=False, indent=1)
sizes = [b - a + 1 for a, b in (map(int, r.split(':')[1].split('-')) if '-' in r else (int(r.split(':')[1]),) * 2 for r in readings)]
print(new_id, len(readings), 'readings; verses per day: avg', round(sum(sizes) / len(sizes), 1), 'min', min(sizes), 'max', max(sizes))
print(readings[:12])
