import { dxfEllipsePoint } from './cad-dxf-ellipse';
import { boundsStrictlyInside, containsCutBoundary, cutBoundary, cutBounds, type CutBoundary } from './cad-cut-topology';
import { operationForLayer } from './cad-cut-estimate';
import type { DxfEntity } from './cad-dxf';
import type { CadPoint } from './cad-settings';

export { cutBounds as entityBox } from './cad-cut-topology';
const EPS = 1e-6;
const MAX_ORDERED = 4000;

const polar = (c: CadPoint, r: number, deg: number): CadPoint =>
  ({ x: c.x + r * Math.cos(deg * Math.PI / 180), y: c.y + r * Math.sin(deg * Math.PI / 180) });

/** Where the tool goes down and where it lifts. Closed contours end where they start. */
export function entityEndpoints(entity: DxfEntity): { start: CadPoint; end: CadPoint } {
  switch (entity.type) {
    case 'polyline': {
      const start = entity.points[0];
      return { start, end: entity.closed ? start : entity.points[entity.points.length - 1] };
    }
    case 'circle': { const p = polar(entity.center, entity.radius, 0); return { start: p, end: p }; }
    case 'ellipse': {
      const start = dxfEllipsePoint(entity, entity.interval?.[0] ?? 0);
      return { start, end: entity.interval ? dxfEllipsePoint(entity, entity.interval[1]) : start };
    }
    case 'arc': return { start: polar(entity.center, entity.radius, entity.start), end: polar(entity.center, entity.radius, entity.end) };
    case 'spline': {
      const nodes = entity.contour.nodes, first = { x: nodes[0].x, y: nodes[0].y };
      const last = nodes[nodes.length - 1];
      return { start: first, end: entity.contour.closed ? first : { x: last.x, y: last.y } };
    }
  }
}

export function isClosedEntity(entity: DxfEntity): boolean {
  return entity.type === 'circle' || entity.type === 'ellipse' && !entity.interval ||
    (entity.type === 'polyline' && entity.closed) || (entity.type === 'spline' && entity.contour.closed);
}

const dist = (a: CadPoint, b: CadPoint) => Math.hypot(b.x - a.x, b.y - a.y);

function findContainers(entities: readonly DxfEntity[], bounds: ReturnType<typeof cutBounds>[], rank?: number[]) {
  const budget = { remaining: 250_000, exhausted: false };
  const boundaries: Array<CutBoundary | undefined> = new Array(entities.length);
  const closed = entities.flatMap((e, i) => isClosedEntity(e) ? [i] : []);
  const containers: number[][] = entities.map(() => []);
  const get = (i: number) => boundaries[i] ??= cutBoundary(entities[i]);
  for (let i = 0; i < entities.length && !budget.exhausted; i++) {
    for (const j of closed) {
      if (i === j || rank && rank[i] !== rank[j] || !boundsStrictlyInside(bounds[i], bounds[j])) continue;
      if (containsCutBoundary(get(i), get(j), budget)) containers[i].push(j);
      if (budget.exhausted) break;
    }
  }
  return { containers, exhausted: budget.exhausted };
}

export function containmentDepths(entities: readonly DxfEntity[]): number[] {
  return findContainers(entities, entities.map(cutBounds)).containers.map(outer => outer.length);
}

/** Rapid travel from home through every start / end pair in file order, in model mm. */
export function rapidTravel(entities: readonly DxfEntity[], home?: CadPoint): number {
  let at = home ?? null, total = 0;
  for (const entity of entities) {
    const { start, end } = entityEndpoints(entity);
    if (at) total += dist(at, start);
    at = end;
  }
  return total;
}

const OP_RANK = { engrave: 0, score: 1, cut: 2, skip: 3 } as const;

