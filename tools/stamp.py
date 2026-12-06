"""Rewrite VERSION and SHELL in sw.js so every deploy refreshes the offline copy.
Run from the repo root before committing: python3 tools/stamp.py"""
import hashlib, json, os, re
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
shell = ['./', 'index.html', 'manifest.webmanifest', 'css/app.css',
         'data/books.json', 'data/plans/index.json']
for d in ('js', 'fonts', 'icons', 'data/plans', 'data/guide'):
    for f in sorted(os.listdir(os.path.join(ROOT, d))):
        p = f'{d}/{f}'
        if p not in shell: shell.append(p)
h = hashlib.sha256()
for p in shell[1:]:
    with open(os.path.join(ROOT, p), 'rb') as fh: h.update(p.encode()); h.update(fh.read())
version = h.hexdigest()[:10]
sw = os.path.join(ROOT, 'sw.js')
src = open(sw, encoding='utf8').read()
block = f"const VERSION = '{version}';\nconst SHELL = {json.dumps(shell, indent=2)};\n// STAMP-END"
src = re.sub(r"const VERSION = .*?// STAMP-END", lambda m: block, src, count=1, flags=re.S)
open(sw, 'w', encoding='utf8').write(src)
print('sw.js stamped', version, len(shell), 'files')
