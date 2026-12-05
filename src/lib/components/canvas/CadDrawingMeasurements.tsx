import React, { useMemo } from 'react';
import { Box, useEditor, useValue, type Editor, type TLShape } from '@tldraw/tldraw';
import { getCanvasDraftShape } from './canvas-document';
import { canvasLengthToUnit, DEFAULT_CAD_SETTINGS, readCadSettings, unitLengthToCanvas } from './cad-settings';
import { createDraftCurveMeasure, polylineDraftLength } from './cad-draft-length';
import { ellipseLength } from './cad-curve-length';
import type { CadBezierTool } from './CadBezierTool';
import type { CadBezierShape } from './shapes/CadBezierShape';
import { useMeasurementReadoutText, type MeasurementReadoutKey } from './measurement-readout-copy';
import { cadFreehandPreview } from './cad-freehand-state';

function drawingShape(editor: Editor): TLShape | undefined {
  // A click-based tool may stay in the same state when creating its preview.
  // Observe page membership so the first preview starts this measurement.
  editor.getCurrentPageShapeIds();
  // Finishing a box at the last preview coordinate may leave the geometry unchanged.
  // Subscribe to tool changes even while a draft exists so its overlay still clears.
  const tool = editor.getCurrentToolId();
  const draft = getCanvasDraftShape(editor);
  if (draft) return draft;
  if (tool === 'geo' && editor.isIn('select.resizing') ||
      tool === 'line' && editor.isIn('select.dragging_handle')) return editor.getOnlySelectedShape() ?? undefined;
}

function drawingMeasurement(editor: Editor, measureCurve: ReturnType<typeof createDraftCurveMeasure>) {
  const shape = drawingShape(editor);
  if (shape?.type === 'cad-dimension') return null;
  const penBounds = shape ? null : cadFreehandPreview(editor).get()?.geometry?.bounds;
  const bounds = shape ? editor.getShapePageBounds(shape) :
    penBounds ? new Box(penBounds.x, penBounds.y, penBounds.w, penBounds.h) : null;
  if (!bounds) return null;
  const settings = readCadSettings(editor) ?? DEFAULT_CAD_SETTINGS;
  const format = (size: number) => canvasLengthToUnit(size, settings).toFixed(settings.precision);
  const props = shape?.props as { radius?: number; radiusY?: number; w?: number; h?: number; points?: Array<{ x: number; y: number }> } | undefined;
  // Keep the integration error below the displayed precision. The budget bounds work per pointer sample.
  const tolerance = unitLengthToCanvas(.01 * 10 ** -settings.precision, settings);
  let detail: { label: MeasurementReadoutKey; value?: string } | null = null;
  let text = `${format(bounds.w)} × ${format(bounds.h)} ${settings.unit}`;
  if (shape?.type === 'cad-arc' && props?.radius) text = props.radiusY !== undefined && props.radiusY !== props.radius
    ? `Rₓ ${format(props.radius)} × Rᵧ ${format(props.radiusY)} ${settings.unit}`
    : `R ${format(props.radius)} ${settings.unit}`;
  if (shape?.type === 'cad-ellipse' && props?.w && props.h) {
    const circle = props.w === props.h;
    try {
      const length = circle ? Math.PI * props.w : ellipseLength(props.w / 2, props.h / 2, tolerance, { remaining: 4096 });
      detail = { label: 'perimeter', value: `${circle ? '' : '≈ '}${format(length)} ${settings.unit}` };
    } catch { detail = { label: 'measurementUnavailable' }; }
    text = Math.abs(props.w - props.h) < 1e-6 ? `Ø ${format(props.w)} ${settings.unit}` :
      `${format(props.w)} × ${format(props.h)} ${settings.unit}`;
  }
  if (shape?.type === 'cad-path' || shape?.type === 'line') {
    const points = shape.type === 'cad-path' ? props?.points :
      editor.getShapeHandles(shape)?.filter(handle => handle.type === 'vertex')
        .sort((a, b) => a.index.localeCompare(b.index));
    const a = points?.at(-2), b = points?.at(-1);
    if (shape.type === 'cad-path' && points && points.length > 1) {
      const closed = !!(shape.props as { closed?: boolean }).closed;
      if (closed || points.length > 2) detail = { label: closed ? 'perimeter' : 'totalLength',
        value: `${format(polylineDraftLength(points, closed))} ${settings.unit}` };
    }
    if (['cad-rectangle', 'cad-rectangle-three'].includes(editor.getCurrentToolId()) && points?.length === 4) {
      text = `${format(points[1].x)} × ${format(points[2].y)} ${settings.unit}`;
    } else if (a && b) text = `${format(Math.hypot(b.x - a.x, b.y - a.y))} ${settings.unit}`;
  }
  if (shape?.type === 'cad-bezier') {
    const nodes = editor.getCurrentToolId() === 'cad-bezier'
      ? editor.getStateDescendant<CadBezierTool>('cad-bezier')?.draftNodes
      : ['cad-curve-three', 'cad-bspline'].includes(editor.getCurrentToolId()) ? (shape as CadBezierShape).props.contours[0]?.nodes : undefined;
    try {
      const curve = nodes && measureCurve(nodes, tolerance);
      if (curve) detail = { label: 'totalLength', value: `${curve.approximate ? '≈ ' : ''}${format(curve.total)} ${settings.unit}` };
    } catch { detail = { label: 'measurementUnavailable' }; }
  }
  const view = editor.getViewportPageBounds(), scale = 1 / editor.getZoomLevel();
  const y = Math.min(view.maxY - (detail ? 30 : 16) * scale, Math.max(view.minY + 16 * scale, bounds.maxY + 15 * scale));
  const inset = Math.min((detail ? 105 : 70) * scale, view.w / 2);
  const x = Math.min(view.maxX - inset, Math.max(view.minX + inset, bounds.center.x));
  return { x, y, scale, text, detail };
}

/** Live page-space annotations stay outside the shape store and export. */
export function CadDrawingMeasurements() {
  const editor = useEditor();
  const label = useMeasurementReadoutText();
  const measureCurve = useMemo(createDraftCurveMeasure, [editor]);
  const measurement = useValue('live drawing measurements', () => drawingMeasurement(editor, measureCurve), [editor, measureCurve]);
  if (!measurement) return null;
  const { x, y, text, scale, detail } = measurement;
  return <svg aria-hidden="true" width={1} height={1} data-testid="cad-live-measurement"
    style={{ position: 'absolute', overflow: 'visible', pointerEvents: 'none', zIndex: 1000002 }}>
    <text x={x} y={y} textAnchor="middle" dominantBaseline="middle" fontSize={12 * scale}
      className="rf-cv-label" fontFamily="var(--font-display, sans-serif)" fontWeight={650} fill="var(--rf-cv-dim, var(--ink-primary, #161b22))" stroke="var(--rf-cv-halo, var(--bg-1, white))"
      strokeWidth={5 * scale} strokeLinejoin="round" paintOrder="stroke"><tspan>{text}</tspan>{detail && <tspan data-testid="cad-live-path-length" x={x} dy={15 * scale}>
        {label(detail.label)}{detail.value && ` ${detail.value}`}
      </tspan>}</text>
  </svg>;
}
