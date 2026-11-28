import {describe,it,vi} from 'vitest';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadDxfPreview,DXF_PREVIEW_MAX_BYTES,isDxfFile} from '../../src/lib/order/dxf-preview';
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
 it('shows text-only DXFs with the bundled fallback font, including glyph counters',async()=>{
  const source=[0,'SECTION',2,'ENTITIES',0,'TEXT',10,3,20,4,40,10,1,'O',0,'ENDSEC',0,'EOF'].join('\r\n');
  const fetchFont=vi.spyOn(globalThis,'fetch').mockImplementation(async(url)=>{
    assert.equal(String(url),'/tldraw/2.4.6/fonts/IBMPlexSans-Medium.woff2');
    return new Response(new Uint8Array(readFileSync('static'+String(url))));
  });
  try {
    const preview=await loadDxfPreview(new File([source],'label.dxf'),new AbortController().signal);
    assert.equal(preview.substitutedFont,true);
    assert.deepEqual(preview.omitted,[]);
    assert.equal(preview.paths[0].fillRule,'nonzero');
    assert.equal(preview.paths[0].d.match(/M/g)?.length,2);
  } finally { fetchFont.mockRestore(); }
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
