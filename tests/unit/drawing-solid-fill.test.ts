import {describe,it} from 'vitest';
import assert from 'node:assert/strict';
import type {Editor,TLShape} from '@tldraw/tldraw';
import {applyDrawingSolidFill,drawingSolidFillSource,applyDrawingSelectionFill,readPropertyPaintSelection} from '../../src/lib/components/canvas/drawing-solid-fill';
import {VECTOR_DEFAULT_PAINT} from '../../src/lib/components/canvas/cad-paint';

import { applyDrawingPrintInk, documentSpotInks } from '../../src/lib/components/canvas/drawing-print-ink';
import { validPrintInk, getPrintInk, inkPreviewHex, rgbToProcessCMYK } from '../../src/lib/components/canvas/cad-print-ink';
import { cadPalettePatch } from '../../src/lib/components/canvas/drawing-palette';
import { paintMetadata, vectorPaint } from '../../src/lib/components/canvas/cad-vector';
const node=(x:number,y:number)=>({x,y,inX:0,inY:0,outX:0,outY:0,mode:'corner'});
const contour={closed:true,nodes:[node(0,0),node(80,0),node(80,40),node(0,40)]};
const gradient={type:'linear',matrix:[1,0,0,1,0,0],start:[0,0],end:[80,0],r0:0,r1:1,stops:[{offset:0,color:'#123456'},{offset:1,color:'#abcdef'}]};
function artwork(type='cad-ellipse',props:Record<string,unknown>={w:80,h:40}){
 return {id:'shape:fill',type,x:30,y:40,rotation:0.3,opacity:0.5,isLocked:false,index:'a1',parentId:'page:test',
  props:{color:'black',...props},meta:{omsObjectName:'Original',fileId:'file:source',omsMaterialTexture:{mode:'tile'},omsVectorPaint:{
   ...VECTOR_DEFAULT_PAINT,fill:'#112233',stroke:'#aabbcc',strokeWidth:3,lineCap:'round',lineJoin:'bevel',dash:[4,2],dashOffset:1,fillOpacity:0.6,strokeOpacity:0.7,
   gradient,clips:[{contours:[contour],fillRule:'evenodd'}],
  }}} as unknown as TLShape;
}
function setup(initial=artwork()){
 const records=new Map<string,TLShape>([[initial.id,structuredClone(initial)]]),marks=new Map<string,TLShape[]>();
 let selected=[initial.id],readonly=false,refuse='',alter=false,before:TLShape[]=[];
 const editor={
  getOnlySelectedShape:()=>selected.length===1?records.get(selected[0]):undefined,getShape:(id:string)=>records.get(id),
  getSelectedShapeIds:()=>selected,
  getShapeAndDescendantIds:(ids:string[])=>{const found=new Set(ids);for(const id of found)for(const shape of records.values())if(shape.parentId===id)found.add(shape.id);return found;},
  getInstanceState:()=>({isReadonly:readonly}),
  isShapeOrAncestorLocked:(s:TLShape)=>s.isLocked||!!records.get(s.parentId)?.isLocked,
  store:{getStoreSnapshot:()=>[...records.values()]},
  mark:(name:string)=>{marks.set(name,structuredClone([...records.values()]));if(!name.endsWith('-complete'))before=structuredClone([...records.values()]);},
  run:(fn:()=>void)=>fn(),
  bailToMark:(name:string)=>{records.clear();for(const s of marks.get(name)??[])records.set(s.id,s);},
  updateShape:(patch:any)=>{if(refuse===patch.id)return;const old=records.get(patch.id)!;records.set(patch.id,{...old,...patch,...(alter?{x:999}:{})});},
 } as unknown as Editor;
 return {editor,records,readonly:()=>{readonly=true;},select:(...ids:string[])=>{selected=ids as TLShape['id'][];},
  refuse:(id:string=initial.id)=>{refuse=id;},alter:()=>{alter=true;},marks,
  undo:()=>{records.clear();for(const s of before)records.set(s.id,s);}};
}
describe('solid CAD fill editor',()=>{
 it('accepts only one valid closed CAD source',()=>{
  for(const s of [artwork(),artwork('cad-path',{closed:true,points:[{x:0,y:0},{x:80,y:0},{x:80,y:40}]}),artwork('cad-bezier',{contours:[contour],fillRule:'evenodd'})])
   assert.ok(drawingSolidFillSource(setup(s).editor));
  for(const s of [artwork('cad-path',{closed:false,points:[{x:0,y:0},{x:80,y:0}]}),artwork('cad-bezier',{contours:[{...contour,closed:false}],fillRule:'evenodd'}),artwork('text',{text:'Order'})])
   assert.equal(drawingSolidFillSource(setup(s).editor),null);
 });
 it('replaces only fill appearance and preserves clipping, outline, source metadata and geometry; one undo restores all',()=>{
  const env=setup(),source=drawingSolidFillSource(env.editor)!,before=structuredClone(source.shape);
  assert.equal(applyDrawingSolidFill(env.editor,source.shape.id,source.signature,'#ff2200'),true);
  const after=env.editor.getShape(source.shape.id)!,paint=after.meta.omsVectorPaint as any,oldPaint=before.meta.omsVectorPaint as any;
  assert.equal(paint.fill,'#ff2200');assert.equal(paint.gradient,undefined);assert.equal(after.meta.omsMaterialTexture,null);
  for(const key of ['stroke','strokeWidth','lineCap','lineJoin','dash','dashOffset','strokeOpacity','fillOpacity','clips'])assert.deepEqual(paint[key],oldPaint[key]);
  assert.equal(after.meta.fileId,before.meta.fileId);assert.deepEqual({...after,meta:before.meta},before);
  assert.equal(env.marks.size,2);env.undo();assert.deepEqual(env.editor.getShape(source.shape.id),before);
 });
 it('supports removing fill without changing outlines or closing open paths',()=>{
  const env=setup(),s=drawingSolidFillSource(env.editor)!;
  assert.equal(applyDrawingSolidFill(env.editor,s.shape.id,s.signature,'none'),true);
  assert.equal((env.editor.getShape(s.shape.id)!.meta.omsVectorPaint as any).stroke,'#aabbcc');
  assert.equal((env.editor.getShape(s.shape.id)!.meta.omsVectorPaint as any).fill,'none');
 });
 it('rejects a changed source or a different selection before history mutation',()=>{
  const env=setup(),s=drawingSolidFillSource(env.editor)!;
  env.records.get(s.shape.id)!.x++;
  assert.equal(applyDrawingSolidFill(env.editor,s.shape.id,s.signature,'#ff2200'),false);
  env.select('shape:missing');
  assert.equal(applyDrawingSolidFill(env.editor,s.shape.id,s.signature,'#ff2200'),false);
  assert.equal(env.marks.size,0);
 });
 it('rejects read-only, locked and protected-parent edits',()=>{
  for(const kind of ['readonly','locked','locked-parent','form-parent']){
   const env=setup();if(kind==='readonly')env.readonly();
   if(kind==='locked')env.records.get('shape:fill')!.isLocked=true;
   if(kind.endsWith('parent')){
    const parent={...artwork(),id:'shape:parent',type:kind==='form-parent'?'order-details':'group',isLocked:kind==='locked-parent'} as TLShape;
    env.records.set(parent.id,parent);env.records.get('shape:fill')!.parentId=parent.id;
   }
   const s=drawingSolidFillSource(env.editor)!;
   assert.equal(applyDrawingSolidFill(env.editor,s.shape.id,s.signature,'#ff2200'),false);
   assert.equal(env.marks.size,0);
  }
 });
 it('does not replace malformed paint or accept unsafe colour values',()=>{
  const env=setup(),s=drawingSolidFillSource(env.editor)!;
  assert.equal(applyDrawingSolidFill(env.editor,s.shape.id,s.signature,'url(unsafe)'),false);
  env.records.get(s.shape.id)!.meta.omsVectorPaint={fill:'broken'};
  assert.equal(drawingSolidFillSource(env.editor),null);assert.equal(env.marks.size,0);
 });
 it('rolls back refused or unexpectedly altered native updates',()=>{
  for(const mode of ['refuse','alter'] as const){
   const env=setup(),s=drawingSolidFillSource(env.editor)!,before=structuredClone(s.shape);env[mode]();
   assert.equal(applyDrawingSolidFill(env.editor,s.shape.id,s.signature,'#ff2200'),false);
   assert.deepEqual(env.editor.getShape(s.shape.id),before);
  }
 });
 it('allows shrinking oversized artwork but refuses a fill that grows it further',()=>{
  const env=setup();env.records.get('shape:fill')!.meta.padding='x'.repeat(1_900_001);
  const s=drawingSolidFillSource(env.editor)!;
  assert.equal(applyDrawingSolidFill(env.editor,s.shape.id,s.signature,'#ff2200'),true);
  const second=env.records.get('shape:fill')!;delete second.meta.omsVectorPaint;delete second.meta.omsMaterialTexture;
  const small=drawingSolidFillSource(env.editor)!;
  assert.equal(applyDrawingSolidFill(env.editor,small.shape.id,small.signature,'#ff2200'),false);
 });
});

