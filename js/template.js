// Small, safe subset of Jinja2 for Klipper gcode_macro templates.
// It does NOT use eval(). Unknown features give a clear error.
// Delimiters follow Klipper: {% ... %} for statements, { ... } for values, {# ... #} for comments.
//
// Supported: {% set %}, {% if/elif/else/endif %}, {% for x in ... %}/{% endfor %},
// literals, lists, dicts, attribute and [] access, + - * / // % **, ~ (join text),
// == != < > <= >=, and/or/not, "in", "a if c else b", calls to range/min/max/abs/int/float/round,
// filters: int float round abs min max default lower upper string length sum join list first last.

export class TemplateError extends Error {}

const TOKEN_RE = /\s*(?:(\d+\.\d*|\.\d+|\d+)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|([A-Za-z_]\w*)|(\*\*|\/\/|==|!=|<=|>=|[-+*\/%<>()\[\]{}.,|:~=!]))/y;

function tokenize(src) {
  const toks = [];
  TOKEN_RE.lastIndex = 0;
  let pos = 0;
  while (pos < src.length) {
    if (/^\s*$/.test(src.slice(pos))) break;
    TOKEN_RE.lastIndex = pos;
    const m = TOKEN_RE.exec(src);
    if (!m) throw new TemplateError(`Cannot read template text near '${src.slice(pos, pos + 12)}'`);
    pos = TOKEN_RE.lastIndex;
    if (m[1] !== undefined) toks.push({ t: 'num', v: parseFloat(m[1]) });
    else if (m[2] !== undefined) toks.push({ t: 'str', v: m[2].slice(1, -1).replace(/\\(.)/g, '$1') });
    else if (m[3] !== undefined) toks.push({ t: 'id', v: m[3] });
    else toks.push({ t: 'op', v: m[4] });
  }
  toks.push({ t: 'eof' });
  return toks;
}

// ---- expression parser (Pratt) -> AST
class Parser {
  constructor(src) { this.toks = tokenize(src); this.i = 0; }
  peek() { return this.toks[this.i]; }
  next() { return this.toks[this.i++]; }
  isOp(v) { const t = this.peek(); return t.t === 'op' && t.v === v; }
  isKw(v) { const t = this.peek(); return t.t === 'id' && t.v === v; }
  expect(v) { const t = this.next(); if (!(t.t === 'op' && t.v === v)) throw new TemplateError(`Expected '${v}' in template`); }
  done() { if (this.peek().t !== 'eof') throw new TemplateError(`Unexpected '${this.peek().v}' in template`); }

