import {describe,it} from 'vitest';
import type {TLShapeId} from '@tldraw/tldraw';
import assert from 'node:assert/strict';
import DxfParser from 'dxf-parser';
import {fixture} from '../helpers/cad-editor';
import {arrangementRoots,arrangeGapFromDisplay,MAX_ARRANGE_GAP,prepareArrangePlan,applyArrangePlan,type ArrangeOptions} from '../../src/lib/components/canvas/drawing-arrange';
import {getCadShapePageBounds} from '../../src/lib/components/canvas/cad-bounds';
import {nodeAt} from '../../src/lib/components/canvas/cad-curves';
import {DEFAULT_CAD_SETTINGS,unitLengthToCanvas,canvasLengthToUnit} from '../../src/lib/components/canvas/cad-settings';
import {buildCadDxf} from '../../src/lib/components/canvas/cad-dxf';
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
const code=(value:string)=>(error:any)=>error.code===value;
function setup(){
 const f=fixture();
 for(const [id,x,y,w,h] of [['a',10,20,20,10],['b',100,70,40,30],['c',200,140,10,20]] as const)
  f.editor.createShape({id:`shape:${id}`,type:'cad-ellipse',x,y,props:{w,h}});
 f.editor.setSelectedShapes(['shape:c','shape:a','shape:b']);return f;
}
const bounds=(f:ReturnType<typeof fixture>,id:string)=>getCadShapePageBounds(f.editor,f.editor.getShape(`shape:${id}`))!;
const apply=(f:ReturnType<typeof fixture>,options:ArrangeOptions)=>{const plan=prepareArrangePlan(f.editor,options);assert.equal(applyArrangePlan(f.editor,plan),true);return plan;};

