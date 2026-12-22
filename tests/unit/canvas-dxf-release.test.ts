import assert from 'node:assert/strict';
import { it } from 'vitest';
import { readCanvasDxfRelease } from '../../src/lib/order/canvas-dxf-release';
import { canvasDxfReviewRows } from '../../src/lib/order/canvas-dxf-review-rows';

const base = {
  reviewId: '12345678-1234-4abc-8def-1234567890ab', revision: 'a'.repeat(64),
  pageId: 'page:sheet', pageName: 'Sheet', scope: 'all', curves: 'spline', toleranceMm: null,
  colorLayers: false, commonLines: false, omitted: 0,
};
const check = {
  scope: 'selected', checked: 5, omitted: 1, issueCount: 620, thresholdMm: .1, crossingsIncomplete: false, truncated: true,
  contourPairs: { crossings: 42, contacts: 70, incomplete: true },
  endpointGaps: { toleranceMm: .02, pairs: 12, incomplete: true },
};

it('round-trips the production RGB export option and accepts older review metadata', () => {
  const standard = { ...base, productionLayers: { layerName: 'Cut', filtered: 2 } };
  const exact = { ...base, productionLayers: { ...standard.productionLayers, preserveColors: true } };
  assert.deepEqual(readCanvasDxfRelease(standard), standard);
  assert.deepEqual(readCanvasDxfRelease(exact), exact);
  assert.equal(readCanvasDxfRelease({ ...exact, colorLayers: true }), null);
  assert.equal(readCanvasDxfRelease({ ...exact, productionLayers: { ...exact.productionLayers, preserveColors: 'yes' } }), null);
});

it('preserves the captured check, its limits, and an export that prioritises nesting over travel', () => {
  const previous = { ...base, scope: 'preflight' };
  assert.deepEqual(readCanvasDxfRelease(previous), previous);
  const receipt = { ...previous, preflight: check, cutOrder: { status: 'reordered', beforeMm: 444, afterMm: 1200 } };
  const release = readCanvasDxfRelease(receipt);
  assert.deepEqual(release, receipt);
  assert.ok(release);
  const rows = new Map(canvasDxfReviewRows(release, 'en').map(({ label, value }) => [label, value]));
  assert.equal(rows.get('Drawing findings'), '620');
  assert.equal(rows.get('Drawing check scope'), 'Selection');
  assert.equal(rows.get('Contacts between contours'), '70');
  assert.equal(rows.get('Endpoint gaps'), '12');
  assert.equal(rows.get('Maximum endpoint gap'), '0.02 mm');
  assert.match(rows.get('Check limits')!, /Partial endpoint gap check/);
  assert.equal(rows.get('Objects skipped during check'), '1');
  assert.equal(rows.get('Tool travel before and after'), '444 mm → 1.2 m');
  assert.match(rows.get('Check limits')!, / · /);
  assert.ok(canvasDxfReviewRows(release, 'lv').some(row => row.value === '444 mm → 1,2 m'));
});

it('rejects invalid check and cut order data and keeps exports without a contour comparison readable', () => {
  const receipt = { ...base, scope: 'preflight', preflight: check };
  assert.equal(readCanvasDxfRelease({ ...receipt, scope: 'all' }), null);
  for (const preflight of [
    { ...check, checked: 1000 }, { ...check, omitted: -1 }, { ...check, issueCount: 50 },
    { ...check, thresholdMm: NaN }, { ...check, truncated: 'yes' },
    { ...check, contourPairs: { ...check.contourPairs, contacts: -1 } },
    { ...check, endpointGaps: { ...check.endpointGaps, toleranceMm: 2 } },
    { ...check, endpointGaps: { ...check.endpointGaps, pairs: 600 } },
  ]) assert.equal(readCanvasDxfRelease({ ...receipt, preflight }), null);
  for (const cutOrder of [
    { status: 'unchecked', beforeMm: 120, afterMm: 120 },
    { status: 'kept', beforeMm: 120, afterMm: 140 },
    { status: 'incomplete', beforeMm: 120, afterMm: 0 },
    { status: 'reordered', beforeMm: Infinity, afterMm: 120 },
  ]) assert.equal(readCanvasDxfRelease({ ...receipt, cutOrder }), null);
  const { contourPairs: _pairs, ...preflight } = check;
  const limited = { ...receipt, preflight, cutOrder: { status: 'incomplete', beforeMm: 120, afterMm: 120 } };
  assert.deepEqual(readCanvasDxfRelease(limited), limited);
});
