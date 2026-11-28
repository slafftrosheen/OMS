import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { archive } from '../fixtures/preview-archive';
import { openOfficePreview } from '../../src/lib/files/office-preview';

const { JSDOM } = createRequire(`${process.cwd()}/package.json`)('jsdom');
const rel = 'http://schemas.openxmlformats.org/package/2006/relationships';
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const sheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const controller = () => new AbortController().signal;

function packageFile(target: string, parts: Record<string, string>) {
  const entries = { '_rels/.rels': `<Relationships xmlns="${rel}"><Relationship Id="document" Type="${office}/officeDocument" Target="${target}"/></Relationships>`, ...parts };
  return new File([archive(Object.entries(entries).map(([name, xml]) => [name, Buffer.from(xml), 8]))], 'test.zip');
}

async function withParser(test: () => Promise<void>) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'DOMParser');
  const dom = new JSDOM();
  try {
    Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: dom.window.DOMParser });
    await test();
  } finally {
    if (previous) Object.defineProperty(globalThis, 'DOMParser', previous);
    else Reflect.deleteProperty(globalThis, 'DOMParser');
    dom.window.close();
  }
}

describe('Office file previews', () => {
  it('resolves selected visible sheets, sparse cells and saved values; ignores external sheet targets', async () => withParser(async () => {
    const file = packageFile('xl/workbook.xml', {
      'xl/workbook.xml': `<workbook xmlns="${sheet}" xmlns:r="${office}"><sheets>
        <sheet name="BOM" r:id="items"/><sheet name="Costs" state="veryHidden" r:id="hidden"/>
        <sheet name="External" r:id="external"/><sheet name="Labels" r:id="labels"/></sheets></workbook>`,
      'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${rel}">
        <Relationship Id="items" Type="${office}/worksheet" Target="worksheets/items.xml"/>
        <Relationship Id="hidden" Type="${office}/worksheet" Target="worksheets/hidden.xml"/>
        <Relationship Id="external" Type="${office}/worksheet" TargetMode="External" Target="https://invalid.test/file.xml"/>
        <Relationship Id="text" Type="${office}/sharedStrings" Target="/xl/sharedStrings.xml"/>
        <Relationship Id="labels" Type="${office}/worksheet" Target="./worksheets/labels.xml"/></Relationships>`,
      'xl/sharedStrings.xml': `<sst xmlns="${sheet}"><si><r><t>Panel</t></r><r><t> stock</t></r><rPh><t>phonetic</t></rPh></si></sst>`,
      'xl/worksheets/items.xml': `<worksheet xmlns="${sheet}"><cols><col min="2" max="2" hidden="1"/></cols><sheetData>
        <row r="6"><c r="A6" t="s"><v>0</v></c><c r="B6"><v>999</v></c><c r="D6"><f>SUM(1,2)</f><v>3</v></c></row>
        <row hidden="1"><c t="inlineStr"><is><t>hidden</t></is></c></row><row r="10"><c><f>UNCACHED()</f></c></row></sheetData></worksheet>`,
      'xl/worksheets/labels.xml': `<worksheet xmlns="${sheet}"><sheetData><row><c t="inlineStr"><is><t>&lt;script&gt;</t></is></c></row></sheetData></worksheet>`
    });
    const book = await openOfficePreview(file, 'xlsx', controller());
    assert.ok(book.kind === 'xlsx');
    assert.deepEqual(book.names, ['BOM', 'Labels']);
    const first = await book.sheet(0, controller());
    assert.deepEqual(first.columns, ['A', 'C', 'D']);
    assert.deepEqual(first.rows, [{number: 6, values: ['Panel stock', '', '3']}, {number: 10, values: ['', '', '']}]);
    assert.equal(first.missingValues, true);
    assert.equal((await book.sheet(1, controller())).rows[0].values[0], '<script>');
    await assert.rejects(book.sheet(0, AbortSignal.abort()), { name: 'AbortError' });
  }));

  it('reads paragraph and table text, omits deleted and hidden runs, and rejects oversized or DTD-bearing parts', async () => withParser(async () => {
    const doc = (xml: string) => packageFile('word/document.xml', { 'word/document.xml': xml });
    const body = `<w:document xmlns:w="${word}"><w:body><w:p><w:r><w:t>Install</w:t><w:tab/><w:t>on site</w:t></w:r>
      <w:r><w:rPr><w:vanish/></w:rPr><w:t>hidden</w:t></w:r><w:del><w:r><w:t>deleted</w:t></w:r></w:del></w:p>
      <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Qty</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>`;
    const result = await openOfficePreview(doc(body), 'docx', controller());
    assert.ok(result.kind === 'docx');
    assert.deepEqual(result.blocks, [{ text: 'Install\ton site' }, { rows: [['Qty']] }]);
    await assert.rejects(openOfficePreview(doc('<!DOCTYPE document>' + body), 'docx', controller()), /format/);
    await assert.rejects(openOfficePreview(doc(' '.repeat(2 * 1024 * 1024) + body), 'docx', controller()), /limit/);
    await assert.rejects(openOfficePreview(doc(body), 'xlsx', controller()), /format/);
  }));
});
