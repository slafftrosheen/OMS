import {describe,it} from 'vitest';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadDxfPreview,DXF_PREVIEW_MAX_BYTES,isDxfFile} from '../../src/lib/order/dxf-preview';
import {readCadDxf} from '../../src/lib/components/canvas/cad-import';
import {cadMmPerPixel,DEFAULT_CAD_SETTINGS} from '../../src/lib/components/canvas/cad-settings';
import {CAD_HAIRLINE_FALLBACK_MM} from '../../src/lib/components/canvas/cad-paint';
import {filePocket,frameFilePocket} from '../../src/lib/order/file-pockets';
describe('DXF attachment previews',()=>{
 it('renders the reference geometry without needing an editable canvas',async()=>{
  const preview=await loadDxfPreview(new File([readFileSync('tests/fixtures/cad/production-reference.dxf')],'part.dxf'),new AbortController().signal);
  assert.deepEqual(preview.paths.map(path=>path.stroke),['#000000','#00ff00','#000000','#00ff00']);
  assert.equal(preview.paths.reduce((n,path)=>n+(path.d.match(/M/g)?.length??0),0),7);
  assert.equal(preview.width,1220);assert.equal(preview.height,600);
  assert.equal(preview.unit,'mm');assert.deepEqual(preview.omitted,[]);
  assert.ok(preview.paths.every(path=>path.d.startsWith('M')&&!path.d.includes('NaN')));
 });
 it('renders a run of 300 same-colour cuts as one SVG path without dropping a line',async()=>{
  const lines=Array.from({length:300},(_,y)=>[0,'LINE',10,0,20,y,11,10,21,y]).flat();
  const source=[0,'SECTION',2,'ENTITIES',...lines,0,'ENDSEC',0,'EOF'].join('\n');
  const preview=await loadDxfPreview(new File([source],'sheet.dxf'),new AbortController().signal);
  assert.deepEqual(preview.omitted,[]);
  assert.equal(preview.paths.length,1);
  assert.equal(preview.paths[0].d.match(/M/g)?.length,300);
 });
 it('preserves hatch holes as one compound fill and keeps overlapping solids independent',async()=>{
  const loop=(min:number,max:number)=>[92,2,72,0,73,1,93,4,10,min,20,min,10,max,20,min,10,max,20,max,10,min,20,max,97,0];
  const hatch=[0,'HATCH',62,1,70,1,91,2,...loop(0,20),...loop(5,15)];
  const solid=[0,'SOLID',62,1,10,0,20,0,11,4,21,0,12,0,22,4,13,4,23,4];
  const source=[0,'SECTION',2,'ENTITIES',...hatch,...solid,0,'ENDSEC',0,'EOF'].join('\n');
  const preview=await loadDxfPreview(new File([source],'cuts.dxf'),new AbortController().signal);
  assert.deepEqual(preview.omitted,[]);
  assert.deepEqual(preview.paths.map(path=>[path.fill,path.stroke,path.fillRule,path.d.match(/M/g)?.length]),[
    ['#ff0000','none','evenodd',2],['#ff0000','none','evenodd',1]
  ]);
 });
 it('resolves DXF lineweights independently of block scale, drawing units and projection',async()=>{
  const line=(layer:string,weight:number,y:number)=>[0,'LINE',8,layer,370,weight,10,0,20,y,11,6,21,y];
  const source=[0,'SECTION',2,'HEADER',9,'$INSUNITS',70,1,0,'ENDSEC',
    0,'SECTION',2,'TABLES',0,'LAYER',2,'Outline',62,7,370,80,0,'ENDSEC',
    0,'SECTION',2,'BLOCKS',0,'BLOCK',2,'edge',10,0,20,0,
    ...line('0',-2,0),...line('Outline',-1,1),...line('0',0,2),0,'ENDBLK',
    0,'BLOCK',2,'nested',10,0,20,0,0,'INSERT',2,'edge',370,-2,41,4,42,4,0,'ENDBLK',0,'ENDSEC',
    0,'SECTION',2,'ENTITIES',0,'INSERT',8,'Outline',2,'nested',370,211,41,2,42,2,
    ...line('Outline',-3,3),...line('Outline',-2,4),0,'CIRCLE',8,'Outline',370,53,40,1,0,'ENDSEC',0,'EOF'].join('\n');
  const settings={...DEFAULT_CAD_SETTINGS,scale:4};
  for(const projection of ['strict','xy'] as const){
    const drawing=readCadDxf(settings,source,{keepCoordinates:true,projection});
    assert.deepEqual(drawing.omitted,[]);
    const paint=drawing.shapes.map(shape=>shape.meta?.omsVectorPaint);
    assert.deepEqual(paint.map(p=>Number((p.strokeWidth*cadMmPerPixel(settings)).toFixed(4))),[2.11,.8,CAD_HAIRLINE_FALLBACK_MM,.25,.25,.53]);
    assert.deepEqual(paint.map(p=>p.hairline===true),[false,false,true,false,false,false]);
  }
  const preview=await loadDxfPreview(new File([source],'lineweights.dxf'),new AbortController().signal);
  assert.deepEqual(preview.omitted,[]);
  assert.deepEqual(preview.paths.map(p=>Number((p.strokeWidth*cadMmPerPixel(DEFAULT_CAD_SETTINGS)).toFixed(3))),[2.11,.8,0,.25,.53]);
  assert.equal(preview.paths[3].d.match(/M/g)?.length,2);
 });
 it('fits the physical outline of short, heavy entities in the attachment viewport',async()=>{
  const source=[0,'SECTION',2,'ENTITIES',0,'LINE',370,211,10,0,20,0,11,.1,21,0,0,'ENDSEC',0,'EOF'].join('\n');
  const preview=await loadDxfPreview(new File([source],'thick.dxf'),new AbortController().signal);
  const [x,y,w,h]=preview.viewBox, radius=preview.paths[0].strokeWidth/2;
  assert.ok(x<=-radius && y<=-radius && w+x>=radius && h+y>=radius);
 });
 it('shows text-only DXFs with the bundled fallback font, including glyph counters',async()=>{
  const source=[0,'SECTION',2,'ENTITIES',0,'TEXT',10,3,20,4,40,10,1,'O',0,'ENDSEC',0,'EOF'].join('\r\n');
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async(url)=>{
    assert.equal(String(url),'/tldraw/2.4.6/fonts/IBMPlexSans-Medium.woff2');
    return new Response(new Uint8Array(readFileSync('static'+String(url))));
  };
  try {
    const preview=await loadDxfPreview(new File([source],'label.dxf'),new AbortController().signal);
    assert.equal(preview.substitutedFont,true);
    assert.deepEqual(preview.omitted,[]);
    assert.equal(preview.paths[0].fillRule,'nonzero');
    assert.equal(preview.paths[0].d.match(/M/g)?.length,2);
  } finally { globalThis.fetch=originalFetch; }
 });
 it('rejects oversized and aborted reads before starting DXF parsing',async()=>{
  const controller=new AbortController();controller.abort();
  await assert.rejects(loadDxfPreview(new File(['invalid'],'part.dxf'),controller.signal),{name:'AbortError'});
  await assert.rejects(loadDxfPreview(new File([new Uint8Array(DXF_PREVIEW_MAX_BYTES+1)],'part.dxf'),new AbortController().signal),/limit/);
 });
 it('reports a malformed source rather than showing an earlier preview',async()=>{
  await assert.rejects(loadDxfPreview(new File(['not a DXF'],'part.dxf'),new AbortController().signal),/format/);
 });
 it('recognizes exporter MIME aliases and blank browser MIME values',()=>{
  assert.equal(isDxfFile('PART.DXF',''),true);assert.equal(isDxfFile('part','image/x-dxf'),true);
  assert.equal(isDxfFile('part.pdf','application/pdf'),false);
 });
});
describe('production file pocket compatibility',()=>{
 it('keeps older order frames usable without rewriting their saved records',()=>{
  assert.equal(frameFilePocket({type:'frame',props:{name:'Laser (DXF)'}}),'laser');
  assert.equal(frameFilePocket({type:'frame',props:{name:'CNC Routing'}}),'cnc');
  assert.equal(frameFilePocket({type:'frame',props:{name:'Bender'}}),'bender');
  assert.equal(frameFilePocket({type:'frame',props:{name:'Visuals (PDF/Rasters)'}}),'visuals');
  assert.equal(frameFilePocket({type:'frame',props:{name:'Unrelated frame'}}),null);
 });
 it('preserves explicit pocket metadata after a frame is renamed',()=>{
  assert.equal(frameFilePocket({type:'frame',props:{name:'New laser name'},meta:{omsFilePocket:'laser'}}),'laser');
  assert.equal(frameFilePocket({type:'document',meta:{omsFilePocket:'laser'}}),null);
 });
 it('keeps general historical attachments visible and recognizes station aliases',()=>{
  assert.equal(filePocket('sketch'),'visuals');assert.equal(filePocket('canvas-asset'),'visuals');
  assert.equal(filePocket('CNC_FREZER'),'cnc');assert.equal(filePocket('LASER_CUTTING'),'laser');
 });
});
