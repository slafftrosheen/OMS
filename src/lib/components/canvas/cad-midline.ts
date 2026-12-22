import { CAD_CURVE_NODE_LIMIT, curveBounds, flattenContours, mapContours, mix, nodeAt, validContours, type CadBezierNode, type CadContour } from './cad-curves';
import { CadOperationError } from './cad-plans';
import { CAD_MAX_COORDINATE, type CadPoint } from './cad-settings';
import { fitTraceBoundary, MAX_TRACE_FIT_WORK } from './cad-trace-fit';

const distance = (a: CadPoint, b: CadPoint) => Math.hypot(a.x - b.x, a.y - b.y);
export type MidlinePairing = 'auto' | 'same' | 'reverse';
export type MidlineMatching = 'auto' | 'length';
export interface MidlineOptions { pairing?: MidlinePairing; matching?: MidlineMatching }

function stations(points: CadPoint[]) {
  const entries = [{ point: points[0], progress: 0, index: 0 }];
  let length = 0;
  for (let index = 1; index < points.length; index++) {
    const point = points[index];
    const step = distance(entries.at(-1)!.point, point);
    if (step <= 1e-8 || length + step <= length) continue;
    length += step;
    entries.push({ point, progress: length, index });
  }
  if (entries.length < 2) throw new CadOperationError('midline-pair');
  for (const entry of entries) entry.progress /= length;
  return entries;
}

/** Sampling both breakpoints keeps the corners of each rail. Progress is
 * measured from the paired endpoints and can only increase. */
function sampler(entries: ReturnType<typeof stations>) {
  let i = 0;
  return (progress: number) => {
    while (i + 2 < entries.length && progress > entries[i + 1].progress) i++;
    const a = entries[i], b = entries[i + 1];
    return mix(a.point, b.point, (progress - a.progress) / (b.progress - a.progress));
  };
}

/** Preserve a real direction discontinuity even when fitting the sampled
 * result. A smooth imported subdivision is not an intentional corner. */
function cornerAt(contour: CadContour, index: number): boolean {
  const { closed, nodes } = contour, count = nodes.length;
  if (!closed && (index === 0 || index === count - 1)) return true;
  const before = nodes[(index + count - 1) % count], node = nodes[index], after = nodes[(index + 1) % count];
  const previous = [{ x: node.x + node.inX, y: node.y + node.inY },
    { x: before.x + before.outX, y: before.y + before.outY }, before].find(p => distance(p, node) > 1e-8);
  const next = [{ x: node.x + node.outX, y: node.y + node.outY },
    { x: after.x + after.inX, y: after.y + after.inY }, after].find(p => distance(p, node) > 1e-8);
  if (!previous || !next) return true;
  const incoming = { x: node.x - previous.x, y: node.y - previous.y }, outgoing = { x: next.x - node.x, y: next.y - node.y };
  const product = Math.hypot(incoming.x, incoming.y) * Math.hypot(outgoing.x, outgoing.y);
  return incoming.x * outgoing.x + incoming.y * outgoing.y <= 0 ||
    Math.abs(incoming.x * outgoing.y - incoming.y * outgoing.x) > product * 1e-7;
}

function fitMidline(points: CadPoint[], corners: number[], tolerance: number, closed: boolean): CadContour | null {
  // The existing bounded fitter operates in pixel-like units. Center and scale
  // this construction so its error allowance has the same physical meaning at
  // any document scale, without letting large coordinates exceed its envelope.
  const minX = Math.min(...points.map(p => p.x)), maxX = Math.max(...points.map(p => p.x));
  const minY = Math.min(...points.map(p => p.y)), maxY = Math.max(...points.map(p => p.y));
  const origin = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  const extent = Math.max(maxX - minX, maxY - minY, tolerance);
  // A small normalized allowance also bounds the fitter's flattening work:
  // its fixed pixel ceiling must not oversample a tight physical tolerance.
  const scale = Math.min(.05 / tolerance, CAD_MAX_COORDINATE / 8 / extent), normalizedTolerance = tolerance * scale;
  if (normalizedTolerance < .01) return null;
  try {
    const fitted = fitTraceBoundary(points.map(p => ({ x: (p.x - origin.x) * scale, y: (p.y - origin.y) * scale })), {
      tolerance: normalizedTolerance, closed, preserveCorners: false, forcedCorners: corners,
      budget: { remaining: MAX_TRACE_FIT_WORK * 2 },
    });
    const [contour] = mapContours([fitted], p => ({ x: p.x / scale + origin.x, y: p.y / scale + origin.y }));
    // Endpoints are construction constraints, including at a large world origin.
    if (!closed) {
      Object.assign(contour.nodes[0], { x: points[0].x, y: points[0].y });
      Object.assign(contour.nodes.at(-1)!, { x: points.at(-1)!.x, y: points.at(-1)!.y });
    }
    return validContours([contour]) ? contour : null;
  } catch (error) {
    // A too-demanding fit retains the bounded sampled result instead of
    // silently relaxing the user's tolerance. The review reports sampling.
    if (error instanceof Error && ['geometry', 'limit'].includes(error.message)) return null;
    throw error;
  }
}