  parse() { return this.ternary(); }
  ternary() {
    let a = this.or();
    if (this.isKw('if')) {
      this.next();
      const c = this.or();
      let b = { k: 'lit', v: '' };
      if (this.isKw('else')) { this.next(); b = this.ternary(); }
      a = { k: 'tern', c, a, b };
    }
    return a;
  }
  or() { let a = this.and(); while (this.isKw('or')) { this.next(); a = { k: 'or', a, b: this.and() }; } return a; }
  and() { let a = this.not(); while (this.isKw('and')) { this.next(); a = { k: 'and', a, b: this.not() }; } return a; }
  not() { if (this.isKw('not')) { this.next(); return { k: 'not', a: this.not() }; } return this.cmp(); }
  cmp() {
    let a = this.concat();
    for (;;) {
      const t = this.peek();
      if (t.t === 'op' && ['==', '!=', '<', '>', '<=', '>='].includes(t.v)) { this.next(); a = { k: 'bin', op: t.v, a, b: this.concat() }; }
      else if (this.isKw('in')) { this.next(); a = { k: 'in', a, b: this.concat() }; }
      else if (this.isKw('not') && this.toks[this.i + 1].t === 'id' && this.toks[this.i + 1].v === 'in') { this.i += 2; a = { k: 'not', a: { k: 'in', a, b: this.concat() } }; }
      else return a;
    }
  }
  concat() { let a = this.add(); while (this.isOp('~')) { this.next(); a = { k: 'bin', op: '~', a, b: this.add() }; } return a; }
  add() { let a = this.mul(); while (this.isOp('+') || this.isOp('-')) { const op = this.next().v; a = { k: 'bin', op, a, b: this.mul() }; } return a; }
  mul() { let a = this.unary(); while (['*', '/', '//', '%'].some((o) => this.isOp(o))) { const op = this.next().v; a = { k: 'bin', op, a, b: this.unary() }; } return a; }
  unary() {
    if (this.isOp('-')) { this.next(); return { k: 'neg', a: this.unary() }; }
    if (this.isOp('+')) { this.next(); return this.unary(); }
    return this.pow();
  }
  pow() { const a = this.filtered(); if (this.isOp('**')) { this.next(); return { k: 'bin', op: '**', a, b: this.unary() }; } return a; }
  filtered() {
    let a = this.postfix();
    while (this.isOp('|')) {
      this.next();
      const name = this.next();
      if (name.t !== 'id') throw new TemplateError('Expected a filter name after |');
      let args = [];
      if (this.isOp('(')) args = this.args();
      a = { k: 'filter', name: name.v, a, args };
    }
    return a;
  }
  args() {
    this.expect('(');
    const out = [];
    while (!this.isOp(')')) {
      out.push(this.ternary());
      if (this.isOp(',')) this.next(); else break;
    }
    this.expect(')');
    return out;
  }
  postfix() {
    let a = this.primary();
    for (;;) {
      if (this.isOp('.')) {
        this.next();
        const n = this.next();
        if (n.t !== 'id') throw new TemplateError('Expected a name after "."');
        a = { k: 'get', a, key: { k: 'lit', v: n.v } };
      } else if (this.isOp('[')) {
        this.next();
        const key = this.ternary();
        this.expect(']');
        a = { k: 'get', a, key };
      } else if (this.isOp('(')) {
        a = { k: 'call', f: a, args: this.args() };
      } else return a;
    }
  }
  primary() {
    const t = this.next();
    if (t.t === 'num' || t.t === 'str') return { k: 'lit', v: t.v };
    if (t.t === 'id') {
      if (t.v === 'True' || t.v === 'true') return { k: 'lit', v: true };
      if (t.v === 'False' || t.v === 'false') return { k: 'lit', v: false };
      if (t.v === 'None' || t.v === 'none') return { k: 'lit', v: null };
      return { k: 'var', n: t.v };
    }
    if (t.t === 'op' && t.v === '(') { const e = this.ternary(); this.expect(')'); return e; }
    if (t.t === 'op' && t.v === '[') {
      const items = [];
      while (!this.isOp(']')) { items.push(this.ternary()); if (this.isOp(',')) this.next(); else break; }
      this.expect(']');
      return { k: 'list', items };
    }
    if (t.t === 'op' && t.v === '{') {
      const items = [];
      while (!this.isOp('}')) {
        const key = this.ternary(); this.expect(':'); items.push([key, this.ternary()]);
        if (this.isOp(',')) this.next(); else break;
      }
      this.expect('}');
      return { k: 'dict', items };
    }
    throw new TemplateError(`Unexpected '${t.v === undefined ? 'end of text' : t.v}' in template`);
  }
}

export function parseExpr(src) { const p = new Parser(src); const e = p.parse(); p.done(); return e; }

