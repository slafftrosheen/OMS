import { previewSlices } from './preview-source';
import { openPreviewZip } from './zip-directory';
import { sheetNumberFormatter } from './xlsx-number-format';

const MiB = 1024 * 1024;
const rowLimit = 160, columnLimit = 32, characterLimit = 96000;
const ns = {
  sheet: ['http://schemas.openxmlformats.org/spreadsheetml/2006/main', 'http://purl.oclc.org/ooxml/spreadsheetml/main'],
  word: ['http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'http://purl.oclc.org/ooxml/wordprocessingml/main'],
  rel: ['http://schemas.openxmlformats.org/package/2006/relationships', 'http://purl.oclc.org/ooxml/package/relationships'],
  office: ['http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'http://purl.oclc.org/ooxml/officeDocument/relationships']
};
type Package = Awaited<ReturnType<typeof openPreviewZip>>;
type SheetRow = { number: number; values: string[]; originals?: Record<number, string> };
export type SheetPreview = { rows: SheetRow[]; columns: string[]; partial: boolean; missingValues: boolean };
export type WordBlock = { text: string } | { rows: string[][] };

async function xml(pkg: Package, path: string, limit: number, root: string, allowed: string[], signal: AbortSignal) {
  const bytes = await pkg.read(path, limit, signal);
  signal.throwIfAborted();
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  if (/<!DOCTYPE|<!ENTITY|\0/i.test(text)) throw new Error('format');
  const element = new DOMParser().parseFromString(text, 'application/xml').documentElement;
  if (element.localName !== root || !allowed.includes(element.namespaceURI || '')) throw new Error('format');
  return element;
}
function children(parent: Element | undefined, name: string) {
  return parent ? Array.from(parent.children).filter(e => e.namespaceURI === parent.namespaceURI && e.localName === name) : [];
}
function partPath(base: string, target: string) {
  if (!target || /[\\:\u0000?#]/.test(target) || target.startsWith('//')) return null;
  const parts = target.startsWith('/') ? [] : base.split('/').slice(0, -1);
  for (const segment of target.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') { if (!parts.length) return null; parts.pop(); }
    else parts.push(segment);
  }
  return parts.join('/');
}
async function relationships(pkg: Package, owner: string, signal: AbortSignal) {
  const cut = owner.lastIndexOf('/') + 1;
  const path = owner.slice(0, cut) + '_rels/' + owner.slice(cut) + '.rels';
  const rels = await xml(pkg, path, 256 * 1024, 'Relationships', ns.rel, signal);
  const result = new Map<string, { type: string; path: string }>();
  for (const rel of children(rels, 'Relationship')) {
    if (rel.getAttribute('TargetMode') === 'External') continue;
    const target = partPath(owner, rel.getAttribute('Target') || '');
    const type = rel.getAttribute('Type') || '', id = rel.getAttribute('Id');
    const prefix = ns.office.find(prefix => type.startsWith(prefix + '/'));
    if (target && prefix && id) result.set(id, { type: type.slice(prefix.length + 1), path: target });
  }
  return result;
}
function richText(parent: Element | undefined) {
  if (!parent) return '';
  // Rich-text runs may also contain phonetic guides. Only the actual cell text is printed.
  return [...children(parent, 't'), ...children(parent, 'r').flatMap(run => children(run, 't'))].map(t => t.textContent).join('');
}

function styleFormats(root?: Element) {
  const custom = new Map<number, string>();
  for (const fmt of children(children(root, 'numFmts')[0], 'numFmt')) {
    const code = fmt.getAttribute('formatCode');
    if (code && code.length <= 255) custom.set(Number(fmt.getAttribute('numFmtId')), code);
  }
  const bases = children(children(root, 'cellStyleXfs')[0], 'xf');
  const styles = children(children(root, 'cellXfs')[0], 'xf').map(xf => {
    const inherited = bases[Number(xf.getAttribute('xfId'))]?.getAttribute('numFmtId');
    const apply = xf.getAttribute('applyNumberFormat');
    return Number(apply === '0' || apply === 'false' ? inherited : xf.getAttribute('numFmtId') ?? inherited);
  });
  return { custom, styles };
}

function sheetData(root: Element, strings: string[], styles: number[], display: ReturnType<typeof sheetNumberFormatter>): SheetPreview {
  const rows: (SheetRow & { originals: Record<number, string> })[] = [];
  let partial = false, missingValues = false, chars = 0, previous = 0, width = 0;
  const hidden = new Set<number>();
  const columnStyles: number[] = [];
  for (const col of children(children(root, 'cols')[0], 'col')) {
    const first = Math.max(1, Number(col.getAttribute('min'))), last = Math.min(columnLimit, Number(col.getAttribute('max')));
    for (let i = first; i <= last; i++) {
      if (['1', 'true'].includes(col.getAttribute('hidden') || '')) hidden.add(i - 1);
      if (col.hasAttribute('style')) columnStyles[i - 1] = Number(col.getAttribute('style'));
    }
  }
  for (const row of children(children(root, 'sheetData')[0], 'row')) {
    const number = Number(row.getAttribute('r')) || previous + 1; previous = number;
    if (['1', 'true'].includes(row.getAttribute('hidden') || '')) continue;
    if (rows.length === rowLimit || chars >= characterLimit) { partial = true; break; }
    const values: string[] = [];
    const originals: Record<number, string> = {};
    const rowStyle = ['true', '1'].includes(row.getAttribute('customFormat') || '') ? row.getAttribute('s') : null;
    let col = -1;
    for (const cell of children(row, 'c')) {
      const coordinate = cell.getAttribute('r');
      if (coordinate) {
        const letters = /^([A-Z]{1,3})[1-9]\d{0,6}$/.exec(coordinate)?.[1];
        if (!letters) continue;
        col = [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
      } else col++;
      if (col >= columnLimit) { partial = true; continue; }
      if (hidden.has(col)) continue;
      const value = children(cell, 'v')[0], raw = value?.textContent || '';
      const type = cell.getAttribute('t');
      let content = raw;
      if (type === 'inlineStr') content = richText(children(cell, 'is')[0]);
      if (type === 's') content = /^\d+$/.test(raw) ? strings[Number(raw)] ?? '' : '';
      if (type === 'b') content = raw === '1' ? 'TRUE' : 'FALSE';
      if (!type || type === 'n') {
        const style = cell.getAttribute('s') ?? rowStyle ?? columnStyles[col] ?? 0;
        content = display(styles[Number(style)], raw);
        if (content !== raw) originals[col] = raw;
      }
      if (!raw && children(cell, 'f').length) missingValues = true;
      const shown = content.slice(0, Math.min(4096, characterLimit - chars));
      partial ||= content.length > shown.length;
      chars += shown.length; values[col] = shown; width = Math.max(width, col + 1);
    }
    if (values.length) rows.push({ number, values, originals });
  }
  const visible = Array.from({ length: width }, (_, i) => i).filter(i => !hidden.has(i));
  const columns = visible.map(i => i < 26 ? String.fromCharCode(65 + i) : 'A' + String.fromCharCode(65 + i - 26));
  const visibleRows: SheetRow[] = rows.map(row => {
    const result: SheetRow = { number: row.number, values: visible.map(i => row.values[i] || '') };
    visible.forEach((source, index) => {
      if (Object.hasOwn(row.originals, source)) (result.originals ??= {})[index] = row.originals[source];
    });
    return result;
  });
  return { rows: visibleRows, columns, partial, missingValues };
}

function wordData(doc: Element) {
  const blocks: WordBlock[] = [];
  let partial = false, chars = 0, blockRows = 0;
  function paragraph(p: Element) {
    let value = '';
    for (const run of Array.from(p.getElementsByTagNameNS(p.namespaceURI, 'r'))) {
      const hidden = children(children(run, 'rPr')[0], 'vanish')[0];
      if (hidden && !['false', 'off', '0'].includes(hidden.getAttributeNS(p.namespaceURI, 'val') || '')) continue;
      let parent = run.parentElement;
      while (parent && parent !== p && !(parent.namespaceURI === p.namespaceURI && ['p', 'del', 'moveFrom'].includes(parent.localName))) parent = parent.parentElement;
      if (parent !== p) continue;
      for (const child of Array.from(run.children)) {
        if (child.namespaceURI !== p.namespaceURI) continue;
        if (child.localName === 't') value += child.textContent || '';
        else if (child.localName === 'tab') value += '\t';
        else if (child.localName === 'br' || child.localName === 'cr') value += '\n';
      }
    }
    const shown = value.slice(0, characterLimit - chars); chars += shown.length;
    partial ||= shown.length < value.length;
    return shown;
  }
  const body = children(doc, 'body')[0];
  if (!body) throw new Error('format');
  for (const child of Array.from(body.children)) {
    if (blockRows >= rowLimit || chars >= characterLimit) { partial = true; break; }
    if (child.namespaceURI !== doc.namespaceURI) continue;
    if (child.localName === 'p') { blocks.push({ text: paragraph(child) }); blockRows++; }
    else if (child.localName === 'tbl') {
      const rows: string[][] = [];
      for (const row of children(child, 'tr')) {
        if (blockRows >= rowLimit || chars >= characterLimit) { partial = true; break; }
        const cells = children(row, 'tc'); partial ||= cells.length > columnLimit;
        rows.push(cells.slice(0, columnLimit).map(cell => children(cell, 'p').map(paragraph).join('\n')));
        blockRows++;
      }
      if (rows.length) blocks.push({ rows });
    }
  }
  return { kind: 'docx' as const, blocks, partial };
}

/** Read metadata and the selected XML parts; links, macros and formulas are never executed. */
export async function openOfficePreview(source: File | string, kind: 'docx' | 'xlsx', signal: AbortSignal) {
  const pkg = await openPreviewZip(await previewSlices(source, 8 * MiB, signal), signal);
  const root = [...(await relationships(pkg, '', signal)).values()].find(rel => rel.type === 'officeDocument');
  if (!root) throw new Error('format');
  if (kind === 'docx') return wordData(await xml(pkg, root.path, 2 * MiB, 'document', ns.word, signal));
  const book = await xml(pkg, root.path, 512 * 1024, 'workbook', ns.sheet, signal);
  const rels = await relationships(pkg, root.path, signal);
  const sheets: { name: string; path: string }[] = [];
  for (const sheet of children(children(book, 'sheets')[0], 'sheet')) {
    if (['hidden', 'veryHidden'].includes(sheet.getAttribute('state') || '')) continue;
    const id = ns.office.map(ns => sheet.getAttributeNS(ns, 'id')).find(Boolean);
    const entry = rels.get(id || '');
    if (entry?.type === 'worksheet') sheets.push({ name: sheet.getAttribute('name') || String(sheets.length + 1), path: entry.path });
  }
  if (!sheets.length) throw new Error('format');
  const shared = [...rels.values()].find(rel => rel.type === 'sharedStrings');
  const strings = shared ? children(await xml(pkg, shared.path, 2 * MiB, 'sst', ns.sheet, signal), 'si').map(richText) : [];
  const stylePart = [...rels.values()].find(rel => rel.type === 'styles');
  const styles = styleFormats(stylePart ? await xml(pkg, stylePart.path, 1024 * 1024, 'styleSheet', ns.sheet, signal).catch(() => {
    signal.throwIfAborted();
    return undefined; // A workbook with unreadable optional styles still has usable stored values.
  }) : undefined);
  const date1904 = ['1', 'true'].includes(children(book, 'workbookPr')[0]?.getAttribute('date1904') || '');
  const recent = new Map<string, SheetPreview>();
  return { kind: 'xlsx' as const, names: sheets.map(sheet => sheet.name), async sheet(index: number, owner: AbortSignal, locale = 'en') {
    owner.throwIfAborted();
    if (!sheets[index]) throw new Error('format');
    const key = index + ':' + locale;
    let result = recent.get(key);
    if (!result) result = sheetData(await xml(pkg, sheets[index].path, 2 * MiB, 'worksheet', ns.sheet, owner),
      strings, styles.styles, sheetNumberFormatter(styles.custom, date1904, locale));
    recent.delete(key);
    recent.set(key, result);
    if (recent.size > 2) recent.delete(recent.keys().next().value);
    return result;
  } };
}
