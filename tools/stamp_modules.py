#!/usr/bin/env python3
"""Cache fix for the web site: give every JS module a version (?v=<hash of the file>).

GitHub Pages lets browsers keep files for 10 minutes or more. A phone could then mix a new
app.js with an old module, and the page stops loading. An import map in each page sends every
module import to "file.js?v=<hash>", so a changed file always has a new URL.

Run before each commit that changes js/ (tests/run.mjs checks that the map is up to date):
    python3 tools/stamp_modules.py
"""
import base64, hashlib, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGES = ['index.html', 'cosmetics.html', 'camera.html', 'boards.html']


def files():
    out = []
    for d, _, fs in os.walk(os.path.join(ROOT, 'js')):
        out += [os.path.relpath(os.path.join(d, f), ROOT).replace(os.sep, '/') for f in fs if f.endswith('.js')]
    out.append('vendor/three.bundle.min.js')
    return sorted(out)


def build_map():
    imports = {}
    for f in files():
        h = hashlib.sha1(open(os.path.join(ROOT, f), 'rb').read()).hexdigest()[:10]
        imports['./' + f] = './' + f + '?v=' + h
    return imports


def stamp(check=False):
    imports = build_map()
    body = json.dumps({'imports': imports}, separators=(',', ':'))
    block = '<script type="importmap" id="vmap">' + body + '</script>'
    # pages with a Content-Security-Policy must allow this inline map by its hash
    csp_hash = "'sha256-" + base64.b64encode(hashlib.sha256(body.encode()).digest()).decode() + "'"

    changed = []
    for page in PAGES:
        p = os.path.join(ROOT, page)
        if not os.path.exists(p):
            continue
        s = open(p, encoding='utf-8').read()
        n = re.sub(r'<script type="importmap" id="vmap">.*?</script>\n?', '', s, flags=re.S)
        # the entry module: src="js/x.js" or "js/x.js?v=..."
        n = re.sub(r'(<script type="module" src=")(js/[\w/.-]+\.js)(\?v=\w+)?(")',
                   lambda m: m.group(1) + m.group(2) + '?v=' + imports['./' + m.group(2)][-10:] + m.group(4), n)
        i = n.find('<script type="module"')
        if i < 0:
            continue
        n = n[:i] + block + '\n' + n[i:]
        n = re.sub(r"(script-src 'self')( 'sha256-[A-Za-z0-9+/=]+')?", lambda m: m.group(1) + ' ' + csp_hash, n)
        if n != s:
            changed.append(page)
            if not check:
                open(p, 'w', encoding='utf-8').write(n)
    # Mainsail page: the Moonraker shim (a plain script)
    p = os.path.join(ROOT, 'mainsail/index.html')
    s = open(p, encoding='utf-8').read()
    n = re.sub(r'\.\./js/moonraker/shim\.js(\?v=\w+)?"', '../js/moonraker/shim.js?v=' + imports['./js/moonraker/shim.js'][-10:] + '"', s)
    if n != s:
        changed.append('mainsail/index.html')
        if not check:
            open(p, 'w', encoding='utf-8').write(n)
    return changed


if __name__ == '__main__':
    ch = stamp(check='--check' in sys.argv)
    if '--check' in sys.argv:
        print('out of date: ' + ', '.join(ch) if ch else 'ok')
        sys.exit(1 if ch else 0)
    print('stamped', ', '.join(ch) or 'nothing changed')
