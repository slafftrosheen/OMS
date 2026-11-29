import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';
import { describe, it } from 'vitest';
import { nodeAt } from '../../src/lib/components/canvas/cad-curves';
import { VECTOR_DEFAULT_PAINT, type VectorPath } from '../../src/lib/components/canvas/cad-paint';
import { inkPreviewHex, type PrintInk } from '../../src/lib/components/canvas/cad-print-ink';
import { prepareProcessRasters } from '../../src/lib/components/canvas/cad-pdf-process-raster';
import { serializeVectorDocument } from '../../src/lib/components/canvas/cad-vector-export';

const cyan: PrintInk = { kind: 'process', c: 100, m: 0, y: 0, k: 0 };
const spot: PrintInk = { kind: 'spot', name: 'Zaļš #1', tint: 50, alternate: { c: 83, m: 0, y: 68, k: 12 } };
function box(x: number, width: number, ink: PrintInk): VectorPath {
  const nodes = [[x, 0], [x + width, 0], [x + width, 72], [x, 72]].map(([x, y]) => nodeAt({ x, y }));
  return { contours: [{ nodes, closed:true }], fillRule:'evenodd', paint: { ...VECTOR_DEFAULT_PAINT, stroke: 'none',
    fill: inkPreviewHex(ink), fillInk: ink } };
}

