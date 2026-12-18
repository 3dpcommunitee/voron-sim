#!/usr/bin/env python3
"""Copy an official Mainsail release into ./mainsail and patch it so that it
runs from a sub folder (GitHub Pages) and talks to the simulated Moonraker.

Usage: python3 tools/patch_mainsail.py <unzipped mainsail release dir>
Only paths and the router mode are changed. The Mainsail code is not changed.
"""
import json, re, shutil, sys
from pathlib import Path

src = Path(sys.argv[1])
dst = Path(__file__).resolve().parent.parent / 'mainsail'
if dst.exists():
    shutil.rmtree(dst)
shutil.copytree(src, dst)
(dst / 'sw.js').unlink(missing_ok=True)
for p in dst.glob('workbox-*.js'):
    p.unlink()

idx = dst / 'index.html'
h = idx.read_text()
h = re.sub(r'(href|src)="/', r'\1="', h)
shim = '<script src="../js/moonraker/shim.js"></script>\n'
h = h.replace('<script type="module"', shim + '      <script type="module"', 1)
idx.write_text(h)

n = 0
for js in (dst / 'assets').glob('*.js'):
    t = js.read_text()
    o = t
    # vite preload helper and config.json base
    t = t.replace('function(e){return`/`+e}', 'function(e){return window.__MS_BASE+e}')
    t = t.replace('(t=`/`)==null?`/`:t', '(t=window.__MS_BASE)==null?`/`:t')
    # router: hash mode, so a page reload works on a static host
    t = t.replace('base:`/`,mode:`history`', 'base:window.__MS_BASE,mode:`hash`')
    # images
    t = t.replace('`/img/', '`${window.__MS_BASE}img/')
    if t != o:
        n += 1
        js.write_text(t)
for css in (dst / 'assets').glob('*.css'):
    t = css.read_text()
    css.write_text(t.replace('url(/fonts/', 'url(../fonts/').replace('url(/img/', 'url(../img/'))

man = dst / 'manifest.webmanifest'
if man.exists():
    m = json.loads(man.read_text())
    m['start_url'] = '.'
    m['scope'] = '.'
    for i in m.get('icons', []):
        i['src'] = i['src'].lstrip('/')
    man.write_text(json.dumps(m, indent=2))

cfg = json.loads((dst / 'config.json').read_text())
cfg.update({'hostname': 'moonraker.sim', 'port': 7125, 'instancesDB': 'moonraker', 'instances': []})
(dst / 'config.json').write_text(json.dumps(cfg, indent=4))
print('patched', n, 'js files ->', dst)
