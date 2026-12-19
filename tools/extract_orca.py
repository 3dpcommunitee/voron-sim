#!/usr/bin/env python3
"""Make js/orca/orca-data.js from an OrcaSlicer source tree.

It reads:
  src/libslic3r/PrintConfig.cpp   option names, labels, tooltips, units, limits, choices, defaults
  src/slic3r/GUI/Tab.cpp          the pages, groups and lines of the Process / Filament / Printer settings
  resources/profiles/Voron/...    the Voron printer and process presets
  resources/profiles/OrcaFilamentLibrary/...  the Generic filament presets

Use:  python3 tools/extract_orca.py /path/to/OrcaSlicer
Get the source (small sparse clone):
  git clone --depth 1 --filter=blob:none --sparse https://github.com/OrcaSlicer/OrcaSlicer.git orca
  cd orca && git sparse-checkout set --no-cone /src/libslic3r/PrintConfig.cpp /src/slic3r/GUI/Tab.cpp \
     '/resources/profiles/Voron/*' '/resources/profiles/OrcaFilamentLibrary/filament/*'

The text in the output (labels, tooltips, presets) comes from OrcaSlicer (AGPL-3.0).
"""
import glob
import json
import os
import re
import subprocess
import sys

ROOT = sys.argv[1] if len(sys.argv) > 1 else '/home/user/orca'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'js', 'orca', 'orca-data.js')

STR = re.compile(r'"((?:[^"\\]|\\.)*)"')


def unescape(s):
    return (s.replace('\\n', '\n').replace('\\t', '\t').replace('\\"', '"')
             .replace("\\'", "'").replace('\\\\', '\\').replace('\\u2103', '°C'))


def strings_in(expr):
    return ''.join(unescape(m) for m in STR.findall(expr))


# ------------------------------------------------------------------ PrintConfig.cpp
def parse_print_config(path):
    src = open(path, encoding='utf-8').read()
    # numeric constants used as defaults
    consts = {}
    for m in re.finditer(r'(?:#define|constexpr\s+\w+|const\s+\w+)\s+([A-Z_][A-Z0-9_]+)\s*=?\s*([-\d.]+)', src):
        consts[m.group(1)] = float(m.group(2))
    consts.setdefault('INITIAL_LAYER_HEIGHT', 0.2)
    # enum maps: s_keys_map_BedType = { { "Cool Plate", btPC }, ... }
    enum_consts = {}
    for m in re.finditer(r's_keys_map_(\w+)\s*=\s*\{(.*?)\n\};', src, re.S):
        for v, c in re.findall(r'\{\s*"([^"]+)"\s*,\s*(\w+)\s*\}', m.group(2)):
            enum_consts.setdefault(c, v)
    starts = [m for m in re.finditer(r'def\s*=\s*this->add(?:_nullable)?\(\s*"([^"]+)"\s*,\s*(co\w+)\s*\)', src)]
    opts = {}
    for i, m in enumerate(starts):
        end = starts[i + 1].start() if i + 1 < len(starts) else len(src)
        block = src[m.end():end]
        # stop at the end of the function body (a line with only "}")
        cut = re.search(r'\n\}\s*\n', block)
        if cut:
            block = block[:cut.start()]
        key, ctype = m.group(1), m.group(2)
        o = {'type': ctype[2:]}

        def attr(name):
            a = re.search(r'def->' + name + r'\s*=\s*(.*?);\s*(?://[^\n]*)?\n', block, re.S)
            return a.group(1) if a else None
        for name, out in (('label', 'label'), ('full_label', 'full'), ('tooltip', 'tip'), ('sidetext', 'unit'), ('category', 'cat')):
            v = attr(name)
            if v is not None:
                s = strings_in(v)
                if s:
                    o[out] = s
        for name in ('min', 'max'):
            v = attr(name)
            if v is not None:
                v = v.strip()
                try:
                    o[name] = float(v)
                except ValueError:
                    if v in consts:
                        o[name] = consts[v]
        mode = attr('mode')
        if mode:
            o['mode'] = {'comSimple': 0, 'comAdvanced': 1, 'comDevelop': 2}.get(mode.strip(), 1)
        else:
            o['mode'] = 0  # ConfigOptionDef default is comSimple
        if re.search(r'def->multiline\s*=\s*true', block):
            o['multiline'] = True
        if re.search(r'def->gui_type\s*=\s*ConfigOptionDef::GUIType::f_enum_open', block):
            o['open'] = True
        if re.search(r'def->gui_type\s*=\s*ConfigOptionDef::GUIType::color', block):
            o['color'] = True
        vals = [unescape(x) for x in re.findall(r'enum_values\.(?:push_back|emplace_back)\(\s*"((?:[^"\\]|\\.)*)"\s*\)', block)]
        labs = [strings_in(x) for x in re.findall(r'enum_labels\.(?:push_back|emplace_back)\((.*?)\);', block)]
        if vals:
            o['enum'] = [[v, labs[k] if k < len(labs) and labs[k] else v] for k, v in enumerate(vals)]
        d = re.search(r'set_default_value\(\s*new\s+ConfigOption(\w+?)(?:Nullable)?(?:<\s*(\w+)\s*>)?\s*(\(|\{)(.*?)(\)|\})\s*\)\s*;', block, re.S)
        if d:
            raw = d.group(4).strip()
            if d.group(1).startswith('Enum') and raw in enum_consts:
                o['def'] = enum_consts[raw]
            else:
                o['def'] = parse_default(d.group(1), d.group(2), d.group(4), o, consts)
        opts[key] = o
    # machine limits are made in a loop over the axes
    axes = {'x': (500, 1000, 10), 'y': (500, 1000, 10), 'z': (12, 500, 0.2), 'e': (120, 5000, 2.5)}
    for a, (sp, acc, jerk) in axes.items():
        A = a.upper()
        opts['machine_max_speed_' + a] = {'type': 'Floats', 'label': 'Maximum speed ' + A, 'full': 'Maximum speed ' + A, 'tip': f'Maximum speed of the {A} axis', 'unit': 'mm/s', 'min': 0, 'mode': 0, 'def': sp}
        opts['machine_max_acceleration_' + a] = {'type': 'Floats', 'label': 'Maximum acceleration ' + A, 'full': 'Maximum acceleration ' + A, 'tip': f'Maximum acceleration of the {A} axis', 'unit': 'mm/s²', 'min': 0, 'mode': 0, 'def': acc}
        opts['machine_max_jerk_' + a] = {'type': 'Floats', 'label': 'Maximum jerk ' + A, 'full': 'Maximum jerk ' + A, 'tip': f'Maximum jerk of the {A} axis', 'unit': 'mm/s', 'min': 0, 'mode': 0, 'def': jerk}
    return opts