describe('precise alignment to selection and reference objects',()=>{
 it('keeps the last selected object fixed through the shared reference mode',()=>{
  const f=setup(),reference=structuredClone(f.editor.getShape('shape:b'));
  apply(f,{kind:'align',axis:'x',alignment:'end',reference:'last'});
  assert.deepEqual(f.editor.getShape('shape:b'),reference);
  for(const id of ['a','b','c'])near(bounds(f,id).maxX,bounds(f,'b').maxX);
 });
 it('aligns a complete layout to physical page edges and can align each item independently',()=>{
  const f=setup();
  f.editor.updatePage({meta:{...f.editor.getCurrentPage().meta,omsCad:{...DEFAULT_CAD_SETTINGS,originX:300,originY:-100},omsPageSize:{widthMm:254,heightMm:127}}});
  const ab=bounds(f,'b').x-bounds(f,'a').x;
  apply(f,{kind:'align',axis:'x',alignment:'end',reference:'page'});
  near(bounds(f,'c').maxX,960);near(bounds(f,'b').x-bounds(f,'a').x,ab);
  apply(f,{kind:'align',axis:'y',alignment:'center',reference:'page',together:false});
  for(const id of ['a','b','c'])near(bounds(f,id).center.y,240);
 });
 it('aligns a single object to the page and rejects pages without a physical size',()=>{
  const f=setup();f.editor.setSelectedShapes(['shape:a']);
  assert.throws(()=>prepareArrangePlan(f.editor,{kind:'align',axis:'x',alignment:'center',reference:'page'}),code('arrangePage'));
  f.editor.updatePage({meta:{...f.editor.getCurrentPage().meta,omsCad:DEFAULT_CAD_SETTINGS,omsPageSize:{widthMm:254,heightMm:127}}});
  apply(f,{kind:'align',axis:'x',alignment:'center',reference:'page'});near(bounds(f,'a').center.x,480);
 });
 for(const axis of ['x','y'] as const)for(const alignment of ['start','center','end'] as const)it(`aligns ${axis} ${alignment} to a fixed named object`,()=>{
  const f=setup(),before=structuredClone(f.editor.getShape('shape:b')),key=bounds(f,'b'),size=axis==='x'?'w':'h',factor=alignment==='start'?0:alignment==='center'?.5:1;
  const target=key[axis]+key[size]*factor;
  apply(f,{kind:'align',axis,alignment,reference:'shape:b' as TLShapeId});
  assert.deepEqual(f.editor.getShape('shape:b'),before);
  for(const id of ['a','b','c'])near(bounds(f,id)[axis]+bounds(f,id)[size]*factor,target);
  // Cross-axis location, geometry, rotation and styling remain unchanged.
  const other=axis==='x'?'y':'x';near(bounds(f,'a')[other],axis==='x'?20:10);
  assert.equal(f.marks.length,2);f.editor.bailToMark(f.marks[0].id);near(bounds(f,'a').x,10);near(bounds(f,'c').y,140);
 });
 it('centres on the complete selection bounds, rather than averaging origins',()=>{
  const f=setup();apply(f,{kind:'align',axis:'x',alignment:'center',reference:'selection'});
  for(const id of ['a','b','c'])near(bounds(f,id).center.x,110);
 });
 it('uses analytic rotated ellipse and cubic bounds instead of rectangular hit envelopes',()=>{
  const f=fixture();f.editor.createShape({id:'shape:ellipse',type:'cad-ellipse',x:100,y:80,rotation:Math.PI/4,props:{w:80,h:20}});
  const a=nodeAt({x:0,y:0}),b=nodeAt({x:100,y:0});a.outY=-80;b.inY=-80;
  f.editor.createShape({id:'shape:curve',type:'cad-bezier',x:0,y:150,props:{contours:[{closed:false,nodes:[a,b]}]}});
  f.editor.setSelectedShapes(['shape:ellipse','shape:curve']);const reference=bounds(f,'ellipse'),before=structuredClone(f.editor.getShape('shape:curve').props);
  apply(f,{kind:'align',axis:'y',alignment:'start',reference:'shape:ellipse' as TLShapeId});
  near(bounds(f,'curve').y,reference.y);assert.deepEqual(f.editor.getShape('shape:curve').props,before);
 });
 it('treats a rotated group as one motif and de-duplicates selected descendants',()=>{
  const f=setup();f.editor.createShape({id:'shape:group',type:'group',x:90,y:100,rotation:.6});
  f.editor.updateShape({id:'shape:a',parentId:'shape:group',rotation:.3,opacity:.4,meta:{omsObjectName:'Letter front'}});
  f.editor.updateShape({id:'shape:b',parentId:'shape:group'});
  const a=bounds(f,'a'),b=bounds(f,'b'),before=structuredClone(f.editor.getShape('shape:a'));
  f.editor.setSelectedShapes(['shape:group','shape:a','shape:c']);assert.deepEqual(arrangementRoots(f.editor),['shape:group','shape:c']);
  apply(f,{kind:'align',axis:'x',alignment:'start',reference:'shape:c' as TLShapeId});
  near(Math.min(bounds(f,'a').x,bounds(f,'b').x),bounds(f,'c').x);
  near(bounds(f,'b').x-bounds(f,'a').x,b.x-a.x);near(bounds(f,'b').y-bounds(f,'a').y,b.y-a.y);
  assert.deepEqual(f.editor.getShape('shape:a'),before);assert.equal(f.shapes.size,4);
 });
 it('moves siblings in rotated parents by page axes without altering curves or parent membership',()=>{
  const f=setup();f.editor.createShape({id:'shape:parent',type:'group',rotation:.7,x:400,y:100});
  f.editor.updateShape({id:'shape:a',parentId:'shape:parent'});f.editor.updateShape({id:'shape:b',parentId:'shape:parent'});
  const before=f.editor.getSelectedShapes().map((s:any)=>structuredClone(s));
  apply(f,{kind:'align',axis:'y',alignment:'end',reference:'selection'});
  const end=bounds(f,'c').maxY;for(const id of ['a','b','c'])near(bounds(f,id).maxY,end);
  for(const old of before){const s=f.editor.getShape(old.id);assert.deepEqual(s.props,old.props);assert.equal(s.parentId,old.parentId);assert.equal(s.rotation,old.rotation);}
 });
});

