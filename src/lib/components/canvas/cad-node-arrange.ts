import { drawingSaveBudget } from './drawing-budget';
import type { Editor } from '@tldraw/tldraw';
import type { CadBezierShape } from './shapes/CadBezierShape';
import { validContours, mapContours, type CadContour } from './cad-curves';
import { assertCadEditable, cadRevision } from './cad-plans';
import { drawingTransaction } from './drawing-commands';
import { getSelectedCadNodes, setSelectedCadNodes, type CadNodeSelection } from './cad-node-selection';
import { editingBSpline } from './cad-bspline-edit';
import { canWriteCadSnapSettings } from './cad-snap-settings';
import type { CadPoint } from './cad-settings';

export type NodePivot = 'center' | 'active';
type NodeTransform =
  | { kind: 'rotate'; degrees: number; pivot: NodePivot }
  | { kind: 'scale'; percentX: number; percentY: number; pivot: NodePivot }
  | { kind: 'mirror'; axis: 'x' | 'y'; pivot: NodePivot };
export type NodeArrangeOptions =
  | NodeTransform
  | { kind: 'line'; mode: 'project' | 'space' }
  | {kind:'move';x:number;y:number}
  | {kind:'align';axis:'x'|'y';reference:'min'|'center'|'max'}
  | {kind:'distribute';axis:'x'|'y'};
export interface NodeArrangePlan {
  revision:string;selected:CadNodeSelection[];options:NodeArrangeOptions;
  source:CadContour[];result:CadContour[];contours:CadContour[];moved:number;pivot?:CadPoint;
  line?: { start: CadPoint; end: CadPoint };
}
function source(editor:Editor) {
  const shape=editor.getOnlySelectedShape() as CadBezierShape|undefined;
  if(shape?.type!=='cad-bezier'||!validContours(shape.props.contours))throw Error('selection');
  assertCadEditable(editor,[shape.id]);
  if(editingBSpline(editor)||!canWriteCadSnapSettings(editor))throw Error('unsupported');
  if(editor.getShapeMask(shape.id)||(shape.meta.omsVectorPaint as any)?.clips?.length||editor.getBindingsInvolvingShape(shape.id).length)throw Error('unsupported');
  const nodes=getSelectedCadNodes(editor);
  if(!nodes.length)throw Error('selection');
  return {shape,nodes};
}
function nodeTransform(options: NodeTransform, anchors: CadPoint[]) {
  if (!['center', 'active'].includes(options.pivot)) throw Error('invalid');
  const xs = anchors.map(p => p.x), ys = anchors.map(p => p.y);
  const pivot = options.pivot === 'active' ? { x: xs.at(-1)!, y: ys.at(-1)! } : {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
  };
  if (options.kind === 'rotate') {
    if (!Number.isFinite(options.degrees) || Math.abs(options.degrees) > 360) throw Error('invalid');
    // Positive CAD angles turn counterclockwise. Page Y increases downwards.
    const angle = -options.degrees * Math.PI / 180;
    const c = Math.cos(angle), s = Math.sin(angle);
    return { pivot, vector: (x: number, y: number) => ({ x: x * c - y * s, y: x * s + y * c }) };
  }
  if (options.kind === 'scale' && ![options.percentX, options.percentY].every(value =>
    Number.isFinite(value) && value > 0 && value <= 100000)) throw Error('invalid');
  if (options.kind === 'mirror' && !['x', 'y'].includes(options.axis)) throw Error('invalid');
  const sx = options.kind === 'scale' ? options.percentX / 100 : options.axis === 'x' ? -1 : 1;
  const sy = options.kind === 'scale' ? options.percentY / 100 : options.axis === 'y' ? -1 : 1;
  return { pivot, vector: (x: number, y: number) => ({ x: x * sx, y: y * sy }) };
}

// Distances below this threshold are indistinguishable after the page/local
// round trip near the document coordinate limit.
const LINE_EPS = 1e-8;

function lineTargets(points: CadPoint[], mode: 'project' | 'space') {
  const start = points[0], end = points.at(-1)!;
  const dx = end.x - start.x, dy = end.y - start.y, length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length <= LINE_EPS) throw Error('lineConflict');
  const targets = points.map((point, i) => {
    // Keep the witness nodes exact, including their original local coordinates.
    if (!i || i === points.length - 1) return point;
    const t = mode === 'space' ? i / (points.length - 1)
      : ((point.x - start.x) * dx + (point.y - start.y) * dy) / (length * length);
    return { x: start.x + t * dx, y: start.y + t * dy };
  });
  return { start, end, targets };
}

