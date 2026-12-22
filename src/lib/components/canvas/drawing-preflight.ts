import type { CanvasDxfPreflight } from '$lib/order/canvas-dxf-release';
import { dxfPathLength } from './cad-dxf-cut-lengths';
import { wrapEllipseParameter } from './cad-dxf-ellipse';
import { cutBoundary } from './cad-cut-topology';
import { visitContourContacts } from './preflight-contour-contacts';
import { entityEndpoints, isClosedEntity } from './cad-cut-order';
import { visitNearbyEndpointPairs } from './cad-endpoint-pairs';
import { fitDrawingSelection } from './drawing-camera';
import { atom, Box, type Editor, type TLShape, type TLShapeId } from '@tldraw/tldraw';
import { contourSegments, mapContours, nodeAt, type CadContour } from './cad-curves';
import { shapeCadContours } from './cad-editing';
import { cadShapeDxfGeometry, type DxfCapturedScope, type DxfEntity } from './cad-dxf';
import { visitSelfCrossings } from './preflight-crossings';
import { visitDxfCommonLines } from './cad-dxf-common-lines';
import { drawingObjectName } from './drawing-operations';
import { cadMmPerPixel, cadPointToCanvas, validateCadSettings, type CadPoint, type CadSettings } from './cad-settings';

export const PREFLIGHT_MAX_SHAPES = 1000;
export const PREFLIGHT_MAX_SEGMENTS = 12000;
export const PREFLIGHT_MAX_ISSUES = 500;
export type PreflightKind = 'open' | 'zero' | 'short' | 'crossing' | 'contact' | 'contourCrossing' | 'contourContact' | 'endpointGap' | 'duplicate' | 'shared' | 'clipped' | 'invalid' | 'text' | 'unsupported';
type SharedSegment = { from: CadPoint; to: CadPoint };
export type PreflightIssue = {
  kind: PreflightKind; id: TLShapeId; name: string; contour?: number; segment?: number; otherId?: TLShapeId;
  otherName?: string; otherContour?: number; lengthMm?: number; relatedIds?: TLShapeId[]; coveringContours?: number;
  sharedSegment?: SharedSegment; crossingPoint?: CadPoint; otherSegment?: number;
  ambiguousGap?: boolean;
};
export interface DrawingPreflight {
  revision: string; pageId: string; scope: 'selected' | 'all'; thresholdMm: number; betweenContours: boolean;
  checked: number; omitted: number; open: number; closed: number; segments: number;
  sharedEdges: number; duplicatePasses: number; crossingsIncomplete: boolean; contourContactsIncomplete: boolean;
  contourCrossings: number; contourContacts: number;
  endpointGaps?: CanvasDxfPreflight['endpointGaps'];
  issues: PreflightIssue[]; issueCount: number; truncated: boolean; sourceIds: TLShapeId[];
}
export interface PreflightDxfScope extends DxfCapturedScope { revision: string; preflight: CanvasDxfPreflight }

