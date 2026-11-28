type Declaration = { name: string; value: string; important: boolean };
type Compound = { tag?: string; keys: string[] };
type Selector = { chains: Compound[][]; key: string; weight: number };
type Rule = Selector & { declarations: Declaration[]; order: number };
type Winner = Declaration & { weight: number; order: number };
type ReadProperty = (name: string) => string | undefined;

// A base larger than the maximum number of selector components preserves CSS
// specificity ordering, even for many classes competing with a single ID.
const specificityBase = 65;
const identifier = /(?:--|-[a-zA-Z_]|[a-zA-Z_])[\w-]*/y;

function parseSelector(source: string): Selector | null {
  const chains: Compound[][] = [];
  let key = '*', weight = 0, components = 0;
  const normalized = source.trim().replace(/\s+/g, ' ').replace(/ ?> ?/g, '>');
  for (const sequence of normalized.split(' ')) {
    const chain: Compound[] = [];
    for (const part of sequence.split('>')) {
      if (!part) return null;
      if (++components >= specificityBase) throw new Error('limit');
      let pos = 0, tag: string | undefined;
      if (part[0] === '*') pos++;
      else if (part[0] !== '.' && part[0] !== '#') {
        identifier.lastIndex = 0;
        tag = identifier.exec(part)?.[0];
        if (!tag) return null;
        pos = tag.length; weight++;
      }
      const keys: string[] = [];
      while (pos < part.length) {
        const prefix = part[pos++];
        if (prefix !== '.' && prefix !== '#') return null;
        identifier.lastIndex = pos;
        const value = identifier.exec(part)?.[0];
        if (!value) return null;
        if (++components >= specificityBase) throw new Error('limit');
        keys.push(prefix + value);
        weight += prefix === '#' ? specificityBase ** 2 : specificityBase;
        pos += value.length;
      }
      key = keys.find(k => k[0] === '#') ?? keys[0] ?? tag ?? '*';
      chain.push({ tag, keys });
    }
    chains.push(chain.reverse());
  }
  return { chains: chains.reverse(), key, weight };
}

// Presentation properties consumed by the numeric import pipeline. Imported
// CSS is never attached to a document or passed to a browser style resolver.
const properties = new Set(('color fill stroke fill-opacity stroke-opacity stroke-width fill-rule stroke-linecap ' +
  'stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset visibility opacity display clip-path clip-rule ' +
  'overflow vector-effect stop-color stop-opacity color-interpolation mask filter marker marker-start marker-mid ' +
  'marker-end mix-blend-mode x y width height cx cy r rx ry').split(' '));

// Ignore punctuation in strings, comments and functional values. In particular
// a nested @media or @supports block must not leak its rules into the drawing.
function* separators(source: string, delimiters: string) {
  let quote = '', parens = 0;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === '\\') { i++; continue; }
    if (quote) { if (ch === quote) quote = ''; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      if (end < 0) return;
      i = end + 1; continue;
    }
    if (ch === '(') parens++;
    else if (ch === ')') parens = Math.max(0, parens - 1);
    else if (!parens && delimiters.includes(ch)) yield i;
  }
}

function declarations(source: string, warnings?: Set<string>): Declaration[] {
  const result: Declaration[] = [];
  let start = 0;
  for (const end of separators(source + ';', ';')) {
    const entry = source.slice(start, end).trim();
    start = end + 1;
    if (!entry) continue;
    const colon = entry.indexOf(':'), name = entry.slice(0, colon).trim().toLowerCase();
    if (colon < 1 || warnings && !properties.has(name)) { warnings?.add('svg-style'); continue; }
    const raw = entry.slice(colon + 1).trim(), important = /!\s*important\s*$/i.test(raw);
    const value = important ? raw.replace(/!\s*important\s*$/i, '').trimEnd() : raw;
    if (!value) continue;
    // Nonzero CSS width and height need units. Their SVG attributes can use
    // bare user units, and still apply when the CSS declaration is invalid.
    if ((name === 'width' || name === 'height') && /^[+-]?(?:\d*\.\d+|\d+\.?\d*)(?:e[+-]?\d+)?$/i.test(value) && Number(value) !== 0) continue;
    if (/^(?:width|height|rx|ry|r)$/.test(name) && parseFloat(value) < 0) continue;
    if (/url\(\s*['"]?\s*(?![#\s'"])[^\s'")]/i.test(value)) warnings?.add('svg-style');
    result.push({ name, value, important });
    if (result.length > 2048) throw new Error('limit');
  }
  return result;
}

