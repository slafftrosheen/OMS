import {describe,it} from 'vitest';
import assert from 'node:assert/strict';
import {createShapeId} from '@tldraw/tldraw';
import {capturePreflightDxfScope,clearPreflightHighlight,inspectDrawingPreflight,locatePreflightIssue,preflightContourKey,readPreflightHighlight} from '../../src/lib/components/canvas/drawing-preflight';
import {buildCadDxf} from '../../src/lib/components/canvas/cad-dxf';
import {measureCadSelection} from '../../src/lib/components/canvas/cad-measurements';
import {visitSelfCrossings} from '../../src/lib/components/canvas/preflight-crossings';
import {contourSegments,nodeAt,splitCubic} from '../../src/lib/components/canvas/cad-curves';
import {DEFAULT_CAD_SETTINGS,cadMmPerPixel} from '../../src/lib/components/canvas/cad-settings';
import {VECTOR_DEFAULT_PAINT} from '../../src/lib/components/canvas/cad-paint';
const settings={...DEFAULT_CAD_SETTINGS},mm=cadMmPerPixel(settings);
const rectangle=[{x:0,y:0},{x:100,y:0},{x:100,y:50},{x:0,y:50}];
const make=(type:string,id:string,props:any):any=>({id:'shape:'+id,type,x:0,y:0,rotation:0,parentId:'page:one',props,meta:{omsObjectName:id},isLocked:false,opacity:1});
const path=(id:string,points=rectangle,closed=true)=>make('cad-path',id,{points:structuredClone(points),closed,color:'black'});
const panel=(id:string,x:number,y:number,w:number,h:number)=>path(id,[{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}]);
function fixture(items:any[]){
 const shapes=new Map(items.map(s=>[s.id,s]));let selected=items.map(s=>s.id),zoomed=false,focusedBounds:unknown;
 const page={id:'page:one',meta:{omsCad:settings}};
 const editor:any={
  getShape:(id:string)=>shapes.get(id),getCurrentPage:()=>page,getCurrentPageId:()=>page.id,
  getCurrentPageShapesSorted:()=>[...shapes.values()],getCurrentPageShapeIds:()=>new Set(shapes.keys()),
  getSelectedShapeIds:()=>selected,setSelectedShapes:(ids:string[])=>{selected=ids;},
  getShapeAndDescendantIds:(ids:string[])=>{const all=new Set(ids);for(const id of all)for(const s of shapes.values())if(s.parentId===id)all.add(s.id);return all;},
  getShapeMask:(id:string)=>shapes.get(id)?.mask,getInstanceState:()=>({isReadonly:true}),
  getShapeGeometry:(s:any)=>({bounds:{x:0,y:0,w:s.props.w??100,h:s.props.h??50}}),
  getShapePageTransform:(s:any)=>{const parent=shapes.get(s.parentId),r=s.rotation;
   const local=(p:any)=>({x:s.x+p.x*Math.cos(r)-p.y*Math.sin(r),y:s.y+p.x*Math.sin(r)+p.y*Math.cos(r)});
   return {applyToPoint:(p:any)=>parent?editor.getShapePageTransform(parent).applyToPoint(local(p)):local(p),rotation:()=>r+(parent?editor.getShapePageTransform(parent).rotation():0)};
  },
  complete(){},setCurrentTool(){},getSelectionPageBounds:()=>selected.length ? {x:0,y:0,w:100,h:50} : undefined,
  zoomToBounds:(bounds:{x:number;y:number;w:number;h:number})=>{zoomed=true;const {x,y,w,h}=bounds;focusedBounds={x,y,w,h};},
  updateShapes:()=>{throw new Error('Must not edit');},deleteShapes:()=>{throw new Error('Must not delete');},
 };
 return {editor,shapes,page,selection:()=>selected,zoomed:()=>zoomed,focusedBounds:()=>focusedBounds};
}
const inspect=(f:ReturnType<typeof fixture>,threshold=0.1)=>inspectDrawingPreflight(f.editor,settings,'all',threshold);
const raster={width:2,height:1,png:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAD91JpzAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',rgb:'eJz7z8AAAAMBAQA=',matrix:[1,0,0,1,0,0]};
describe('production drawing check',()=>{
 it('finds open paths and proven short segments in physical millimetres without mutation',()=>{
  const f=fixture([path('open',[{x:0,y:0},{x:.1,y:0},{x:100,y:0}],false)]),before=JSON.stringify([...f.shapes.values()]);
  const report=inspect(f);
  assert.equal(report.checked,1);assert.equal(report.open,1);
  assert.equal(report.issues.filter(i=>i.kind==='short').length,1);
  assert.ok(Math.abs(report.issues.find(i=>i.kind==='short')!.lengthMm!-.1*mm)<1e-10);
  assert.equal(JSON.stringify([...f.shapes.values()]),before);
  const scaled=inspectDrawingPreflight(f.editor,{...settings,scale:100},'all',.1);
  assert.equal(scaled.issues.some(i=>i.kind==='short'),false);
 });
 it('locates a zero-area bow tie at the crossing in a rotated group with custom calibration',()=>{
  const group=make('group','carrier',{});group.x=100;group.y=200;group.rotation=Math.PI/2;
  const bow=path('bow',[{x:0,y:0},{x:80,y:40},{x:0,y:40},{x:80,y:0}]);bow.parentId=group.id;
  const f=fixture([group,bow]),inches={...settings,unit:'in' as const,scale:2.5,originX:10,originY:-20};
  const before=JSON.stringify([...f.shapes.values()]);
  const report=inspectDrawingPreflight(f.editor,inches,'selected'),crossings=report.issues.filter(i=>i.kind==='crossing');
  assert.equal(report.omitted,1);
  assert.equal(crossings.length,1);
  const [crossing]=crossings;
  assert.deepEqual([crossing.contour,crossing.segment,crossing.otherSegment],[0,0,2]);
  assert.equal(locatePreflightIssue(f.editor,report,report.issues.indexOf(crossing)),true);
  assert.deepEqual(f.selection(),[bow.id]);
  const marker=readPreflightHighlight(f.editor)!;
  assert.ok(Math.abs(marker.from.x-80)<1e-8&&Math.abs(marker.from.y-240)<1e-8);
  assert.deepEqual(marker.from,marker.to);
  assert.equal(JSON.stringify([...f.shapes.values()]),before);
  bow.x=7;
  assert.equal(readPreflightHighlight(f.editor),null);
 });
 it('checks each individual contour, including curved spans, and ignores ordinary endpoint touches',()=>{
  const crossing=[{x:0,y:0},{x:60,y:30},{x:0,y:30},{x:60,y:0}];
  const nodes=crossing.map(nodeAt);
  const bent=structuredClone(nodes);bent[0].outX=-50;bent[0].outY=30;
  const shape=make('cad-bezier','mixed',{contours:[
    {closed:false,nodes},{closed:false,nodes:bent},
    {closed:false,nodes:[{x:0,y:0},{x:10,y:0},{x:10,y:10},{x:5,y:0}].map(nodeAt)},
  ],color:'black'});
  const report=inspect(fixture([shape,path('simple')]));
  assert.deepEqual(report.issues.filter(i=>i.kind==='crossing').map(i=>i.contour),[0,1]);
  assert.equal(report.crossingsIncomplete,false);
 });
 it('locates all three interior intersections of an original cubic with a finite straight segment',()=>{
  const nodes=[{...nodeAt({x:0,y:-8}),outX:100/3,outY:22},
   {...nodeAt({x:100,y:8}),inX:-100/3,inY:-22},nodeAt({x:120,y:0}),nodeAt({x:-20,y:0})];
  const curve=make('cad-bezier','sign',{contours:[{closed:false,nodes}],color:'black'}),f=fixture([curve]);
  const report=inspectDrawingPreflight(f.editor,{...settings,unit:'cm',scale:20,originX:123,originY:321},'all');
  const hits=report.issues.filter(i=>i.kind==='crossing'&&i.segment===0&&i.otherSegment===2);
  assert.equal(hits.length,3);
  hits.forEach((hit,i)=>{
   assert.ok(Math.abs(hit.crossingPoint!.x-[20,50,80][i])<1e-8);
   assert.ok(Math.abs(hit.crossingPoint!.y)<1e-8);
  });
 });
 it('distinguishes two original Bézier crossings, one interior tangency and a near miss',()=>{
  const check=(base:number)=>{
   const start={...nodeAt({x:0,y:0}),outX:100/3,outY:80/3};
   const end={...nodeAt({x:100,y:0}),inX:-100/3,inY:80/3};
   const start2={...nodeAt({x:0,y:base}),outX:100/3,outY:40/3};
   const end2={...nodeAt({x:100,y:base}),inX:-100/3,inY:40/3};
   const report=inspect(fixture([make('cad-bezier','curves',{contours:[{closed:false,nodes:[start,end,start2,end2]}],color:'black'})]));
   assert.equal(report.crossingsIncomplete,false);
   return report.issues.filter(issue=>issue.segment===0&&issue.otherSegment===2);
  };
  const crossings=check(6);assert.deepEqual(crossings.map(v=>v.kind),['crossing','crossing']);
  crossings.forEach((item,i)=>assert.ok(Math.abs(item.crossingPoint!.x-50*(1+(i?1:-1)*Math.sqrt(.4)))<1e-6));
  const grazes=check(10);assert.deepEqual(grazes.map(v=>v.kind),['contact']);
  assert.ok(Math.abs(grazes[0].crossingPoint!.x-50)<1e-5);
  assert.equal(check(10.001).length,0);
 });
 it('marks an interior loop in a single cubic and excludes an ordinary closed seam or cusp',()=>{
  // P(t) = 48 * (t-1/4)(t-3/4) * (1,t) visits the origin twice.
  const first={...nodeAt({x:9,y:0}),outX:-16,outY:3},last={...nodeAt({x:9,y:9}),inX:-16,inY:-19};
  const shape=make('cad-bezier','loop',{contours:[{closed:false,nodes:[first,last]}],color:'black'});
  shape.x=120;shape.y=50;shape.rotation=.7;
  const f=fixture([shape]),report=inspect(f),loops=report.issues.filter(v=>v.kind==='crossing');
  assert.equal(loops.length,1);assert.deepEqual([loops[0].segment,loops[0].otherSegment],[0,0]);
  assert.equal(locatePreflightIssue(f.editor,report,report.issues.indexOf(loops[0])),true);
  const marker=readPreflightHighlight(f.editor)!.from;
  assert.ok(Math.hypot(marker.x-120,marker.y-50)<1e-8);
  // Semicubical parabola with a cusp at t=1/2; the parameter pair coalesces.
  const cusp=[{x:3,y:-1},{x:-1,y:1},{x:-1,y:-1},{x:3,y:1}];
  const seam=[{x:0,y:0},{x:30,y:80},{x:-32,y:60},{x:0,y:0}];
  for(const segment of [cusp,seam]) assert.ok(visitSelfCrossings([segment],{remaining:100},()=>assert.fail('spurious loop')));
 });
 it('continues reporting after an adjacent curved segment shares an endpoint and crosses again',()=>{
  const line=[{x:0,y:0},{x:0,y:0},{x:3,y:0},{x:3,y:0}];
  const points=[{x:3,y:0},{x:2,y:4},{x:1,y:-4},{x:0,y:0}];
  const hits:any[]=[];
  visitSelfCrossings([line,points],{remaining:1000},(a,b,p,kind)=>hits.push({a,b,p,kind}));
  assert.equal(hits.length,1);assert.equal(hits[0].kind,'crossing');
  assert.ok(Math.abs(hits[0].p.x-1.5)<1e-10);
 });
 it('keeps a true crossing when either or both branches are split exactly at the contact',()=>{
  const [a,b]=splitCubic([{x:0,y:0},{x:3,y:1},{x:7,y:9},{x:10,y:10}]);
  const descending=[{x:0,y:10},{x:4,y:7},{x:6,y:3},{x:10,y:0}];
  const [c,d]=splitCubic(descending);
  const bridge=[b[3],b[3],c[0],c[0]];
  for (const segments of [[a,b,bridge,c,d],[a,b,bridge,descending]]) {
   const hits:any[]=[];
   assert.ok(visitSelfCrossings(segments,{remaining:20000},(first,second,p,kind)=>hits.push({first,second,p,kind})));
   assert.equal(hits.length,1);assert.equal(hits[0].kind,'crossing');
   assert.ok(Math.hypot(hits[0].p.x-5,hits[0].p.y-5)<1e-8);
  }
 });
 it('bounds crossing checks on dense paths without treating a partial scan as complete',()=>{
  const nodes=Array.from({length:31},(_,i)=>nodeAt({x:i%2?100:0,y:(i*13)%31}));
  const segments=[...contourSegments({nodes,closed:false})],budget={remaining:4};
  assert.equal(visitSelfCrossings(segments,budget,()=>{}),false);
  assert.equal(budget.remaining,0);
  const dense=path('dense',Array.from({length:1500},(_,i)=>({x:i%2?100:0,y:(i*631)%1499})),false);
  const report=inspect(fixture([dense,path('plate')]));
  assert.equal(report.crossingsIncomplete,true);
  assert.deepEqual([report.checked,report.open,report.closed],[2,1,1]);
 });
 it('checks the actual rendered geometry of native cubic lines included in DXF',()=>{
  const line=make('line','native',{spline:'cubic'}),f=fixture([line]);
  const points=[{x:0,y:0},{x:40,y:40},{x:0,y:40},{x:40,y:0}];
  f.editor.getShapeGeometry=()=>({segments:points.slice(1).map((d,i)=>({a:points[i],b:points[i],c:d,d}))});
  const report=inspect(f);
  assert.deepEqual([report.checked,report.segments,report.open],[1,3,1]);
  assert.equal(report.issues.filter(i=>i.kind==='crossing').length,1);
 });
 it('reports invalid zero-length segments even when DXF omits the shape',()=>{
  const f=fixture([path('zero',[{x:1,y:2},{x:1,y:2},{x:10,y:2}],false)]),r=inspect(f);
  assert.equal(r.omitted,1);assert.equal(r.issues.filter(i=>i.kind==='zero').length,1);
  assert.equal(r.issues.some(i=>i.kind==='invalid'),true);
 });
 it('does not classify a long cubic loop by its endpoint distance',()=>{
  const a={...nodeAt({x:0,y:0}),outX:100,outY:100},b={...nodeAt({x:0,y:0}),inX:-100,inY:100};
  const r=inspect(fixture([make('cad-bezier','loop',{contours:[{closed:false,nodes:[a,b]}],fillRule:'evenodd',color:'black'})]));
  assert.equal(r.issues.some(i=>i.kind==='short'||i.kind==='zero'),false);
 });
 it('matches reversed closed paths with shifted start nodes across native CAD path and straight Bézier',()=>{
  const nodes=[...rectangle.slice(2),...rectangle.slice(0,2)].reverse().map(nodeAt);
  const f=fixture([path('plate'),make('cad-bezier','copy',{contours:[{closed:true,nodes}],fillRule:'evenodd',color:'black'})]);
  const duplicate=inspect(f).issues.find(i=>i.kind==='duplicate')!;
  assert.equal(duplicate.id,'shape:copy');assert.equal(duplicate.otherId,'shape:plate');
 });
 it('matches reversed cubic controls and identifies duplicate contours within a compound',()=>{
  const a={...nodeAt({x:0,y:0}),outX:20,outY:30},b={...nodeAt({x:80,y:0}),inX:-10,inY:40};
  const forward={closed:false,nodes:[a,b]},reverse={closed:false,nodes:[b,a].map(n=>({...n,inX:n.outX,inY:n.outY,outX:n.inX,outY:n.inY}))};
  assert.equal(preflightContourKey(forward),preflightContourKey(reverse));
  const f=fixture([make('cad-bezier','compound',{contours:[forward,reverse],color:'black'})]),r=inspect(f),issue=r.issues.find(i=>i.kind==='duplicate')!;
  assert.equal(issue.contour,1);assert.equal(issue.otherContour,0);assert.equal(locatePreflightIssue(f.editor,r,r.issues.indexOf(issue)),true);
  assert.deepEqual(f.selection(),['shape:compound']);
 });
 it('matches transformed group children using world geometry',()=>{
  const group=make('group','group',{});group.x=100;group.y=250;group.rotation=Math.PI/2;
  const child=path('child');child.parentId=group.id;
  const world=rectangle.map(p=>({x:100-p.y,y:250+p.x}));
  const f=fixture([group,child,path('world',world)]);f.editor.setSelectedShapes([group.id]);
  const selected=inspectDrawingPreflight(f.editor,settings,'selected');assert.equal(selected.checked,1);assert.equal(selected.sharedEdges,0);
  const all=inspect(f);
  assert.equal(all.issues.filter(i=>i.kind==='duplicate').length,1);
  assert.equal(all.sharedEdges,4);
 });
 it('does not merge nearby distinct paths or different cubic controls',()=>{
  const f=fixture([path('a'),path('b',rectangle.map(p=>({x:p.x+.01,y:p.y})))]);
  assert.equal(inspect(f).issues.some(i=>i.kind==='duplicate'),false);
  const a={closed:false,nodes:[nodeAt({x:0,y:0}),nodeAt({x:10,y:0})]};
  const b=structuredClone(a);b.nodes[0].outY=1;
  assert.notEqual(preflightContourKey(a),preflightContourKey(b));
 });
 it('reports partial shared sections in millimetres and locates all covering objects',()=>{
  const large=panel('large',0,0,100,50),first=panel('first',100,10,40,20),second=panel('second',100,20,60,20);
  const f=fixture([large,first,second]),before=JSON.stringify([...f.shapes.values()]);
  const report=inspect(f),exported=buildCadDxf(f.editor,'all',settings,{commonLines:true});
  assert.deepEqual([report.sharedEdges,report.duplicatePasses],[3,4]);
  assert.deepEqual([report.sharedEdges,report.duplicatePasses],[exported.sharedEdges,exported.passesRemoved]);
  const findings=report.issues.filter(i=>i.kind==='shared');
  assert.equal(findings.length,3);
  assert.ok(findings.every(i=>Math.abs(i.lengthMm!-10*mm)<1e-10));
  const triple=findings.find(i=>i.coveringContours===3)!;
  assert.equal(locatePreflightIssue(f.editor,report,report.issues.indexOf(triple)),true);
  assert.deepEqual(new Set(f.selection()),new Set([large.id,first.id,second.id]));
  assert.equal(f.zoomed(),true);
  assert.equal(JSON.stringify([...f.shapes.values()]),before);
 });
 it('honors the captured scope and skips open, clipped and non-cutting geometry',()=>{
  const left=panel('left',0,0,100,50),right=panel('right',100,10,30,20);
  const clipped=panel('clipped',100,10,30,20);clipped.mask=[];
  const f=fixture([left,right,clipped,path('open',[{x:100,y:10},{x:100,y:30}],false)]);
  f.editor.setSelectedShapes([left.id,clipped.id,'shape:open']);
  assert.equal(inspectDrawingPreflight(f.editor,settings,'selected').sharedEdges,0);
  const all=inspect(f);
  assert.equal(all.sharedEdges,1);
  assert.deepEqual(new Set(all.issues.find(i=>i.kind==='shared')!.relatedIds),new Set([left.id,right.id]));
 });
 it('reports potential duplicate cuts across colors while preserving color-specific export behavior',()=>{
  const first=panel('red',0,0,100,50),second=panel('blue',100,10,40,20);
  first.meta.omsVectorPaint={...VECTOR_DEFAULT_PAINT,stroke:'#ff0000'};
  second.meta.omsVectorPaint={...VECTOR_DEFAULT_PAINT,stroke:'#0000ff'};
  const f=fixture([first,second]);
  assert.equal(inspect(f).duplicatePasses,1);
  assert.equal(buildCadDxf(f.editor,'all',settings,{commonLines:true,colorLayers:true}).sharedEdges,0);
 });
 it('locates the precise shared section in page space with scaled inch settings and a custom origin',()=>{
  const f=fixture([panel('long',0,0,100,50),panel('short',100,10,40,20)]);
  const inches={...settings,unit:'in' as const,scale:2.5,originX:500,originY:-250};
  f.page.meta.omsCad=inches;
  const report=inspectDrawingPreflight(f.editor,inches,'all');
  const index=report.issues.findIndex(issue=>issue.kind==='shared');
  const shared=report.issues[index];
  assert.ok(shared.sharedSegment);
  assert.ok(Math.abs(shared.lengthMm!-20*cadMmPerPixel(inches))<1e-8);
  const before=JSON.stringify([...f.shapes.values()]);
  assert.equal(locatePreflightIssue(f.editor,report,index),true);
  const marker=readPreflightHighlight(f.editor)!;
  assert.ok(Math.abs(marker.from.x-100)<1e-8&&Math.abs(marker.to.x-100)<1e-8);
  assert.ok(Math.abs(Math.min(marker.from.y,marker.to.y)-10)<1e-8);
  assert.ok(Math.abs(Math.max(marker.from.y,marker.to.y)-30)<1e-8);
  const bounds=f.focusedBounds() as {x:number;y:number;w:number;h:number};
  assert.ok(Math.abs(bounds.x-76)<1e-8&&Math.abs(bounds.y+14)<1e-8&&Math.abs(bounds.w-48)<1e-8&&Math.abs(bounds.h-68)<1e-8);
  assert.equal(JSON.stringify([...f.shapes.values()]),before);
  clearPreflightHighlight(f.editor);
  assert.equal(readPreflightHighlight(f.editor),null);
 });
 it('drops the marker on drawing edits and page changes and clears it when locating another kind',()=>{
  const left=panel('left',0,0,100,50),right=panel('right',100,10,40,20);
  const open=path('open',[{x:200,y:0},{x:210,y:0}],false);
  const f=fixture([left,right,open]),report=inspect(f);
  const locate=(kind:'shared'|'open')=>locatePreflightIssue(f.editor,report,report.issues.findIndex(issue=>issue.kind===kind));
  assert.equal(locate('shared'),true);
  assert.ok(readPreflightHighlight(f.editor));
  assert.equal(locate('open'),true);
  assert.equal(readPreflightHighlight(f.editor),null);
  assert.equal(locate('shared'),true);
  left.x=1;
  assert.equal(readPreflightHighlight(f.editor),null);
  assert.equal(locate('shared'),false);
  left.x=0;
  assert.equal(readPreflightHighlight(f.editor),null);
  assert.equal(locate('shared'),true);
  f.page.id='page:other';
  assert.equal(readPreflightHighlight(f.editor),null);
 });
 it('hands the checked group scope to DXF after Locate changes the selection',()=>{
  const group=make('group','group',{}),left=panel('left',0,0,100,50),right=panel('right',100,10,40,20);
  const extra=panel('extra',180,0,20,50),outside=panel('outside',300,0,20,50);
  left.parentId=right.parentId=extra.parentId=group.id;
  const f=fixture([group,left,right,extra,outside]);
  f.editor.setSelectedShapes([group.id]);
  const report=inspectDrawingPreflight(f.editor,settings,'selected');
  const index=report.issues.findIndex(i=>i.kind==='shared');
  assert.equal(locatePreflightIssue(f.editor,report,index),true);
  assert.deepEqual(new Set(f.selection()),new Set([left.id,right.id]));
  const scope=capturePreflightDxfScope(f.editor,report);
  assert.ok(scope);
  const normal=buildCadDxf(f.editor,scope,settings);
  assert.equal(normal.entities,3);
  assert.equal(normal.closedContours,3);
  assert.equal(normal.sharedEdges,0);
  const shared=buildCadDxf(f.editor,scope,settings,{commonLines:true});
  assert.equal(shared.sharedEdges,1);
  assert.equal(shared.widthMm,200*mm);
  assert.deepEqual(new Set(f.selection()),new Set([left.id,right.id]));
  assert.equal(buildCadDxf(f.editor,'selected',settings).entities,2);
  assert.equal(buildCadDxf(f.editor,'all',settings).entities,4);
 });
 it('rejects stale or empty handoffs and validates captured DXF scope against the page',()=>{
  const f=fixture([panel('checked',0,0,10,10)]);
  const report=inspect(f),captured=capturePreflightDxfScope(f.editor,report);
  assert.ok(captured);
  assert.throws(()=>buildCadDxf(f.editor,{...captured,shapeIds:[createShapeId('missing')]},settings),/invalid/);
  f.shapes.get('shape:checked')!.x=20;
  assert.equal(capturePreflightDxfScope(f.editor,report),null);
  const fresh=inspect(f);
  f.page.id='page:another';
  assert.equal(capturePreflightDxfScope(f.editor,fresh),null);
  assert.throws(()=>buildCadDxf(f.editor,captured,settings),/invalid/);
  const unsupported=fixture([make('text','label',{text:'Sign'})]);
  assert.equal(capturePreflightDxfScope(unsupported.editor,inspect(unsupported)),null);
 });
 it('counts shared sections and duplicate passes when the finding list reaches its cap',()=>{
  const r=inspect(fixture(Array.from({length:503},(_,i)=>panel(String(i),i*100,0,100,50))));
  assert.deepEqual([r.sharedEdges,r.duplicatePasses,r.issueCount,r.issues.length,r.truncated],[502,502,502,500,true]);
 });
 it('matches exact circles and ellipses independently of path seam',()=>{
  const a=make('cad-ellipse','ellipse',{w:100,h:50,color:'black'}),b=structuredClone(a);b.id='shape:copy';
  const f=fixture([a,b]),r=inspect(f);assert.equal(r.closed,2);assert.equal(r.issues.filter(i=>i.kind==='duplicate').length,1);
 });
 it('separates text, image, forms and clipped paths from reviewed cutting geometry',()=>{
  const clipped=path('clip');clipped.mask=[];
  const r=inspect(fixture([clipped,make('text','label',{text:'Sign'}),make('image','photo',{}),make('order-details','form',{})]));
  assert.equal(r.checked,0);assert.equal(r.omitted,4);
  assert.deepEqual(r.issues.map(i=>i.kind),['clipped','text','unsupported','unsupported']);
 });
 it('allows issue navigation in read-only mode, captures selection and refuses stale reports',()=>{
  const f=fixture([path('line',[{x:0,y:0},{x:10,y:0}],false)]),r=inspect(f);
  assert.equal(locatePreflightIssue(f.editor,r,0),true);assert.equal(f.zoomed(),true);
  assert.deepEqual(f.selection(),['shape:line']);
  assert.equal(locatePreflightIssue(f.editor,r,0),true);
  f.shapes.get('shape:line')!.x=5;assert.equal(locatePreflightIssue(f.editor,r,0),false);
 });
 it('rejects invalid scope, thresholds, empty selection and excessive workload',()=>{
  const f=fixture([path('one')]);
  assert.throws(()=>inspectDrawingPreflight(f.editor,settings,'invalid' as any),/settings/);
  for(const value of [0,NaN,101])assert.throws(()=>inspect(f,value),/settings/);
  f.editor.setSelectedShapes([]);assert.throws(()=>inspectDrawingPreflight(f.editor,settings,'selected'),/empty/);
  assert.throws(()=>inspect(fixture(Array.from({length:1001},(_,i)=>path(String(i))))),/limit/);
  const nodes=Array.from({length:4096},(_,i)=>nodeAt({x:i,y:0}));
  assert.throws(()=>inspect(fixture(Array.from({length:4},(_,i)=>make('cad-bezier',String(i),{contours:[{closed:false,nodes}],color:'black'})))),/limit/);
 });
 it('caps visible findings without hiding that the result was truncated',()=>{
  const f=fixture(Array.from({length:501},(_,i)=>{const s=path(String(i),[{x:0,y:0},{x:10,y:0}],false);s.y=i;return s;}));
  const r=inspect(f);assert.equal(r.issueCount,501);assert.equal(r.issues.length,500);assert.equal(r.truncated,true);
 });
 it('retains material-filled analytic geometry in DXF and measurement while omitting page rasters',()=>{
  for(const s of [path('material'),make('cad-ellipse','material',{w:100,h:50,color:'black'})]){
   s.meta.omsVectorPaint={...VECTOR_DEFAULT_PAINT,raster:{...raster,usage:'material'}};
   const f=fixture([s]),dxf=buildCadDxf(f.editor,'all',settings);
   assert.equal(dxf.entities,1);assert.equal(dxf.omitted.length,0);
   assert.ok(dxf.text.includes(s.type==='cad-ellipse'?'ELLIPSE':'LWPOLYLINE'));
   assert.equal(measureCadSelection(f.editor,settings).measured,1);assert.equal(inspect(f).checked,1);
   delete s.meta.omsVectorPaint.raster.usage;
   assert.equal(buildCadDxf(f.editor,'all',settings).entities,0);
   assert.equal(measureCadSelection(f.editor,settings).omitted,1);assert.equal(inspect(f).omitted,1);
  }
 });
});

describe('between-contour production check', () => {
  const scan = (f: ReturnType<typeof fixture>) => inspectDrawingPreflight(f.editor, settings, 'all', .1, true);
  const hits = (result: ReturnType<typeof scan>) => result.issues.filter(issue => issue.kind === 'contourCrossing' || issue.kind === 'contourContact');
  const circle = (id: string, x: number, y: number, diameter: number) => ({
    ...make('cad-ellipse', id, { w: diameter, h: diameter, color: 'blue' }), x, y,
  });

  it('classifies line/conic crossings and tangency, with read-only point location', () => {
    const f = fixture([circle('round', 25, 25, 50),
      path('through', [{ x: 0, y: 50 }, { x: 100, y: 50 }], false),
      path('tangent', [{ x: 0, y: 25 }, { x: 100, y: 25 }], false)]);
    const before = JSON.stringify([...f.shapes.values()]);
    assert.deepEqual(hits(inspect(f)), []);
    const report = scan(f), findings = hits(report);
    assert.deepEqual(findings.map(issue => issue.kind).sort(), ['contourContact', 'contourCrossing', 'contourCrossing']);
    const crossing = findings.find(issue => issue.kind === 'contourCrossing')!;
    assert.equal(locatePreflightIssue(f.editor, report, report.issues.indexOf(crossing)), true);
    assert.deepEqual(f.selection(), ['shape:round', 'shape:through']);
    const marker = readPreflightHighlight(f.editor)!;
    assert.ok(Math.abs(marker.from.y - 50) < 1e-8);
    assert.ok([25, 75].some(x => Math.abs(marker.from.x - x) < 1e-8));
    assert.deepEqual(marker.from, marker.to);
    const captured = capturePreflightDxfScope(f.editor, report);
    assert.deepEqual(captured?.shapeIds, ['shape:round', 'shape:through', 'shape:tangent']);
    assert.deepEqual(captured?.preflight, {
      scope: 'all', checked: 3, omitted: 0, issueCount: 5, thresholdMm: .1, crossingsIncomplete: false, truncated: false,
      contourPairs: { crossings: 2, contacts: 1, incomplete: false },
    });
    assert.equal(JSON.stringify([...f.shapes.values()]), before);
  });

  it('keeps wrapped and rotated arc contacts on their visible sweeps', () => {
    const arc = make('cad-arc', 'arc', { radius: 30, radiusY: 10, startAngle: 300, endAngle: 420 });
    arc.rotation = Math.PI / 2;
    const line = path('line', [{ x: -40, y: 19 }, { x: 40, y: 19 }], false);
    const hidden = path('hidden', [{ x: -40, y: -19 }, { x: 40, y: -19 }], false);
    const report = scan(fixture([arc, line, hidden]));
    assert.equal(report.contourContactsIncomplete, false);
    const findings = hits(report);
    assert.equal(findings.length, 2);
    assert.ok(findings.every(issue => issue.kind === 'contourCrossing' && issue.otherId === line.id));
    const expected = 10 * Math.sqrt(1 - (19 / 30) ** 2);
    assert.ok(findings.every(issue => Math.abs(Math.abs(issue.crossingPoint!.x) - expected) < 1e-8));
  });

  it('compares separate cubic contours of a compound and deduplicates vertex contacts', () => {
    const nodes = (p: number[][]) => p.map(([x, y]) => nodeAt({ x, y }));
    const first = nodes([[0, 0], [100, 0]]);
    first[0].outX = 25; first[0].outY = 40; first[1].inX = -25; first[1].inY = 40;
    const second = nodes([[50, -20], [50, 80]]);
    second[0].outX = -10; second[0].outY = 25; second[1].inX = 10; second[1].inY = -25;
    const curve = make('cad-bezier', 'compound', { contours: [
      { closed: false, nodes: first }, { closed: false, nodes: second },
    ], color: 'blue' });
    const results = hits(scan(fixture([curve])));
    assert.equal(results.length, 1);
    assert.equal(results[0].kind, 'contourCrossing');
    assert.equal(results[0].id, results[0].otherId);
    assert.deepEqual([results[0].contour, results[0].otherContour], [0, 1]);

    const a = panel('plate', 0, 0, 30, 30), b = panel('corner', 30, 30, 20, 20);
    const endpoints = hits(scan(fixture([a, b])));
    assert.equal(endpoints.length, 1);
    assert.equal(endpoints[0].kind, 'contourContact');
  });

  it('discloses a crowded contact scan without discarding other findings', () => {
    const paths = Array.from({ length: 750 }, (_, i) => path('line-' + i, [{ x: 0, y: 5 }, { x: 100, y: 5 }], false));
    const f = fixture(paths);
    const report = scan(f);
    assert.equal(report.contourContactsIncomplete, true);
    assert.equal(report.open, paths.length);
    assert.equal(report.truncated, true);
    const captured = capturePreflightDxfScope(f.editor, report)?.preflight;
    assert.ok(captured && captured.issueCount > report.issues.length);
    assert.equal(captured.contourPairs?.incomplete, true);
  });
});

describe('open end gaps in production check', () => {
  const line = (id: string, a: number, b: number, y = 0) => path(id, [{ x: a, y }, { x: b, y }], false);
  const scan = (f: ReturnType<typeof fixture>, gap = .1) => inspectDrawingPreflight(f.editor, settings, 'all', .1, false, gap);

  it('finds and locates a gap in physical units and freezes it with the export review', () => {
    const f = fixture([line('first', 0, 40), line('second', 40.3, 80), panel('closed', 40.1, 0, 10, 10)]);
    const before = [...f.shapes.values()];
    const report = scan(f);
    assert.deepEqual(report.endpointGaps, { toleranceMm: .1, pairs: 1, incomplete: false });
    const index = report.issues.findIndex(issue => issue.kind === 'endpointGap');
    const gap = report.issues[index];
    assert.equal(gap.ambiguousGap, false);
    assert.ok(Math.abs(gap.lengthMm! - .3 * mm) < 1e-10);
    assert.equal(locatePreflightIssue(f.editor, report, index), true);
    assert.deepEqual(f.selection().sort(), ['shape:first', 'shape:second']);
    const marker = readPreflightHighlight(f.editor)!;
    assert.ok(Math.abs(marker.from.x - 40) < 1e-9);
    assert.ok(Math.abs(marker.to.x - 40.3) < 1e-9);
    assert.deepEqual(capturePreflightDxfScope(f.editor, report)?.preflight.endpointGaps, report.endpointGaps);
    assert.deepEqual(capturePreflightDxfScope(f.editor, report)?.shapeIds, ['shape:first', 'shape:second', 'shape:closed']);
    assert.deepEqual([...f.shapes.values()], before);
    assert.equal(scan(f, .05).endpointGaps?.pairs, 0);
    assert.equal(inspect(f).endpointGaps, undefined);
  });

  it('flags competition from a coincident end and locates a nearly closed seam', () => {
    const seam = path('seam', [{ x: 200, y: 30 }, { x: 250, y: 40 }, { x: 230, y: 70 }, { x: 200.2, y: 30 }], false);
    const f = fixture([line('first', 0, 40), line('second', 40.3, 80), line('touching', 40, 100), seam]);
    const report = scan(f), gaps = report.issues.filter(issue => issue.kind === 'endpointGap');
    assert.equal(gaps.length, 3);
    assert.equal(gaps.filter(issue => issue.ambiguousGap).length, 2);
    const closure = gaps.find(issue => issue.id === 'shape:seam')!;
    assert.equal(closure.id, closure.otherId);
    assert.equal(closure.ambiguousGap, false);
  });

  it('reports an incomplete scan for crowded ends within a fixed comparison budget', () => {
    const f = fixture(Array.from({ length: 330 }, (_, i) => line('touch-' + i, 0, 40)));
    assert.deepEqual(scan(f).endpointGaps, { toleranceMm: .1, pairs: 0, incomplete: true });
  });

  it('keeps actionable gaps visible when a large import fills the finding list', () => {
    const isolated = Array.from({ length: 510 }, (_, i) => line('loose-' + i, 100 + i * 40, 120 + i * 40));
    const report = scan(fixture([...isolated, line('first', 0, 40), line('second', 40.3, 80)]));
    assert.equal(report.issues.length, 500);
    assert.equal(report.issueCount, 513);
    assert.equal(report.issues.find(issue => issue.kind === 'endpointGap')?.ambiguousGap, false);
    assert.equal(report.truncated, true);
  });
});