def camel_to_snake(s):
    return re.sub(r'(?<!^)(?=[A-Z])', '_', s).lower()


def parse_default(kind, templ, raw, o, consts):
    raw = raw.strip()
    if kind.startswith('Enum'):
        name = raw.strip()
        if 'enum' in o:
            # spAligned -> aligned, ipGrid -> grid, btPEI -> pei ...
            tail = re.sub(r'^[a-z]+(?=[A-Z])', '', name)
            cand = [tail.lower(), camel_to_snake(tail)]
            for v, _ in o['enum']:
                if v.lower().replace(' ', '').replace('_', '').replace('-', '') in [c.replace('_', '') for c in cand]:
                    return v
            for v, _ in o['enum']:
                if tail.lower() in v.lower().replace('_', '').replace(' ', ''):
                    return v
            return o['enum'][0][0]
        return name
    if kind in ('String', 'Strings'):
        s = STR.findall(raw)
        return unescape(s[0]) if s else ''
    if kind in ('Bool', 'Bools'):
        return 'true' in raw.lower()
    if kind in ('Points', 'Point'):
        nums = re.findall(r'-?\d+(?:\.\d+)?', raw)
        pts = [f'{nums[i]}x{nums[i + 1]}' for i in range(0, len(nums) - 1, 2)]
        return pts if kind == 'Points' else (pts[0] if pts else '0x0')
    if kind == 'FloatOrPercent' or kind == 'FloatsOrPercents':
        nums = re.findall(r'-?\d+(?:\.\d+)?', raw)
        pct = 'true' in raw
        if nums:
            return f'{nums[0]}%' if pct else float(nums[0])
        return 0
    if kind in ('Percent', 'Percents'):
        nums = re.findall(r'-?\d+(?:\.\d+)?', raw)
        return f'{nums[0]}%' if nums else '0%'
    nums = re.findall(r'-?\d+(?:\.\d+)?(?:e-?\d+)?', raw)
    if nums:
        v = float(nums[0])
        return int(v) if kind in ('Int', 'Ints') else v
    for c, v in consts.items():
        if c in raw:
            return v
    return None


