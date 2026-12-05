import React, { useEffect, useRef } from 'react';
import { getCursor, getPointerInfo, TldrawHandles, TldrawSelectionForeground, useEditor, useSelectionEvents, useValue, type Editor, type TLHandlesProps, type TLSelectionForegroundProps, type TLSelectionHandle } from '@tldraw/tldraw';
import { isCadNodeEditing } from './cad-node-selection';
import { curvePathData } from './cad-curves';
import { beginDrawingSkew, beginDrawingSkewRotation, DRAWING_SKEW_EDGES, drawingSkewGesture, drawingSkewHandlePoint, finishDrawingSkew, isDrawingSkewMode, readDrawingPickSelection, type DrawingSkewEdge } from './drawing-pick-skew';
import { startDrawingSkewPointer } from './drawing-pick-skew-pointer';
import { readSkewSelection, skewPoint } from './drawing-skew';
import { requestDrawingUi } from './drawing-ui-requests';
import { usePickSkewText } from './pick-skew-copy';
import { DrawingRotationPivot } from './DrawingRotationPivot';
import { readDrawingRotationPivot } from './drawing-rotation-pivot';
import { cancelDrawingRotationPointer, drawingRotationPreview, rotateDrawingAroundPivot, startDrawingRotationPointer } from './drawing-pick-rotation';
import { useRotationPivotText } from './rotation-pivot-copy';

/** Pick manipulates the entire outline. Shape mode owns the actual vertices. */
export function DrawingPickHandles(props: TLHandlesProps) {
  const editor = useEditor(), hidden = useValue('Pick node handles', () => {
    const type = editor.getOnlySelectedShape()?.type;
    return isDrawingSkewMode(editor) || editor.getCurrentToolId() === 'select' && !isCadNodeEditing(editor) &&
      (type === 'cad-path' || type === 'cad-bezier' || type === 'line' || type === 'cad-arc') && !readDrawingPickSelection(editor).error;
  }, [editor]);
  return hidden ? null : <TldrawHandles {...props} />;
}

const pickSquares = [
  ['top_left', -1, -1, 'nwse-resize'], ['top', 0, -1, 'ns-resize'], ['top_right', 1, -1, 'nesw-resize'],
  ['right', 1, 0, 'ew-resize'], ['bottom_right', 1, 1, 'nwse-resize'], ['bottom', 0, 1, 'ns-resize'],
  ['bottom_left', -1, 1, 'nesw-resize'], ['left', -1, 0, 'ew-resize'],
] as const;
type ResizeHandle = typeof pickSquares[number][0];

function pointAtSelection(editor: Editor, event: React.PointerEvent<SVGGElement>, handle?: ResizeHandle) {
  if (event.button !== 0 || event.isPrimary === false || !editor.isIn('select.idle') || editor.getIsMenuOpen() ||
      isCadNodeEditing(editor) || readDrawingPickSelection(editor).error) return;
  const canvas = event.currentTarget.closest<HTMLElement>('.tl-canvas');
  if (!canvas) return;
  // The foreground disappears during a native drag. The persistent canvas
  // receives the move/up events even when the pointer leaves the viewport.
  try { canvas.setPointerCapture(event.pointerId); } catch { /* Synthetic input may have no platform capture. */ }
  if (!handle) editor.setHoveredShape(null);
  const pointer = getPointerInfo(event);
  const info = { ...pointer, name: 'pointer_down', type: 'pointer', target: 'selection',
    handle, omsPickResize: !!handle, ctrlKey: handle ? false : pointer.ctrlKey } as const;
  editor.dispatch(info);
  event.stopPropagation();
}

