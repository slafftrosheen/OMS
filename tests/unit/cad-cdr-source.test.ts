import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'vitest';
import { createShapeId } from '@tldraw/tldraw';
import { fixture } from '../helpers/cad-editor';
import { cdrArtworkFingerprint, prepareCdrOriginal, readCdrImports, recordCdrImport, verifiedCdrOriginal } from '../../src/lib/components/canvas/cad-cdr-source';
import { setOrderBridge } from '../../src/lib/components/canvas/state-bridge';
import { prepareCreationCanvas } from '../../src/lib/order/creation-canvas';
import { applyCadPlan } from '../../src/lib/components/canvas/cad-plans';
import { prepareVectorImport, VECTOR_DEFAULT_PAINT } from '../../src/lib/components/canvas/cad-vector';
import { nodeAt } from '../../src/lib/components/canvas/cad-curves';
import { readDrawingPageSize } from '../../src/lib/components/canvas/drawing-pages';
import { cadMmPerPixel, DEFAULT_CAD_SETTINGS } from '../../src/lib/components/canvas/cad-settings';
import { canonicalToolkitAsset, placeToolkitAsset } from '../../src/lib/components/canvas/toolkit-media-import';
import { orderFileProblem } from '../../src/lib/order/file-limits';
import { CDR_SOURCE_MAX_BYTES, CDR_SOURCE_MIME } from '../../src/lib/files/cdr-source-limits';
import { signatureMatches, validatedToolkitFile } from '../../src/lib/server/toolkit/assets';

const content = new Uint8Array([82,73,70,70,8,0,0,0,67,68,82,55,1,2,3,4]);
const importedShape = createShapeId('import-a');
const signal = () => new AbortController().signal;
const id = '11111111-1111-4111-8111-111111111111';
const url = '/api/files/' + id + '/download';
const original = () => new File([content], 'Logo.cdr', { type: CDR_SOURCE_MIME });

