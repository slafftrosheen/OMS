import type { Editor } from '@tldraw/tldraw';
import { CAD_CURVE_CONTOUR_LIMIT, CAD_CURVE_NODE_LIMIT, type CadBezierNode, type CadContour } from './cad-curves';
import { cadSelectedShapes, shapeCadContours } from './cad-editing';
import { CadOperationError, makeCadPlan } from './cad-plans';
import { isProductionLayerProtected, productionLayerId } from './cad-production-layers';
import { cadMmPerPixel, validateCadSettings, type CadPoint, type CadSettings } from './cad-settings';
import { assertCadMergeContext, cadReferencePaintWarnings, sourceCurveResult } from './cad-source-result';
import { visitNearbyEndpointPairs } from './cad-endpoint-pairs';

export interface BatchJoinOptions {
  toleranceMm: number;
  mode: 'bridge' | 'merge';
  close: boolean;
}

// Endpoint 2*i starts a path, 2*i+1 ends it. Each end must have at most
// one possible mate, even if a different candidate is marginally nearer.
function pairEnds(paths: CadContour[], tolerance: number, close: boolean) {
  const ends = paths.flatMap(path => [path.nodes[0], path.nodes.at(-1)!]);
  const mates = ends.map(() => -1);
  visitNearbyEndpointPairs(ends, tolerance, (a, b) => {
    if ((a ^ 1) === b && (!close || paths[a >> 1].nodes.length === 2)) return;
    if (mates[a] !== -1 || mates[b] !== -1) throw new CadOperationError('ambiguous');
    mates[a] = b;
    mates[b] = a;
  });
  return mates;
}

function oriented(path: CadContour, backwards: boolean) {
  if (!backwards) return path.nodes.map(node => ({ ...node }));
  return path.nodes.slice().reverse().map(n => ({
    ...n, inX: n.outX, inY: n.outY, outX: n.inX, outY: n.inY
  }));
}

/** Join the tail to the head. At a loop seam both arrays are the same.
 * Zero-length handles stay zero so two straight lines remain straight. */
function connect(tail: CadBezierNode[], head: CadBezierNode[], mode: BatchJoinOptions['mode']) {
  const a = tail.at(-1)!, b = head[0], gap = Math.hypot(a.x - b.x, a.y - b.y);
  const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
  const roundoff = 16 * Number.EPSILON * Math.max(1, Math.abs(x), Math.abs(y));
  if (mode === 'merge' || gap <= roundoff) {
    const joint: CadBezierNode = {
      x, y, mode: 'corner',
      inX: a.inX || a.inY ? a.inX + (a.x - x) : 0,
      inY: a.inX || a.inY ? a.inY + (a.y - y) : 0,
      outX: b.outX || b.outY ? b.outX + (b.x - x) : 0,
      outY: b.outX || b.outY ? b.outY + (b.y - y) : 0
    };
    tail.pop();
    head[0] = joint;
  } else {
    a.outX = a.outY = b.inX = b.inY = 0;
    a.mode = b.mode = 'corner';
  }
  if (tail !== head) tail.push(...head);
  return { x, y, gap };
}

export function prepareBatchJoin(editor: Editor, settings: CadSettings, options: BatchJoinOptions) {
  const { toleranceMm, mode, close } = options;
  if (!validateCadSettings(settings) || !Number.isFinite(toleranceMm) || toleranceMm < .001 || toleranceMm > 1 ||
      !['bridge', 'merge'].includes(mode) || typeof close !== 'boolean') throw new CadOperationError('tolerance');
  const factor = cadMmPerPixel(settings), shapes = cadSelectedShapes(editor);
  let nodes = 0;
  const paths: CadContour[] = [], owners: number[] = [];
  const closedByOwner: CadContour[][] = shapes.map(() => []);
  shapes.forEach((shape, i) => {
    if (isProductionLayerProtected(shape)) throw new CadOperationError('locked');
    for (const path of shapeCadContours(editor, shape, .005 / factor)) {
      if (path.closed) { closedByOwner[i].push(path); continue; }
      nodes += path.nodes.length;
      if (nodes > CAD_CURVE_NODE_LIMIT || paths.length >= CAD_CURVE_CONTOUR_LIMIT) throw new CadOperationError('limit');
      paths.push(path);
      owners.push(i);
    }
  });

  const mates = pairEnds(paths, (toleranceMm + 1e-10) / factor, close);
  const matched = new Set<number>();
  mates.forEach((mate, i) => { if (mate !== -1) matched.add(owners[i >> 1]); });
  if (!matched.size) throw new CadOperationError('noMatch');
  const sources = shapes.filter((_, i) => matched.has(i)), reference = sources[0];
  assertCadMergeContext(sources, reference);
  const rules = sources.map(s => (s.props as { fillRule?: 'evenodd' | 'nonzero' }).fillRule ?? 'evenodd');
  if (new Set(rules).size !== 1 || new Set(sources.map(productionLayerId)).size !== 1)
    throw new CadOperationError('incompatible');
  if (sources.some(s => editor.getBindingsInvolvingShape(s.id).length)) throw new CadOperationError('bound');

  const visited = new Set<number>(), contours: CadContour[] = [], joints: CadPoint[] = [];
  let maxGapMm = 0, unmatched = 0;
  function join(tail: CadBezierNode[], head: CadBezierNode[]) {
    const { x, y, gap } = connect(tail, head, mode);
    joints.push({ x, y });
    maxGapMm = Math.max(maxGapMm, gap * factor);
  }

  // Free ends first, then cycles. Walk each component exactly once. An
  // unmatched subpath in a replaced compound must survive the transaction.
  function walk(start: number) {
    if (visited.has(start >> 1)) return;
    if (mates[start] === -1 && mates[start ^ 1] === -1) {
      visited.add(start >> 1);
      unmatched++;
      if (matched.has(owners[start >> 1])) contours.push(paths[start >> 1]);
      return;
    }
    const chain: CadBezierNode[] = [];
    let end = start;
    while (end !== -1 && !visited.has(end >> 1)) {
      visited.add(end >> 1);
      const next = oriented(paths[end >> 1], !!(end & 1));
      if (chain.length) join(chain, next);
      else chain.push(...next);
      end = mates[end ^ 1];
    }
    const closed = close && end === start;
    if (closed) {
      join(chain, chain);
      if (chain.length < 2 || chain.length === 2 && chain.every(n => !n.inX && !n.inY && !n.outX && !n.outY))
        throw new CadOperationError('degenerate');
    }
    contours.push({ closed, nodes: chain });
  }
  mates.forEach((mate, i) => { if (mate === -1) walk(i); });
  paths.forEach((_, i) => walk(i * 2));
  // Keep the closed subpaths of any compound that is replaced by the join.
  for (const index of matched) contours.push(...closedByOwner[index]);
  const retainedClosed = closedByOwner.reduce((count, paths) => count + paths.length, 0);
  const ids = sources.map(s => s.id);
  const plan = makeCadPlan(editor, settings, contours, {
    name: 'Joined curves', sourceIds: ids, removeIds: ids, fillRule: rules[0],
    warnings: [...(sources.some(s => s.type === 'cad-arc') ? ['join-arc-approximation'] : []),
      ...cadReferencePaintWarnings(editor, sources, reference)],
    shapes: [sourceCurveResult(editor, reference, contours, rules[0])]
  });
  return { plan, joints, maxGapMm, unmatched, retainedClosed, closed: contours.filter(c => c.closed).length };
}