function SizeForeground({ bounds, rotation }: TLSelectionForegroundProps) {
  const editor = useEditor(), t = usePickSkewText();
  const view = useValue('Pick sizing handles', () => {
    const shape = editor.getOnlySelectedShape();
    const custom = !isCadNodeEditing(editor) && editor.isInAny('select.idle', 'select.pointing_shape',
      'select.pointing_selection', 'select.pointing_resize_handle') && !editor.getInstanceState().isChangingStyle &&
      !readDrawingPickSelection(editor).error;
    return { custom, resize: !shape || editor.getShapeUtil(shape).canResize(shape) &&
      (shape.type === 'line' || shape.type === 'cad-arc' || !editor.getShapeUtil(shape).hideResizeHandles(shape)),
      zoom: editor.getZoomLevel(), coarse: editor.getInstanceState().isCoarsePointer };
  }, [editor]);
  if (!view.custom || !bounds) return <TldrawSelectionForeground bounds={bounds} rotation={rotation} />;
  const gap = (view.coarse ? 19 : 11) / view.zoom, target = view.coarse ? 14 : 7;
  return <svg className="tl-overlays__item tl-selection__fg drawing-pick-size" data-testid="selection-foreground">
    <g transform={`translate(${bounds.x} ${bounds.y}) rotate(${rotation * 180 / Math.PI})`}>
      <rect className="drawing-pick-size-outline" width={bounds.w} height={bounds.h} strokeWidth={1 / view.zoom}/>
      {view.resize && pickSquares.map(([handle, x, y, cursor]) => {
        const point = { x: (x + 1) * bounds.w / 2 + x * gap, y: (y + 1) * bounds.h / 2 + y * gap };
        const title = x && y ? t('scale') : t('stretch');
        return <g key={handle} data-drawing-pick-size={handle}
          data-testid={`selection.${x && y ? 'target' : 'resize'}.${handle.replace('_', '-')}`}
          className="drawing-pick-size-handle" style={{ cursor: getCursor(cursor, rotation) }}
          transform={`translate(${point.x} ${point.y}) scale(${1 / view.zoom})`} onPointerDown={event => pointAtSelection(editor, event, handle)}>
          <title>{title}</title><rect x={-target} y={-target} width={target * 2} height={target * 2} className="drawing-pick-handle-target"/>
          <rect x={-3.5} y={-3.5} width={7} height={7} className="drawing-pick-square"/>
        </g>;
      })}
      <g data-drawing-pick-center="" className="drawing-pick-move-center"
        transform={`translate(${bounds.w / 2} ${bounds.h / 2}) scale(${1 / view.zoom})`} onPointerDown={event => pointAtSelection(editor, event)}>
        <title>{t('moveCenter')}</title><circle r={view.coarse ? 9 : 5} className="drawing-pick-handle-target"/>
        <path d="M-3,-3L3,3M-3,3L3,-3"/>
      </g>
    </g>
  </svg>;
}

