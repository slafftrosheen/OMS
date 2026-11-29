import { CAD_CURVE_CONTOUR_LIMIT, CAD_CURVE_NODE_LIMIT, type CadBezierNode, type CadContour } from './cad-curves';
import type { CadNodeSelection } from './cad-node-selection';

export type NodeIndex = Pick<CadNodeSelection, 'contourIndex' | 'nodeIndex'>;

export function canJoinCadEndpoints(contours: CadContour[], selection: readonly NodeIndex[]) {
  if (selection.length !== 2) return false;
  const [a, b] = selection;
  if (!selection.every(({ contourIndex, nodeIndex }) => {
    const contour = contours[contourIndex];
    return contour && !contour.closed && (nodeIndex === 0 || nodeIndex === contour.nodes.length - 1);
  })) return false;
  return a.contourIndex !== b.contourIndex || (a.nodeIndex !== b.nodeIndex && contours[a.contourIndex].nodes.length > 2);
}

function joinNode(end: CadBezierNode, start: CadBezierNode): CadBezierNode {
  // Relative tangents travel with the two anchors to their common midpoint.
  return { x: (end.x + start.x) / 2, y: (end.y + start.y) / 2, mode: 'corner',
    inX: end.inX, inY: end.inY, outX: start.outX, outY: start.outY };
}

/** Called on an editable copy. Keep traversal of the earlier subpath stable. */
export function joinCadEndpoints(contours: CadContour[], selection: readonly NodeIndex[]): NodeIndex {
  if (!canJoinCadEndpoints(contours, selection)) throw new Error('endpoints');
  const [a, b] = [...selection].sort((first, second) => first.contourIndex - second.contourIndex);
  const first = contours[a.contourIndex];
  if (a.contourIndex === b.contourIndex) {
    const last = first.nodes.pop()!;
    first.nodes[0] = joinNode(last, first.nodes[0]);
    first.closed = true;
    return { contourIndex: a.contourIndex, nodeIndex: 0 };
  }
  let second = contours[b.contourIndex].nodes;
  if ((a.nodeIndex === 0) === (b.nodeIndex === 0)) {
    second = second.slice().reverse().map(node => ({ ...node,
      inX: node.outX, inY: node.outY, outX: node.inX, outY: node.inY }));
  }
  const [left, right] = a.nodeIndex === 0 ? [second, first.nodes] : [first.nodes, second];
  first.nodes = [...left.slice(0, -1), joinNode(left.at(-1)!, right[0]), ...right.slice(1)];
  contours.splice(b.contourIndex, 1);
  return { contourIndex: a.contourIndex, nodeIndex: left.length - 1 };
}

/** Group only breakable nodes. Existing ends in a multi-selection stay as they are. */
export function cadNodeBreaks(contours: CadContour[], selection: readonly NodeIndex[]) {
  const cuts = new Map<number, Set<number>>();
  for (const { contourIndex, nodeIndex } of selection) {
    const contour = contours[contourIndex];
    if (!contour?.nodes[nodeIndex] || (!contour.closed && (nodeIndex === 0 || nodeIndex === contour.nodes.length - 1))) continue;
    let indices = cuts.get(contourIndex);
    if (!indices) {
      indices = new Set();
      cuts.set(contourIndex, indices);
    }
    indices.add(nodeIndex);
  }
  let nodeCount = contours.reduce((count, contour) => count + contour.nodes.length, 0);
  let contourCount = contours.length;
  for (const [ci, indices] of cuts) {
    nodeCount += indices.size;
    contourCount += indices.size - (contours[ci].closed ? 1 : 0);
  }
  return cuts.size > 0 && nodeCount <= CAD_CURVE_NODE_LIMIT && contourCount <= CAD_CURVE_CONTOUR_LIMIT ? cuts : null;
}

/** Each existing cubic is emitted once. The two copies of a cut retain its incoming and outgoing handles separately. */
export function breakCadNodes(contours: CadContour[], cuts: Map<number, Set<number>>): NodeIndex[] {
  const selected: NodeIndex[] = [], result: CadContour[] = [];
  contours.forEach((contour, ci) => {
    const indices = cuts.get(ci);
    if (!indices) { result.push(contour); return; }
    const nodes = contour.nodes, stops = [...indices].sort((a, b) => a - b);
    if (contour.closed) stops.push(stops[0] + nodes.length);
    else { stops.unshift(0); stops.push(nodes.length - 1); }
    for (let part = 1; part < stops.length; part++) {
      const segment: CadBezierNode[] = [];
      for (let i = stops[part - 1]; i <= stops[part]; i++) {
        const original = i % nodes.length;
        let node = nodes[original];
        if (indices.has(original) && (i === stops[part - 1] || i === stops[part])) {
          selected.push({ contourIndex: result.length, nodeIndex: segment.length });
          node = i === stops[part - 1] ? { ...node, mode: 'corner', inX: 0, inY: 0 }
            : { ...node, mode: 'corner', outX: 0, outY: 0 };
        }
        segment.push(node);
      }
      result.push({ closed: false, nodes: segment });
    }
  });
  contours.splice(0, contours.length, ...result);
  return selected;
}