function apply(target: Map<string, Winner>, entries: Declaration[], weight: number, order: number) {
  for (const entry of entries) {
    const previous = target.get(entry.name);
    if (previous && (previous.important !== entry.important ? previous.important :
        previous.weight > weight || previous.weight === weight && previous.order > order)) continue;
    target.set(entry.name, { ...entry, weight, order });
  }
}

export function svgStyleReader(root: Element, warnings: Set<string>) {
  const indexed = new Map<string, Rule[]>(), scopes = new WeakMap<Element, WeakMap<Element, ReadProperty>>();
  let order = 0, work = 0, cssBytes = 0;
  function charge(cost: number) {
    if ((work += cost) > 1_000_000) throw new Error('limit');
  }
  function matches(rule: Rule, element: Element, scope: Element): boolean {
    let candidate: Element | null = element;
    // Match each chain of direct children at the nearest possible ancestor.
    // Once a complete chain matches, all higher ancestors remain available.
    for (const [index, chain] of rule.chains.entries()) {
      for (;;) {
        if (!candidate) return false;
        let node: Element | null = candidate, matched = true;
        for (const { tag, keys } of chain) {
          charge(1 + keys.length);
          const current: Element | null = node;
          if (!current || tag && current.localName !== tag ||
              !keys.every(key => key[0] === '#' ? current.id === key.slice(1) : current.classList.contains(key.slice(1)))) {
            matched = false; break;
          }
          node = current === scope ? null : current.parentElement;
        }
        if (matched) { candidate = node; break; }
        if (index === 0 || candidate === scope) return false;
        candidate = candidate.parentElement;
      }
    }
    return true;
  }
  for (const element of root.getElementsByTagNameNS(root.namespaceURI, 'style')) {
    const media = element.getAttribute('media')?.trim().toLowerCase();
    const type = element.getAttribute('type')?.trim().toLowerCase();
    if (media && media !== 'all' || type && type !== 'text/css') {
      warnings.add('svg-style'); continue;
    }
    const source = element.textContent ?? '';
    if ((cssBytes += source.length) > 1024 * 1024) throw new Error('limit');
    const css = source.replace(/"(?:\\[\s\S]|[^"\\])*(?:"|$)|'(?:\\[\s\S]|[^'\\])*(?:'|$)|\/\*[\s\S]*?(?:\*\/|$)/g,
      match => match.startsWith('/*') ? ' ' : match);
    let start = 0, body = 0, depth = 0, selector = '';
    for (const pos of separators(css, '{};')) {
      const ch = css[pos];
      if (ch === '{') {
        if (!depth++) { selector = css.slice(start, pos).trim(); body = pos + 1; }
        continue;
      }
      if (ch === ';' && depth) continue;
      if (ch !== '}' || !depth) { warnings.add('svg-style'); start = pos + 1; continue; }
      if (--depth) continue;
      start = pos + 1;
      if (selector.startsWith('@')) { warnings.add('svg-style'); continue; }
      const entries = declarations(css.slice(body, pos), warnings);
      for (const part of selector.split(',')) {
        const compiled = parseSelector(part);
        if (!compiled) { warnings.add('svg-style'); continue; }
        const bucket = indexed.get(compiled.key) ?? [];
        bucket.push({ ...compiled, declarations: entries, order: ++order });
        indexed.set(compiled.key, bucket);
        if (order > 8192) throw new Error('limit');
      }
    }
    if (depth || css.slice(start).trim()) warnings.add('svg-style');
  }
  return (element: Element, scope = root) => {
    let cache = scopes.get(scope);
    if (!cache) { cache = new WeakMap(); scopes.set(scope, cache); }
    const previous = cache.get(element);
    if (previous) return previous;
    const values = new Map<string, Winner>();
    if (indexed.size) {
      const keys = ['*', element.localName];
      if (element.id) keys.push('#' + element.id);
      for (const name of element.classList) keys.push('.' + name);
      for (const key of keys) for (const rule of indexed.get(key) ?? []) {
        if (matches(rule, element, scope)) {
          charge(rule.declarations.length);
          apply(values, rule.declarations, rule.weight, rule.order);
        }
      }
    }
    const inline = element.getAttribute('style');
    if (inline) apply(values, declarations(inline), specificityBase ** 3, order + 1);
    const read = (name: string) => values.get(name)?.value ?? element.getAttribute(name)?.trim();
    cache.set(element, read);
    return read;
  };
}
