type Declaration = { name: string; value: string; important: boolean };
type Rule = { declarations: Declaration[]; weight: number; order: number; tag?: string };
type Winner = Declaration & { weight: number; order: number };

// Presentation properties consumed by the numeric import pipeline. Imported
// CSS is never attached to a document or passed to a browser style resolver.
const properties = new Set(('color fill stroke fill-opacity stroke-opacity stroke-width fill-rule stroke-linecap ' +
  'stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset visibility opacity display clip-path clip-rule ' +
  'overflow vector-effect stop-color stop-opacity color-interpolation mask filter marker marker-start marker-mid ' +
  'marker-end mix-blend-mode').split(' '));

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
  const indexed = new Map<string, Rule[]>(), cache = new WeakMap<Element, (name: string) => string | undefined>();
  let order = 0, work = 0, cssBytes = 0;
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
        const simple = /^(\*|[A-Za-z][\w-]*)?([.#][\w-]+)?$/.exec(part.trim());
        if (!simple || !simple[0]) { warnings.add('svg-style'); continue; }
        const tag = simple[1] === '*' ? undefined : simple[1], key = simple[2] ?? tag ?? '*';
        const weight = (tag ? 1 : 0) + (simple[2]?.startsWith('#') ? 100 : simple[2] ? 10 : 0);
        const bucket = indexed.get(key) ?? [];
        bucket.push({ declarations: entries, tag, weight, order: ++order });
        indexed.set(key, bucket);
        if (order > 8192) throw new Error('limit');
      }
    }
    if (depth || css.slice(start).trim()) warnings.add('svg-style');
  }
  return (element: Element) => {
    const previous = cache.get(element);
    if (previous) return previous;
    const values = new Map<string, Winner>();
    if (indexed.size) {
      const keys = ['*', element.localName];
      if (element.id) keys.push('#' + element.id);
      for (const name of element.classList) keys.push('.' + name);
      for (const key of keys) for (const rule of indexed.get(key) ?? []) {
        if ((work += 1 + rule.declarations.length) > 1_000_000) throw new Error('limit');
        if (!rule.tag || rule.tag === element.localName) apply(values, rule.declarations, rule.weight, rule.order);
      }
    }
    const inline = element.getAttribute('style');
    if (inline) apply(values, declarations(inline), 1000, order + 1);
    const read = (name: string) => values.get(name)?.value ?? element.getAttribute(name)?.trim();
    cache.set(element, read);
    return read;
  };
}