describe('equal and exact distribution',()=>{
 for(const axis of ['x','y'] as const)for(const mode of ['start','end'] as const)it(`spaces ${axis} ${mode} edges with unequal sizes`,()=>{
  const f=setup(),other=axis==='x'?'y':'x';
  const edge=(id:string)=>{const box=bounds(f,id);return mode==='start'?box[axis]:axis==='x'?box.maxX:box.maxY;};
  const first=edge('a'),last=edge('c'),cross=bounds(f,'b')[other];
  const plan=apply(f,{kind:'distribute',axis,mode});
  assert.equal(plan.gap,undefined);near(edge('a'),first);near(edge('c'),last);
  near(edge('b'),(first+last)/2);near(bounds(f,'b')[other],cross);
  assert.equal(f.marks.length,2);
  assert.equal(apply(f,{kind:'distribute',axis,mode}).moved,0);
  assert.equal(f.marks.length,2);
 });
 it('orders by the chosen edges even when one object encloses another',()=>{
  const f=setup();f.editor.updateShape({id:'shape:b',props:{w:240}});
  apply(f,{kind:'distribute',axis:'x',mode:'end'});
  near(bounds(f,'b').maxX,340);near(bounds(f,'c').maxX,185);
  const g=setup();g.editor.updateShape({id:'shape:b',props:{w:240}});
  apply(g,{kind:'distribute',axis:{angle:180},mode:'start'});
  near(bounds(g,'b').maxX,340);near(bounds(g,'c').maxX,185);
 });
 it('distributes edge gaps with the outside objects fixed and no size changes',()=>{
  const f=setup(),a=structuredClone(f.editor.getShape('shape:a')),c=structuredClone(f.editor.getShape('shape:c'));
  const plan=apply(f,{kind:'distribute',axis:'x',mode:'gaps'});near(plan.gap!,65);
  near(bounds(f,'b').x-bounds(f,'a').maxX,65);near(bounds(f,'c').x-bounds(f,'b').maxX,65);
  assert.deepEqual(f.editor.getShape('shape:a'),a);assert.deepEqual(f.editor.getShape('shape:c'),c);
 });
 it('distributes centres with unequal object sizes and fixed extreme centres',()=>{
  const f=setup();apply(f,{kind:'distribute',axis:'x',mode:'centers'});
  near(bounds(f,'b').center.x,112.5);near(bounds(f,'b').center.x-bounds(f,'a').center.x,bounds(f,'c').center.x-bounds(f,'b').center.x);
  near(bounds(f,'b').w,40);
 });
 it('requires enough room for equal gaps but explicitly permits centre-based overlap',()=>{
  const f=setup();f.editor.updateShape({id:'shape:b',x:20,props:{w:400}});
  assert.throws(()=>prepareArrangePlan(f.editor,{kind:'distribute',axis:'x',mode:'gaps'}),code('arrangeOverlap'));
  assert.equal(f.marks.length,0);apply(f,{kind:'distribute',axis:'x',mode:'centers'});
 });
 for(const axis of ['x','y'] as const)for(const anchor of ['start','end','shape:b'] as const)it(`spaces on ${axis} with ${anchor} fixed`,()=>{
  const f=setup(),fixed=anchor==='start'?'a':anchor==='end'?'c':'b',before=structuredClone(f.editor.getShape(`shape:${fixed}`));
  apply(f,{kind:'space',axis,gap:12.5,anchor:anchor as 'start'|'end'|TLShapeId});const end=axis==='x'?'maxX':'maxY';
  near(bounds(f,'b')[axis]-bounds(f,'a')[end],12.5);near(bounds(f,'c')[axis]-bounds(f,'b')[end],12.5);
  assert.deepEqual(f.editor.getShape(`shape:${fixed}`),before);
 });
 it('orders coincident objects stably and allows touching with zero gap',()=>{
  const f=setup();for(const id of ['a','b','c'])f.editor.updateShape({id:`shape:${id}`,x:10});
  apply(f,{kind:'space',axis:'x',gap:0,anchor:'shape:b' as TLShapeId});
  near(bounds(f,'a').maxX,bounds(f,'b').x);near(bounds(f,'b').maxX,bounds(f,'c').x);near(bounds(f,'b').x,10);
 });
 it('allows zero-width lines in spacing and leaves an already correct layout out of history',()=>{
  const f=fixture();for(const [id,x] of [['a',0],['b',50]] as const)f.editor.createShape({id:`shape:${id}`,type:'cad-path',x,props:{closed:false,points:[{x:0,y:0},{x:0,y:100}]}});
  f.editor.setSelectedShapes(['shape:a','shape:b']);const plan=apply(f,{kind:'space',axis:'x',gap:50,anchor:'start'});
  assert.equal(plan.moved,0);assert.equal(f.marks.length,0);
 });
 it('exports exact physical gaps independently of document scale, units and zoom',()=>{
  const f=fixture(),settings={...DEFAULT_CAD_SETTINGS,unit:'in' as const,scale:10};
  for(const [id,x] of [['a',0],['b',200]] as const)f.editor.createShape({id:`shape:${id}`,type:'cad-ellipse',x,props:{w:20,h:20}});
  f.editor.setSelectedShapes(['shape:a','shape:b']);f.state.zoom=.1;
  apply(f,{kind:'space',axis:'x',gap:unitLengthToCanvas(.5,settings),anchor:'start'});
  const dxf=new DxfParser().parseSync(buildCadDxf(f.editor,'selected',settings).text)!;
  const circles=(dxf.entities as any[]).filter(e=>e.type==='CIRCLE').sort((a,b)=>a.center.x-b.center.x);
  assert.equal(circles.length,2);near(circles[1].center.x-circles[0].center.x-circles[0].radius-circles[1].radius,12.7);
 });
});