function createPreflightHighlight() {
  return atom<{ pageId: string; revision: string; segment: SharedSegment } | null>('drawing preflight highlight', null);
}
const highlights = new WeakMap<Editor, ReturnType<typeof createPreflightHighlight>>();
function drawingPreflightHighlight(editor: Editor) {
  let highlight = highlights.get(editor);
  if (!highlight) {
    highlight = createPreflightHighlight();
    highlights.set(editor, highlight);
  }
  return highlight;
}
export function clearPreflightHighlight(editor: Editor) {
  highlights.get(editor)?.set(null);
}
export function readPreflightHighlight(editor: Editor): SharedSegment | null {
  const highlight = drawingPreflightHighlight(editor).get();
  return highlight && highlight.pageId === editor.getCurrentPageId() && highlight.revision === preflightRevision(editor)
    ? highlight.segment : null;
}
/** Selection is deliberately excluded: locating an issue must not stale the report. */
export function preflightRevision(editor: Editor): string {
  return JSON.stringify([editor.getCurrentPage(), editor.getCurrentPageShapesSorted()]);
}
const distance=(a:CadPoint,b:CadPoint)=>Math.hypot(a.x-b.x,a.y-b.y);
const coordinate=(n:number)=>{if(!Number.isFinite(n)||Math.abs(n)>1e8)throw new Error('invalid');return (Math.round(n*1e6)/1e6||0).toFixed(6);};
const point=(p:CadPoint)=>coordinate(p.x)+','+coordinate(p.y);
function leastRotation(tokens:string[]):string[] {
  // Booth's minimum rotation, avoiding quadratic work on long closed contours.
  const n=tokens.length;let a=0,b=1,k=0;
  while(a<n&&b<n&&k<n){
    const left=tokens[(a+k)%n],right=tokens[(b+k)%n];
    if(left===right){k++;continue;}
    if(left>right){a+=k+1;if(a===b)a++;}else{b+=k+1;if(a===b)b++;}
    k=0;
  }
  const start=Math.min(a,b);return [...tokens.slice(start),...tokens.slice(0,start)];
}
function segmentToken(points:CadPoint[]):string {
  const straight=distance(points[0],points[1])===0&&distance(points[2],points[3])===0;
  return (straight?'L':'C')+(straight?[points[0],points[3]]:points).map(point).join(';');
}
/** Recorded segment geometry, rounded to 0.000001 mm. Reversal and closed seam
 * position are ignored; differing segmentation and converted conics are not. */
