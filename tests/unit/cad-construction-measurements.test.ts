import {describe,it} from 'vitest';
import assert from 'node:assert/strict';
import {fixture} from '../helpers/cad-editor';
import {threePointGeometry,threePointCurveGeometry,cadConstruction} from '../../src/lib/components/canvas/cad-construction';
import {CadArcThreePointTool,CadCircleThreePointTool,CadCurveThreePointTool} from '../../src/lib/components/canvas/CadThreePointTool';
import {CadCircleTool} from '../../src/lib/components/canvas/CadTwoPointTool';
import {CadArcShapeUtil} from '../../src/lib/components/canvas/shapes/CadShapes';
import {cubicLength,measureCadSelection} from '../../src/lib/components/canvas/cad-measurements';
import {contourSegments,cubicAt,nodeAt} from '../../src/lib/components/canvas/cad-curves';
import {transformDrawingSelection} from '../../src/lib/components/canvas/drawing-commands';
import {transformCadSelection} from '../../src/lib/components/canvas/cad-geometry';
import {buildCadDxf} from '../../src/lib/components/canvas/cad-dxf';
import {VECTOR_DEFAULT_PAINT} from '../../src/lib/components/canvas/cad-paint';
import {DEFAULT_CAD_SETTINGS,canvasLengthToUnit} from '../../src/lib/components/canvas/cad-settings';

const close=(a:number,b:number,tolerance=1e-8)=>assert.ok(Math.abs(a-b)<=tolerance,`${a} != ${b}`);
const polar=(a:number)=>({x:100+50*Math.cos(a*Math.PI/180),y:200-50*Math.sin(a*Math.PI/180)});