describe('physical page positioning',()=>{
 function sheet(){
  const f=setup();
  f.editor.updatePage({meta:{omsCad:{...DEFAULT_CAD_SETTINGS,unit:'in',scale:2,originX:45,originY:100},omsPageSize:{widthMm:254,heightMm:127}}});
  return f;
 }
 it('centres both axes as a single translation and one undo, independent of the CAD datum',()=>{
  const f=sheet(),before=structuredClone([...f.shapes.values()]);
  apply(f,{kind:'center-page'});
  near((bounds(f,'a').x+bounds(f,'c').maxX)/2,240);
  near((bounds(f,'a').y+bounds(f,'c').maxY)/2,120);
  near(bounds(f,'b').x-bounds(f,'a').x,90);near(bounds(f,'b').y-bounds(f,'a').y,50);
  assert.equal(apply(f,{kind:'center-page'}).moved,0);assert.equal(f.marks.length,2);
  f.editor.bailToMark(f.marks[0].id);assert.deepEqual([...f.shapes.values()],before);
 });
 it('centres single rotated artwork and supports separate placement',()=>{
  const f=sheet();
  f.editor.updateShape({id:'shape:a',rotation:.72});f.editor.setSelectedShapes(['shape:a']);
  apply(f,{kind:'center-page'});near(bounds(f,'a').center.x,240);near(bounds(f,'a').center.y,120);
  f.editor.setSelectedShapes(['shape:a','shape:b']);
  apply(f,{kind:'center-page',together:false});near(bounds(f,'b').center.x,240);near(bounds(f,'b').center.y,120);
 });
 for(const axis of ['x','y'] as const)it(`includes both ${axis} margins in equal gaps for two objects`,()=>{
  const f=sheet(),extent=axis==='x'?480:240,size=axis==='x'?'w':'h',other=axis==='x'?'y':'x';
  f.editor.setSelectedShapes(['shape:b','shape:a']);
  const cross=bounds(f,'b')[other],plan=apply(f,{kind:'page-gaps',axis});
  const a=bounds(f,'a'),b=bounds(f,'b');
  near(plan.gap!,a[axis]);near(b[axis]-a[axis]-a[size],a[axis]);near(extent-b[axis]-b[size],a[axis]);
  near(b[other],cross);
  assert.equal(apply(f,{kind:'page-gaps',axis}).moved,0);assert.equal(f.marks.length,2);
 });
 it('rejects missing sheets, oversized work and stale sheet plans without moving artwork',()=>{
  const f=setup();
  assert.throws(()=>prepareArrangePlan(f.editor,{kind:'center-page'}),code('arrangePage'));
  assert.throws(()=>prepareArrangePlan(f.editor,{kind:'page-gaps',axis:'y'}),code('arrangePage'));
  const g=sheet(),plan=prepareArrangePlan(g.editor,{kind:'page-gaps',axis:'x'});
  g.editor.updatePage({meta:{...g.editor.getCurrentPage().meta,omsPageSize:{widthMm:25,heightMm:100}}});
  assert.equal(applyArrangePlan(g.editor,plan),false);
  assert.throws(()=>prepareArrangePlan(g.editor,{kind:'page-gaps',axis:'x'}),code('arrangePageOverflow'));
  assert.throws(()=>prepareArrangePlan(g.editor,{kind:'page-gaps',axis:{angle:25}} as any),code('arrangeFailed'));
  assert.equal(f.marks.length+g.marks.length,0);
 });
});

