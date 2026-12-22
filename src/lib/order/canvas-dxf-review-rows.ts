import type { CanvasDxfCutOrder, CanvasDxfPreflight, CanvasDxfRelease } from './canvas-dxf-release';
import { filePreviewCopy } from './file-preview-copy';

function formatters(language: string | null | undefined) {
  const locale = language === 'lv' || language === 'ru' ? language : 'en';
  const number = new Intl.NumberFormat(locale);
  const length = new Intl.NumberFormat(locale, { maximumSignificantDigits: 6 });
  return {
    count: (value: number) => number.format(value),
    distance: (mm: number) => mm >= 1000 ? length.format(mm / 1000) + ' m' : length.format(mm) + ' mm',
  };
}

export function canvasDxfPreflightRows(preflight: CanvasDxfPreflight, language: string | null | undefined) {
  const copy = filePreviewCopy(language);
  const { count, distance } = formatters(language);
  const { scope, checked, omitted, issueCount, thresholdMm, crossingsIncomplete, truncated, contourPairs, endpointGaps } = preflight;
  const rows = [
    { label: copy.checkScope, value: copy[scope] },
    { label: copy.checkObjects, value: count(checked) },
    { label: copy.findings, value: count(issueCount) },
    { label: copy.checkThreshold, value: distance(thresholdMm) },
  ];
  if (omitted) rows.push({ label: copy.checkSkipped, value: count(omitted) });
  if (contourPairs) rows.push(
    { label: copy.contourCrossings, value: count(contourPairs.crossings) },
    { label: copy.contourContacts, value: count(contourPairs.contacts) },
  );
  else rows.push({ label: copy.betweenContours, value: copy.disabled });
  if (endpointGaps) rows.push(
    { label: copy.endpointGaps, value: count(endpointGaps.pairs) },
    { label: copy.gapTolerance, value: distance(endpointGaps.toleranceMm) },
  );
  const limits = [
    crossingsIncomplete && copy.selfCheckIncomplete,
    contourPairs?.incomplete && copy.contourCheckIncomplete,
    endpointGaps?.incomplete && copy.endpointCheckIncomplete,
    truncated && copy.findingsTruncated,
  ].filter(Boolean);
  if (limits.length) rows.push({ label: copy.checkLimits, value: limits.join(' · ') });
  return rows;
}

export function canvasDxfCutOrderRows({ status, beforeMm, afterMm }: CanvasDxfCutOrder, language: string | null | undefined) {
  const copy = filePreviewCopy(language);
  const { distance } = formatters(language);
  const value = status === 'reordered' ? copy.pathsReordered : status === 'incomplete' ? copy.nestingLimited : copy.drawingOrder;
  return [
    { kind: 'order', label: copy.cutOrder, value },
    { kind: 'travel', label: copy.rapidTravel, value: `${distance(beforeMm)} → ${distance(afterMm)}` },
  ];
}

/** Shared wording for the same receipt in the order file list and canvas pockets. */
export function canvasDxfReviewRows(release: CanvasDxfRelease, language: string | null | undefined) {
  const copy = filePreviewCopy(language);
  const { count } = formatters(language);
  const rows: Array<{ label: string; value: string; title?: string }> = [
    { label: copy.sourcePage, value: release.pageName },
    { label: copy.sourceRevision, value: release.revision.slice(0, 12), title: release.revision },
    { label: copy.scope, value: copy[release.scope] },
    { label: copy.curveMode, value: release.curves === 'spline' ? 'SPLINE' : `LWPOLYLINE · ${release.toleranceMm} mm` },
    { label: copy.cuttingLayers, value: release.productionLayers
      ? release.productionLayers.layerName ?? copy.enabledProductionLayers
      : release.colorLayers ? copy.byColor : copy.standard },
  ];
  if (release.productionLayers?.preserveColors)
    rows.push({ label: copy.objectColors, value: 'RGB (R2004)' });
  if (release.productionLayers)
    rows.push({ label: copy.filteredByLayer, value: count(release.productionLayers.filtered) });
  rows.push(
    { label: copy.sharedCuts, value: release.commonLines ? copy.enabled : copy.disabled },
    { label: copy.omissions, value: count(release.omitted) },
  );
  if (release.preflight) rows.push(...canvasDxfPreflightRows(release.preflight, language));
  if (release.cutOrder) rows.push(...canvasDxfCutOrderRows(release.cutOrder, language));
  return rows;
}
