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

  it('uses workbook dates, cell and column number styles, and preserves the stored number after formatting', async () => withParser(async () => {
    const makeFile = (date1904: boolean) => packageFile('xl/workbook.xml', {
      'xl/workbook.xml': `<workbook xmlns="${sheet}" xmlns:r="${office}"><workbookPr date1904="${Number(date1904)}"/><sheets><sheet name="Cut list" r:id="w"/></sheets></workbook>`,
      'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${rel}"><Relationship Id="w" Type="${office}/worksheet" Target="sheet.xml"/><Relationship Id="s" Type="${office}/styles" Target="styles.xml"/></Relationships>`,
      'xl/styles.xml': `<styleSheet xmlns="${sheet}"><numFmts>
        <numFmt numFmtId="164" formatCode="yyyy-mm-dd hh:mm:ss"/><numFmt numFmtId="165" formatCode="#,##0.00 &quot;€&quot;;[Red](#,##0.00 &quot;€&quot;)"/>
        <numFmt numFmtId="166" formatCode="[&lt;100]0;0.00"/></numFmts>
        <cellStyleXfs><xf numFmtId="0"/><xf numFmtId="10"/></cellStyleXfs><cellXfs>
        <xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="46"/><xf numFmtId="166"/><xf xfId="1" applyNumberFormat="0"/>
        <xf numFmtId="18"/></cellXfs></styleSheet>`,
      'xl/sheet.xml': `<worksheet xmlns="${sheet}"><cols><col min="1" max="1" hidden="1"/><col min="3" max="3" style="5"/></cols><sheetData>
        <row r="3"><c r="B3" s="1"><v>60.5</v></c><c><f>1/8</f><v>0.125</v></c><c s="2"><v>-1234.5</v></c><c s="3"><v>1.5</v></c>
        <c s="4"><v>23.125</v></c><c t="str" s="5"><v>0.125</v></c><c s="6"><v>0.5</v></c></row>
        <row r="9" customFormat="1" s="5"><c r="C9" s="0"><v>0.125</v></c><c><v>0.2</v></c></row></sheetData></worksheet>`
    });
    for (const date1904 of [false, true]) {
      const doc = await openOfficePreview(makeFile(date1904), 'xlsx', controller());
      assert.ok(doc.kind === 'xlsx');
      const result = await doc.sheet(0, controller());
      assert.deepEqual(result.rows[0].values, [
        date1904 ? '1904-03-01 12:00:00' : '1900-02-29 12:00:00', '12.50%', '(1,234.50 €)', '36:00:00', '23.125', '0.125', '12:00 PM'
      ]);
      assert.equal(result.rows[0].originals?.[0], '60.5');
      assert.equal(result.rows[0].originals?.[1], '0.125');
      assert.equal(result.rows[0].originals?.[4], undefined);
      assert.deepEqual(result.rows[1].values.slice(1,3), ['0.125','20.00%']);
      assert.equal((await doc.sheet(0, controller(), 'lv')).rows[0].values[1], '12,50%');
    }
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