# ------------------------------------------------------------------ Tab.cpp
def parse_tabs(path):
    lines = open(path, encoding='utf-8').read().split('\n')
    # option lists that Tab.cpp loops over (src/libslic3r/PublishSettings.cpp)
    lists = {}
    pub = os.path.join(ROOT, 'src/libslic3r/PublishSettings.cpp')
    if os.path.exists(pub):
        ps = open(pub, encoding='utf-8').read()
        for m in re.finditer(r'&\s*(publishable_\w+)\(\)\s*\{(.*?)\n\}', ps, re.S):
            lists[m.group(1)] = re.findall(r'\{\s*"(\w+)"\s*,', m.group(2))

    def region(header):
        for i, l in enumerate(lines):
            if l.startswith(header):
                j = i + 1
                while j < len(lines) and not re.match(r'^(void|PageShp|bool|wxSizer|static|[A-Za-z_:<>\*& ]+\s+Tab\w*::)\S*', lines[j]):
                    j += 1
                return lines[i:j]
        return []

    def walk(src):
        pages, page, group = [], None, None
        vars_, pending, gvars = {}, {}, {}
        for raw in src:
            l = raw.strip()
            if l.startswith('//'):
                continue
            l = re.sub(r'\s//.*$', '', l)
            m = re.search(r'add_options_page\(\s*L\("([^"]+)"\)\s*,\s*"([^"]*)"', l)
            if m:
                page = {'title': m.group(1), 'icon': m.group(2), 'groups': []}
                pages.append(page)
                group = None
                continue
            m = re.search(r'new_optgroup\(\s*L\("([^"]+)"\)(?:\s*,\s*L?"([^"]*)")?', l)
            if m and page is not None:
                group = {'title': m.group(1), 'icon': m.group(2) or '', 'lines': []}
                page['groups'].append(group)
                v = re.search(r'(\w+)\s*=\s*\w+->new_optgroup', l)
                gvars[v.group(1) if v else 'optgroup'] = group
                if not v or v.group(1) == 'optgroup':
                    gvars['optgroup'] = group
                continue
            if group is None:
                continue
            gv = re.search(r'(\w+)->append_(?:single_option_line|line)\(', l)
            tgt = gvars.get(gv.group(1), group) if gv else group
            m = re.search(r':\s*(publishable_\w+)\(\)', l)
            if m:
                tgt['lines'].extend({'keys': [k]} for k in lists.get(m.group(1), []))
                continue
            if 'append_option_line(optgroup, speed_axis' in l:
                tgt['lines'].extend({'keys': ['machine_max_speed_' + a]} for a in 'xyze')
                continue
            m = re.search(r'(\w+)\s*=\s*\w*->get_option\(\s*"([^"]+)"', l)
            if m:
                vars_[m.group(1)] = m.group(2)
            m = re.search(r'(?:Line\s+)?(\w+)\s*=?\s*\{\s*L\("((?:[^"\\]|\\.)*)"\)', l)
            if m and 'line' in m.group(1).lower():
                pending[m.group(1)] = {'label': m.group(2), 'keys': []}
            m = re.search(r'(?:Line\s+)?(\w+)\s*=?\s*\{\s*(?:L)?""', l)
            if m and 'line' in m.group(1).lower():
                pending[m.group(1)] = {'label': '', 'keys': []}
            m = re.search(r'(\w+)\.append_option\(\s*(?:\w+->get_option\(\s*"([^"]+)"|(\w+)\s*[,)])', l)
            if m:
                key = m.group(2) or vars_.get(m.group(3))
                pending.setdefault(m.group(1), {'label': '', 'keys': []})
                if key:
                    pending[m.group(1)]['keys'].append(key)
                continue
            m = re.search(r'append_line\(\s*(\w+)\s*\)', l)
            if m and m.group(1) in pending:
                ln = pending.pop(m.group(1))
                if ln['keys']:
                    tgt['lines'].append(ln)
                continue
            m = re.search(r'append_single_option_line\(\s*"([^"]+)"', l) or \
                re.search(r'append_option_line\(\s*\w+\s*,\s*"([^"]+)"', l) or \
                re.search(r'create_line_with_widget\(\s*[\w.()]+\s*,\s*"([^"]+)"', l)
            if m:
                k = m.group(1)
                if k.endswith('_') and '+ axis' in l:
                    # a loop over the axes (machine limits)
                    tgt['lines'].extend({'keys': [k + a]} for a in 'xyze')
                else:
                    tgt['lines'].append({'keys': [k]})
                continue
            m = re.search(r'append_single_option_line\(\s*(\w+)\s*[,)]', l)
            if m and m.group(1) in vars_:
                tgt['lines'].append({'keys': [vars_[m.group(1)]]})
        for p in pages:
            p['groups'] = [g for g in p['groups'] if g['lines']]
        return [p for p in pages if p['groups']]

    process = walk(region('void TabPrint::build()'))
    filament = walk(region('void TabFilament::build()'))
    printer = walk(region('void TabPrinter::build_fff()'))
    kin = walk(region('PageShp TabPrinter::build_kinematics_page()'))
    unreg = walk(region('void TabPrinter::build_unregular_pages'))
    extr = [p for p in unreg if p['title'] == 'Extruder']
    mm = [p for p in unreg if p['title'] == 'Multimaterial']
    notes = [p for p in printer if p['title'] == 'Notes']
    printer = [p for p in printer if p['title'] != 'Notes'] + extr + kin + mm + notes
    return {'process': process, 'filament': filament, 'printer': printer}