describe('Press PDF process and spot separations', () => {
  it('preserves native CMYK and named tints even in document-colour output and escapes PDF colourant names', () => {
    const part = box(0, 72, cyan);
    part.paint.stroke = inkPreviewHex(spot); part.paint.strokeInk = spot;
    for (const output of ['document', 'press'] as const) {
      const pdf = serializeVectorDocument([part], 'pdf', undefined, output);
      assert.match(pdf, /1 0 0 0 k/);
      assert.match(pdf, /\/CS1 CS 0\.5 SCN/);
      assert.match(pdf, /\[\/Separation \/Za#C4#BC#C5#A1#20#231 \/DeviceCMYK .*?\/C1 \[0\.83 0 0\.68 0\.12\]/);
      assert.doesNotMatch(pdf, /\b(?:rg|RG)\b/);
    }
    const conflicting = box(12, 48, { ...spot, alternate: { ...spot.alternate, k: 20 } });
    assert.throws(() => serializeVectorDocument([part, conflicting], 'pdf'), /spot-conflict/);
  });

  it('labels all five plates, registers their sheet boxes, and knocks out other inks underneath an overlapping spot', async () => {
    const pdf = serializeVectorDocument([box(0, 72, cyan), box(36, 36, spot)], 'pdf',
      { widthMm: 25.4, heightMm: 25.4, bleedMm: 0 }, 'plates');
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(resolve('node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs')).href;
    const task = pdfjs.getDocument({ data: new TextEncoder().encode(pdf), isEvalSupported:false, verbosity:0 });
    try {
      const doc = await task.promise;
      assert.equal(doc.numPages, 5);
      assert.deepEqual(await doc.getPageLabels(), ['Cyan', 'Magenta', 'Yellow', 'Black', spot.name]);
      for (let i = 1; i <= doc.numPages; i++) assert.deepEqual((await doc.getPage(i)).view, [0, 0, 72, 72]);
    } finally { await task.destroy(); }
    const dir = mkdtempSync(join(tmpdir(), 'oms-ink-plates-'));
    try {
      const filename = join(dir, 'plates.pdf');
      writeFileSync(filename, pdf);
      execFileSync('gs', ['-dSAFER', '-dNOPAUSE', '-dBATCH', '-dQUIET', '-sDEVICE=pgmraw', '-r72',
        '-sOutputFile=' + join(dir, 'plate-%d.pgm'), filename], { timeout:10000 });
      function pixel(plate: number, x: number) {
        const data = readFileSync(join(dir, `plate-${plate}.pgm`));
        const header = data.toString('ascii', 0, 240).match(/^P5\s+(?:#[^\n]*\n\s*)*72\s+72\s+255\s/);
        assert.ok(header);
        return data[header[0].length + 36*72 + x];
      }
      assert.equal(pixel(1, 18), 0);
      assert.equal(pixel(1, 54), 255);
      assert.equal(pixel(5, 18), 255);
      assert.ok(Math.abs(pixel(5, 54) - 128) <= 2);
      for (const unused of [2,3,4]) assert.equal(pixel(unused, 54), 255);
    } finally { rmSync(dir, { recursive:true, force:true }); }
  });

  it('keeps the underbase and zero-component plates beneath overprinted ink, with independent fill and outline flags', async () => {
    const underbase = box(0, 72, { ...spot, tint: 100 });
    const foreground = box(0, 72, { ...cyan, overprint: true });
    foreground.paint.strokeInk = { kind: 'process', c:0, m:100, y:0, k:0 };
    foreground.paint.stroke = inkPreviewHex(foreground.paint.strokeInk);
    const pdf = serializeVectorDocument([underbase, foreground], 'pdf', undefined, 'press');
    assert.match(pdf, /\/OP false \/op true \/OPM 1/);
    const eps = serializeVectorDocument([underbase, foreground], 'eps');
    assert.match(eps, /true setoverprint/);
    execFileSync('gs', ['-dSAFER','-dBATCH','-dNOPAUSE','-q','-sDEVICE=nullpage','-'], { input:eps, timeout:10000 });
    const plates = serializeVectorDocument([underbase, foreground], 'pdf', undefined, 'plates');
    const streams = [...plates.matchAll(/stream\n([\s\S]*?)endstream/g)].map(m => m[1]);
    assert.equal(streams.length, 5);
    // The second path fills cyan and strokes white on that plate. On its own
    // plate the underbase stays solid black beneath the cyan fill.
    assert.match(streams[0], /0 g\n1 G\nB\*/);
    assert.match(streams[4], /0 g\nf\*/);
    assert.match(streams[4], /1 G\nS/);
    assert.doesNotMatch(streams[4], /1 g\n1 G/);
    assert.match(streams[1], /0 G\nS/);
    assert.doesNotMatch(streams[1], /1 g\n0 G/);
  });

  it('converts unassigned gradient colours and original image samples for press and grayscale plates', async () => {
    const ramp = box(0, 72, cyan);
    delete ramp.paint.fillInk;
    ramp.paint.gradient = { type: 'linear', matrix:[1,0,0,1,0,0], start:[0,0], end:[72,0], r0:0, r1:0,
      stops:[{ offset:0, color:'#ff0000' }, { offset:1, color:'#0000ff' }] };
    const pdf = serializeVectorDocument([ramp], 'pdf', undefined, 'press');
    assert.match(pdf, /\/ShadingType 2 \/ColorSpace \/DeviceCMYK/);
    assert.match(pdf, /\/C0 \[0 1 1 0\] \/C1 \[1 1 0 0\]/);
    const rgb = deflateSync(Uint8Array.of(0, 255, 255, 0, 0, 0)).toString('base64');
    const bitmap = box(0, 72, cyan);
    delete bitmap.paint.fillInk;
    bitmap.paint.raster = { width:2, height:1, matrix:[72,0,0,72,0,0], png:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGNg+P+fgYEBAAj+Af9QVHg0AAAAAElFTkSuQmCC', rgb };
    const signal = new AbortController().signal;
    const composite = await prepareProcessRasters([bitmap], 'press', signal);
    const bytes = (value: string) => [...inflateSync(Buffer.from(value, 'base64'))];
    assert.deepEqual(bytes(composite.get(rgb)!.composite!), [255,0,0,0,0,0,0,255]);
    assert.match(serializeVectorDocument([bitmap], 'pdf', undefined, 'press', composite), /\/Subtype \/Image .*?\/DeviceCMYK/);
    const grayscale = await prepareProcessRasters([bitmap], 'plates', signal);
    assert.deepEqual(bytes(grayscale.get(rgb)!.gray!.c), [0,255]);
    assert.deepEqual(bytes(grayscale.get(rgb)!.gray!.k), [255,0]);
    assert.deepEqual(bytes(grayscale.get(rgb)!.gray!.blank), [255,255]);
    assert.match(serializeVectorDocument([bitmap, box(50,10,spot)], 'pdf', undefined, 'plates', grayscale), /\/Subtype \/Image .*?\/DeviceGray/);
    bitmap.paint.raster.rgb = deflateSync(Uint8Array.of(0,0,0)).toString('base64');
    await assert.rejects(() => prepareProcessRasters([bitmap], 'press', signal), /asset-fetch/);
  });
});
