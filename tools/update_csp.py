#!/usr/bin/env python3
"""Zet de SHA-256-hashes van de inline scripts (index.html en beheer/index.html) in de CSP van _headers.
Draai dit na elke wijziging aan een van beide scripts, en daarna tools/build_pages.cjs."""
import re, hashlib, base64, os, sys
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def h(path):
    s = open(os.path.join(root, path), encoding='utf-8').read()
    sc = re.findall(r'<script>(.*?)</script>', s, re.S)
    if len(sc) != 1: sys.exit(f'STOP: {path} moet precies één inline <script> hebben, gevonden: {len(sc)}')
    return 'sha256-' + base64.b64encode(hashlib.sha256(sc[0].encode('utf-8')).digest()).decode()
hashes = [h('index.html'), h('beheer/index.html')]
p = os.path.join(root, '_headers')
t = open(p, encoding='utf-8').read()
new, n = re.subn(r"script-src(?: 'sha256-[A-Za-z0-9+/=]+')+", "script-src " + ' '.join(f"'{x}'" for x in hashes), t)
if n != 1: sys.exit('STOP: script-src niet precies één keer gevonden in _headers')
open(p, 'w', encoding='utf-8').write(new)
print('site  ', hashes[0]); print('beheer', hashes[1])