describe('spacing along an angled axis', () => {
 const angle = -30, dx = Math.sqrt(3) / 2, dy = .5;
 // The ellipse's projected half-width uses its radii, not the bounding box corners.
 const project = (f: ReturnType<typeof fixture>, id: string) => {
  const box = bounds(f, id), center = box.center.x * dx + box.center.y * dy;
  const radius = Math.hypot(box.w * dx / 2, box.h * dy / 2);
  return { center, start: center - radius, end: center + radius, across: box.center.y * dx - box.center.x * dy };
 };
 for (const mode of ['centers', 'gaps', 'exact', 'start', 'end'] as const) it(`distributes unequal ellipse projections by ${mode} without changing their cross-axis positions`, () => {
  const f = setup(), before = ['a', 'b', 'c'].map(id => project(f, id));
  const originals = [...f.shapes.values()].map(shape => structuredClone(shape));
  const layout = apply(f, mode === 'exact' ? { kind: 'space', gap: 12.5, anchor: 'shape:b' as TLShapeId, axis: { angle } }
   : { kind: 'distribute', mode, axis: { angle } });
  const after = ['a', 'b', 'c'].map(id => project(f, id));
  after.forEach((range, i) => near(range.across, before[i].across));
  if (mode === 'centers') near(after[2].center - after[1].center, after[1].center - after[0].center);
  else if (mode === 'start' || mode === 'end') near(after[2][mode] - after[1][mode], after[1][mode] - after[0][mode]);
  else {
   near(after[1].start - after[0].end, layout.gap!);
   near(after[2].start - after[1].end, layout.gap!);
  }
  if (mode === 'exact') { near(layout.gap!, 12.5); near(after[1].center, before[1].center); }
  else { near(after[0].center, before[0].center); near(after[2].center, before[2].center); }
  f.editor.bailToMark(f.marks[0].id);
  assert.deepEqual([...f.shapes.values()], originals);
 });
 it('spaces from the interior extremum of a cubic projected onto a diagonal', () => {
  const f = fixture();
  const a = nodeAt({x:0,y:0}), b = nodeAt({x:60,y:60});
  a.outX=80; a.outY=-80; b.inX=80; b.inY=-80;
  f.editor.createShape({id:'shape:curve',type:'cad-bezier',props:{contours:[{closed:false,nodes:[a,b]}]}});
  f.editor.createShape({id:'shape:line',type:'cad-path',x:400,props:{points:[{x:0,y:0},{x:10,y:10}],closed:false}});
  f.editor.setSelectedShapes(['shape:curve','shape:line']);
  apply(f,{kind:'space',axis:{angle:45},anchor:'start',gap:10});
  const line=f.editor.getShape('shape:line');
  // In projection, both endpoints are zero and both controls are 160/sqrt(2).
  near((line.x-line.y)*Math.SQRT1_2,120*Math.SQRT1_2+10);
  near(line.x+line.y,400);
 });
 it('supports reversed travel and moves a group as one artwork item', () => {
  const f = setup(); f.editor.createShape({id:'shape:g',type:'group',x:0,y:0});
  for (const id of ['a','b']) f.editor.updateShape({id:`shape:${id}`,parentId:'shape:g'});
  f.editor.setSelectedShapes(['shape:g','shape:a','shape:c']);
  const c = structuredClone(f.editor.getShape('shape:c')), children = ['a','b'].map(id => structuredClone(f.editor.getShape(`shape:${id}`)));
  apply(f, {kind:'space', axis:{angle:angle + 180}, gap:10, anchor:'start'});
  near(project(f,'c').start - Math.max(project(f,'a').end,project(f,'b').end), 10);
  assert.deepEqual(f.editor.getShape('shape:c'),c);
  for (const child of children) assert.deepEqual(f.editor.getShape(child.id),child);
 });
 it('rejects invalid angles and geometry without a measurable projected edge', () => {
  const f = setup();
  for (const angle of [NaN, Infinity, 36001]) assert.throws(()=>prepareArrangePlan(f.editor,{kind:'space',axis:{angle},gap:1,anchor:'start'}),code('arrangeAngle'));
  f.editor.updateShape({id:'shape:a',type:'draw'});
  assert.throws(()=>prepareArrangePlan(f.editor,{kind:'distribute',axis:{angle},mode:'gaps'}),code('arrangeGuideGeometry'));
  assert.equal(f.marks.length,0);
 });
});

