import { nodeAt, validContours, type CadContour } from './cad-curves';
import { VECTOR_DEFAULT_PAINT, CAD_HAIRLINE_FALLBACK_MM, type VectorDocument, type VectorPaint, type VectorPath } from './cad-paint';
import { inkPreviewHex, type PrintInk } from './cad-print-ink';
import { NATIVE_CDR_PRODUCER } from './cad-native-cdr';
import { cdrBytesDigest } from './cad-cdr-digest';
import { VECTOR_CONVERSION_LIMIT } from './cad-vector-file';

const ascii = new TextDecoder('latin1');
const text = (bytes: Uint8Array) => ascii.decode(bytes);
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
const idAt = (bytes: Uint8Array, off: number) => text(bytes.subarray(off, off + 4));
type RecordData = { tag: string; body: Uint8Array };
function requireField(value: unknown): asserts value {
  if (!value) throw new Error('cdr-format');
}
function recordAt(input: Uint8Array, at: number) {
  requireField(at + 8 <= input.length);
  const size = view(input).getUint32(at+4, true);
  const next = at + 8 + size + size % 2;
  requireField(next <= input.length);
  return { tag: idAt(input, at), body: input.subarray(at + 8, at + 8 + size), next };
}
function children(record: RecordData, name: string, max: number) {
  requireField(record.tag === 'LIST' && idAt(record.body, 0) === name);
  const out: RecordData[] = [];
  for (let at = 4; at < record.body.length;) {
    requireField(out.length < max);
    const entry = recordAt(record.body, at);
    out.push(entry); at = entry.next;
  }
  return out;
}
function nativeHeader(input: Uint8Array, fileSize: number) {
  if (input.length < 56 || idAt(input, 0) !== 'RIFF' || view(input).getUint32(4,true) !== fileSize - 8 ||
      idAt(input, 8) !== 'CDR6') return false;
  const version = recordAt(input, 12);
  if (version.tag !== 'vrsn' || version.body.length !== 2 || view(version.body).getUint16(0,true) !== 600) return false;
  const info = recordAt(input, version.next);
  if (info.tag !== 'LIST' || idAt(info.body, 0) !== 'INFO') return false;
  const fields = children(info, 'INFO', 2);
  if (fields.length !== 2 || fields[0].tag !== 'ISFT' || text(fields[0].body) !== NATIVE_CDR_PRODUCER+'\0' ||
      fields[1].tag !== 'ICMT') return false;
  const digest = text(fields[1].body);
  if (!/^[0-9a-f]{64}\x00$/.test(digest)) return false;
  return { offset: info.next, digest: digest.slice(0,-1) };
}

type NativeColor = { hex: string; ink?: PrintInk };
function readColor(bytes: Uint8Array, offset: number): NativeColor {
  const v = view(bytes), model = v.getUint16(offset, true);
  const channels = bytes.subarray(offset + 8, offset + 12);
  requireField(channels.length === 4);
  if (model === 5) return { hex: '#'+(v.getUint32(offset+8,true) & 0xffffff).toString(16).padStart(6,'0') };
  requireField(model === 2 || model === 3);
  const [c,m,y,k] = Array.from(channels, n => model === 2 ? n : n * 100 / 255);
  requireField(Math.max(c,m,y,k) <= 100);
  const ink: PrintInk = { kind: 'process', c,m,y,k };
  return { hex: inkPreviewHex(ink), ink };
}
function fills(list: RecordData) {
  const values = new Map<number, NativeColor>();
  for (const { tag, body } of children(list, 'filt', 5000)) {
    requireField(tag === 'fild');
    const v = view(body), id = v.getUint32(0,true), kind = v.getUint16(4,true);
    requireField(!values.has(id) && ((kind === 0 && body.length === 8) || (kind === 1 && body.length === 20)));
    values.set(id, kind === 1 ? readColor(body,8) : { hex: 'none' });
  }
  return values;
}
function outlines(list: RecordData) {
  const values = new Map<number, Pick<VectorPaint, 'stroke'|'strokeWidth'|'strokeInk'|'lineCap'|'lineJoin'|'hairline'>>();
  for (const { tag, body } of children(list, 'otlt', 5000)) {
    requireField(tag === 'outl' && body.length === 136);
    const v = view(body), id = v.getUint32(0,true), kind = v.getUint16(4,true);
    const lineCap = (['butt','round','square'] as const)[v.getUint16(6,true)];
    const lineJoin = (['miter','round','bevel'] as const)[v.getUint16(8,true)];
    const width = v.getInt32(12,true) / 10000;
    requireField(!values.has(id) && (kind === 1 || kind === 2) && lineCap && lineJoin && width >= 0 && v.getUint16(104,true) === 0);
    const color = readColor(body,76), hairline = kind === 2 && width === 0;
    values.set(id, { stroke: kind === 2 ? color.hex : 'none', strokeWidth: hairline ? CAD_HAIRLINE_FALLBACK_MM : width,
      lineCap, lineJoin, ...(color.ink && kind === 2 ? { strokeInk: color.ink } : {}), ...(hairline ? { hairline: true } : {}) });
  }
  return values;
}

