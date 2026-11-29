import { cdrBytesDigest } from './cad-cdr-digest';
import { curveBounds, validContours, type CadContour, type CadBezierNode } from './cad-curves';

type Cmyk = { c: number; m: number; y: number; k: number };
export const NATIVE_CDR_PRODUCER = 'OMSDraw native curves 1';
export interface NativeCdrPath {
  contours: CadContour[];
  fill: string;
  stroke: string;
  strokeWidthMm: number;
  fillCmyk?: Cmyk;
  strokeCmyk?: Cmyk;
  lineCap?: 'butt' | 'round' | 'square';
  lineJoin?: 'miter' | 'round' | 'bevel';
}

/** CorelDRAW 6 stores signed coordinates in ten-thousandths of a millimetre.
 * The origin is the sheet centre and positive Y points upwards. */
const units = (mm: number) => {
  const value = Math.round(mm * 10000);
  if (!Number.isFinite(value) || value < -0x80000000 || value > 0x7fffffff) throw new Error('cdr-coordinate');
  return value;
};
const ascii = (s: string) => new TextEncoder().encode(s);
const join = (parts: Uint8Array[]) => {
  const bytes = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  return bytes;
};
function words(...values: number[]) {
  const bytes = new Uint8Array(4 * values.length), view = new DataView(bytes.buffer);
  values.forEach((value, i) => view.setUint32(i * 4, value, true));
  return bytes;
}
function record(tag: string, body: Uint8Array) {
  const bytes = new Uint8Array(8 + body.length + body.length % 2);
  bytes.set(ascii(tag));
  new DataView(bytes.buffer).setUint32(4, body.length, true);
  bytes.set(body, 8);
  return bytes;
}
const list = (kind: string, children: Uint8Array[]) => record('LIST', join([ascii(kind), ...children]));

/** loda offsets are in payload order, while argument types are stored in reverse order. */
function objectData(kind: number, args: [number, Uint8Array][]) {
  const startOfOffsets = 20;
  const startOfTypes = startOfOffsets + (args.length + 1) * 4;
  const startOfData = startOfTypes + args.length * 4;
  const offsets: number[] = [];
  let end = startOfData;
  for (const [, bytes] of args) { offsets.push(end); end += bytes.length; }
  return record('loda', join([words(end, args.length, startOfOffsets, startOfTypes, kind),
    words(...offsets, end), words(...args.map(([type]) => type).reverse()), ...args.map(([, bytes]) => bytes)]));
}