describe('three-point CAD construction',()=>{
 it('keeps both ends and interpolates an off-centre third pick on an oblique editable cubic', () => {
  const a = { x: 120, y: 30 }, b = { x: 60, y: 110 }, through = { x: 120, y: 100 };
  const segment = [...contourSegments(threePointCurveGeometry(a, b, through, 'free')!.props.contours[0])][0];
  const first = Math.hypot(through.x - a.x, through.y - a.y), second = Math.hypot(through.x - b.x, through.y - b.y);
  const hit = cubicAt(segment, first / (first + second));
  close(hit.x, through.x); close(hit.y, through.y);
  assert.deepEqual(cubicAt(segment, 0), a); assert.deepEqual(cubicAt(segment, 1), b);
  const symmetric = [...contourSegments(threePointCurveGeometry(a, b, through, 'symmetric')!.props.contours[0])][0];
  const apex = cubicAt(symmetric, .5);
  close((apex.x - 90) * (b.x - a.x) + (apex.y - 70) * (b.y - a.y), 0);
  close((apex.x - through.x) * (b.y - a.y) - (apex.y - through.y) * (b.x - a.x), 0);
  assert.equal(threePointCurveGeometry(a, a, through, 'free'), null);
  assert.equal(threePointCurveGeometry(a, b, a, 'free'), null);
 });
 it('preserves circular direction and the third pick for minor, major and reversed sweeps', () => {
  for (const [start, through, end] of [[0, 30, 80], [80, 30, 0], [15, 200, 340], [340, 200, 15]]) {
   const a = polar(start), b = polar(end), c = polar(through);
   const contour = threePointCurveGeometry(a, b, c, 'circular')!.props.contours[0];
   assert.equal(contour.closed, false);
   close(contour.nodes[0].x, a.x); close(contour.nodes[0].y, a.y);
   close(contour.nodes.at(-1)!.x, b.x); close(contour.nodes.at(-1)!.y, b.y);
   assert.ok(contour.nodes.some(p => p.x === c.x && p.y === c.y));
   for (const segment of contourSegments(contour)) for (const t of [.2,.5,.8]) {
    const p = cubicAt(segment, t);
    close(Math.hypot(p.x - 100, p.y - 200), 50, .0003);
   }
  }
 });
 it('retains the circular baseline modifier, cancels stale previews and finishes a three-click curve', () => {
  const f = fixture(), tool = new CadCurveThreePointTool(f.editor, undefined as any);
  const click = (x: number, y: number) => {
   f.editor.inputs.currentPagePoint = { x, y }; tool.onPointerDown({ button: 0, pointerId: 1 } as any);
  };
  tool.onEnter(); click(0, 0);
  f.editor.inputs.ctrlKey = true;
  f.editor.inputs.currentPagePoint = { x: 100, y: 0 };
  tool.onPointerUp({ pointerId: 1 } as any);
  f.editor.inputs.ctrlKey = false;
  f.editor.inputs.currentPagePoint = { x: 20, y: -40 }; tool.onPointerMove();
  assert.ok([...f.shapes.values()][0].props.contours[0].nodes.length > 2);
  tool.onKeyDown({ key: 'Escape' } as any); assert.equal(f.shapes.size, 0);
  tool.onEnter(); click(0, 0); click(100, 0); click(20, -40);
  const shape = [...f.shapes.values()][0];
  assert.equal(shape.type, 'cad-bezier'); assert.equal(shape.props.contours[0].nodes.length, 2);
  assert.deepEqual(f.editor.getSelectedShapeIds(), [shape.id]); assert.equal(f.state.tool, 'select');
 });
 it('retains minor and major arc loci for either click direction, including a zero-degree crossing',()=>{
  for(const [a,b,c,sweep] of [[0,45,90,90],[90,45,0,90],[10,180,350,340],[350,180,10,340],[350,0,10,20]]){
   const geometry=threePointGeometry('arc',polar(a),polar(b),polar(c))!;
   assert.equal(geometry.type,'cad-arc');close(geometry.x,100);close(geometry.y,200);
   close(geometry.props.radius!,50);close(geometry.props.endAngle!-geometry.props.startAngle!,sweep);
  }
 });
 it('constructs a circle accurately far from the origin and rejects degenerate or excessive geometry',()=>{
  const geometry=threePointGeometry('circle',{x:900010,y:900000},{x:900000,y:899990},{x:899990,y:900000})!;
  close(geometry.x,899990);close(geometry.y,899990);close(geometry.props.w!,20);
  for(const points of [[{x:0,y:0},{x:1,y:0},{x:2,y:0}],[{x:0,y:0},{x:0,y:0},{x:1,y:1}],[{x:0,y:0},{x:100,y:1e-10},{x:200,y:0}],[{x:NaN,y:0},{x:1,y:2},{x:3,y:0}]])
   assert.equal(threePointGeometry('arc',points[0],points[1],points[2]),null);
 });
 it('clears a stale preview for collinear points, supports Backspace, and cancels all construction state',()=>{
  const f=fixture(),tool=new CadArcThreePointTool(f.editor,undefined as any);tool.onEnter();
  const click=(x:number,y:number)=>{f.editor.inputs.currentPagePoint={x,y};tool.onPointerDown({button:0} as any);};
  click(0,0);click(50,-50);f.editor.inputs.currentPagePoint={x:100,y:0};tool.onPointerMove();assert.equal(f.shapes.size,1);
  f.editor.inputs.currentPagePoint={x:100,y:-100};tool.onPointerMove();assert.equal(f.shapes.size,0);
  tool.onKeyDown({key:'Enter'} as any);assert.equal(f.shapes.size,0);assert.equal(cadConstruction(f.editor).get()!.points.length,2);
  tool.onKeyDown({key:'Backspace'} as any);assert.equal(cadConstruction(f.editor).get()!.points.length,1);
  click(50,50);f.editor.inputs.currentPagePoint={x:100,y:0};tool.onPointerMove();assert.equal(f.shapes.size,1);
  tool.onKeyDown({key:'Escape'} as any);assert.equal(f.shapes.size,0);assert.equal(cadConstruction(f.editor).get(),null);
 });
 it('creates native analytic shapes that export as ARC/CIRCLE and leaves guides out of the document',()=>{
  for(const [Tool,entity] of [[CadArcThreePointTool,'ARC'],[CadCircleThreePointTool,'CIRCLE']] as const){
   const f=fixture(),tool=new Tool(f.editor,undefined as any);tool.onEnter();
   for(const angle of [0,45,90]){f.editor.inputs.currentPagePoint=polar(angle);tool.onPointerDown({button:0} as any);}
   assert.equal(f.shapes.size,1);assert.equal(cadConstruction(f.editor).get(),null);assert.equal(f.state.tool,'select');
   const result=buildCadDxf(f.editor,'selected',DEFAULT_CAD_SETTINGS);assert.equal(result.entities,1);assert.equal(result.omitted.length,0);
   const lines=result.text.split(/\r?\n/);assert.ok(lines.includes(entity));assert.ok(!lines.includes('SPLINE'));assert.ok(!lines.includes('LWPOLYLINE'));
  }
 });
 it('cancels both construction tools if permission becomes read-only before Enter',()=>{
  for(const Tool of [CadCircleTool,CadArcThreePointTool]){
   const f=fixture(),tool=new Tool(f.editor,undefined as any);tool.onEnter();
   f.editor.inputs.currentPagePoint={x:0,y:0};tool.onPointerDown({button:0} as any);
   if(Tool===CadArcThreePointTool){f.editor.inputs.currentPagePoint={x:50,y:-50};tool.onPointerDown({button:0} as any);}
   f.editor.inputs.currentPagePoint={x:100,y:0};tool.onPointerMove();assert.equal(f.shapes.size,1);
   f.state.isReadonly=true;tool.onKeyDown({key:'Enter'} as any);assert.equal(f.shapes.size,0);
  }
 });
 it('keeps numeric arc rotation available when corner targets are hidden',()=>{
  const f=fixture();f.editor.createShape({id:'shape:arc',type:'cad-arc'});f.editor.setSelectedShapes(['shape:arc']);
  assert.equal(transformDrawingSelection(f.editor,'rotation',45),true);close(f.editor.getShape('shape:arc').rotation,Math.PI/4);
  assert.equal(transformCadSelection(f.editor,'rotation',90,DEFAULT_CAD_SETTINGS,'bottom-left',true),true);close(Math.sin(f.editor.getShape('shape:arc').rotation),-1);
 });
 it('edits arc angles and radius through handles, retaining the other endpoint and respecting locks',()=>{
  const f=fixture();f.editor.createShape({id:'shape:arc',type:'cad-arc',props:{radius:50,startAngle:350,endAngle:450}});
  const shape=f.editor.getShape('shape:arc'),util=new CadArcShapeUtil(f.editor),handles=util.getHandles(shape);
  assert.deepEqual(handles.map(h=>h.id),['start','end','radius']);
  const update=util.onHandleDrag(shape,{handle:{...handles[1],x:50,y:0}} as any);assert.ok(update);close(update.props!.endAngle!,360);close(update.props!.startAngle!,350);
  const radius=util.onHandleDrag(shape,{handle:{...handles[2],x:30,y:40}} as any);assert.ok(radius);close(radius.props!.radius!,50);
  f.editor.inputs.shiftKey=true;
  const snapped=util.onHandleDrag(shape,{handle:{...handles[1],x:50*Math.cos(.5),y:-50*Math.sin(.5)}} as any);assert.ok(snapped);close(snapped.props!.endAngle!,390);
  f.editor.updateShape({id:shape.id,isLocked:true});assert.equal(util.onHandleDrag(f.editor.getShape(shape.id),{handle:handles[0]} as any),undefined);
 });
});

