export interface CanvasDxfPreflight {
  scope: 'selected' | 'all';
  checked: number;
  omitted: number;
  issueCount: number;
  thresholdMm: number;
  crossingsIncomplete: boolean;
  truncated: boolean;
  contourPairs?: { crossings: number; contacts: number; incomplete: boolean };
  endpointGaps?: { toleranceMm: number; pairs: number; incomplete: boolean };
}
export interface CanvasDxfCutOrder {
  status: 'reordered' | 'kept' | 'incomplete';
  beforeMm: number;
  afterMm: number;
}

export interface CanvasDxfRelease {
  reviewId: string;
  revision: string;
  pageId: string;
  pageName: string;
  scope: 'selected' | 'all' | 'preflight';
  curves: 'spline' | 'polyline';
  toleranceMm: number | null;
  colorLayers: boolean;
  productionLayers?: { layerName: string | null; filtered: number; preserveColors?: boolean };
  commonLines: boolean;
  omitted: number;
  preflight?: CanvasDxfPreflight;
  cutOrder?: CanvasDxfCutOrder;
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function range(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}
function count(value: unknown, max: number): value is number {
  return range(value, 0, max) && Number.isSafeInteger(value);
}
function readPreflight(value: unknown): CanvasDxfPreflight | null {
  if (!object(value)) return null;
  const { scope, checked, omitted, issueCount, thresholdMm, crossingsIncomplete, truncated, contourPairs, endpointGaps } = value;
  if ((scope !== 'selected' && scope !== 'all') ||
      !count(checked, 1000) || checked === 0 || !count(omitted, 1000) || checked + omitted > 1000 ||
      !count(issueCount, 10_000_000) || issueCount < omitted ||
      !range(thresholdMm, 0, 100) || thresholdMm === 0 ||
      typeof crossingsIncomplete !== 'boolean' || typeof truncated !== 'boolean') return null;
  const review: CanvasDxfPreflight = { scope, checked, omitted, issueCount, thresholdMm, crossingsIncomplete, truncated };
  if (contourPairs !== undefined) {
    if (!object(contourPairs)) return null;
    const { crossings, contacts, incomplete } = contourPairs;
    if (!count(crossings, 30_000) || !count(contacts, 30_000) || crossings + contacts > issueCount ||
        typeof incomplete !== 'boolean') return null;
    review.contourPairs = { crossings, contacts, incomplete };
  }
  if (endpointGaps !== undefined) {
    if (!object(endpointGaps)) return null;
    const { toleranceMm, pairs, incomplete } = endpointGaps;
    const previous = (review.contourPairs?.crossings ?? 0) + (review.contourPairs?.contacts ?? 0);
    if (!range(toleranceMm, .001, 1) || !count(pairs, 100_000) || pairs + previous > issueCount ||
        typeof incomplete !== 'boolean') return null;
    review.endpointGaps = { toleranceMm, pairs, incomplete };
  }
  return review;
}
function readCutOrder(value: unknown): CanvasDxfCutOrder | null {
  if (!object(value)) return null;
  const { status, beforeMm, afterMm } = value;
  // At most 4,000 emitted paths, each within the DXF model coordinate limits.
  if ((status !== 'reordered' && status !== 'kept' && status !== 'incomplete') ||
      !range(beforeMm, 0, 2e12) || !range(afterMm, 0, 2e12) ||
      status !== 'reordered' && beforeMm !== afterMm) return null;
  return { status, beforeMm, afterMm };
}

export function readCanvasDxfRelease(value: unknown): CanvasDxfRelease | null {
  if (!object(value)) return null;
  const { reviewId, revision, pageId, pageName, scope, curves, toleranceMm, colorLayers, commonLines, omitted, productionLayers, preflight, cutOrder } =
    value as Partial<CanvasDxfRelease>;
  if (typeof reviewId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(reviewId) ||
      typeof revision !== 'string' || !/^[0-9a-f]{64}$/.test(revision) ||
      typeof pageId !== 'string' || !/^page:[A-Za-z0-9_:.-]{1,120}$/.test(pageId) ||
      typeof pageName !== 'string' || !pageName.trim() || pageName.length > 80 ||
      (scope !== 'selected' && scope !== 'all' && scope !== 'preflight') ||
      (curves !== 'spline' && curves !== 'polyline') ||
      (curves === 'spline' ? toleranceMm !== null : typeof toleranceMm !== 'number' || !Number.isFinite(toleranceMm) || toleranceMm < 0.001 || toleranceMm > 1) ||
      typeof colorLayers !== 'boolean' || typeof commonLines !== 'boolean' ||
      typeof omitted !== 'number' || !Number.isSafeInteger(omitted) || omitted < 0 || omitted > 8000) return null;
  if (productionLayers !== undefined && (!productionLayers || typeof productionLayers !== 'object' || Array.isArray(productionLayers) ||
      (productionLayers.layerName !== null && (typeof productionLayers.layerName !== 'string' ||
        !productionLayers.layerName.trim() || productionLayers.layerName.length > 40)) ||
      !Number.isSafeInteger(productionLayers.filtered) || productionLayers.filtered < 0 || productionLayers.filtered > 8000 ||
      (productionLayers.preserveColors !== undefined && typeof productionLayers.preserveColors !== 'boolean') || colorLayers)) return null;
  const drawingCheck = preflight === undefined ? undefined : readPreflight(preflight);
  const toolOrder = cutOrder === undefined ? undefined : readCutOrder(cutOrder);
  if (preflight !== undefined && (!drawingCheck || scope !== 'preflight') ||
      cutOrder !== undefined && !toolOrder) return null;

  return { reviewId, revision, pageId, pageName, scope, curves, toleranceMm: toleranceMm ?? null, colorLayers, commonLines, omitted,
    ...(productionLayers ? { productionLayers: {
      layerName: productionLayers.layerName, filtered: productionLayers.filtered,
      ...(productionLayers.preserveColors === true ? { preserveColors: true } : {}),
    } } : {}),
    ...(drawingCheck ? { preflight: drawingCheck } : {}),
    ...(toolOrder ? { cutOrder: toolOrder } : {}) };
}