function colorData(rgb: string, ink?: Cmyk) {
  const bytes = new Uint8Array(12), view = new DataView(bytes.buffer);
  if (!/^#[\da-f]{6}$/i.test(rgb)) throw new Error('cdr-color');
  if (!ink) {
    view.setUint16(0, 5, true);
    view.setUint32(8, Number.parseInt(rgb.slice(1), 16), true);
    return bytes;
  }
  const channels = [ink.c, ink.m, ink.y, ink.k];
  if (!channels.every(value => Number.isFinite(value) && value >= 0 && value <= 100)) throw new Error('cdr-color');
  const whole = channels.every(Number.isInteger);
  view.setUint16(0, whole ? 2 : 3, true);
  bytes.set(channels.map(n => whole ? n : Math.round(n / 100 * 255)), 8);
  return bytes;
}

function fillRecord(id: number, path: NativeCdrPath) {
  if (path.fill === 'none') return record('fild', words(id, 0));
  return record('fild', join([words(id, 1), colorData(path.fill, path.fillCmyk)]));
}
function outlineRecord(id: number, path: NativeCdrPath) {
  const bytes = new Uint8Array(136), view = new DataView(bytes.buffer);
  const cap = ['butt', 'round', 'square'].indexOf(path.lineCap ?? 'butt');
  const join = ['miter', 'round', 'bevel'].indexOf(path.lineJoin ?? 'miter');
  if (cap < 0 || join < 0 || !Number.isFinite(path.strokeWidthMm) || path.strokeWidthMm < 0) throw new Error('cdr-outline');
  view.setUint32(0, id, true);
  view.setUint16(4, path.stroke === 'none' ? 1 : 2, true);
  view.setUint16(6, cap, true);
  view.setUint16(8, join, true);
  view.setInt32(12, units(path.strokeWidthMm), true);
  view.setUint16(16, 100, true);
  bytes.set(colorData(path.stroke === 'none' ? '#000000' : path.stroke, path.strokeCmyk), 76);
  return record('outl', bytes);
}

const continuity = (node: CadBezierNode) => node.mode === 'smooth' ? 0x10 : node.mode === 'symmetric' ? 0x20 : 0;
function pointArray(contours: CadContour[], width: number, height: number) {
  const coords: number[] = [], flags: number[] = [];
  const add = (x: number, y: number, flag: number) => {
    coords.push(units(x - width / 2), units(height / 2 - y));
    flags.push(flag);
  };
  for (const contour of contours) {
    const nodes = contour.nodes;
    add(nodes[0].x, nodes[0].y, continuity(nodes[0]));
    for (let i = 1; i < nodes.length + Number(contour.closed); i++) {
      const a = nodes[i - 1], b = nodes[i % nodes.length];
      const curved = a.outX !== 0 || a.outY !== 0 || b.inX !== 0 || b.inY !== 0;
      if (curved) {
        add(a.x + a.outX, a.y + a.outY, 0xc0);
        add(b.x + b.inX, b.y + b.inY, 0xc0);
      }
      add(b.x, b.y, (curved ? 0x80 : 0x40) | continuity(b) | (i === nodes.length ? 0x08 : 0));
    }
  }
  // CDR6 curve records have a 16-bit point count, including both controls of each cubic.
  if (flags.length > 65535) throw new Error('cdr-limit');
  const bytes = new Uint8Array(4 + flags.length * 9), view = new DataView(bytes.buffer);
  view.setUint16(0, flags.length, true);
  coords.forEach((n, i) => view.setInt32(4 + i * 4, n, true));
  bytes.set(flags, 4 + coords.length * 4);
  return bytes;
}
function identityTransform() {
  const bytes = new Uint8Array(80), view = new DataView(bytes.buffer);
  bytes.set(words(80, 1, 16, 0, 24, 80));
  view.setUint16(24, 8, true);
  view.setFloat64(32, 1, true);
  view.setFloat64(64, 1, true);
  return list('trfl', [record('trfd', bytes)]);
}
function nativeObject(path: NativeCdrPath, fill: number, outline: number, width: number, height: number) {
  const bounds = curveBounds(path.contours);
  const bbox = record('bbox', words(units(bounds.x - width / 2), units(height / 2 - bounds.y),
    units(bounds.x + bounds.w - width / 2), units(height / 2 - bounds.y - bounds.h)));
  const data = objectData(3, [[10, words(outline)], [20, words(fill)], [30, pointArray(path.contours, width, height)]]);
  return list('obj ', [bbox, list('lgob', [data, identityTransform()])]);
}
function drawingLayer(objects: Uint8Array[]) {
  const name = objectData(1, [[1000, ascii('Layer 1\0')]]);
  return list('layr', [record('flgs', words(0)), list('lgob', [name]), ...objects]);
}

export function buildNativeCdr({ widthMm, heightMm, paths }: { widthMm: number; heightMm: number; paths: NativeCdrPath[] }): Uint8Array {
  if (units(widthMm) <= 0 || units(heightMm) <= 0) throw new Error('cdr-page');
  if (!paths.length || paths.length > 5000) throw new Error('cdr-limit');
  const fills = new Map<string, number>(), outlines = new Map<string, number>();
  const fillRecords: Uint8Array[] = [], outlineRecords: Uint8Array[] = [], objects: Uint8Array[] = [];
  let nodeCount = 0;
  for (const path of paths) {
    if (!validContours(path.contours, { maxContours: 2000, maxNodes: 20000 })) throw new Error('cdr-geometry');
    nodeCount += path.contours.reduce((n, c) => n + c.nodes.length, 0);
    if (nodeCount > 200000) throw new Error('cdr-limit');
    const fillKey = JSON.stringify([path.fill, path.fillCmyk]);
    let fill = fills.get(fillKey);
    if (fill === undefined) {
      fill = 0x10001 + fills.size;
      fills.set(fillKey, fill);
      fillRecords.push(fillRecord(fill, path));
    }
    const outlineKey = JSON.stringify([path.stroke, path.strokeCmyk, path.strokeWidthMm, path.lineCap, path.lineJoin]);
    let outline = outlines.get(outlineKey);
    if (outline === undefined) {
      outline = 0x20001 + outlines.size;
      outlines.set(outlineKey, outline);
      outlineRecords.push(outlineRecord(outline, path));
    }
    objects.push(nativeObject(path, fill, outline, widthMm, heightMm));
  }
  const config = new Uint8Array(36);
  config.set(words(units(widthMm), units(heightMm)), 28);
  const document = list('doc ', [record('mcfg', config), list('filt', fillRecords), list('otlt', outlineRecords)]);
  // The first page is the master (bit 16), and CDR stores artwork from front to back.
  const master = list('page', [record('flgs', words(0x10000)), list('gobj', [drawingLayer([])])]);
  const page = list('page', [record('flgs', words(0)), list('gobj', [drawingLayer(objects.reverse())])]);
  const body = join([document, master, page]);
  // External editors may retain INFO while rewriting the drawing. Select the local
  // decoder only when these native records still match their original digest.
  const info = list('INFO', [record('ISFT', ascii(NATIVE_CDR_PRODUCER+'\0')),
    record('ICMT', ascii(cdrBytesDigest(body)+'\0'))]);
  return record('RIFF', join([ascii('CDR6'), record('vrsn', new Uint8Array([0x58, 0x02])), info, body]));
}