describe('Properties paint selection',()=>{
 function pair() {
  const env=setup(), first=env.editor.getShape('shape:fill' as TLShape['id'])!;
  const second={...structuredClone(first),id:'shape:second' as TLShape['id']};
  env.records.set(second.id,second);
  env.select(first.id,second.id);
  return {...env,first,second};
 }
 it('updates every closed group member once and restores all original paint in one undo',()=>{
  const f=pair();
  const group={...artwork(),id:'shape:group',type:'group'} as TLShape;
  f.records.set(group.id,group);
  f.first.parentId=group.id;f.second.parentId=group.id;
  f.select(group.id,f.second.id);
  const before=structuredClone([...f.records]),sources=readPropertyPaintSelection(f.editor)!;
  assert.equal(sources.length,2);
  assert.equal(applyDrawingSelectionFill(f.editor,sources.map(s=>s.shape),'#cc33bb'),true);
  for(const id of [f.first.id,f.second.id]){
   const paint=f.records.get(id)!.meta.omsVectorPaint as any;
   assert.equal(paint.fill,'#cc33bb');assert.equal(paint.gradient,undefined);
   assert.equal(paint.stroke,'#aabbcc');assert.equal(paint.clips.length,1);
  }
  assert.equal(f.records.get(group.id),group);assert.equal(f.marks.size,2);
  f.undo();assert.deepEqual([...f.records],before);
 });
 it('refuses open, mixed, stale and locked selections without changing any member',()=>{
  for(const failure of ['open','native','stale','locked','readonly']){
   const f=pair();
   const seen=[f.first,f.second];
   if(failure==='open')f.records.set(f.second.id,{...artwork('cad-path',{closed:false,points:[{x:0,y:0},{x:2,y:2}]}),id:f.second.id});
   if(failure==='native')f.records.set(f.second.id,{...artwork('text'),id:f.second.id});
   if(failure==='locked')f.second.isLocked=true;
   if(failure==='stale')f.records.set(f.second.id,{...f.second,x:300});
   if(failure==='readonly')f.readonly();
   const before=structuredClone([...f.records]),current=readPropertyPaintSelection(f.editor);
   if(failure==='open')assert.equal(current?.every(s=>s.closed),false);
   if(failure==='native')assert.equal(current,null);
   assert.equal(applyDrawingSelectionFill(f.editor,failure==='open' ? current!.map(s=>s.shape) : seen,'none'),false);
   assert.deepEqual([...f.records],before);assert.equal(f.marks.size,0);
  }
 });
 it('rolls back the first update when the editor refuses the second',()=>{
  const f=pair(),before=structuredClone([...f.records]);
  f.refuse(f.second.id);
  assert.equal(applyDrawingSelectionFill(f.editor,[f.first,f.second],'none'),false);
  assert.deepEqual([...f.records],before);
 });
});

