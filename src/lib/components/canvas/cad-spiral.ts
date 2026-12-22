import { CAD_CURVE_NODE_LIMIT, type CadContour } from './cad-curves';
import { CadOperationError } from './cad-plans';

export interface SpiralOptions {
  width: number;
  height: number;
  turns: number;
  winding: 'cw' | 'ccw';
  /** Fraction of the outer ellipse radius at the start. */
  startRatio: number;
  /** Fractional increase in radial pitch after one revolution, zero for uniform pitch. */
  growth: number;
}

const TAU = 2 * Math.PI;

/** Construct in local CAD coordinates, beginning on the positive X axis.
 * Normalizing the exponential to the requested sweep lets a growing spiral
 * start exactly at its centre and reach the same envelope as a uniform one. */
export function spiralContour(options: SpiralOptions, tolerance: number): CadContour {
  const { width, height, turns, winding, startRatio, growth } = options;
  if (![width, height, turns, startRatio, growth, tolerance].every(Number.isFinite) ||
      width <= 0 || height <= 0 || tolerance <= 0 || turns < .25 || turns > 64 ||
      !['cw', 'ccw'].includes(winding) || startRatio < 0 || startRatio > .99 ||
      (growth !== 0 && (growth < .01 || growth > 1))) throw new CadOperationError('shape-spiral');

  const sweep = TAU * turns, k = Math.log1p(growth) / TAU;
  const scale = (1 - startRatio) / (k ? Math.expm1(k * sweep) : sweep);
  const slope = (theta: number) => scale * (k ? k * Math.exp(k * theta) : 1);

  // The maximum cubic Hermite error on an angular span h is M*h^4/384.
  // Bound the fourth derivative of r(theta) * [cos(theta), sin(theta)]
  // using r <= 1, r' <= final slope and r'' = k*r'. Scaling and rotation
  // magnify the bound by at most the larger ellipse radius.
  const terms = 4 + 6 * k + 4 * k * k + k ** 3;
  const fourth = Math.max(width, height) / 2 * (1 + slope(sweep) * terms);
  // A small coil can have a pitch below the physical tolerance. Refine in
  // normalized coordinates too. The ratio r/r' is monotone for both laws,
  // so its two endpoints bound the fourth derivative relative to r'.
  const relative = Math.max(startRatio / slope(0), 1 / slope(sweep)) + terms;
  const step = Math.min(Math.PI / 6, Math.pow(384 * Math.min(tolerance / fourth, TAU / (16 * relative)), .25));
  const perTurn = 4 * Math.ceil(TAU / (4 * step));
  const spans = Math.ceil(turns * perTurn);
  if (!Number.isFinite(spans) || spans + 1 > CAD_CURVE_NODE_LIMIT) throw new CadOperationError('spiral-limit');

  const dx = width / 2, dy = (winding === 'ccw' ? height : -height) / 2;
  const h = sweep / spans, nodes: CadContour['nodes'] = [];
  let previousRadius = -1;
  for (let i = 0; i <= spans; i++) {
    const theta = i * h, c = Math.cos(theta), s = Math.sin(theta);
    const r = i === spans ? 1 : startRatio + scale * (k ? Math.expm1(k * theta) : theta);
    if (!(r > previousRadius)) throw new CadOperationError('spiral-limit');
    previousRadius = r;
    const dr = slope(theta);
    const hx = dx * (dr * c - r * s) * h / 3, hy = dy * (dr * s + r * c) * h / 3;
    nodes.push({
      x: dx * r * c, y: dy * r * s, mode: i && i < spans ? 'symmetric' : 'corner',
      inX: i ? -hx : 0, inY: i ? -hy : 0,
      outX: i < spans ? hx : 0, outY: i < spans ? hy : 0
    });
  }
  return { closed: false, nodes };
}