/** Closed polylines may start at any vertex: pick the one nearest the tool (the pierce point). */
function nearestStart(entity: DxfEntity, from: CadPoint): { index: number; d: number } {
  if (entity.type === 'polyline' && entity.closed) {
    let index = 0, d = Infinity;
    entity.points.forEach((p, i) => { const e = dist(from, p); if (e < d - EPS) { d = e; index = i; } });
    return { index, d };
  }
  return { index: 0, d: dist(from, entityEndpoints(entity).start) };
}
function startAt<T extends DxfEntity>(entity: T, index: number): T {
  if (index === 0 || entity.type !== 'polyline' || !entity.closed) return entity;
  return { ...entity, points: [...entity.points.slice(index), ...entity.points.slice(0, index)] };
}

export interface CutOrderResult<T extends DxfEntity> { entities: T[]; before: number; after: number; reordered: boolean; nestingIncomplete?: true }

/**
 * Engrave → score → cut. Within each step, nearest next start among the entities
 * that are "free": an outline becomes free only once everything inside it is cut,
 * so the route finishes a part (holes, then its outline) before moving on.
 */
export function optimiseCutOrder<T extends DxfEntity>(
  entities: readonly T[], home?: CadPoint, productionNames?: ReadonlyMap<string, string>,
): CutOrderResult<T> {
  if (entities.length < 2 || entities.length > MAX_ORDERED) {
    const travel = rapidTravel(entities, home);
    return { entities: [...entities], before: travel, after: travel, reordered: false };
  }
  const n = entities.length;
  const boxes = entities.map(cutBounds);
  const origin = home ?? { x: Math.min(...boxes.map(b => b.minX)), y: Math.min(...boxes.map(b => b.minY)) };
  const before = rapidTravel(entities, origin);
  const rank = entities.map(entity => {
    const layer = entity.productionLayer ?? '';
    return OP_RANK[operationForLayer(productionNames?.get(layer) ?? layer)];
  });
  // Wait for every contained path of the same operation before cutting its outline.
  const { containers, exhausted } = findContainers(entities, boxes, rank);
  if (exhausted) return { entities: [...entities], before, after: before, reordered: false, nestingIncomplete: true };
  const waiting = new Array<number>(n).fill(0);
  for (const list of containers) for (const j of list) waiting[j]++;
  const part = containers.map(list => list.reduce((outer, j) => outer < 0 || containers[j].length < containers[outer].length ? j : outer, -1));
  const partOf = (i: number) => part[i] < 0 ? i : part[i];
  const order: number[] = [], done = new Array<boolean>(n).fill(false), starts = new Array<number>(n).fill(0);
  let at = origin, focus = -1;
  for (const step of [...new Set(rank)].sort((a, b) => a - b)) {
    let remaining = rank.filter(r => r === step).length;
    while (remaining > 0) {
      // Finish the part in progress first (its remaining holes, then its outline); otherwise go to the nearest start.
      let best = -1, bestD = Infinity, bestFocus = false, bestStart = 0;
      for (let i = 0; i < n; i++) {
        if (done[i] || rank[i] !== step || waiting[i] > 0) continue;
        const inFocus = focus >= 0 && partOf(i) === focus;
        const { d, index } = nearestStart(entities[i], at);
        if ((inFocus && !bestFocus) || (inFocus === bestFocus && d < bestD - EPS)) { best = i; bestD = d; bestFocus = inFocus; bestStart = index; }
      }
      if (best < 0) break; // cannot happen: strict containment is acyclic
      done[best] = true; order.push(best); starts[best] = bestStart; remaining--;
      focus = partOf(best) === best ? -1 : partOf(best);
      for (const j of containers[best]) waiting[j]--;
      at = entityEndpoints(startAt(entities[best], bestStart)).end;
    }
  }
  if (order.length !== n) {
    const travel = rapidTravel(entities, origin);
    return { entities: [...entities], before: travel, after: travel, reordered: false };
  }
  const sorted = order.map(i => startAt(entities[i], starts[i]));
  const after = rapidTravel(sorted, origin);
  // Keep the drawing order only when it is already safe (operations in order, holes before outlines) and shorter.
  const safe = entities.every((_, i) => (i === 0 || rank[i - 1] <= rank[i]) && containers[i].every(j => j > i));
  if (safe && after > before + EPS) return { entities: [...entities], before, after: before, reordered: false };
  return { entities: sorted, before, after, reordered: order.some((value, index) => value !== index || starts[value] !== 0) };
}