function RotateHandle({ handle, x, y, zoom, turn, label }: {
  handle: TLSelectionHandle; x: number; y: number; zoom: number; turn: number; label: string;
}) {
  const editor = useEditor();
  const pivotText = useRotationPivotText();
  const custom = useValue('Custom corner pivot', () => readDrawingRotationPivot(editor)?.custom ?? false, [editor]);
  const events = useSelectionEvents(handle);
  return <g {...events} onPointerDown={event => {
    if (custom && event.button === 0) {
      event.preventDefault(); event.stopPropagation(); (event.nativeEvent as PointerEvent & { isKilled?: boolean }).isKilled = true;
      startDrawingRotationPointer(editor, event.nativeEvent, event.currentTarget); return;
    }
    // A lock or readonly update can arrive between render and pointerdown.
    // Native rotation of a group does not itself guard all locked descendants.
    if (readDrawingPickSelection(editor).error || event.button === 0 && !beginDrawingSkewRotation(editor)) {
      event.preventDefault(); event.stopPropagation(); (event.nativeEvent as any).isKilled = true; return;
    }
    events.onPointerDown(event);
  }} onKeyDownCapture={event => {
    if (!custom || ['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return;
    (event.nativeEvent as KeyboardEvent & { isKilled?: boolean }).isKilled = true;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault(); event.stopPropagation();
      rotateDrawingAroundPivot(editor, (event.key === 'ArrowLeft' ? 1 : -1) * (event.shiftKey || event.ctrlKey ? 15 : 1));
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault(); event.stopPropagation(); requestDrawingUi(editor, { kind: 'panel', action: 'transform' });
    }
  }} onKeyUpCapture={event => {
    if (custom && !['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) (event.nativeEvent as KeyboardEvent & { isKilled?: boolean }).isKilled = true;
  }} className="drawing-pick-rotate-handle" data-drawing-rotate-corner={handle} data-custom-pivot={custom}
    role={custom ? 'button' : undefined} tabIndex={custom ? 0 : undefined}
    transform={`translate(${x} ${y}) scale(${1 / zoom})`} aria-label={custom ? pivotText('rotate') : label}>
    <title>{custom ? pivotText('rotate') : label}</title><circle r={13} className="drawing-pick-handle-target" />
    <path d="M-5,4 A6,6 0 1,1 4,-5 M4,-5 L-1,-5 M4,-5 L4,0" transform={`rotate(${turn})`} />
  </g>;
}

export function DrawingPickSelectionForeground(props: TLSelectionForegroundProps) {
  const editor = useEditor(), t = usePickSkewText();
  const cancelPointer = useRef<(() => void) | null>(null);
  useEffect(() => () => { cancelPointer.current?.(); cancelDrawingRotationPointer(editor); }, [editor]);
  const value = useValue('Pick skew foreground', () => {
    const active = isDrawingSkewMode(editor), selection = active ? readDrawingPickSelection(editor) : null;
    const skewable = active ? readSkewSelection(editor) : null;
    return { active, bounds: skewable?.bounds ?? selection?.bounds, skewable: !!skewable?.bounds, gesture: drawingSkewGesture(editor).get(), rotation: drawingRotationPreview(editor).get(), zoom: editor.getZoomLevel(),
      interactive: editor.isIn('select.idle') && !editor.getIsMenuOpen() && !editor.getInstanceState().isReadonly };
  }, [editor]);
  if (!value.active || !value.bounds) return <SizeForeground {...props} />;
  const { bounds, gesture, zoom, interactive, rotation } = value, plan = gesture?.plan;
  const openNumeric = () => { cancelPointer.current?.(); requestDrawingUi(editor, { kind: 'panel', action: 'transform' }); };
  const key = (event: React.KeyboardEvent<SVGGElement>, edge: DrawingSkewEdge) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const horizontal = edge === 'top' || edge === 'bottom';
    const direction = horizontal ? event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
      : event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (!direction && !['Enter', ' ', 'Escape'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation(); (event.nativeEvent as any).isKilled = true;
    if (event.key === 'Enter' || event.key === ' ') { openNumeric(); return; }
    if (!direction) { cancelPointer.current?.(); return; }
    const start = drawingSkewHandlePoint(bounds, edge), point = { ...start };
    const delta = (horizontal ? bounds.h : bounds.w) * Math.tan((event.shiftKey ? 15 : 1) * Math.PI / 180) * direction;
    if (horizontal) point.x += delta; else point.y += delta;
    if (beginDrawingSkew(editor, edge, start)) finishDrawingSkew(editor, point);
  };
  const cornerGap = 14 / zoom;
  return <svg className="tl-overlays__item tl-selection__fg drawing-pick-skew" data-testid="drawing-pick-skew" aria-label={t('mode')}>
    <rect className="drawing-pick-skew-bounds" x={bounds.x} y={bounds.y} width={bounds.w} height={bounds.h} strokeWidth={1 / zoom} />
    {rotation?.kind === 'rotate' && !rotation.error && <g className="drawing-pick-skew-preview" data-testid="drawing-pivot-rotation-preview" strokeWidth={1.5 / zoom}>
      <path className="drawing-pick-skew-source" d={curvePathData(rotation.source)} strokeDasharray={`${4 / zoom} ${3 / zoom}`} />
      <path className="drawing-pick-skew-result" d={curvePathData(rotation.result)} />
      <text className="drawing-pick-skew-angle" x={bounds.x + bounds.w / 2} y={bounds.y - 25 / zoom} textAnchor="middle" fontSize={12 / zoom}
        strokeWidth={3 / zoom} data-testid="drawing-pivot-rotation-angle">{Number(rotation.angle.toFixed(2))}°{rotation.keepOriginal ? ` · ${t('copy')}` : ''}</text>
    </g>}
    {plan && <g className="drawing-pick-skew-preview" data-testid="drawing-pick-skew-preview" strokeWidth={1.5 / zoom}>
      <path className="drawing-pick-skew-source" d={curvePathData(plan.items.flatMap(item => item.source))} strokeDasharray={`${4 / zoom} ${3 / zoom}`} />
      <path className="drawing-pick-skew-result" d={plan.items.map(item => item.arcPath ?? curvePathData(item.result)).join(' ')} />
      <path className="drawing-pick-skew-anchor" d={`M${plan.anchor.x - 6 / zoom},${plan.anchor.y}h${12 / zoom}M${plan.anchor.x},${plan.anchor.y - 6 / zoom}v${12 / zoom}`} />
    </g>}
    {gesture && <text className="drawing-pick-skew-angle" x={bounds.x + bounds.w / 2} y={bounds.y - 25 / zoom}
      textAnchor="middle" fontSize={12 / zoom} strokeWidth={3 / zoom} data-testid="drawing-pick-skew-angle">
      {Number(gesture.angle.toFixed(2))}°{gesture.limited ? ` · ${t('limit')}` : ''}{plan?.options.keepOriginal ? ` · ${t('copy')}` : ''}
    </text>}
    {value.skewable && interactive && !rotation && DRAWING_SKEW_EDGES.filter(edge => (edge === 'top' || edge === 'bottom' ? bounds.h : bounds.w) > 1e-8).map(edge => {
      const source = drawingSkewHandlePoint(bounds, edge), point = plan ? skewPoint(source, plan.anchor, plan.options.axis, plan.options.angle) : source;
      const x = point.x + (edge === 'left' ? -cornerGap : edge === 'right' ? cornerGap : 0);
      const y = point.y + (edge === 'top' ? -cornerGap : edge === 'bottom' ? cornerGap : 0);
      return <g key={edge} className={`drawing-pick-skew-handle drawing-pick-skew-handle--${edge}`}
        data-drawing-skew-edge={edge} data-testid={`drawing-skew-handle-${edge}`} role="button" tabIndex={gesture ? -1 : 0}
        aria-label={t(edge)} aria-description={t('help')} transform={`translate(${x} ${y}) scale(${1 / zoom})`}
        onPointerDown={event => {
          if (event.button === 0) { event.preventDefault(); event.stopPropagation(); (event.nativeEvent as any).isKilled = true; }
          const cleanup = startDrawingSkewPointer(editor, edge, event.nativeEvent);
          if (cleanup) cancelPointer.current = cleanup;
        }} onKeyDownCapture={event => key(event, edge)} onKeyUpCapture={event => {
          if (!['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) {
            event.stopPropagation(); (event.nativeEvent as any).isKilled = true;
          }
        }} onDoubleClick={event => { event.preventDefault(); event.stopPropagation(); openNumeric(); }}>
        <title>{`${t(edge)}. ${t('help')}`}</title><circle className="drawing-pick-handle-target" r={9} />
        <path d="M-8,0 H8 M-8,0 L-4,-4 M-8,0 L-4,4 M8,0 L4,-4 M8,0 L4,4"
          transform={edge === 'left' || edge === 'right' ? 'rotate(90)' : undefined} />
      </g>;
    })}
    {interactive && !gesture && rotation?.kind !== 'pivot' && <g transform={rotation?.kind === 'rotate' && !rotation.error ? `rotate(${-rotation.angle} ${rotation.point.x} ${rotation.point.y})` : undefined}>
      <RotateHandle handle="top_left_rotate" x={bounds.x - cornerGap} y={bounds.y - cornerGap} zoom={zoom} turn={0} label={t('rotate')} />
      <RotateHandle handle="top_right_rotate" x={bounds.x + bounds.w + cornerGap} y={bounds.y - cornerGap} zoom={zoom} turn={90} label={t('rotate')} />
      <RotateHandle handle="bottom_right_rotate" x={bounds.x + bounds.w + cornerGap} y={bounds.y + bounds.h + cornerGap} zoom={zoom} turn={180} label={t('rotate')} />
      <RotateHandle handle="bottom_left_rotate" x={bounds.x - cornerGap} y={bounds.y + bounds.h + cornerGap} zoom={zoom} turn={270} label={t('rotate')} />
    </g>}
    {!gesture && <DrawingRotationPivot interactive={interactive && rotation?.kind !== 'rotate'} />}
  </svg>;
}