// ---- evaluation
function truthy(v) {
  if (Array.isArray(v)) return v.length > 0;
  if (v && typeof v === 'object') return Object.keys(v).length > 0;
  return !!v;
}
function getAttr(obj, key) {
  if (obj === null || obj === undefined) throw new TemplateError(`Cannot read '${key}' of nothing`);
  if (Array.isArray(obj) && typeof key === 'number') { const i = key < 0 ? obj.length + key : key; return obj[i]; }
  if (typeof obj === 'string' && typeof key === 'number') return obj[key];
  if (typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key)) return obj[key];
  if (Array.isArray(obj) && ['x', 'y', 'z', 'e'].includes(key)) return obj[['x', 'y', 'z', 'e'].indexOf(key)];
  return undefined;
}
const FUNCS = {
  range: (a, b, s) => { if (b === undefined) { b = a; a = 0; } s = s || 1; const o = []; for (let i = a; s > 0 ? i < b : i > b; i += s) o.push(i); if (o.length > 100000) throw new TemplateError('range() too large'); return o; },
  min: (...a) => Math.min(...(a.length === 1 ? a[0] : a)),
  max: (...a) => Math.max(...(a.length === 1 ? a[0] : a)),
  abs: (a) => Math.abs(a), int: (a) => Math.trunc(Number(a)), float: (a) => Number(a),
  round: (a, n = 0) => Math.round(a * 10 ** n) / 10 ** n,
  len: (a) => (a ? a.length : 0),
  action_respond_info: (msg) => ({ __action: 'respond', msg }),
  action_raise_error: (msg) => { throw new TemplateError(String(msg)); },
  action_emergency_stop: (msg) => ({ __action: 'estop', msg }),
};
const FILTERS = {
  int: (a) => { const n = parseFloat(a); return Number.isNaN(n) ? 0 : Math.trunc(n); },
  float: (a) => { const n = parseFloat(a); return Number.isNaN(n) ? 0 : n; },
  round: (a, n = 0, method = 'common') => { const f = 10 ** n; return method === 'floor' ? Math.floor(a * f) / f : method === 'ceil' ? Math.ceil(a * f) / f : Math.round(a * f) / f; },
  abs: (a) => Math.abs(a),
  min: (a) => Math.min(...a), max: (a) => Math.max(...a), sum: (a) => a.reduce((x, y) => x + y, 0),
  default: (a, d = '') => (a === undefined || a === null ? d : a),
  d: (a, d = '') => (a === undefined || a === null ? d : a),
  lower: (a) => String(a).toLowerCase(), upper: (a) => String(a).toUpperCase(),
  string: (a) => fmt(a), length: (a) => (a ? a.length : 0), count: (a) => (a ? a.length : 0),
  join: (a, s = '') => a.map(fmt).join(s), list: (a) => Array.from(a),
  first: (a) => a[0], last: (a) => a[a.length - 1], trim: (a) => String(a).trim(),
  replace: (a, x, y) => String(a).split(x).join(y),
};

export function fmt(v) {
  if (v === undefined || v === null) return '';
  if (v === true) return 'True';
  if (v === false) return 'False';
  if (typeof v === 'number') {
    if (Number.isInteger(v)) return String(v);
    return String(Math.round(v * 1e6) / 1e6);
  }
  if (Array.isArray(v)) return '[' + v.map((x) => (typeof x === 'string' ? `'${x}'` : fmt(x))).join(', ') + ']';
  if (typeof v === 'object') return '{...}';
  return String(v);
}

