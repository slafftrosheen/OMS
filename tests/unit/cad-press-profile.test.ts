import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { deflateSync, inflateSync } from 'node:zlib';
import { nodeAt } from '../../src/lib/components/canvas/cad-curves';
import { VECTOR_DEFAULT_PAINT, type VectorPath } from '../../src/lib/components/canvas/cad-paint';
import { inkPreviewHex, type PrintInk } from '../../src/lib/components/canvas/cad-print-ink';
import { serializeVectorDocument } from '../../src/lib/components/canvas/cad-vector-export';
import { prepareProcessRasters } from '../../src/lib/components/canvas/cad-pdf-process-raster';
import { openPressTransform } from '../../src/lib/components/canvas/cad-lcms';
import { describe, it } from 'vitest';
import { readPressProfile, attachPressOutputIntent } from '../../src/lib/components/canvas/cad-press-profile';
import { makePressTestProfile, pressTestRecipe } from '../helpers/press-profile';

describe('press ICC output intent', () => {
  it('validates format, device class, tag bounds and shared tag ranges', () => {
    const bytes = makePressTestProfile();
    assert.equal(readPressProfile(bytes, 'Printer.icm').name, 'Printer');
    for (const [at, value] of [[8, 3], [12, 0], [16, 0], [20, 0], [36, 0]]) {
      const copy = bytes.slice();
      copy[at] = value;
      assert.throws(() => readPressProfile(copy, 'bad.icc'), /press-profile-invalid/);
    }
    assert.throws(() => readPressProfile(bytes.subarray(0, bytes.length - 1), ''), /press-profile-invalid/);
    const copy = bytes.slice(), view = new DataView(copy.buffer);
    const firstStart = view.getUint32(136), firstSize = view.getUint32(140);
    view.setUint32(148, firstStart + 4);
    assert.throws(() => readPressProfile(copy, ''), /press-profile-invalid/);
    view.setUint32(148, firstStart); view.setUint32(152, firstSize);
    assert.equal(readPressProfile(copy, '').name, 'CMYK');
  });

  it('stores the byte-for-byte printer profile and its Unicode name in the PDF output intent', () => {
    const bytes = makePressTestProfile();
    const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 0 >>'];
    attachPressOutputIntent(objects, readPressProfile(bytes, 'Rīga.icc'));
    assert.match(objects[0], /\/OutputIntents \[4 0 R\]/);
    assert.match(objects[3], /\/OutputConditionIdentifier <FEFF0052012b00670061> \/DestOutputProfile 3 0 R/);
    const stream = objects[2].match(/\/N 4 \/Filter \/ASCIIHexDecode \/Length (\d+) >>\nstream\n(.*?)>\nendstream/);
    assert.ok(stream);
    assert.equal(Number(stream[1]), bytes.length * 2 + 1);
    assert.deepEqual(Buffer.from(stream[2], 'hex'), Buffer.from(bytes));
  });

  it('converts real RGB buffers through the WASM engine and closes each printer profile', async () => {
    // The unit runner exposes Vite assets as local file URLs.
    const fetchAsset = globalThis.fetch;
    globalThis.fetch = (input, init) => String(input).startsWith('file:')
      ? Promise.resolve(new Response(Uint8Array.from(readFileSync(new URL(String(input))))))
      : fetchAsset(input, init);
    try {
      const synthetic = await openPressTransform(readPressProfile(makePressTestProfile(), 'test.icc'));
      try {
        const input = Uint8Array.of(25, 50, 75, 51, 102, 153);
        const result = synthetic.convertPixels(input);
        assert.deepEqual([...result], [...pressTestRecipe, ...pressTestRecipe]);
        assert.deepEqual(Object.values(synthetic.convertHex('#336699')), [...result.slice(4)].map(n => n * 100 / 255));
        const process: PrintInk = {kind: 'process', c: 10.5, m: 0, y: 0, k: 60};
        const spot: PrintInk = {kind: 'spot', name: 'Orange', tint: 80, alternate: {c: 0, m: 35, y: 90, k: 0}};
        const shape: VectorPath = {
          contours: [{closed: true, nodes: [[0,0], [40,0], [40,40]].map(([x,y]) => nodeAt({x,y}))}], fillRule: 'evenodd',
          paint: {...VECTOR_DEFAULT_PAINT, fill: inkPreviewHex(process), fillInk: process, stroke: inkPreviewHex(spot), strokeInk: spot},
        };
        const ramp: VectorPath = {...shape, paint: {...VECTOR_DEFAULT_PAINT, gradient: {type:'linear', matrix:[1,0,0,1,0,0],
          start:[0,0], end:[40,0], r0:0, r1:0, stops:[{offset:0,color:'#336699'},{offset:1,color:'#19324b'}]}}};
        const recipe = pressTestRecipe.map(v => Number((v / 255).toFixed(7))).join(' ');
        const pdf = serializeVectorDocument([shape, ramp], 'pdf', undefined, 'press', undefined, synthetic);
        assert.match(pdf, /0\.105 0 0 0\.6 k/);
        assert.match(pdf, /\/CS1 CS 0\.8 SCN/);
        assert.match(pdf, /\/C1 \[0 0\.35 0\.9 0\]/);
        assert.ok(pdf.includes('/C0 [' + recipe + '] /C1 [' + recipe + ']'));
        const plates = serializeVectorDocument([shape, ramp], 'pdf', undefined, 'plates', undefined, synthetic);
        assert.doesNotMatch(plates, /OutputIntents/);
        assert.match(plates, /\/Count 5\b/);
        const rgb = deflateSync(input).toString('base64');
        const image: VectorPath = {...shape, paint: {...VECTOR_DEFAULT_PAINT,
          raster: {width: 2, height: 1, matrix: [40,0,0,40,0,0], png: '', rgb}}};
        const signal = new AbortController().signal;
        const raster = await prepareProcessRasters([image], 'press', signal, synthetic);
        assert.deepEqual([...inflateSync(Buffer.from(raster.get(rgb)!.composite!, 'base64'))], [...result]);
        const grey = await prepareProcessRasters([image], 'plates', signal, synthetic);
        assert.deepEqual([...inflateSync(Buffer.from(grey.get(rgb)!.gray!.c, 'base64'))], [255 - result[0], 255 - result[4]]);
      } finally { synthetic.dispose(); }
      const ghostscript = '/usr/share/color/icc/ghostscript/default_cmyk.icc';
      if (existsSync(ghostscript)) {
        const printer = await openPressTransform(readPressProfile(readFileSync(ghostscript), 'default_cmyk.icc'));
        try {
          const blue = printer.convertPixels(Uint8Array.of(51, 102, 153));
          assert.equal(blue.length, 4);
          assert.notDeepEqual([...blue], [170, 85, 0, 102]);
          assert.deepEqual(Object.values(printer.convertHex('#336699')), [...blue].map(n => n * 100 / 255));
        } finally { printer.dispose(); }
      }
    } finally { globalThis.fetch = fetchAsset; }
  });
});