describe('geometry measurements',()=>{
 it('includes geometry inside a production frame and excludes partially clipped paths',()=>{
  const f=fixture();const mask=[{x:0,y:0},{x:100,y:0},{x:100,y:100},{x:0,y:100}];
  f.editor.createShape({id:'shape:circle',type:'cad-ellipse',x:10,y:10,mask,props:{w:40,h:40}});f.editor.setSelectedShapes(['shape:circle']);
  close(measureCadSelection(f.editor,null).length,40*Math.PI);
  f.editor.updateShape({id:'shape:circle',x:80});assert.equal(measureCadSelection(f.editor,null).omitted,1);
 });
 it('bounds a quadratic-as-cubic length against its analytic integral, including backtracking controls',()=>{
  const length=cubicLength([{x:0,y:0},{x:1/3,y:0},{x:2/3,y:1/3},{x:1,y:1}],1e-8);
  close(length,Math.sqrt(5)/2+Math.asinh(2)/4,1e-8);
  close(cubicLength([{x:0,y:0},{x:10,y:0},{x:-10,y:0},{x:0,y:0}],1e-6),20/Math.sqrt(3),1e-6);
 });
 it('measures circle/arc radius, circumference and sweep independently of rotation and physical display scale',()=>{
  const f=fixture();f.editor.createShape({id:'shape:arc',type:'cad-arc',rotation:.7,props:{radius:50,startAngle:350,endAngle:450}});f.editor.setSelectedShapes(['shape:arc']);
  const settings={...DEFAULT_CAD_SETTINGS,scale:10};const m=measureCadSelection(f.editor,settings);
  close(m.length,50*100*Math.PI/180);assert.equal(m.radius,50);assert.equal(m.sweep,100);assert.equal(m.open,1);assert.equal(m.approximate,false);
  close(canvasLengthToUnit(m.length,settings),m.length*25.4/96*10);
 });
 it('sums hole and outer contour lengths once when a group and its child are both selected',()=>{
  const f=fixture();f.editor.createShape({id:'shape:group',type:'group',rotation:.5});
  f.editor.createShape({id:'shape:curve',type:'cad-bezier',parentId:'shape:group',props:{contours:[
   {closed:true,nodes:[[0,0],[4,0],[4,4],[0,4]].map(([x,y])=>nodeAt({x,y}))},
   {closed:true,nodes:[[1,1],[3,1],[3,3],[1,3]].map(([x,y])=>nodeAt({x,y}))}
  ]}});f.editor.setSelectedShapes(['shape:group','shape:curve']);
  const m=measureCadSelection(f.editor,null);close(m.length,24);close(m.perimeter,24);close(m.openLength,0);assert.equal(m.closed,2);assert.equal(m.measured,1);assert.equal(m.omitted,0);
 });
 it('separates actual closed boundaries from open cuts within one compound and mixed selections',()=>{
  const f=fixture();
  f.editor.createShape({id:'shape:compound',type:'cad-bezier',props:{contours:[
   {closed:true,nodes:[[0,0],[6,0],[6,8]].map(([x,y])=>nodeAt({x,y}))},
   {closed:false,nodes:[{...nodeAt({x:10,y:0}),outX:2,outY:3},nodeAt({x:14,y:0})]}
  ]}});
  f.editor.createShape({id:'shape:open',type:'cad-path',props:{closed:false,points:[{x:0,y:0},{x:0,y:9}]}});
  f.editor.setSelectedShapes(['shape:compound','shape:open']);
  const measured=measureCadSelection(f.editor,DEFAULT_CAD_SETTINGS);
  close(measured.perimeter,24);
  assert.ok(measured.openLength>13 && measured.openLength<16);
  close(measured.length,measured.perimeter+measured.openLength);
  assert.equal(measured.open,2);assert.equal(measured.closed,1);assert.equal(measured.measured,2);
  assert.equal(measured.perimeterApproximate,false);assert.equal(measured.openLengthApproximate,true);
 });

 it('measures the native cubic spline from its actual handles and reuses a translated shape’s local length',()=>{
  const f=fixture(),id='shape:spline';
  f.editor.createShape({id,type:'line',props:{spline:'cubic',points:{}}});
  f.editor.setSelectedShapes([id]);
  let queries=0;
  const a={x:0,y:0},b={x:0,y:8},c={x:8,y:8},d={x:8,y:0};
  f.editor.getShapeGeometry=()=>{queries++;return {segments:[{a,b,c,d}]};};
  const before=measureCadSelection(f.editor,null);
  close(before.openLength,16,.001);close(before.perimeter,0);
  assert.equal(before.openLengthApproximate,true);
  const shape=f.shapes.get(id);
  f.shapes.set(id,{...shape,x:500,rotation:.7});
  close(measureCadSelection(f.editor,null).length,before.length);
  assert.equal(queries,1);
  f.editor.updateShape({id,props:{spline:'line',points:{first:{x:0,y:0,index:'a1'},second:{x:5,y:12,index:'a2'}}}});
  const edited=measureCadSelection(f.editor,null);
  close(edited.openLength,13);assert.equal(edited.approximate,false);
  assert.ok(edited.bearing!>0);
 });

 it('keeps line bearings in [0,360) across the cardinal directions',()=>{
  const f=fixture(),id='shape:edge';
  f.editor.createShape({id,type:'cad-path',props:{closed:false,points:[{x:0,y:0},{x:20,y:0}]}});
  f.editor.setSelectedShapes([id]);
  for (const [x,y,bearing] of [[20,0,0],[0,-20,90],[-20,0,180],[0,20,270]]) {
   f.editor.updateShape({id,props:{points:[{x:0,y:0},{x,y}]}});
   close(measureCadSelection(f.editor,null).bearing!,bearing);
  }
 });

 it('measures the final native ellipse height after growth and minimum size are applied',()=>{
  const f=fixture(),id='shape:small';
  f.editor.createShape({id,type:'geo',props:{geo:'ellipse',w:.5,h:.5,growY:.5}});
  f.editor.setSelectedShapes([id]);
  const result=measureCadSelection(f.editor,null);
  close(result.perimeter,Math.PI);
  close(result.radius!,.5);
  assert.ok(buildCadDxf(f.editor,'selected',DEFAULT_CAD_SETTINGS).text.split(/\r?\n/).includes('CIRCLE'));
 });

 it('includes artwork inside a page-sized imported clip and omits a partly cropped path',()=>{
  const f=fixture(),id='shape:import';
  const rectangle=(size:number)=>({closed:true,nodes:[[0,0],[size,0],[size,size],[0,size]].map(([x,y])=>nodeAt({x,y}))});
  const paint=(size:number)=>({...VECTOR_DEFAULT_PAINT,clips:[{fillRule:'nonzero',contours:[rectangle(size)]}]});
  let geometryReads=0;
  const nodes=rectangle(40).nodes;
  const curve={closed:true,get nodes(){geometryReads++;return nodes;}};
  f.editor.createShape({id,type:'cad-bezier',props:{contours:[curve]},meta:{omsVectorPaint:paint(50)}});
  f.editor.setSelectedShapes([id]);
  close(measureCadSelection(f.editor,null).perimeter,160);
  const original=f.shapes.get(id),firstReads=geometryReads;
  f.shapes.set(id,{...original,x:100});
  close(measureCadSelection(f.editor,null).perimeter,160);
  assert.equal(geometryReads,firstReads);
  f.shapes.set(id,{...original,meta:{omsVectorPaint:paint(30)}});
  const cropped=measureCadSelection(f.editor,null);
  assert.equal(cropped.omitted,1);assert.equal(cropped.closed,0);
 });

 it('integrates an eccentric ellipse without converting stored geometry and discloses skipped objects',()=>{
  const f=fixture();f.editor.createShape({id:'shape:ellipse',type:'cad-ellipse',props:{w:20,h:10}});f.editor.createShape({id:'shape:note',type:'text',props:{text:'annotation'}});
  f.editor.setSelectedShapes(['shape:ellipse','shape:note']);const before=JSON.stringify([...f.shapes.values()]);f.state.isReadonly=true;
  const m=measureCadSelection(f.editor,DEFAULT_CAD_SETTINGS);close(m.length,48.44224110273838,.001);assert.equal(m.approximate,true);assert.equal(m.omitted,1);assert.equal(JSON.stringify([...f.shapes.values()]),before);
  f.editor.updateShape({id:'shape:ellipse',meta:{omsVectorPaint:{clips:[{}]}}});assert.equal(measureCadSelection(f.editor,null).measured,0);
 });
});