describe('process and spot inks in the shared CAD paint task', () => {
 const process = { kind: 'process', c: 20.25, m: 44, y: 0, k: 12.5 } as const;
 const spot = { kind:'spot', name:'Balta — White', tint:35.5, alternate:{c:0,m:0,y:0,k:0} } as const;
 const envWithPages = () => {
  const env=setup();
  Object.assign(env.editor,{getPages:()=>[{id:'page:test'},{id:'page:other'}],getPageShapeIds:(page:{id:string})=>
   new Set([...env.records.values()].filter(shape=>shape.parentId===page.id).map(s=>s.id))});
  return env;
 };
 it('preserves the exact process recipe and spot tint through JSON and view changes', () => {
  const env=envWithPages();
  const current=()=>env.editor.getOnlySelectedShape()!;
  const paint=()=>vectorPaint(current().meta);
  assert.equal(applyDrawingPrintInk(env.editor,[current()],'fill',process),'applied');
  assert.deepEqual(getPrintInk(paint(),'fill'),process);
  assert.equal(paint().gradient,undefined);
  assert.equal(current().meta.omsMaterialTexture,null);
  const before=current();
  assert.equal(applyDrawingPrintInk(env.editor,[current()],'stroke',spot),'applied');
  assert.deepEqual(getPrintInk(JSON.parse(JSON.stringify(paint())),'stroke'),spot);
  assert.deepEqual(getPrintInk(paint(),'fill'),process);
  assert.equal(paint().fill,inkPreviewHex(process));
  assert.equal(paint().stroke,inkPreviewHex(spot));
  assert.equal(current().rotation,before.rotation);
  assert.equal(paint().strokeWidth,3);
  env.undo();assert.deepEqual(current(),before);
 });
 it('rejects invalid ink names and recipes, stale selections, open fills, and locked artwork', () => {
  const env=envWithPages(),shape=env.editor.getOnlySelectedShape()!;
  for(const name of ['Black','none','All','Untrimmed ','','Bad\nPlate','Bad\u202ePlate']) assert.equal(validPrintInk({...spot,name}),false);
  for(const value of [101,-1,NaN,Infinity,'1']) assert.equal(validPrintInk({...process,c:value}),false);
  assert.equal(applyDrawingPrintInk(env.editor,[structuredClone(shape)],'stroke',spot),'unavailable');
  env.records.set(shape.id,{...shape,isLocked:true});
  assert.equal(applyDrawingPrintInk(env.editor,[env.editor.getOnlySelectedShape()!],'fill',process),'unavailable');
  const open=setup(artwork('cad-path',{closed:false,points:[{x:0,y:0},{x:50,y:50}]}));
  assert.equal(applyDrawingPrintInk(open.editor,[open.editor.getOnlySelectedShape()!],'fill',process),'unavailable');
 });
 it('resolves spot alternatives across sheets, allows different tints and rejects conflicting alternatives atomically',()=>{
  const env=envWithPages(),shape=env.editor.getOnlySelectedShape()!;
  const remote={...structuredClone(shape),id:'shape:other' as TLShape['id'],parentId:'page:other' as TLShape['parentId'],meta:{omsVectorPaint:paintMetadata({
   ...VECTOR_DEFAULT_PAINT,stroke:inkPreviewHex(spot),strokeInk:spot
  })}} as TLShape;
  env.records.set(remote.id,remote);
  assert.deepEqual(documentSpotInks(env.editor).definitions.get(spot.name),spot.alternate);
  assert.equal(applyDrawingPrintInk(env.editor,[shape],'stroke',{...spot,alternate:{...spot.alternate,k:40}}),'conflict');
  assert.equal(env.marks.size,0);
  assert.equal(applyDrawingPrintInk(env.editor,[shape],'stroke',{...spot,tint:80}),'applied');
 });
 it('removes only the replaced ink even if the RGB palette swatch has the same screen colour',()=>{
  const env=envWithPages(), current=()=>env.editor.getOnlySelectedShape()!;
  assert.equal(applyDrawingPrintInk(env.editor,[current()],'fill',spot),'applied');
  assert.equal(applyDrawingPrintInk(env.editor,[current()],'stroke',process),'applied');
  const next=cadPalettePatch(current(),inkPreviewHex(spot),'fill')!;
  const paint=vectorPaint(next.meta);
  assert.equal(getPrintInk(paint,'fill'),undefined);
  assert.deepEqual(getPrintInk(paint,'stroke'),process);
  assert.equal(applyDrawingPrintInk(env.editor,[current()],'stroke',null),'applied');
  assert.equal(vectorPaint(current().meta).stroke,inkPreviewHex(process));
  assert.equal(getPrintInk(vectorPaint(current().meta),'stroke'),undefined);
 });
 it('round-trips unassigned RGB channels through the device fallback without changing process channel precision',()=>{
  for(const hex of ['#000000','#ffffff','#ff0000','#00ffff','#f4a035','#123456'])
   assert.equal(inkPreviewHex({kind:'process',...rgbToProcessCMYK(hex)}),hex);
  assert.equal(inkPreviewHex({...spot,alternate:{c:100,m:0,y:0,k:0},tint:50}),'#80ffff');
  assert.equal(inkPreviewHex({...spot,tint:0}),'#ffffff');
 });
});