describe('private original CDR round trip', () => {
  it('stores a byte-exact verified original, reuses its receipt and flags artwork edits', async () => {
    const f = fixture(); let uploads = 0;
    setOrderBridge(f.editor, { onStoreCanvasFile: async () => { uploads++; return { id, url }; } });
    f.editor.updatePage({meta:{omsCad:DEFAULT_CAD_SETTINGS}});
    const file = original(), prepare = prepareCdrOriginal(f.editor, file, 2);
    const source = await prepare(true, signal());
    assert.equal(source.digest, createHash('sha256').update(content).digest('hex'));
    assert.deepEqual(source, await prepare(true, signal()));
    f.editor.createShape({ type: 'cad-path', id: importedShape, props: { points: [{x:0,y:0},{x:20,y:10}], closed:false } });
    recordCdrImport(f.editor, source, [importedShape]);
    assert.deepEqual(await prepareCdrOriginal(f.editor, file, 2)(true, signal()), source);
    assert.equal(uploads, 1);
    const [saved] = readCdrImports(f.editor);
    assert.equal(saved.artwork, cdrArtworkFingerprint(f.editor, saved.ids));
    f.editor.updatePage({meta:{...f.editor.getCurrentPage().meta,omsCad:{...DEFAULT_CAD_SETTINGS,unit:'in'}}});
    f.editor.createShape({ type:'cad-path', id:'shape:other' });
    f.editor.updateShape({ id:importedShape, type:'cad-path', x:14 });
    assert.notEqual(saved.artwork, cdrArtworkFingerprint(f.editor, saved.ids));
    f.editor.updateShape({ id:importedShape, type:'cad-path', x:0 });
    f.editor.updatePage({meta:{...f.editor.getCurrentPage().meta,omsCad:DEFAULT_CAD_SETTINGS}});
    assert.equal(saved.artwork, cdrArtworkFingerprint(f.editor, saved.ids));
    const recovered = await verifiedCdrOriginal(saved, signal(), file);
    assert.deepEqual(new Uint8Array(await recovered.arrayBuffer()), content);
    await assert.rejects(verifiedCdrOriginal(saved, signal(), new File([new Uint8Array(content.length)], 'Logo.cdr')), /cdr-original-mismatch/);
    delete (saved as Partial<typeof saved>).url;
    await assert.rejects(verifiedCdrOriginal(saved, signal()), /asset-fetch/);
  });

  it('checks private bytes and identity on download and fences incorrect URLs', async () => {
    const f = fixture(), raw = await prepareCdrOriginal(f.editor, original(), 1)(false, signal());
    const source = { ...raw, fileId: id, url }, originalFetch = globalThis.fetch; let requests = 0;
    try {
      globalThis.fetch = async () => { requests++; return new Response(requests === 1 ? content : new Uint8Array(content.length).fill(1)); };
      assert.deepEqual(new Uint8Array(await (await verifiedCdrOriginal(source, signal())).arrayBuffer()), content);
      await assert.rejects(verifiedCdrOriginal(source, signal()), /cdr-original-mismatch/);
      await assert.rejects(verifiedCdrOriginal({ ...source, url:'https://unrelated.example/raw' }, signal()), /asset-fetch/);
      assert.equal(requests, 2);
    } finally { globalThis.fetch = originalFetch; }
  });

  it('promotes original-file receipts on draft save and preserves imported paths when the file was removed', () => {
    const snap = { store:{ 'page:main':{meta:{omsCdrSources:[{ fileId:'queued', url:'blob:local', ids:['shape:art'], digest:'abc' }]}}, 'shape:art':{id:'shape:art',type:'cad-bezier'} } };
    const saved = prepareCreationCanvas(snap,'local','order',{queued:id},new Set(),'/oms');
    assert.deepEqual(saved.store['page:main'].meta.omsCdrSources[0],{fileId:id,url:'/oms'+url,ids:['shape:art'],digest:'abc'});
    const detached = prepareCreationCanvas(snap,'local','order',{},new Set(['queued']));
    assert.deepEqual(detached.store['page:main'].meta.omsCdrSources[0],{ids:['shape:art'],digest:'abc'});
    assert.ok(detached.store['shape:art']);
    assert.throws(()=>prepareCreationCanvas(snap,'local','order',{},new Set()), /CorelDRAW/);
  });

  it('restores stock and original path positions in the same undo as the source receipt', async () => {
    const f = fixture(), settings = { ...DEFAULT_CAD_SETTINGS, scale: 2, originX: 400, originY: -55 };
    const meta = { marker: 'production order', omsCad: settings, omsPageSize: { widthMm: 200, heightMm: 100 } };
    f.editor.updatePage({ name: 'Engraving', meta });
    const doc = { width: 600, height: 300, warnings: [], paths: [{
      contours: [{ closed: false, nodes: [nodeAt({ x: 120, y: 70 }), nodeAt({ x: 200, y: 100 })] }],
      fillRule: 'nonzero' as const, paint: VECTOR_DEFAULT_PAINT,
    }] };
    const drop = { x: 2000, y: 500 };
    const prepare = (sourceSheet: boolean, width = 1200) => prepareVectorImport(f.editor, settings, doc, width, drop,
      'Original', [], [], { center: true, useSourceSheet: sourceSheet });
    const placed = prepare(false), stock = prepare(true);
    assert.equal(placed.sourceSheet, undefined);
    assert.notEqual(placed.contours[0].nodes[0].x, stock.contours[0].nodes[0].x);
    assert.deepEqual(stock.sourceSheet, { widthMm: 1200, heightMm: 600 });
    assert.ok(Math.abs(stock.contours[0].nodes[0].x * cadMmPerPixel(settings) - 240) < 1e-9);
    assert.ok(Math.abs(stock.contours[0].nodes[0].y * cadMmPerPixel(settings) - 140) < 1e-9);
    const source = await prepareCdrOriginal(f.editor, original(), 1)(false, signal());
    assert.ok(applyCadPlan(f.editor, stock, ids => recordCdrImport(f.editor, source, ids)));
    assert.deepEqual(readDrawingPageSize(f.editor), stock.sourceSheet);
    assert.equal(f.editor.getCurrentPage().name, 'Engraving');
    assert.equal(f.editor.getCurrentPage().meta.marker, meta.marker);
    assert.deepEqual(f.editor.getCurrentPage().meta.omsCad, settings);
    assert.equal(readCdrImports(f.editor).length, 1);
    assert.equal(f.marks.length, 2);
    f.editor.bailToMark(f.marks[0].id);
    assert.equal(f.shapes.size, 0);
    assert.deepEqual(f.editor.getCurrentPage().meta, meta);
    assert.throws(() => prepare(true, 0.5), /cdr-sheet-size/);
    assert.throws(() => prepare(true, 100001), /cdr-sheet-size/);
    assert.equal(applyCadPlan(f.editor, { ...stock, sourceSheet: { widthMm: NaN, heightMm: 50 } }), false);
    const stale = prepare(true);
    f.editor.updatePage({ name: 'Revised' });
    assert.equal(applyCadPlan(f.editor, stale), false);
    assert.deepEqual(readDrawingPageSize(f.editor), meta.omsPageSize);
    assert.equal(f.shapes.size, 0);
  });

  it('accepts the converter limit only for CDR and rejects unrelated CDR uploads', () => {
    assert.equal(orderFileProblem({name:'art.cdr',size:CDR_SOURCE_MAX_BYTES}),null);
    assert.equal(orderFileProblem({name:'art.pdf',size:CDR_SOURCE_MAX_BYTES}),'fileSizeLimit');
    assert.equal(orderFileProblem({name:'art.cdr',size:CDR_SOURCE_MAX_BYTES+1}),'fileSizeLimit');
    assert.equal(validatedToolkitFile(original()).mime, CDR_SOURCE_MIME);
    const metadata = { id, mime: CDR_SOURCE_MIME, fileName: 'Logo.cdr', bytes: CDR_SOURCE_MAX_BYTES };
    const asset = canonicalToolkitAsset(id, metadata);
    assert.equal(asset.url, '/api/toolkit/assets/'+id+'/'+id);
    const created: any[] = [];
    placeToolkitAsset({ createShape: (shape: unknown) => created.push(shape) }, id, asset);
    assert.equal(created[0].props.kind, 'file');
    assert.throws(() => canonicalToolkitAsset(id, { ...metadata, bytes: CDR_SOURCE_MAX_BYTES + 1 }));
    assert.throws(() => canonicalToolkitAsset(id, { ...metadata, fileName: 'drawing.pdf' }));
    assert.equal(signatureMatches(CDR_SOURCE_MIME, content),true);
    assert.equal(signatureMatches(CDR_SOURCE_MIME, new Uint8Array(64)),false);
  });
});