function reversedNode(n: CadBezierNode): CadBezierNode {
  return { ...n, inX: n.outX, inY: n.outY, outX: n.inX, outY: n.inY };
}

/** Search all authored seam shifts for matched loops. The CAD node limit
 * bounds work, and translation between rails must not affect pairing. */
function alignLoopNodes(a: CadBezierNode[], b: CadBezierNode[], pairing: MidlinePairing) {
  const count = a.length;
  const shift = a.reduce((sum, node, i) => ({ x: sum.x + (node.x - b[i].x) / count, y: sum.y + (node.y - b[i].y) / count }), { x: 0, y: 0 });
  const directions = pairing === 'auto' ? [1, -1] : [pairing === 'same' ? 1 : -1];
  let best = Infinity, seam = 0, direction = directions[0];
  for (const step of directions) for (let start = 0; start < count; start++) {
    let score = 0;
    for (let i = 0; i < count && score < best; i++) {
      const peer = b[(start + count + i * step) % count];
      score += (a[i].x - peer.x - shift.x) ** 2 + (a[i].y - peer.y - shift.y) ** 2;
    }
    // With two anchors both traversal directions visit the same points.
    // The handles distinguish the two sides of a closed cubic lens.
    if (count === 2 && pairing === 'auto' && score < best) {
      for (let i = 0; i < count; i++) {
        const node = b[(start + i) % count], peer = step < 0 ? reversedNode(node) : node;
        score += (a[i].inX - peer.inX) ** 2 + (a[i].inY - peer.inY) ** 2 +
          (a[i].outX - peer.outX) ** 2 + (a[i].outY - peer.outY) ** 2;
      }
    }
    if (score < best) { best = score; seam = start; direction = step; }
  }
  return { reversed: direction < 0, paired: a.map((_, i) => {
    const node = b[(seam + count + i * direction) % count];
    return direction < 0 ? reversedNode(node) : node;
  }) };
}

function winding(points: CadPoint[]) {
  const { x, y } = points[0];
  return Math.sign(points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length];
    return sum + (p.x - x) * (q.y - y) - (p.y - y) * (q.x - x);
  }, 0));
}

/** Measure a full loop starting at a seam on a sampled edge. Preserve the
 * source corners through seam insertion and traversal reversal. */
function closeRail(points: CadPoint[], corners: number[], reverse = false, target?: CadPoint) {
  const count = points.length, cornerSet = new Set(corners.map(index => index % count));
  const step = reverse ? -1 : 1;
  let start = 0, seam: CadPoint | undefined;
  if (target) {
    let best = Infinity;
    for (let i = 0; i < count; i++) {
      const next = (i + count + step) % count, a = points[i], b = points[next];
      const dx = b.x - a.x, dy = b.y - a.y, squared = dx * dx + dy * dy;
      const t = squared > 0 ? Math.max(0, Math.min(1, ((target.x - a.x) * dx + (target.y - a.y) * dy) / squared)) : 0;
      const point = mix(a, b, t), gap = distance(target, point);
      if (gap >= best) continue;
      best = gap;
      if (distance(point, a) <= 1e-8) { start = i; seam = undefined; }
      else if (distance(point, b) <= 1e-8) { start = next; seam = undefined; }
      else { start = next; seam = point; }
    }
  }
  const ordered: CadPoint[] = seam ? [seam] : [], cornerIndices: number[] = [];
  for (let i = 0; i < count; i++) {
    const index = (start + count + i * step) % count;
    if (cornerSet.has(index)) cornerIndices.push(ordered.length);
    ordered.push(points[index]);
  }
  ordered.push(ordered[0]);
  return { points: ordered, corners: cornerIndices };
}