# ------------------------------------------------------------------ profiles
def load_profiles(root):
    files = {}
    pats = [os.path.join(root, 'resources/profiles/Voron/**/*.json'),
            os.path.join(root, 'resources/profiles/OrcaFilamentLibrary/filament/**/*.json')]
    for pat in pats:
        for f in glob.glob(pat, recursive=True):
            try:
                d = json.load(open(f, encoding='utf-8'))
            except Exception:
                continue
            if isinstance(d, dict) and 'name' in d:
                files[d['name']] = d

    def resolve(name, seen=()):
        d = files[name]
        base = {}
        if d.get('inherits') and d['inherits'] in files and d['inherits'] not in seen:
            base = resolve(d['inherits'], seen + (name,))
        out = dict(base)
        out.update({k: v for k, v in d.items() if k not in ('inherits', 'from', 'setting_id', 'instantiation', 'filament_id', 'version', 'base_id')})
        return out

    printers, processes, filaments = {}, {}, {}
    for name, d in files.items():
        if str(d.get('instantiation', 'false')).lower() != 'true':
            continue
        r = resolve(name)
        t = d.get('type')
        if t == 'machine':
            printers[name] = r
        elif t == 'process':
            processes[name] = r
        elif t == 'filament' and name.startswith('Generic '):
            filaments[name] = r
    return printers, processes, filaments


def flatten(v):
    # profile values are strings or 1-item lists of strings
    if isinstance(v, list) and len(v) == 1 and not isinstance(v[0], list):
        return v[0]
    return v


def main():
    opts = parse_print_config(os.path.join(ROOT, 'src/libslic3r/PrintConfig.cpp'))
    tabs = parse_tabs(os.path.join(ROOT, 'src/slic3r/GUI/Tab.cpp'))
    # keep only options that a page shows, plus a few the UI needs
    used = set()
    for t in tabs.values():
        for p in t:
            for g in p['groups']:
                for ln in g['lines']:
                    used.update(ln['keys'])
    used.update(['curr_bed_type', 'filament_colour', 'filament_type', 'filament_settings_id',
                 'print_settings_id', 'printer_settings_id', 'printer_model', 'nozzle_diameter',
                 'printable_area', 'printable_height', 'filament_diameter', 'filament_density', 'filament_cost'])
    missing = [k for k in sorted(used) if k not in opts]
    for k in missing:
        # filament_* overrides are made in a loop from the printer option
        if k.startswith('filament_') and k[9:] in opts:
            opts[k] = dict(opts[k[9:]])
    out_opts = {k: opts[k] for k in sorted(used) if k in opts}
    still = [k for k in sorted(used) if k not in opts]
    printers, processes, filaments = load_profiles(ROOT)

    def keep(d):
        return {k: flatten(v) for k, v in sorted(d.items()) if k in out_opts or k in ('name', 'type', 'compatible_printers', 'compatible_printers_condition', 'printer_variant', 'printer_model', 'default_print_profile', 'default_filament_profile')}
    pres = {
        'printer': {n: keep(d) for n, d in sorted(printers.items())},
        'process': {n: keep(d) for n, d in sorted(processes.items())},
        'filament': {n: keep(d) for n, d in sorted(filaments.items())},
    }
    try:
        rev = subprocess.check_output(['git', '-C', ROOT, 'log', '-1', '--format=%h %cs'], text=True).strip()
    except Exception:
        rev = 'unknown'
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write('// Made by tools/extract_orca.py from OrcaSlicer ' + rev + ' (https://github.com/OrcaSlicer/OrcaSlicer).\n')
        f.write('// Option names, labels, tooltips, page layout and presets are from OrcaSlicer, AGPL-3.0. Do not edit by hand.\n')
        f.write('export const ORCA_REV = ' + json.dumps(rev) + ';\n')
        f.write('export const OPTS = ' + json.dumps(out_opts, ensure_ascii=False, separators=(',', ':')) + ';\n')
        f.write('export const TABS = ' + json.dumps(tabs, ensure_ascii=False, separators=(',', ':')) + ';\n')
        f.write('export const PRESETS = ' + json.dumps(pres, ensure_ascii=False, separators=(',', ':')) + ';\n')
    print('options', len(out_opts), 'not found', still)
    for t, pages in tabs.items():
        print(t, [(p['title'], len(p['groups']), sum(len(g['lines']) for g in p['groups'])) for p in pages])
    print('presets', {k: len(v) for k, v in pres.items()})
    print('bytes', os.path.getsize(OUT))


if __name__ == '__main__':
    main()