describe('arrangement validation and atomic application',()=>{
 it('accepts the displayed spacing maximum across units and rejects values above it',()=>{
  for(const unit of ['mm','cm','m','in'] as const)for(const scale of [.001,.1,1,10,10000]){
   const settings={...DEFAULT_CAD_SETTINGS,unit,scale},max=canvasLengthToUnit(MAX_ARRANGE_GAP,settings);
   near(arrangeGapFromDisplay(Number(String(max)),settings)!,MAX_ARRANGE_GAP);
   assert.equal(arrangeGapFromDisplay(max*1.000001,settings),undefined);
   assert.equal(arrangeGapFromDisplay(-1,settings),undefined);
  }
  assert.equal(arrangeGapFromDisplay(0,null),0);assert.equal(arrangeGapFromDisplay(NaN,null),undefined);
  near(arrangeGapFromDisplay(12.7,DEFAULT_CAD_SETTINGS)!,48);
 });
 it('rejects invalid axis, gaps, target objects and insufficient distinct roots',()=>{
  const f=setup();for(const gap of [-1,Infinity,NaN,100001])assert.throws(()=>prepareArrangePlan(f.editor,{kind:'space',axis:'x',gap,anchor:'start'}),code('arrangeGap'));
  assert.throws(()=>prepareArrangePlan(f.editor,{kind:'align',axis:'z',alignment:'start',reference:'selection'} as any));
  assert.throws(()=>prepareArrangePlan(f.editor,{kind:'align',axis:'x',alignment:'start',reference:'shape:missing' as TLShapeId}),code('arrangeSelection'));
  f.editor.setSelectedShapes(['shape:a','shape:b']);assert.throws(()=>prepareArrangePlan(f.editor,{kind:'distribute',axis:'x',mode:'gaps'}));
  f.editor.setSelectedShapes(['shape:a']);assert.throws(()=>prepareArrangePlan(f.editor,{kind:'space',axis:'x',gap:2,anchor:'start'}));
  assert.equal(f.marks.length,0);
 });
 it('rejects a move if an outer edge or local origin would exceed document limits',()=>{
  const f=setup();f.editor.updateShape({id:'shape:c',x:999990});
  assert.throws(()=>prepareArrangePlan(f.editor,{kind:'align',axis:'x',alignment:'start',reference:'shape:c' as TLShapeId}),code('arrangeBounds'));
  assert.equal(f.marks.length,0);
 });
 for(const state of ['readonly','locked-descendant','protected-descendant','form-ancestor','frame-ancestor','bound','clipped'] as const)it(`blocks ${state} without mutation`,()=>{
  const f=setup();f.editor.createShape({id:'shape:group',type:'group'});f.editor.updateShape({id:'shape:a',parentId:'shape:group'});
  f.editor.setSelectedShapes(['shape:group','shape:b']);
  if(state==='readonly')f.state.isReadonly=true;
  if(state==='locked-descendant')f.editor.updateShape({id:'shape:a',isLocked:true});
  if(state==='protected-descendant')f.editor.updateShape({id:'shape:a',type:'order-details'});
  if(state==='form-ancestor'||state==='frame-ancestor'){f.editor.createShape({id:'shape:parent',type:state==='form-ancestor'?'order-details':'frame'});f.editor.updateShape({id:'shape:group',parentId:'shape:parent'});}
  if(state==='bound')f.state.bindings=[{}];
  if(state==='clipped')f.editor.updateShape({id:'shape:a',meta:{omsVectorPaint:{clips:[{}]}}});
  assert.throws(()=>prepareArrangePlan(f.editor,{kind:'space',axis:'x',gap:2,anchor:'start'}));assert.equal(f.marks.length,0);
 });
 for(const state of ['drawing','selection','readonly','locked','rejected-update','partial-update','capacity'] as const)it(`refuses ${state} after preparation and leaves no partial edit`,()=>{
  const f=setup(),plan=prepareArrangePlan(f.editor,{kind:'space',axis:'x',gap:12,anchor:'start'});
  if(state==='drawing')f.editor.updateShape({id:'shape:b',y:60});
  if(state==='selection')f.editor.setSelectedShapes(['shape:a','shape:b']);
  if(state==='readonly')f.state.isReadonly=true;
  if(state==='locked')f.editor.updateShape({id:'shape:b',isLocked:true});
  if(state==='rejected-update')f.editor.updateShapes=()=>{};
  if(state==='partial-update'){const update=f.editor.updateShapes;f.editor.updateShapes=(patches:any[])=>{update(patches.slice(0,1));};}
  if(state==='capacity')f.editor.store={getStoreSnapshot:()=>'x'.repeat(1_900_001)};
  const before=structuredClone([...f.shapes.values()]);assert.equal(applyArrangePlan(f.editor,plan),false);
  assert.deepEqual([...f.shapes.values()],before);assert.equal(f.marks.length,0);
 });
});