/** A straight run cannot double back over its own cutting edge. Include
 * unselected neighbours and the closing seam, but ignore unrelated defects. */
function checkLineResult(contours: CadContour[], selected: CadNodeSelection[], start: CadPoint, end: CadPoint) {
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  const x = (end.x - start.x) / length, y = (end.y - start.y) / length;
  const chosen = new Set(selected.map(n => n.contourIndex + ':' + n.nodeIndex));
  const stations: { distance: number; selected: boolean }[] = [];
  contours.forEach(({ nodes, closed }, ci) => {
    nodes.forEach((p, i) => {
      const picked = chosen.has(ci + ':' + i);
      const px = p.x - start.x, py = p.y - start.y;
      if (Math.abs(px * y - py * x) <= LINE_EPS) stations.push({ distance: x * px + y * py, selected: picked });
      if (!closed && (i === 0 || i === nodes.length - 1)) return;
      const prev = (i + nodes.length - 1) % nodes.length, next = (i + 1) % nodes.length;
      if (!picked && !chosen.has(ci + ':' + prev) && !chosen.has(ci + ':' + next)) return;
      const a = nodes[prev], b = nodes[next];
      const ax = a.x - p.x, ay = a.y - p.y, bx = b.x - p.x, by = b.y - p.y;
      if (ax * bx + ay * by <= 0) return;
      const tolerance = LINE_EPS * Math.hypot(ax, ay);
      const collinear = (u: number, v: number) => Math.abs(ax * v - ay * u) <= tolerance;
      if (collinear(bx, by) && collinear(a.outX, a.outY) && collinear(p.inX, p.inY) &&
          collinear(p.outX, p.outY) && collinear(b.inX, b.inY)) throw Error('lineConflict');
    });
  });
  stations.sort((a, b) => a.distance - b.distance);
  for (let i = 1; i < stations.length; i++) {
    const a = stations[i - 1], b = stations[i];
    if ((a.selected || b.selected) && b.distance - a.distance <= LINE_EPS) throw Error('lineConflict');
  }
}