/** Match seams, directions and stations once for the entire construction. */
export function preparePathInterpolation(a: CadContour, b: CadContour, tolerance: number, options: MidlineOptions = {}) {
  const pairing = options.pairing ?? 'auto', matching = options.matching ?? 'auto', closed = a.closed;
  if (!validContours([a]) || !validContours([b]) || closed !== b.closed || !Number.isFinite(tolerance) || tolerance <= 0 ||
      !['auto', 'same', 'reverse'].includes(pairing) || !['auto', 'length'].includes(matching)) throw new CadOperationError('midline-pair');
  const first = a.nodes[0], last = a.nodes.at(-1)!, from = b.nodes[0], to = b.nodes.at(-1)!;
  let reversed = pairing === 'reverse';
  if (!closed && pairing === 'auto') {
    const direct = distance(first, from) + distance(last, to), reverse = distance(first, to) + distance(last, from);
    // Disjoint collinear rails have equal costs even when one runs backwards.
    // Break numerical ties by chord direction so the middle step cannot fold.
    const tied = Math.abs(direct - reverse) <= 64 * Number.EPSILON * Math.max(1, direct, reverse);
    reversed = tied ? (last.x - first.x) * (to.x - from.x) + (last.y - first.y) * (to.y - from.y) < 0 : direct > reverse;
  }
  let paired = !closed && reversed ? [...b.nodes].reverse().map(reversedNode) : b.nodes;

  if (matching === 'auto' && a.nodes.length === paired.length) {
    if (closed) ({ paired, reversed } = alignLoopNodes(a.nodes, b.nodes, pairing));
    const coincident = a.nodes.every((n, i) => distance(n, paired[i]) <= 1e-8 &&
      Math.hypot(n.inX - paired[i].inX, n.inY - paired[i].inY, n.outX - paired[i].outX, n.outY - paired[i].outY) <= 1e-8);
    return { coincident, nodeCount: a.nodes.length, at(t: number) {
      const nodes = a.nodes.map((node, i) => ({
        ...mix(node, paired[i], t),
        inX: node.inX * (1 - t) + paired[i].inX * t, inY: node.inY * (1 - t) + paired[i].inY * t,
        outX: node.outX * (1 - t) + paired[i].outX * t, outY: node.outY * (1 - t) + paired[i].outY * t,
        mode: 'corner' as const
      }));
      if (nodes.some((node, i) => (closed || i > 0) && distance(node, nodes[(i + nodes.length - 1) % nodes.length]) <= 1e-8))
        throw new CadOperationError('midline-pair');
      return { contour: { closed, nodes }, sampled: false, fitted: false, reversed };
    } };
  }

  const sources = [a, { closed, nodes: paired }];
  const sourceCorners: number[][] = closed ? [[], []] : [[0], [0]];
  const samples = flattenContours(sources, tolerance / 4, CAD_CURVE_NODE_LIMIT + 2, (ci, segment, _first, last) => {
    const index = (segment + 1) % sources[ci].nodes.length;
    if (cornerAt(sources[ci], index)) sourceCorners[ci].push(last);
  });
  if (closed) {
    if (samples.some(points => points.length < 3)) throw new CadOperationError('midline-pair');
    const firstWinding = winding(samples[0]), secondWinding = winding(samples[1]);
    if (pairing === 'auto' && firstWinding * secondWinding < 0) reversed = true;
    const firstBounds = curveBounds([a]), secondBounds = curveBounds([b]);
    const target = { x: first.x + (secondBounds.x + secondBounds.w / 2) - (firstBounds.x + firstBounds.w / 2),
      y: first.y + (secondBounds.y + secondBounds.h / 2) - (firstBounds.y + firstBounds.h / 2) };
    const loops = [closeRail(samples[0], sourceCorners[0]), closeRail(samples[1], sourceCorners[1], reversed, target)];
    for (const [index, loop] of loops.entries()) {
      samples[index] = loop.points;
      sourceCorners[index] = loop.corners;
    }
  }
  const [left, right] = samples.map(stations);
  const cornerProgress = new Set(sourceCorners.flatMap((indices, ci) => {
    const entries = ci === 0 ? left : right;
    let station = 0;
    return indices.map(index => {
      while (station + 1 < entries.length && entries[station].index < index) station++;
      return entries[station].progress;
    });
  }));
  const progress = Array.from(new Set([...left, ...right].map(entry => entry.progress))).sort((a, b) => a - b);
  const leftAt = sampler(left), rightAt = sampler(right);
  const pairs = progress.filter(fraction => !closed || fraction !== 1).map(fraction => ({
    left: leftAt(fraction), right: rightAt(fraction), corner: cornerProgress.has(fraction)
  }));
  const curved = sources.some(source => source.nodes.some(node => Math.hypot(node.inX, node.inY, node.outX, node.outY) > 1e-8));
  return { coincident: pairs.every(p => distance(p.left, p.right) <= 1e-8), nodeCount: pairs.length, at(t: number, fit = true) {
    const nodes: CadContour['nodes'] = [], corners: number[] = [];
    for (const pair of pairs) {
      const point = mix(pair.left, pair.right, t);
      const previous = nodes.at(-1);
      if (!previous || distance(previous, point) > 1e-8) nodes.push(nodeAt(point));
      if (pair.corner) corners.push(nodes.length - 1);
    }
    if (closed && nodes.length > 1 && distance(nodes[0], nodes.at(-1)!) <= 1e-8) {
      const seam = nodes.length - 1;
      nodes.pop();
      for (let i = 0; i < corners.length; i++) if (corners[i] === seam) corners[i] = 0;
    }
    if (nodes.length < (closed ? 3 : 2)) throw new CadOperationError('midline-pair');
    if (nodes.length > CAD_CURVE_NODE_LIMIT) throw new CadOperationError('limit');
    const fitted = curved && fit ? fitMidline(nodes, corners, tolerance / 2, closed) : null;
    return { contour: fitted ?? { closed, nodes }, sampled: true, fitted: !!fitted, reversed };
  } };
}

export function prepareMidline(a: CadContour, b: CadContour, tolerance: number, options: MidlineOptions = {}) {
  return preparePathInterpolation(a, b, tolerance, options).at(.5);
}