export function evalExpr(e, scope) {
  switch (e.k) {
    case 'lit': return e.v;
    case 'var': {
      if (scope.has(e.n)) return scope.get(e.n);
      if (FUNCS[e.n]) return FUNCS[e.n];
      return undefined;
    }
    case 'list': return e.items.map((x) => evalExpr(x, scope));
    case 'dict': { const o = {}; for (const [k, v] of e.items) o[evalExpr(k, scope)] = evalExpr(v, scope); return o; }
    case 'get': return getAttr(evalExpr(e.a, scope), evalExpr(e.key, scope));
    case 'call': {
      const f = evalExpr(e.f, scope);
      if (typeof f !== 'function') throw new TemplateError('Only built in functions (range, min, max ...) can be called');
      return f(...e.args.map((x) => evalExpr(x, scope)));
    }
    case 'filter': {
      const f = FILTERS[e.name];
      if (!f) throw new TemplateError(`Filter '|${e.name}' is not supported by the simulator`);
      return f(evalExpr(e.a, scope), ...e.args.map((x) => evalExpr(x, scope)));
    }
    case 'neg': return -num(evalExpr(e.a, scope));
    case 'not': return !truthy(evalExpr(e.a, scope));
    case 'and': { const a = evalExpr(e.a, scope); return truthy(a) ? evalExpr(e.b, scope) : a; }
    case 'or': { const a = evalExpr(e.a, scope); return truthy(a) ? a : evalExpr(e.b, scope); }
    case 'tern': return truthy(evalExpr(e.c, scope)) ? evalExpr(e.a, scope) : evalExpr(e.b, scope);
    case 'in': {
      const a = evalExpr(e.a, scope), b = evalExpr(e.b, scope);
      if (typeof b === 'string') return b.includes(a);
      if (Array.isArray(b)) return b.includes(a);
      if (b && typeof b === 'object') return Object.prototype.hasOwnProperty.call(b, a);
      return false;
    }
    case 'bin': {
      const a = evalExpr(e.a, scope), b = evalExpr(e.b, scope);
      switch (e.op) {
        case '~': return fmt(a) + fmt(b);
        case '+':
          if (typeof a === 'string' && typeof b === 'string') return a + b;
          if (Array.isArray(a) && Array.isArray(b)) return a.concat(b);
          return num(a) + num(b);
        case '-': return num(a) - num(b);
        case '*': return num(a) * num(b);
        case '/': if (num(b) === 0) throw new TemplateError('Division by zero'); return num(a) / num(b);
        case '//': if (num(b) === 0) throw new TemplateError('Division by zero'); return Math.floor(num(a) / num(b));
        case '%': return ((num(a) % num(b)) + num(b)) % num(b);
        case '**': return num(a) ** num(b);
        case '==': return a === b || (a != null && b != null && String(a) === String(b) && typeof a === typeof b);
        case '!=': return !(a === b);
        case '<': return a < b; case '>': return a > b; case '<=': return a <= b; case '>=': return a >= b;
        default: break;
      }
    }
    // falls through
    default: throw new TemplateError('Unknown template expression');
  }
}
function num(v) {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v === undefined || v === null) throw new TemplateError('A value in the math is undefined (check the name)');
  const n = Number(v);
  if (Number.isNaN(n)) throw new TemplateError(`'${v}' is not a number`);
  return n;
}

// ---- template statements
function splitTemplate(src) {
  const parts = [];
  let i = 0;
  while (i < src.length) {
    const a = src.indexOf('{', i);
    if (a < 0) { parts.push({ t: 'text', v: src.slice(i) }); break; }
    if (a > i) parts.push({ t: 'text', v: src.slice(i, a) });
    if (src[a + 1] === '%') {
      const b = src.indexOf('%}', a + 2);
      if (b < 0) throw new TemplateError("Missing '%}' in template");
      parts.push({ t: 'stmt', v: src.slice(a + 2, b).trim().replace(/^-|-$/g, '').trim() });
      i = b + 2;
    } else if (src[a + 1] === '#') {
      const b = src.indexOf('#}', a + 2);
      if (b < 0) throw new TemplateError("Missing '#}' in template");
      i = b + 2;
    } else {
      // find matching "}" (allow nested [] () and strings, plus {} for dicts)
      let depth = 0, j = a + 1, q = null;
      for (; j < src.length; j++) {
        const c = src[j];
        if (q) { if (c === q) q = null; continue; }
        if (c === '"' || c === "'") q = c;
        else if (c === '{') depth++;
        else if (c === '}') { if (depth === 0) break; depth--; }
      }
      if (j >= src.length) throw new TemplateError("Missing '}' in template");
      parts.push({ t: 'expr', v: src.slice(a + 1, j) });
      i = j + 1;
    }
  }
  return parts;
}