export function prepareNodeArrange(editor:Editor,options:NodeArrangeOptions):NodeArrangePlan {
  const {shape,nodes}=source(editor);
  if(!options||!['move','align','distribute','rotate','scale','mirror','line'].includes(options.kind)||
      options.kind==='line'&&!['project','space'].includes(options.mode)||
      options.kind==='move'&&![options.x,options.y].every(n=>Number.isFinite(n)&&Math.abs(n)<=1e6)||
      (options.kind==='align'||options.kind==='distribute')&&!['x','y'].includes(options.axis)||
      options.kind==='align'&&!['min','center','max'].includes(options.reference))throw Error('invalid');
  const minimum=options.kind==='distribute'||options.kind==='line'?3:options.kind==='align'?2:1;
  if(nodes.length<minimum)throw Error('count');
  const matrix=editor.getShapePageTransform(shape),contours=structuredClone(shape.props.contours);
  const points=nodes.map(n=>({...n,point:matrix.applyToPoint(contours[n.contourIndex].nodes[n.nodeIndex])}));
  const targets=new Map<string,{x:number;y:number}>();
  const line = options.kind === 'line' ? lineTargets(points.map(n => n.point), options.mode) : null;
  if (line) points.forEach((n, i) => targets.set(n.contourIndex + ':' + n.nodeIndex, line.targets[i]));
  else if(options.kind==='move')for(const n of points)targets.set(n.contourIndex+':'+n.nodeIndex,{x:n.point.x+options.x,y:n.point.y+options.y});
  else if(options.kind==='align'||options.kind==='distribute') {
    const axis=options.axis, sorted=[...points].sort((a,b)=>a.point[axis]-b.point[axis]||a.contourIndex-b.contourIndex||a.nodeIndex-b.nodeIndex);
    const min=sorted[0].point[axis],max=sorted.at(-1)!.point[axis];
    sorted.forEach((n,i)=>{
      const value=options.kind==='distribute'?min+(max-min)*i/(sorted.length-1):options.reference==='min'?min:options.reference==='max'?max:(min+max)/2;
      targets.set(n.contourIndex+':'+n.nodeIndex,{...n.point,[axis]:value});
    });
  }
  const transform = options.kind === 'rotate' || options.kind === 'scale' || options.kind === 'mirror'
    ? nodeTransform(options, points.map(n => n.point)) : null;
  // Offsets are vectors. Transforming them without page translation preserves
  // collapsed handles, even far from the origin or inside a rotated group.
  function handle(x: number, y: number) {
    const v = transform!.vector(matrix.a * x + matrix.c * y, matrix.b * x + matrix.d * y);
    return { x: matrix.a * v.x + matrix.b * v.y, y: matrix.c * v.x + matrix.d * v.y };
  }
  let moved=0;
  for(const n of points){
    const node = contours[n.contourIndex].nodes[n.nodeIndex];
    let point: CadPoint;
    let changed = false;
    if (transform) {
      const { pivot, vector } = transform;
      const delta = vector(n.point.x - pivot.x, n.point.y - pivot.y);
      point = { x: pivot.x + delta.x, y: pivot.y + delta.y };
      const incoming = handle(node.inX, node.inY), outgoing = handle(node.outX, node.outY);
      if (Math.hypot(node.inX - incoming.x, node.inY - incoming.y, node.outX - outgoing.x, node.outY - outgoing.y) > 1e-9) {
        node.inX = incoming.x; node.inY = incoming.y;
        node.outX = outgoing.x; node.outY = outgoing.y;
        changed = true;
      }
    } else point = targets.get(n.contourIndex + ':' + n.nodeIndex)!;
    if (Math.abs(point.x) > 1e6 || Math.abs(point.y) > 1e6) throw Error('bounds');
    if (Math.hypot(point.x - n.point.x, point.y - n.point.y) > 1e-9) {
      const local = editor.getPointInShapeSpace(shape, point);
      node.x = local.x; node.y = local.y;
      changed = true;
    }
    if (changed) moved++;
  }
  const sourceContours=mapContours(shape.props.contours,p=>matrix.applyToPoint(p)),result=mapContours(contours,p=>matrix.applyToPoint(p));
  if(!validContours(contours)||!validContours(sourceContours)||!validContours(result))throw Error('bounds');
  if (line) checkLineResult(result, nodes, line.start, line.end);
  if(editor.store&&JSON.stringify(editor.store.getStoreSnapshot()).length+JSON.stringify(contours).length-JSON.stringify(shape.props.contours).length>drawingSaveBudget(editor))throw Error('limit');
  return {revision:cadRevision(editor),selected:structuredClone(nodes),options:structuredClone(options),source:sourceContours,result,contours,moved,pivot:transform?.pivot,
    ...(line ? { line: { start: line.start, end: line.end } } : {})};
}
export function applyNodeArrange(editor:Editor,plan:NodeArrangePlan):boolean {
  try {
    if(!canWriteCadSnapSettings(editor)||editingBSpline(editor)||plan.revision!==cadRevision(editor)||JSON.stringify(plan.selected)!==JSON.stringify(getSelectedCadNodes(editor)))return false;
    editor.complete();editor.setCurrentTool('select');
    if(plan.revision!==cadRevision(editor))return false;
    const fresh=prepareNodeArrange(editor,plan.options),shape=editor.getOnlySelectedShape() as CadBezierShape;
    if(!fresh.moved || JSON.stringify(fresh.selected)!==JSON.stringify(plan.selected) ||
       JSON.stringify(fresh.contours)!==JSON.stringify(plan.contours))return false;
    const meta=JSON.stringify(shape.meta),props={...shape.props,contours:fresh.contours};
    const ok=drawingTransaction(editor,()=>{
      editor.updateShapes([{id:shape.id,type:shape.type,props:{contours:fresh.contours}}]);
      const actual=editor.getShape(shape.id);
      if(!actual||JSON.stringify(actual.props)!==JSON.stringify(props)||JSON.stringify(actual.meta)!==meta)throw Error('failed');
    });
    // A rollback may restore an equivalent record with new contour identity.
    // Only reattach node indices when the prior geometry is back in full.
    const restored = editor.getOnlySelectedShape() as CadBezierShape | undefined;
    if (ok || (restored?.id === shape.id && JSON.stringify(restored.props.contours) === JSON.stringify(shape.props.contours)))
      setSelectedCadNodes(editor, fresh.selected);
    return ok;
  }catch{return false;}
}
