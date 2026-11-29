import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { nodeAt } from '../../src/lib/components/canvas/cad-curves';
import { buildNativeCdr, type NativeCdrPath } from '../../src/lib/components/canvas/cad-native-cdr';
import { readNativeCdrFile } from '../../src/lib/components/canvas/cad-native-cdr-reader';
import { getPrintInk } from '../../src/lib/components/canvas/cad-print-ink';
import { isRiffCdr } from '../../src/lib/components/canvas/cad-cdr-file';

const rectangle = (x: number, y: number, w: number, h: number) => ({
  closed: true, nodes: [[x,y], [x+w,y], [x+w,y+h], [x,y+h]].map(([x,y]) => nodeAt({x,y})),
});
const paths: NativeCdrPath[] = [
  { contours: [rectangle(10, 20, 180, 60), rectangle(70, 35, 60, 30)], fill: '#ff0000', stroke: 'none', strokeWidthMm: 0 },
  { contours: [{ closed: false, nodes: [
    { ...nodeAt({x:20,y:50}), outX:30, outY:-40 }, { ...nodeAt({x:180,y:50}), inX:-30, inY:40 },
  ] }], fill: 'none', stroke: '#00aa55', strokeWidthMm: 1.2, lineCap: 'round', lineJoin: 'bevel' },
];
function chunks(data: Buffer, output: { tag: string; data: Buffer }[] = []) {
  for (let pos = 0; pos < data.length;) {
    const tag = data.toString('ascii', pos, pos+4), size = data.readUInt32LE(pos+4);
    const body = data.subarray(pos+8, pos+8+size);
    assert.equal(body.length, size);
    output.push({tag, data: body});
    if (tag === 'RIFF' || tag === 'LIST') chunks(body.subarray(4), output);
    pos += 8 + size + size % 2;
  }
  return output;
}
describe('editable CorelDRAW 6 export', () => {
  it('writes native compound and cubic objects, page scale and dedicated outlines', () => {
    const result = buildNativeCdr({ widthMm: 6000, heightMm: 3000, paths });
    assert.ok(isRiffCdr(result));
    const records = chunks(Buffer.from(result));
    assert.equal(records[0].data.toString('ascii', 0, 4), 'CDR6');
    const page = records.find(r => r.tag === 'mcfg')!.data;
    assert.equal(page.readInt32LE(28), 60000000);
    assert.equal(page.readInt32LE(32), 30000000);
    const geometry = records.filter(r => r.tag === 'loda' && r.data.readUInt32LE(16) === 3).map(({data}) => {
      const count = data.readUInt32LE(4), offsets = data.readUInt32LE(8), types = data.readUInt32LE(12);
      for (let i = 0; i < count; i++) if (data.readUInt32LE(types + 4*(count-1-i)) === 30) {
        return data.subarray(data.readUInt32LE(offsets + i*4));
      }
      throw new Error('Missing curve data');
    });
    assert.equal(geometry.length, 2);
    // Foreground cubic first, in native page coords and curve-point order.
    assert.equal(geometry[0].readUInt16LE(), 4);
    assert.equal(geometry[0].readInt32LE(4), (20-3000)*10000);
    assert.equal(geometry[0].readInt32LE(8), (1500-50)*10000);
    assert.deepEqual(Array.from(geometry[0].subarray(36,40)), [0, 0xc0, 0xc0, 0x80]);
    assert.equal(geometry[1].readUInt16LE(), 10);
    assert.equal(geometry[1][84+4], 0x48);
    assert.equal(geometry[1][84+9], 0x48);
    const stroke = records.filter(r => r.tag === 'outl').at(-1)!.data;
    assert.equal(stroke.readUInt16LE(6), 1); assert.equal(stroke.readUInt16LE(8), 2);
    assert.equal(stroke.readInt32LE(12), 12000);
    assert.equal(stroke.readUInt32LE(84), 0x00aa55);
  });
  it('retains exact process percentages or the closest 8-bit process channels and device hairline', () => {
    const cdr = buildNativeCdr({ widthMm: 200, heightMm: 100, paths: [{
      ...paths[0], fillCmyk: {c:2,m:53,y:91,k:7}, stroke: '#0e315a', strokeWidthMm: 0,
      strokeCmyk: {c:0,m:50.3,y:2.2,k:100},
    }] });
    const records = chunks(Buffer.from(cdr));
    const fill = records.find(r => r.tag === 'fild')!.data, line = records.find(r => r.tag === 'outl')!.data;
    assert.equal(fill.readUInt16LE(8), 2); assert.deepEqual([...fill.subarray(16,20)], [2,53,91,7]);
    assert.equal(line.readUInt16LE(4), 2); assert.equal(line.readInt32LE(12), 0);
    assert.equal(line.readUInt16LE(76), 3); assert.deepEqual([...line.subarray(84,88)], [0,128,6,255]);
  });
  it('reopens native CDR curves with original hole, colour plates, scale and editable hairline', async () => {
    const foreground: NativeCdrPath = { ...paths[1], strokeWidthMm: 0, strokeCmyk: { c:30,m:0,y:90,k:15 } };
    const ink = { c:2,m:50.3,y:2.2,k:100 };
    const bytes = buildNativeCdr({ widthMm:6000, heightMm:3000, paths:[{ ...paths[0], fillCmyk: ink }, foreground] });
    const decoded = await readNativeCdrFile(new Blob([Uint8Array.from(bytes).buffer]));
    assert.ok(decoded);
    assert.equal(decoded.widthMm,6000); assert.equal(decoded.heightMm,3000);
    const [base,curve] = decoded.document.paths;
    assert.deepEqual(base.contours,paths[0].contours); assert.deepEqual(curve.contours,paths[1].contours);
    assert.equal(base.fillRule,'evenodd'); assert.equal(curve.paint.hairline,true);
    assert.equal(curve.paint.lineCap,'round'); assert.equal(curve.paint.lineJoin,'bevel');
    assert.deepEqual(getPrintInk(curve.paint,'stroke'),{kind:'process', ...foreground.strokeCmyk});
    const color = getPrintInk(base.paint,'fill');
    assert.ok(color?.kind === 'process' && Math.abs(color.c-ink.c) < .2 && Math.abs(color.m-ink.m) < .2 && color.k === 100);
    // A third-party edit may retain the producer record. Hand the complete file
    // to the general CDR importer whenever its native content has changed.
    const edited = Uint8Array.from(bytes); edited[edited.length-1] ^= 1;
    assert.equal(await readNativeCdrFile(new Blob([edited.buffer])),null);
    assert.equal(await readNativeCdrFile(new Blob([bytes.slice(0,-8).buffer as ArrayBuffer])),null);
  });
  it('rejects oversized pages, invalid ink channels and unrepresentable geometry', () => {
    for (const widthMm of [0, -2, 300000, NaN]) assert.throws(() => buildNativeCdr({ widthMm, heightMm: 10, paths }));
    assert.throws(() => buildNativeCdr({widthMm: 1, heightMm: 1, paths: [{
      ...paths[0], fillCmyk: { c: -1, m: 0, y: 0, k: 0 },
    }]}), /cdr-color/);
    assert.throws(() => buildNativeCdr({ widthMm: 200, heightMm: 100, paths: [{
      ...paths[0], contours: [rectangle(300000,0,1,1)],
    }] }), /cdr-coordinate/);
  });

  // Exercise an independent installed CDR importer when available to the release job.
  if (process.env.OMS_QA_INKSCAPE) it('opens generated editable paths in Inkscape using its native libcdr importer', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'oms-native-cdr-'));
    try {
      const input = join(dir, 'drawing.cdr'), svg = join(dir, 'decoded.svg');
      const swatch = (x: number, c: number, m: number) => ({ contours: [rectangle(x, 85, 12, 10)],
        fill: '#555555', fillCmyk: { c, m, y: 0, k: 0 }, stroke: 'none', strokeWidthMm: 0 });
      writeFileSync(input, buildNativeCdr({ widthMm: 200, heightMm: 100,
        paths: [...paths, swatch(10, 100, 0), swatch(30, 0, 99.9)] }));
      execFileSync(process.env.OMS_QA_INKSCAPE!, [input, '--export-plain-svg', '--export-filename='+svg], { timeout: 30000 });
      const text = readFileSync(svg, 'utf8');
      assert.match(text, /<path\b/); assert.match(text, /#ff0000/i); assert.match(text, /#00aa55/i);
      assert.match(text, /\bd="[^"<>]*[cC]/, 'the foreground retains its cubic segment');
      const sheet = text.match(/<svg\b[^>]*>/s)?.[0] ?? '';
      const units: Record<string, number> = { in: 25.4, pt: 25.4 / 72, px: 25.4 / 96, mm: 1, cm: 10 };
      for (const [axis, expected] of [['width', 200], ['height', 100]] as const) {
        const size = sheet.match(new RegExp('\\b'+axis+'="([+\\d.e-]+)(in|pt|px|mm|cm)?"', 'i'));
        assert.ok(size && Math.abs(Number(size[1]) * units[size[2] || 'px'] - expected) < .1,
          `Independent reader reports ${axis} ${size?.[0]} for a ${expected} mm sheet`);
      }
      const png = join(dir, 'proof.png');
      execFileSync(process.env.OMS_QA_INKSCAPE!, [svg, '--export-width=200', '--export-filename='+png], { timeout: 30000 });
      const { createRequire } = await import('node:module');
      const { createCanvas, loadImage } = createRequire(join(process.cwd(), 'package.json'))('@napi-rs/canvas');
      const image = await loadImage(readFileSync(png));
      assert.equal(image.width, 200); assert.equal(image.height, 100);
      const ctx = createCanvas(200,100).getContext('2d'); ctx.drawImage(image,0,0);
      assert.deepEqual([...ctx.getImageData(20,25,1,1).data], [255,0,0,255]);
      const [red,green] = ctx.getImageData(53,38,1,1).data;
      assert.ok(green > red, 'the foreground green cubic covers the red compound');
      assert.equal(ctx.getImageData(100,40,1,1).data[3], 0); // counter in the red compound
      assert.equal(ctx.getImageData(10,4,1,1).data[3], 0); // sheet scale and origin
      // libcdr's CMYK preview uses its own colour profile. Check channel identity
      // for both native process models without pinning values to a particular ICC.
      const [cr,cg,cb,ca] = ctx.getImageData(15,90,1,1).data;
      assert.ok(ca === 255 && cg > cr + 45 && cb > cr + 45, 'integer CMYK cyan plate');
      const [mr,mg,mb,ma] = ctx.getImageData(35,90,1,1).data;
      assert.ok(ma === 255 && mr > mg + 45 && mb > mg + 25, 'fractional CMYK magenta plate');
    } finally { rmSync(dir, { recursive:true, force:true }); }
  });
});
