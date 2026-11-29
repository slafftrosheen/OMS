import React, { useEffect, useState } from 'react';
import { DefaultSnapIndicator, useEditor, useValue, type Editor, type TLSnapIndicatorProps } from '@tldraw/tldraw';
import {
  applyDrawingGuideChange, drawingGuideLine, drawingGuideRotationPose, drawingGuidesRevision, guidePositionToUnit, prepareDrawingGuideChange,
  projectToDrawingGuide, readDrawingGuides, selectedDrawingGuide, selectDrawingGuide, type DrawingGuide, type DrawingGuideGeometry,
} from './drawing-guides';
import {
  beginDrawingGuideDrag, cancelDrawingGuideDrag, canDragDrawingGuide, drawingGuideDrag,
  drawingGuideNotice,
} from './drawing-guide-drag';
import { canvasPointToCad, readCadSettings, unitLengthToCanvas, type CadPoint } from './cad-settings';
import { requestDrawingUi } from './drawing-ui-requests';
import { useGuideText } from './guide-copy';
import { drawingPickGrabIndicator, drawingPickGuideSnap } from './drawing-pick-guide-snap';
import { twoPointGuideDraft } from './CadGuideTool';
import { useSnapText } from './snap-copy';

/** Geometric Pick snapping can override the native bounding-box displacement.
 * Keep native state intact for its gesture, but never draw the obsolete bbox
 * lines alongside a marker at the actual snapped node. */
export function DrawingSnapIndicator(props: TLSnapIndicatorProps) {
  const editor = useEditor();
  const geometric = useValue('Geometric Pick snap feedback', () => !!drawingPickGuideSnap(editor).get()?.feature, [editor]);
  return geometric ? null : <DefaultSnapIndicator {...props} />;
}
function guardGuideControlKey(event: React.KeyboardEvent<SVGSVGElement>) {
  if (!['Shift', 'Control', 'Alt', 'Meta'].includes(event.key) && event.target instanceof Element && event.target.closest('[data-drawing-guide-control]'))
    (event.nativeEvent as KeyboardEvent & { isKilled?: boolean }).isKilled = true;
}