function readCurve(bytes: Uint8Array, w: number, h: number) {
  const v = view(bytes), count = v.getUint32(0,true);
  requireField(count <= 65535 && bytes.length === 4+count*9);
  const contours: CadContour[] = [];
  let controls: { x: number; y: number }[] = [], contour: CadContour | undefined;
  for (let i = 0; i < count; i++) {
    const x = v.getInt32(4+i*8,true) / 10000 + w/2, y = h/2 - v.getInt32(8+i*8,true) / 10000;
    const flags = bytes[4+count*8+i], kind = flags & 0xc0;
    const mode = flags & 0x30, close = (flags & 8) !== 0;
    requireField((flags & 7) === 0 && mode !== 0x30);
    if (kind === 0xc0) {
      requireField(!close && contour && controls.length < 2);
      controls.push({x,y}); continue;
    }
    const current = { ...nodeAt({x,y}), mode: (mode === 0 ? 'corner' : mode === 0x10 ? 'smooth' : 'symmetric') as 'corner'|'smooth'|'symmetric' };
    if (kind === 0) {
      requireField(!close && !controls.length && contours.length < 2000);
      contour = { closed: false, nodes: [current] }; contours.push(contour);
    } else {
      requireField(contour && (kind === 0x40 ? controls.length === 0 : controls.length === 2));
      const previous = contour.nodes[contour.nodes.length-1];
      if (controls.length) {
        previous.outX = controls[0].x - previous.x; previous.outY = controls[0].y - previous.y;
        current.inX = controls[1].x - x; current.inY = controls[1].y - y; controls = [];
      }
      if (close) {
        const first = contour.nodes[0];
        requireField(first.x === x && first.y === y);
        first.inX = current.inX; first.inY = current.inY; contour.closed = true; contour = undefined;
      } else contour.nodes.push(current);
    }
  }
  requireField(!controls.length && validContours(contours, { maxContours: 2000, maxNodes: 20000 }));
  return contours;
}

function shapeArgs(object: RecordData) {
  const fields = children(object,'obj ',2);
  requireField(fields.length === 2 && fields[0].tag === 'bbox' && fields[0].body.length === 16);
  const data = children(fields[1],'lgob',2);
  requireField(data.length === 2 && data[0].tag === 'loda');
  const transforms = children(data[1],'trfl',1);
  requireField(transforms.length === 1 && transforms[0].tag === 'trfd' && transforms[0].body.length === 80);
  const transform = view(transforms[0].body);
  requireField(transform.getUint32(4,true) === 1 && transform.getUint16(24,true) === 8 &&
    [1,0,0,0,1,0].every((v,i) => v === transform.getFloat64(32+i*8,true)));
  const payload = data[0].body, v = view(payload);
  requireField(payload.length >= 48 && v.getUint32(0,true) === payload.length && v.getUint32(4,true) === 3 &&
    v.getUint32(8,true) === 20 && v.getUint32(12,true) === 36 && v.getUint32(16,true) === 3);
  const args = new Map<number,Uint8Array>();
  for (let i = 0; i < 3; i++) {
    const start = v.getUint32(20+4*i,true), end = v.getUint32(24+4*i,true), type = v.getUint32(44-4*i,true);
    requireField(start >= 48 && end >= start && end <= payload.length && !args.has(type)); args.set(type,payload.subarray(start,end));
  }
  const outline = args.get(10), fill = args.get(20), geometry = args.get(30);
  requireField(outline?.length === 4 && fill?.length === 4 && geometry);
  return { fill: view(fill).getUint32(0,true), outline: view(outline).getUint32(0,true), geometry };
}

/** The physical document, paths, compound holes, cubic handles and ink channels
 * come from real CDR records. Third-party or subsequently rewritten drawings use
 * the general CDR converter, including when the original INFO record survives. */
export async function readNativeCdrFile(file: Blob): Promise<{ document: VectorDocument; widthMm: number; heightMm: number } | null> {
  if (file.size > VECTOR_CONVERSION_LIMIT) return null;
  try {
    const header = nativeHeader(new Uint8Array(await file.slice(0,256).arrayBuffer()),file.size);
    if (!header) return null;
    const body = new Uint8Array(await file.slice(header.offset).arrayBuffer());
    if (cdrBytesDigest(body) !== header.digest) return null;
    const doc = recordAt(body,0), master = recordAt(body,doc.next), page = recordAt(body,master.next);
    requireField(page.next === body.length && master.tag === 'LIST' && idAt(master.body,0) === 'page');
    const tables = children(doc,'doc ',3);
    requireField(tables.length === 3 && tables[0].tag === 'mcfg' && tables[0].body.length === 36);
    const config = view(tables[0].body);
    const width = config.getInt32(28,true)/10000, height = config.getInt32(32,true)/10000;
    requireField(width > 0 && height > 0);
    const fillStyles = fills(tables[1]), lineStyles = outlines(tables[2]);
    const pages = children(page,'page',2);
    requireField(pages.length === 2 && pages[0].tag === 'flgs' && view(pages[0].body).getUint32(0,true) === 0);
    const group = children(pages[1],'gobj',1);
    requireField(group.length === 1);
    const layer = children(group[0],'layr',5002);
    requireField(layer.length >= 3 && layer[0].tag === 'flgs' && idAt(layer[1].body,0) === 'lgob');
    const paths: VectorPath[] = []; let nodes = 0;
    for (const object of layer.slice(2).reverse()) {
      const args = shapeArgs(object), fill = fillStyles.get(args.fill), line = lineStyles.get(args.outline);
      requireField(fill && line);
      const contours = readCurve(args.geometry, width, height);
      nodes += contours.reduce((n,c) => n+c.nodes.length, 0); requireField(nodes <= 200000);
      paths.push({ contours, fillRule: 'evenodd', paint: { ...VECTOR_DEFAULT_PAINT, ...line, fill: fill.hex,
        ...(fill.ink ? { fillInk: fill.ink } : {}), dash: [] } });
    }
    return { document: { width, height, paths, warnings: [] }, widthMm: width, heightMm: height };
  } catch { return null; }
}