function buildTree(parts) {
  const root = { body: [] };
  const stack = [{ node: root, list: root.body, kind: 'root' }];
  const top = () => stack[stack.length - 1];
  for (const p of parts) {
    if (p.t === 'text') top().list.push({ k: 'text', v: p.v });
    else if (p.t === 'expr') top().list.push({ k: 'out', e: parseExpr(p.v) });
    else {
      const m = p.v.match(/^(\w+)\s*([\s\S]*)$/);
      if (!m) throw new TemplateError(`Bad statement '{% ${p.v} %}'`);
      const [, kw, rest] = m;
      if (kw === 'set') {
        const sm = rest.match(/^([A-Za-z_]\w*)\s*=\s*([\s\S]+)$/);
        if (!sm) throw new TemplateError(`Bad set statement '{% ${p.v} %}'`);
        top().list.push({ k: 'set', n: sm[1], e: parseExpr(sm[2]) });
      } else if (kw === 'if') {
        const node = { k: 'if', branches: [{ c: parseExpr(rest), body: [] }], els: null };
        top().list.push(node);
        stack.push({ node, list: node.branches[0].body, kind: 'if' });
      } else if (kw === 'elif') {
        if (top().kind !== 'if') throw new TemplateError('elif without if');
        const br = { c: parseExpr(rest), body: [] };
        top().node.branches.push(br);
        top().list = br.body;
      } else if (kw === 'else') {
        if (top().kind !== 'if' && top().kind !== 'for') throw new TemplateError('else without if');
        top().node.els = [];
        top().list = top().node.els;
      } else if (kw === 'endif') {
        if (top().kind !== 'if') throw new TemplateError('endif without if');
        stack.pop();
      } else if (kw === 'for') {
        const fm = rest.match(/^([A-Za-z_]\w*)(?:\s*,\s*([A-Za-z_]\w*))?\s+in\s+([\s\S]+)$/);
        if (!fm) throw new TemplateError(`Bad for statement '{% ${p.v} %}'`);
        const node = { k: 'for', n: fm[1], n2: fm[2], e: parseExpr(fm[3]), body: [], els: null };
        top().list.push(node);
        stack.push({ node, list: node.body, kind: 'for' });
      } else if (kw === 'endfor') {
        if (top().kind !== 'for') throw new TemplateError('endfor without for');
        stack.pop();
      } else {
        throw new TemplateError(`Template statement '{% ${kw} %}' is not supported by the simulator`);
      }
    }
  }
  if (stack.length !== 1) throw new TemplateError(`Missing {% end${top().kind} %} in template`);
  return root.body;
}

export function compileTemplate(src) { return buildTree(splitTemplate(src)); }

export function renderTemplate(tree, vars, actions = []) {
  const scope = new Map(Object.entries(vars));
  let out = '';
  let steps = 0;
  const run = (list) => {
    for (const n of list) {
      if (++steps > 200000) throw new TemplateError('Template runs too long (loop?)');
      if (n.k === 'text') out += n.v;
      else if (n.k === 'out') {
        const v = evalExpr(n.e, scope);
        if (v && v.__action) actions.push(v); else out += fmt(v);
      } else if (n.k === 'set') scope.set(n.n, evalExpr(n.e, scope));
      else if (n.k === 'if') {
        let done = false;
        for (const b of n.branches) if (truthy(evalExpr(b.c, scope))) { run(b.body); done = true; break; }
        if (!done && n.els) run(n.els);
      } else if (n.k === 'for') {
        let it = evalExpr(n.e, scope);
        if (it && typeof it === 'object' && !Array.isArray(it)) it = n.n2 ? Object.entries(it) : Object.keys(it);
        if (!it || !it.length) { if (n.els) run(n.els); continue; }
        for (const x of it) {
          if (n.n2) { scope.set(n.n, x[0]); scope.set(n.n2, x[1]); } else scope.set(n.n, x);
          run(n.body);
        }
      }
    }
  };
  run(tree);
  return out;
}

// Parse a Klipper "variable_xxx" value (a Python literal).
export function parseLiteral(text) {
  try { return evalExpr(parseExpr(text), new Map()); } catch (e) { return text; }
}