function handleGuideKey(editor: Editor, id: string, event: React.KeyboardEvent<SVGLineElement>) {
  if (!['Enter', ' ', 'Escape', 'Delete', 'Backspace', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault(); event.stopPropagation();
  (event.nativeEvent as KeyboardEvent & { isKilled?: boolean }).isKilled = true;
  if (event.key === 'Enter' || event.key === ' ') { selectDrawingGuide(editor, id); requestDrawingUi(editor, { kind: 'panel', action: 'guides' }); return; }
  if (event.key === 'Escape') { selectDrawingGuide(editor, null); editor.focus(); return; }
  if (!canDragDrawingGuide(editor) || event.altKey || event.nativeEvent.isComposing) return;
  const guide = readDrawingGuides(editor).guides.find(item => item.id === id);
  if (!guide || guide.locked) return;
  try {
    const remove = event.key === 'Delete' || event.key === 'Backspace';
    const dx = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    const dy = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (!remove && (guide.axis === 'angle' ? !dx && !dy : !(guide.axis === 'x' ? dx : dy))) return;
    const settings = readCadSettings(editor);
    const step = (settings ? unitLengthToCanvas(settings.nudge, settings) : 1) * (event.shiftKey ? 10 : event.ctrlKey || event.metaKey ? 0.1 : 1);
    const change = remove ? { kind: 'remove' as const, ids: [id] }
      : guide.axis === 'angle' ? { kind: 'pose' as const, id, angle: guide.angle, pivot: { x: guide.pivot.x + step * dx, y: guide.pivot.y + step * dy } }
      : { kind: 'move' as const, id, position: guide.position + step * (guide.axis === 'x' ? dx : dy) };
    const plan = prepareDrawingGuideChange(editor, change, drawingGuidesRevision(editor));
    if (applyDrawingGuideChange(editor, plan)) {
      drawingGuideNotice(editor).set(remove ? 'removed' : 'moved');
      if (remove) editor.focus();
    } else drawingGuideNotice(editor).set('failed');
  } catch { drawingGuideNotice(editor).set('failed'); }
}

/** OnTheCanvas already applies the editor's camera transform. Guidelines are UI
 * in page coordinates and never enter the shape list, fit bounds or exports. */
export function DrawingGuideOverlay() {
  const editor = useEditor(), t = useGuideText(), snapText = useSnapText();
  const [rotation, setRotation] = useState<{ id: string; revision: string; pivot: CadPoint } | null>(null);
  const state = useValue('Document guidelines overlay', () => ({
    readonly: editor.getInstanceState().isReadonly, draft: twoPointGuideDraft(editor).get(), pageId: editor.getCurrentPageId(), guides: readDrawingGuides(editor), bounds: editor.getViewportPageBounds(),
    zoom: editor.getZoomLevel(), settings: readCadSettings(editor), selected: selectedDrawingGuide(editor).get(),
    preview: drawingGuideDrag(editor).get(), canEdit: canDragDrawingGuide(editor), pickSnap: drawingPickGuideSnap(editor).get(),
    grab: drawingPickGrabIndicator(editor).get(), revision: drawingGuidesRevision(editor),
  }), [editor]);
  useEffect(() => () => cancelDrawingGuideDrag(editor, null), [editor]);
  useEffect(() => { if (!state.canEdit) cancelDrawingGuideDrag(editor, 'stale'); }, [editor, state.canEdit, state.pageId]);
  useEffect(() => {
    if (rotation && (rotation.id !== state.selected || rotation.revision !== state.revision || !state.canEdit)) setRotation(null);
  }, [rotation, state.selected, state.revision, state.canEdit]);
  const scale = 1 / state.zoom;
  const lineProps = (guide: DrawingGuideGeometry) => {
    if (guide.axis === 'x') return { x1: guide.position, y1: state.bounds.y, x2: guide.position, y2: state.bounds.maxY };
    if (guide.axis === 'y') return { x1: state.bounds.x, y1: guide.position, x2: state.bounds.maxX, y2: guide.position };
    const { along } = drawingGuideLine(guide), center = projectToDrawingGuide(guide, state.bounds.center);
    const reach = Math.hypot(state.bounds.w, state.bounds.h) / 2;
    return { x1: center.x - reach * along.x, y1: center.y - reach * along.y, x2: center.x + reach * along.x, y2: center.y + reach * along.y };
  };
  const guideName = (guide: DrawingGuide) => guide.axis === 'angle' ? `${t('angled')} · ${Number(guide.angle.toFixed(2))}°`
    : `${t(guide.axis === 'x' ? 'vertical' : 'horizontal')} · ${Number(guidePositionToUnit(guide.axis, guide.position, state.settings).toFixed(state.settings?.precision ?? 2))} ${state.settings?.unit ?? 'px'}`;
  const preview = state.preview;
  function previewLabel(geometry: DrawingGuideGeometry) {
    const precision = state.settings?.precision ?? 2, unit = state.settings?.unit ?? 'px';
    const format = (value: number) => String(Number(value.toFixed(precision)));
    if (geometry.axis !== 'angle') {
      return `${geometry.axis.toUpperCase()} ${format(guidePositionToUnit(geometry.axis, geometry.position, state.settings))} ${unit}`;
    }
    const pivot = state.settings ? canvasPointToCad(geometry.pivot, state.settings) : geometry.pivot;
    return `${format(geometry.angle)}° · X ${format(pivot.x)} / Y ${format(pivot.y)} ${unit}`;
  }
  const visibleGuides = state.guides.visible ? state.guides.guides.filter(guide => guide.visible) : [];
  const selectedGuide = visibleGuides.find(guide => guide.id === state.selected && !guide.locked);
  const selectedPose = selectedGuide && drawingGuideRotationPose(selectedGuide,
    rotation?.id === selectedGuide.id && rotation.revision === state.revision ? rotation.pivot : undefined);
  return <>
    <svg width={1} height={1} className="drawing-guide-overlay" data-testid="drawing-guide-overlay" data-page={state.pageId} aria-hidden="true">
      {state.draft?.first && !state.readonly && state.draft.page === state.pageId && state.draft.revision === state.revision &&
        (!state.draft.reference || state.draft.reference.guide.id === state.selected) && <g data-testid="two-point-guide-preview">
        {state.draft.geometry && <line {...lineProps(state.draft.geometry)} className="drawing-guide-preview"
          strokeWidth={2 * scale} strokeDasharray={`${6 * scale} ${3 * scale}`}/>}
        {state.draft.geometry && <text data-testid="two-point-guide-angle" x={state.draft.first.x + 10 * scale} y={state.draft.first.y + 18 * scale}
          fontSize={12 * scale} strokeWidth={3 * scale} className="rf-cv-label drawing-guide-target-label">{state.draft.reference && state.draft.geometry.axis !== 'angle' && `${state.draft.geometry.axis === 'x' ? 270 : 0}° · `}{previewLabel(state.draft.geometry)}</text>}
        <circle cx={state.draft.first.x} cy={state.draft.first.y} r={4 * scale} className="drawing-guide-target" strokeWidth={1.5 * scale}/>
      </g>}
      {visibleGuides.map(guide => <g key={guide.id} data-guide-id={guide.id} data-guide-axis={guide.axis} data-guide-position={guide.position}
        data-guide-angle={guide.angle} data-guide-locked={state.guides.locked || guide.locked}>
        <line {...lineProps(guide)} className={`drawing-guide-line${state.selected === guide.id ? ' is-selected' : ''}`}
          strokeWidth={(state.selected === guide.id ? 2 : 1) * scale} strokeDasharray={`${5 * scale} ${4 * scale}`} />
      </g>)}
      {state.preview?.valid && !state.preview.outside && <line {...lineProps(state.preview)} className="drawing-guide-preview"
        data-testid="drawing-guide-preview" strokeWidth={2 * scale} strokeDasharray={`${6 * scale} ${3 * scale}`} />}
      {preview?.valid && !preview.outside && <text data-testid="drawing-guide-readout"
        x={preview.pointer.x + (preview.pointer.x > state.bounds.center.x ? -12 : 12) * scale}
        y={preview.pointer.y + (preview.pointer.y > state.bounds.maxY - 30 * scale ? -26 : 24) * scale}
        textAnchor={preview.pointer.x > state.bounds.center.x ? 'end' : 'start'} fontSize={12 * scale} strokeWidth={3 * scale}
        className="rf-cv-label drawing-guide-target-label">{preview.copying ? '+ ' : ''}{previewLabel(preview)}</text>}
      {state.pickSnap?.guides.map(guide => <line key={guide.id} {...lineProps(guide)} className="drawing-guide-snap"
        data-testid="drawing-pick-guide-snap" data-guide-snap-id={guide.id} data-guide-axis={guide.axis}
        data-guide-anchor={guide.anchor} strokeWidth={2.5 * scale} />)}
      {state.pickSnap?.page && <circle cx={state.pickSnap.page.point.x} cy={state.pickSnap.page.point.y}
        r={5 * scale} fill="none" className="drawing-guide-snap" strokeWidth={2 * scale}
        data-testid="drawing-pick-page-snap" data-page-snap-target={state.pickSnap.page.target} />}
      {[
        { id: 'drawing-guide-object-snap', snap: state.preview?.valid && !state.preview.outside ? state.preview.snap : undefined },
        { id: 'drawing-pick-grab-point', snap: state.grab },
        { id: 'drawing-pick-grid-snap', snap: state.pickSnap?.feature?.kind === 'grid' ? state.pickSnap.feature : undefined },
        { id: 'drawing-pick-object-snap', snap: state.pickSnap?.object },
      ].map(({ id, snap }) => snap && <g key={id} data-testid={id} data-snap-kind={snap.kind}>
        <circle cx={snap.point.x} cy={snap.point.y} r={4 * scale} className="drawing-guide-target" strokeWidth={1.5 * scale} />
        <text x={snap.point.x + 9 * scale} y={snap.point.y - 9 * scale} fontSize={12 * scale} strokeWidth={3 * scale}
          className="rf-cv-label drawing-guide-target-label">{snapText(snap.kind)}</text>
      </g>)}
    </svg>
    {/* Hit bands sit below the real shape DOM: form fields and embedded media
        must receive their own pointer events where a guideline crosses them. */}
    <svg width={1} height={1} className="drawing-guide-controls" data-testid="drawing-guide-controls"
      onKeyDownCapture={guardGuideControlKey} onKeyUpCapture={guardGuideControlKey}>
    {state.canEdit && visibleGuides.filter(guide => !guide.locked).map(guide => {
      const selected = state.selected === guide.id;
      return <line key={guide.id} {...lineProps(guide)} strokeWidth={16 * scale} className={`drawing-guide-hit is-${guide.axis}`}
          data-drawing-guide-control={guide.id} role="button" tabIndex={selected ? 0 : -1} aria-label={guideName(guide)}
          onPointerDown={event => {
            if (beginDrawingGuideDrag(editor, { axis: guide.axis, guideId: guide.id }, event.nativeEvent, event.currentTarget)) {
              event.preventDefault(); event.stopPropagation(); event.currentTarget.focus();
            }
          }}
          onDoubleClick={event => {
            if (event.button !== 0 || !canDragDrawingGuide(editor) || !selected || guide.axis === 'angle') return;
            event.preventDefault(); event.stopPropagation();
            setRotation({ id: guide.id, revision: state.revision, pivot: editor.screenToPage({ x: event.clientX, y: event.clientY }) });
          }}
          onContextMenu={event => { event.preventDefault(); event.stopPropagation(); selectDrawingGuide(editor, guide.id); requestDrawingUi(editor, { kind: 'panel', action: 'guides' }); }}
          onKeyDown={event => handleGuideKey(editor, guide.id, event)}>
          <title>{`${guideName(guide)}. ${t('dragHelp')}`}</title>
        </line>;
    })}
    {state.canEdit && selectedGuide && selectedPose && (() => {
      const pose = state.preview?.guideId === selectedGuide.id && state.preview.axis === 'angle' && state.preview.valid && !state.preview.outside ? state.preview : selectedPose;
      const { along } = drawingGuideLine(pose);
      return (['pivot', 'rotate'] as const).map(mode => {
        const offset = mode === 'rotate' ? 64 * scale : 0;
        return <circle key={mode} cx={pose.pivot.x + along.x * offset} cy={pose.pivot.y + along.y * offset}
          r={5 * scale} strokeWidth={1.5 * scale} className={`drawing-guide-handle is-${mode}`} data-testid={`drawing-guide-${mode}-handle`}
          onPointerDown={event => {
            if (beginDrawingGuideDrag(editor, { axis: selectedGuide.axis, guideId: selectedGuide.id, mode, pivot: selectedPose.pivot }, event.nativeEvent, event.currentTarget)) {
              event.preventDefault(); event.stopPropagation();
            }
          }}><title>{t(mode === 'pivot' ? 'pivotHandle' : 'rotateHandle')}</title></circle>;
      });
    })()}
    </svg>
  </>;
}