export function preflightContourKey(contour:CadContour):string {
  const segments=[...contourSegments(contour)];
  const forward=segments.map(segmentToken),reverse=segments.slice().reverse().map(s=>segmentToken([...s].reverse()));
  const key=(tokens:string[])=> (contour.closed?leastRotation(tokens):tokens).join('|');
  const a=key(forward),b=key(reverse);return (contour.closed?'closed:':'open:')+(a<b?a:b);
}
function analyticKey(entity:DxfEntity):string|null {
  if(entity.type==='circle')return 'circle:'+point(entity.center)+':'+coordinate(entity.radius);
  if(entity.type==='ellipse'){
    const reverse = entity.major.x < 0 || entity.major.x === 0 && entity.major.y < 0;
    const major = reverse ? { x: -entity.major.x, y: -entity.major.y } : entity.major;
    const interval = entity.interval?.map(t => wrapEllipseParameter(t + (reverse ? Math.PI : 0)).toFixed(9)).join(':');
    return 'ellipse:' + point(entity.center) + ':' + point(major) + ':' + entity.ratio.toPrecision(14) + (interval ? ':' + interval : '');
  }
  if(entity.type==='arc')return 'arc:'+point(entity.center)+':'+coordinate(entity.radius)+':'+entity.start.toFixed(9)+':'+entity.end.toFixed(9);
  return null;
}
export function inspectDrawingPreflight(editor:Editor,settings:CadSettings,scope:'selected'|'all',thresholdMm=0.1,betweenContours=false,gapToleranceMm?:number):DrawingPreflight {
  if(!validateCadSettings(settings)||!['selected','all'].includes(scope)||!Number.isFinite(thresholdMm)||thresholdMm<=0||thresholdMm>100 ||
    gapToleranceMm !== undefined && (!Number.isFinite(gapToleranceMm) || gapToleranceMm < .001 || gapToleranceMm > 1)) throw new Error('settings');
  const ids=[...new Set(scope==='all'?[...editor.getCurrentPageShapeIds()]:[...editor.getShapeAndDescendantIds([...editor.getSelectedShapeIds()])])];
  if(!ids.length)throw new Error('empty');
  if(ids.length>PREFLIGHT_MAX_SHAPES)throw new Error('limit');
  const result:DrawingPreflight={revision:preflightRevision(editor),pageId:editor.getCurrentPageId(),scope,thresholdMm,betweenContours,checked:0,omitted:0,open:0,closed:0,segments:0,sharedEdges:0,duplicatePasses:0,crossingsIncomplete:false,contourContactsIncomplete:false,contourCrossings:0,contourContacts:0,issues:[],issueCount:0,truncated:false,sourceIds:ids};
  const seen=new Map<string,{id:TLShapeId;name:string;contour?:number}>();
  const crossingBudget = { remaining: 250_000 };
  const lengthBudget = { remaining: 100_000 };
  const sharedCandidates: DxfEntity[] = [];
  const sharedSources: Array<{ id: TLShapeId; name: string; contour: number }> = [];
  const boundaries: Array<{ id: TLShapeId; name: string; contour: number; key: string; boundary: ReturnType<typeof cutBoundary> }> = [];
  const openEnds: Array<{ point: CadPoint; id: TLShapeId; name: string; contour: number; canClose: boolean }> = [];
  const addBoundary = (entity: DxfEntity, key: string, id: TLShapeId, name: string, contour: number) => {
    if (betweenContours) boundaries.push({ id, name, contour, key, boundary: cutBoundary(entity) });
    if (gapToleranceMm === undefined || isClosedEntity(entity)) return;
    const { start, end } = entityEndpoints(entity);
    const canClose = entity.type !== 'polyline' || entity.points.length > 2;
    openEnds.push({ point: start, id, name, contour, canClose }, { point: end, id, name, contour, canClose });
  };
  const issue=(value:PreflightIssue)=>{result.issueCount++;if(result.issues.length<PREFLIGHT_MAX_ISSUES)result.issues.push(value);else result.truncated=true;};
  const duplicate=(key:string,shape:TLShape,contour?:number)=>{
    const existing=seen.get(key),name=drawingObjectName(shape);
    if(existing)issue({kind:'duplicate',id:shape.id,name,contour,otherId:existing.id,otherName:existing.name,otherContour:existing.contour});
    else seen.set(key,{id:shape.id,name,contour});
  };
  const mm=cadMmPerPixel(settings);
  const modelSpace: CadSettings = { ...settings, unit: 'mm' };
  for(const id of ids){
    const shape=editor.getShape(id);
    if(!shape||['group','frame'].includes(shape.type))continue;
    const name=drawingObjectName(shape);
    let geometry:ReturnType<typeof cadShapeDxfGeometry>;
    try{geometry=cadShapeDxfGeometry(editor,shape,settings);}catch{geometry={reason:'invalid'};}
    if(geometry.reason){
      result.omitted++;
      issue({kind:geometry.reason==='curved'?'unsupported':geometry.reason,id,name});
      // Invalid straight paths can still reveal zero segments; omitted artwork,
      // masks and decorative rasters must never masquerade as checked cut paths.
      if(geometry.reason!=='invalid')continue;
    }else result.checked++;
    const analytic=geometry.entity&&analyticKey(geometry.entity);
    if(analytic&&geometry.entity){
      const entity=geometry.entity;
      const open = !isClosedEntity(entity);
      if(open){result.open++;issue({kind:'open',id,name,contour:0});}else result.closed++;
      duplicate(analytic,shape,0);
      addBoundary(entity,analytic,id,name,0);
      if (open) try {
        const lengthMm = dxfPathLength(entity, lengthBudget);
        if (lengthMm < thresholdMm) issue({ kind: 'short', id, name, contour: 0, segment: 0, lengthMm });
      } catch {
        // A very dense selection can exhaust the analytic length pass.
        // The contour is still known to be open and has already been reported.
      }
      if(++result.segments>PREFLIGHT_MAX_SEGMENTS)throw new Error('limit');
      continue;
    }
    let contours:CadContour[];
    const entities = geometry.entities ?? (geometry.entity ? [geometry.entity] : []);
    if (geometry.reason) {
      // Also diagnose rejected artwork, including zero-area bow ties.
      try{contours=mapContours(shapeCadContours(editor,shape),p=>({x:(p.x-settings.originX)*mm,y:(settings.originY-p.y)*mm}));}catch{continue;}
    } else {
      // Use the paths the machine would actually receive, including native
      // cubic lines whose control points live in tldraw's rendered geometry.
      contours = entities.flatMap(entity => entity.type === 'spline' ? [entity.contour]
        : entity.type === 'polyline' ? [{ closed: entity.closed, nodes: entity.points.map(nodeAt) }] : []);
    }
    for(let ci=0;ci<contours.length;ci++){
      const contour=contours[ci],segments=[...contourSegments(contour)];
      result.segments+=segments.length;if(result.segments>PREFLIGHT_MAX_SEGMENTS)throw new Error('limit');
      if(contour.closed)result.closed++;else{result.open++;issue({kind:'open',id,name,contour:ci});}
      if (!geometry.reason) {
        const key = preflightContourKey(contour);
        duplicate(key, shape, ci);
        addBoundary(entities[ci], key, id, name, ci);
      }
      if (crossingBudget.remaining > 0) {
        const complete = visitSelfCrossings(segments, crossingBudget, (segment, otherSegment, location, kind) => {
          issue({ kind, id, name, contour: ci, segment, otherSegment, crossingPoint: cadPointToCanvas(location, modelSpace) });
        }, contour.closed);
        if (!complete) result.crossingsIncomplete = true;
      } else result.crossingsIncomplete = true;
      for(let si=0;si<segments.length;si++){
        const p=segments[si],upper=distance(p[0],p[1])+distance(p[1],p[2])+distance(p[2],p[3]);
        if(upper===0)issue({kind:'zero',id,name,contour:ci,segment:si,lengthMm:0});
        // The control polygon upper-bounds true arc length: this never calls a
        // long loop "short" just because its endpoints are close.
        else if(upper<thresholdMm)issue({kind:'short',id,name,contour:ci,segment:si,lengthMm:upper});
      }
    }
    if (geometry.reason) continue;
    for (const [contour, entity] of entities.entries()) {
      if (entity.type === 'polyline' && entity.closed || entity.type === 'spline' && entity.contour.closed) {
        sharedCandidates.push(entity);
        sharedSources.push({ id, name, contour });
      }
    }
  }
  try {
    visitDxfCommonLines(sharedCandidates, ({ from, to, duplicatePasses }, indices) => {
      result.sharedEdges++;
      result.duplicatePasses += duplicatePasses;
      if (result.issues.length >= PREFLIGHT_MAX_ISSUES) {
        result.issueCount++;
        result.truncated = true;
        return;
      }
      const participants = Array.from(indices, index => sharedSources[index]);
      const [first, second] = participants;
      issue({ kind: 'shared', ...first, otherId: second.id, otherName: second.name, otherContour: second.contour,
        lengthMm: distance(from, to), coveringContours: participants.length,
        relatedIds: [...new Set(participants.map(source => source.id))],
        sharedSegment: { from: cadPointToCanvas(from, modelSpace), to: cadPointToCanvas(to, modelSpace) } });
    });
  } catch (error) {
    if (error instanceof RangeError) throw new Error('limit');
    throw error;
  }
  if (betweenContours) {
    result.contourContactsIncomplete = !visitContourContacts(boundaries, (a, b, contact) => {
      const first = boundaries[a], second = boundaries[b];
      if (contact.crossing) result.contourCrossings++; else result.contourContacts++;
      issue({ kind: contact.crossing ? 'contourCrossing' : 'contourContact',
        id: first.id, name: first.name, contour: first.contour, segment: contact.first,
        otherId: second.id, otherName: second.name, otherContour: second.contour, otherSegment: contact.second,
        crossingPoint: cadPointToCanvas(contact.point, modelSpace) });
    });
  }
  if (gapToleranceMm !== undefined) {
    let pairs = 0;
    const degree = new Uint32Array(openEnds.length);
    const listed: Array<{ a: number; b: number; gap: number }> = [];
    const complete = visitNearbyEndpointPairs(openEnds.map(end => end.point), gapToleranceMm + 1e-10, (a, b, gap) => {
      if ((a ^ 1) === b && !openEnds[a].canClose) return;
      degree[a]++;
      degree[b]++;
      // Coincident ends are candidates for the join but are already in contact.
      if (gap <= 1e-8) return;
      pairs++;
      if (listed.length < PREFLIGHT_MAX_ISSUES) listed.push({ a, b, gap });
    }, 100_000);
    // A broad import can fill the list with ordinary open-path findings.
    // Keep room for the specific endpoints requested by the operator.
    result.issues.length = Math.min(result.issues.length, PREFLIGHT_MAX_ISSUES - listed.length);
    for (const { a, b, gap } of listed) {
      const { id, name, contour, point: from } = openEnds[a], other = openEnds[b];
      issue({ kind: 'endpointGap', id, name, contour, otherId: other.id, otherName: other.name,
        otherContour: other.contour, lengthMm: gap, ambiguousGap: degree[a] > 1 || degree[b] > 1,
        sharedSegment: { from: cadPointToCanvas(from, modelSpace), to: cadPointToCanvas(other.point, modelSpace) } });
    }
    result.issueCount += pairs - listed.length;
    result.truncated ||= result.issueCount > result.issues.length;
    result.endpointGaps = { toleranceMm: gapToleranceMm, pairs, incomplete: !complete };
  }
  return result;
}
/** Navigation only, including read-only drawings. Never deletes or edits paths. */
export function locatePreflightIssue(editor:Editor,report:DrawingPreflight,index:number):boolean {
  clearPreflightHighlight(editor);
  if(report.revision!==preflightRevision(editor)||editor.getCurrentPageId()!==report.pageId)return false;
  const issue=report.issues[index];if(!issue||!editor.getShape(issue.id))return false;
  editor.complete();editor.setCurrentTool('select');
  if(report.revision!==preflightRevision(editor))return false;
  const related = issue.relatedIds ?? (issue.otherId ? [issue.otherId] : []);
  editor.setSelectedShapes([...new Set([issue.id, ...related.filter(id => !!editor.getShape(id))])]);
  const marker = issue.sharedSegment ?? (issue.crossingPoint && { from: issue.crossingPoint, to: issue.crossingPoint });
  if (marker) {
    const { from, to } = marker, padding = 24;
    editor.zoomToBounds(new Box(
      Math.min(from.x, to.x) - padding, Math.min(from.y, to.y) - padding,
      Math.abs(from.x - to.x) + padding * 2, Math.abs(from.y - to.y) + padding * 2,
    ));
    drawingPreflightHighlight(editor).set({ pageId: report.pageId, revision: report.revision, segment: marker });
  } else fitDrawingSelection(editor);
  return true;
}

/** Export the objects from the check, even after Locate changes the selection. */
export function capturePreflightDxfScope(editor: Editor, report: DrawingPreflight): PreflightDxfScope | null {
  if (!report.checked || report.pageId !== editor.getCurrentPageId() || report.revision !== preflightRevision(editor)) return null;
  const { scope, checked, omitted, issueCount, thresholdMm, crossingsIncomplete, truncated } = report;
  return { pageId: report.pageId, shapeIds: [...report.sourceIds], revision: report.revision, preflight: {
    scope, checked, omitted, issueCount, thresholdMm, crossingsIncomplete, truncated,
    ...(report.betweenContours ? { contourPairs: {
      crossings: report.contourCrossings, contacts: report.contourContacts, incomplete: report.contourContactsIncomplete,
    } } : {}),
    ...(report.endpointGaps ? { endpointGaps: report.endpointGaps } : {}),
  } };
}
