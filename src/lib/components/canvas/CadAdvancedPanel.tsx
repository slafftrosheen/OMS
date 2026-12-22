import { editingBSpline } from './cad-bspline-edit';
import { useNodeArrangeText } from './node-arrange-copy';
import { DrawingPrintInkPanel } from './DrawingPrintInkPanel';
import {ParametricShapePanel} from './ParametricShapePanel';
import {RectangleShapePanel} from './RectangleShapePanel';
import {OutlinePenPanel} from './OutlinePenPanel';
import {OutlineToObjectPanel} from './OutlineToObjectPanel';
import {CadNodeArrangePanel} from './CadNodeArrangePanel';
import {CadNodeReducePanel} from './CadNodeReducePanel';
import {DrawingPreflightPanel} from './DrawingPreflightPanel';
import type { PreflightDxfScope } from './drawing-preflight';
import {drawingFontErrorLabel, useDrawingFontText, type DrawingFontLabel} from './font-copy';
import {readDrawingFonts, uploadDrawingFont, MAX_DRAWING_FONT_BYTES, MAX_DRAWING_FONTS_BYTES, MAX_DRAWING_FONTS} from './drawing-fonts';
import { CdrSourceFiles } from './CdrSourceFiles';
import { RasterTrace, VectorImport, VectorExport, CornerControls, VectorPaintControls, EllipseSegmentControls } from './CadVectorPanel';
import React, { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useEditor, useValue, type Editor, type TLTextShape } from '@tldraw/tldraw';
import { captureToolkitControls } from './toolkit-controls';
import { drawingObjectName } from './drawing-operations';
import { cadCompoundFeedback, useCadAdvancedText, type CadAdvancedLabel } from './cad-advanced-copy';
import { DEFAULT_CAD_SETTINGS, unitMm, writeCadSettings, type CadPoint, type CadSettings, type CadUnit } from './cad-settings';
import { segmentLength as measureSegment, SEGMENT_LENGTH_TOLERANCE_MM, type SegmentDivision } from './cad-segment-division';
import { CAD_CURVE_NODE_LIMIT, curveBounds, curvePathData, type CadBezierNode } from './cad-curves';
import { applyCadPlan, cadRevision, type CadPlan } from './cad-plans';
import { getCadCurveSelection, updateCadCurveNode, splitCadCurveSegment, divideCadCurveSegment, deleteCadCurveNode, setCadCurveClosed, convertSelectionToCurves, getCadCurveConversionIssue, reverseCadContour, setCadContourStart, breakCadCurveAtNode, setCadSegmentKind, setCadStraightSegment } from './cad-editing';
import { getSelectedCadNodes, selectCadNode, setCadNodeEditing } from './cad-node-selection';
import { CadJoinBatchPanel } from './CadJoinBatchPanel';
import { prepareCadJoin, type CadJoinOptions, type CadJoinPlan } from './cad-join';
import { drawnKnifeReview } from './CadKnifeTool';
import { isKnifeTarget, prepareCadKnife, type CadKnifePlan } from './cad-knife';
import { applyCadCompound } from './cad-compound';
import { contourSpacingMm, MAX_CONTOUR_STEPS, type ContourSeriesOptions } from './cad-contour-series';
import { MAX_BLEND_STEPS, type BlendOptions } from './cad-blend';
import { validVectorPaint } from './cad-paint';
import { isShapingDifference, isShapingOperation, prepareCadShaping, shapingOperations, type CadShapingOptions, type ShapingOperation } from './cad-shaping';
import { decodeDxfAsync, dxfContainsText } from './cad-dxf-decode';
import { NativeCdrExportPanel } from './NativeCdrExportPanel';
import { isTextGuideShape } from './cad-text-guide';
import { prepareCadText, getCadFont, isCadTextSingleLine, DEFAULT_TEXT_LAYOUT, type CadTextLayout, type CadTextPlan } from './cad-text';
import { planDxfImport, readCadDxfAsync, type CadImportPlan, type DxfDrawing } from './cad-import';
import { readProductionLayers } from './cad-production-layers';
import { drawingFileKind, DXF_FILE_ACCEPT } from './drawing-file-types';
import type { DrawingImportQueue, QueuedImportControls } from './drawing-ui-requests';
import { useDrawingText } from './drawing-copy';

export type CadFocusRequest = { section: 'nodes' | 'convert' | 'lettering' | 'fitTextPath' | 'document' | 'pageSetup' | 'files' | 'importDxf' | 'exportDxf' | 'exportCdr' | 'importVector' | 'publishPdf' | 'printSeparations' | 'shaping' | ShapingOperation | 'join' | 'joinBatch' | 'knife' | 'corners' | 'trace' | 'paint' | 'printInks' | 'gradientFill' | 'ellipse' | 'polygon' | 'blockArrow' | 'spiral' | 'rectangle' | 'outline' | 'outlineColor' | 'outlineObject' | 'nodeArrange' | 'nodeReduce' | 'preflight'; sequence: number; file?: File; dropPoint?: { x: number; y: number } };
export type CadTask = 'draw' | 'edit' | 'paint' | 'document' | 'files' | 'trace' | 'preflight';
type SharedProps = { settings: CadSettings | null; revision: string; disabled: boolean };
type Review<T extends CadPlan = CadPlan> = { plan: T; inputKey: string };
const FILE_LIMIT = 8 * 1024 * 1024;
const number = (value: string) => value.trim() ? Number(value) : NaN;
const format = (value: number) => Number(value.toFixed(4)).toString();
const nodeFields = ['x', 'y', 'inX', 'inY', 'outX', 'outY'] as const;
function protectedSelection(editor: Editor) {
  return [...editor.getShapeAndDescendantIds([...editor.getSelectedShapeIds()])].some(id => ['order-details', 'order-address', 'profile-7st'].includes(editor.getShape(id)?.type ?? ''));
}
function canChange(editor: Editor, selection = true) {
  const controls = captureToolkitControls(editor);
  return !controls.readOnly && (!selection || controls.canEditSelection && !protectedSelection(editor));
}
function errorLabel(error: unknown, fallback: CadAdvancedLabel = 'failed'): CadAdvancedLabel {
  const code = (error as { code?: string })?.code ?? (error as Error)?.message;
  if (code === 'no-overlap') return 'simplifyNone';
  if (code === 'series-spacing') return 'seriesSpacingError';
  if (code === 'series-open') return 'seriesOpenError';
  if (code === 'series-limit') return 'seriesLimit';
  if (code === 'blend-style') return 'blendStyle';
  if (code === 'blend-pair') return 'blendHelp';
  if (code === 'blend-coincident') return 'blendCoincident';
  if (code === 'tangent-sources') return 'tangentHelp';
  if (code === 'tangent-empty') return 'tangentEmpty';
  return ({ 'spline-fit-only': 'splineFitOnly', 'spline-fit-points': 'splineFitPoints', 'spline-discontinuous': 'splineDiscontinuous', 'spline-control-points': 'splineControlPoints', 'spline-count': 'splineCount', 'spline-knots': 'splineKnots', 'spline-weights': 'splineWeights', 'spline-degree': 'splineDegree', 'spline-closure': 'splineClosure', 'spline-limit': 'splineLimit', 'join-selection': 'joinHelp', 'join-gap': 'joinGapError', 'arc-text-fit': 'arcTextFit', 'arc-text-advance': 'arcTextAdvance', 'arc-text-line': 'arcTextLine', 'arc-text-layout': 'unsupportedFont', 'guide-selection': 'guideSelection', 'guide-source': 'guideSource', 'guide-fit': 'guideTextFit', 'guide-tangent': 'guideTextTangent', 'guide-limit': 'guideTextLimit', 'guide-layout': 'unsupportedFont', 'fill-rule': 'compoundFailed', 'midline-pair': 'midlineHelp', 'offset-open': 'offsetOpenHelp', 'offset-collapse': 'offsetCollapse', 'mixed-parents': 'mixedParents', 'mixed-clips': 'mixedClips', 'conversion-native-style': 'convertNativeStyle', empty: 'empty', readonly: 'blocked', locked: 'blocked', font: 'invalidFont', 'missing-glyph': 'unsupportedFont', unit: 'unitRequired', format: 'invalidDxf', unsupported: 'unsupported', stale: 'stale', geometry: 'invalid', selection: 'selectionHelp', open: 'selectionHelp', limit: 'limit', capacity: 'limit', bound: 'bound' } as Record<string, CadAdvancedLabel>)[code ?? ''] ?? fallback;
}
function warningLabel(code: string): CadAdvancedLabel {
  if (code === 'import-fit-spline-reconstructed') return 'importFitSplineReconstructed';
  if (code === 'series-topology') return 'seriesTopology';
  if (code === 'knife-dash') return 'knifeDash';
  if (code === 'knife-shared-edge') return 'knifeSharedEdge';
  return ({ 'join-arc-approximation': 'joinApproximation', 'reference-appearance': 'referenceAppearance', 'arc-text-review': 'arcTextReview', 'guide-text-review': 'guideTextReview', 'curves-approximated': 'approximated', 'midline-sampled': 'midlineSampled', 'midline-fitted': 'midlineFitted', 'curves-retained': 'curvesRetained', 'import-curves-approximated': 'importApproximation', 'import-font-substitution':'importFontSubstitution', 'import-3d-projection':'import3dProjection', 'import-conic-edge-on':'importConicEdgeOn', 'import-elevation': 'importElevation', 'import-dimension': 'importDimension', 'import-hatch-boundary': 'importHatchBoundary', 'sources-overlap': 'sourcesOverlap', 'text-layout-review': 'textLayoutReview', 'font-outline-only': 'fontOutlineOnly' } as Record<string, CadAdvancedLabel>)[code] ?? 'unrecognizedWarning';
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="drawing-cad-field"><span>{label}</span>{children}</label>;
}
function Message({ value, error = false, id }: { value: CadAdvancedLabel | ''; error?: boolean; id?: string }) {
  const { label } = useCadAdvancedText();
  return value ? <p id={id} className={`drawing-help drawing-cad-message${error ? ' is-error' : ''}`} role={error ? 'alert' : 'status'}>{label(value)}</p> : null;
}
function useUnitDraft(settings: CadSettings | null, initial: Record<string, string>) {
  const [values, setValues] = useState(initial);
  const previousUnit = useRef(settings?.unit ?? 'mm');
  useEffect(() => {
    const unit = settings?.unit ?? 'mm'; const factor = unitMm(previousUnit.current) / unitMm(unit);
    previousUnit.current = unit;
    if (factor !== 1) setValues(current => Object.fromEntries(Object.entries(current).map(([key, value]) => [key, Number.isFinite(number(value)) ? String(Number((number(value) * factor).toPrecision(14))) : value])));
  }, [settings?.unit]);
  return [values, setValues] as const;
}
function useFocusSection(ref: React.RefObject<HTMLDetailsElement>, active: boolean, sequence?: number) {
  const consumed = useRef<number>();
  useEffect(() => {
    if (sequence === consumed.current || !active || !ref.current) return;
    consumed.current = sequence;
    ref.current.open = true;
    ref.current.querySelector<HTMLElement>('summary')?.focus();
    ref.current.scrollIntoView({ block: 'nearest' });
  }, [active, sequence]);
}

/** Shared advanced CAD controls for the order and idea workspace docker. */
export function CadAdvancedPanel({ settings, focusRequest, task, onOpenDxf, importQueue, joinRequest, onReviewJoin }: {
  settings: CadSettings | null; focusRequest?: CadFocusRequest; task: CadTask; onOpenDxf?: (scope: PreflightDxfScope) => void;
  joinRequest?: { toleranceMm: number }; onReviewJoin?: (toleranceMm: number) => void;
  importQueue?: DrawingImportQueue;
}) {
  const editor = useEditor();
  const { label } = useCadAdvancedText();
  const { label: drawingLabel } = useDrawingText();
  const state = useValue('advanced cad permissions', () => ({ controls: captureToolkitControls(editor), protected: protectedSelection(editor), text: editor.getOnlySelectedShape()?.type === 'text' }), [editor]);
  const revision = useValue('advanced cad revision', () => cadRevision(editor), [editor]);
  const entries = importQueue?.entries ?? [];
  const activeImport = entries[0];
  const queuedDxf = activeImport && drawingFileKind(activeImport.file) === 'dxf';
  const queued = activeImport && importQueue ? {
    skipLabel: drawingLabel('skipQueuedDrawing'),
    finish: (imported: boolean) => importQueue.finish(activeImport.sequence, imported),
  } : undefined;
  const [cornerFocus, setCornerFocus] = useState(0);
  const disabled = !state.controls.canEditSelection || state.protected;
  const requestedShaping = isShapingOperation(focusRequest?.section) ? focusRequest.section : undefined;
  return <>
    {!settings && task !== 'paint' && <Message value="settingsRequired" />}
    {task !== 'preflight' && (state.controls.readOnly || state.controls.selectionLocked || state.protected) && <Message value="blocked" />}
    <div hidden={task !== 'paint'}>
    <VectorPaintControls settings={settings} revision={revision} disabled={disabled} focusSequence={task === 'paint' && focusRequest?.section === 'paint' ? focusRequest.sequence : undefined}
      gradientFocusSequence={task === 'paint' && focusRequest?.section === 'gradientFill' ? focusRequest.sequence : undefined} />
    {task === 'paint' && <DrawingPrintInkPanel disabled={disabled} focusSequence={focusRequest?.section === 'printInks' ? focusRequest.sequence : undefined}/>}
    <OutlinePenPanel settings={settings} revision={revision} disabled={disabled} focusSequence={task === 'paint' && (focusRequest?.section === 'outline' || focusRequest?.section === 'outlineColor') ? focusRequest.sequence : undefined}
      focusColor={focusRequest?.section === 'outlineColor'} />
    <OutlineToObjectPanel settings={settings} revision={revision} disabled={disabled} focusSequence={task === 'paint' && focusRequest?.section === 'outlineObject' ? focusRequest.sequence : undefined} />
    </div><div hidden={task !== 'edit'}>
    <CadNodeArrangePanel settings={settings} disabled={disabled} focusSequence={task === 'edit' && focusRequest?.section === 'nodeArrange' ? focusRequest.sequence : undefined} />
    <CadNodeReducePanel settings={settings} revision={revision} disabled={disabled} focusSequence={task === 'edit' && focusRequest?.section === 'nodeReduce' ? focusRequest.sequence : undefined} />
    <CornerControls settings={settings} revision={revision} disabled={disabled} focusSequence={cornerFocus || undefined}
      menuFocusSequence={task === 'edit' && focusRequest?.section === 'corners' ? focusRequest.sequence : undefined} />
    <CompoundControls disabled={disabled || !settings} settings={settings} />
    <CurveNodes settings={settings} revision={revision} disabled={disabled} focus={task === 'edit' && (focusRequest?.section === 'nodes' || focusRequest?.section === 'convert' && !state.text)} sequence={focusRequest?.sequence} onCorner={() => setCornerFocus(value => value + 1)} />
    <JoinCurves settings={settings} revision={revision} disabled={disabled} focus={task === 'edit' && focusRequest?.section === 'join'} sequence={focusRequest?.sequence} />
    <CadJoinBatchPanel settings={settings} revision={revision} disabled={disabled} gapRequest={joinRequest}
      focusSequence={task === 'edit' && focusRequest?.section === 'joinBatch' ? focusRequest.sequence : undefined} />
    <KnifeCurves settings={settings} revision={revision} disabled={disabled} focus={task === 'edit' && focusRequest?.section === 'knife'} sequence={focusRequest?.sequence} />
    <Shaping settings={settings} revision={revision} disabled={disabled} focus={task === 'edit' && (focusRequest?.section === 'shaping' || !!requestedShaping)} sequence={focusRequest?.sequence}
      requestedOperation={task === 'edit' ? requestedShaping : undefined} />
    </div><div hidden={task !== 'draw'}>
    <RectangleShapePanel settings={settings} revision={revision} disabled={state.controls.readOnly} focusSequence={task === 'draw' && focusRequest?.section === 'rectangle' ? focusRequest.sequence : undefined} />
    <EllipseSegmentControls settings={settings} revision={revision} disabled={state.controls.readOnly} focusSequence={task === 'draw' && focusRequest?.section === 'ellipse' ? focusRequest.sequence : undefined} />
    <ParametricShapePanel settings={settings} revision={revision} disabled={state.controls.readOnly}
      focusArrow={focusRequest?.section === 'blockArrow'} focusSpiral={focusRequest?.section === 'spiral'}
      focusSequence={task === 'draw' && (focusRequest?.section === 'polygon' || focusRequest?.section === 'blockArrow' || focusRequest?.section === 'spiral') ? focusRequest.sequence : undefined} />
    <TextOutlines settings={settings} revision={revision} disabled={state.controls.readOnly} focus={task === 'draw' && (focusRequest?.section === 'lettering' || focusRequest?.section === 'fitTextPath' || focusRequest?.section === 'convert' && state.text)} requestedMode={focusRequest?.section === 'lettering' ? 'new' : focusRequest?.section === 'fitTextPath' ? 'fitPath' : 'selected'} sequence={focusRequest?.sequence} />
    </div><div hidden={task !== 'files'}>
    {!settings && !state.controls.readOnly && <button type="button" onClick={() => writeCadSettings(editor, DEFAULT_CAD_SETTINGS)}>{label('enableImportUnits')}</button>}
    {activeImport && <section className="drawing-import-queue" data-testid="drawing-import-queue" aria-label={drawingLabel('drawingImportQueue')}>
      <p role="status">{drawingLabel('drawingImportQueue')} · {entries.length}</p>
      {entries.length > 1 && <details><summary>{drawingLabel('waitingDrawings')}</summary><ol>
        {entries.slice(1).map(entry => <li key={entry.sequence}>{entry.file.name}</li>)}
      </ol></details>}
    </section>}
    {!queuedDxf && <VectorImport settings={settings} revision={revision} disabled={state.controls.readOnly}
      key={activeImport?.sequence ?? 'vector-picker'} queued={queued}
      focusRequest={task === 'files' ? activeImport ?? (focusRequest?.section === 'importVector' ? focusRequest : undefined) : undefined} />}
    <NativeCdrExportPanel settings={settings} revision={revision}
      focus={task === 'files' && focusRequest?.section === 'exportCdr' ? focusRequest.sequence : undefined} />
    {task === 'files' && <CdrSourceFiles />}
    <VectorExport settings={settings} revision={revision} disabled={state.controls.readOnly}
      separations={focusRequest?.section === 'printSeparations'}
      focusSequence={task === 'files' && (focusRequest?.section === 'publishPdf' || focusRequest?.section === 'printSeparations') ? focusRequest.sequence : undefined} />
    {(!activeImport || queuedDxf) && <DxfImport settings={settings} revision={revision} disabled={state.controls.readOnly}
      key={activeImport?.sequence ?? 'dxf-picker'} queued={queued}
      focusRequest={task === 'files' ? activeImport ?? (focusRequest?.section === 'importDxf' ? focusRequest : undefined) : undefined} />}
    </div><div hidden={task !== 'trace'}><RasterTrace settings={settings} revision={revision} disabled={state.controls.readOnly} /></div>
    <div hidden={task !== 'preflight'}><DrawingPreflightPanel settings={settings} onOpenDxf={onOpenDxf} onReviewJoin={onReviewJoin} active={task === 'preflight'} focusSequence={task === 'preflight' && focusRequest?.section === 'preflight' ? focusRequest.sequence : undefined}/></div>
  </>;
}

function CompoundControls({ settings, disabled }: { settings: CadSettings | null; disabled: boolean }) {
  const editor = useEditor(); const { label } = useCadAdvancedText();
  const [feedback, setFeedback] = useState<{ label: CadAdvancedLabel; error: boolean }>();
  return <section className="drawing-cad-section" aria-label={label('compound')}>
    <div className="drawing-cad-actions">{(['combine', 'breakApart'] as const).map(operation =>
      <button key={operation} type="button" disabled={disabled} data-testid={`drawing-cad-${operation}`}
        onClick={() => {
          let code: string | undefined;
          const applied = !!settings && applyCadCompound(editor, settings, operation, issue => { code = issue; });
          setFeedback(applied && !code ? undefined : { label: cadCompoundFeedback(code), error: !applied });
        }}>{label(operation)}</button>)}</div>
    <p className="drawing-help">{label('compoundHelp')}</p>
    {feedback && <Message value={feedback.label} error={feedback.error} />}
  </section>;
}

function PlanReview({ review, inputKey, revision, disabled, onApplied, blocked = false, markers, piece, children }: {
  review: Review; inputKey: string; revision: string; disabled: boolean; onApplied: (success: boolean) => void; blocked?: boolean; markers?: readonly CadPoint[]; piece?: string; children?: ReactNode;
}) {
  const editor = useEditor(); const { label } = useCadAdvancedText();
  const plan = review.plan; const stale = plan.revision !== revision || review.inputKey !== inputKey;
  const context = plan.reviewContext ?? [];
  const bounds = curveBounds([...plan.contours, ...context]);
  const padding = Math.max(bounds.w, bounds.h, 1) * 0.06;
  const closed = plan.contours.filter(contour => contour.closed).length;
  const hasGeometry = plan.contours.length > 0;
  const inspected = !stale && piece ? plan.reviewPieces?.find(item => item.id === piece) : undefined;
  const path = hasGeometry ? curvePathData(inspected?.contours ?? plan.contours) : '';
  return <div className="drawing-cad-report drawing-cad-plan" data-testid="drawing-cad-plan">
    <p className="drawing-cad-preview-title">{label('result')}</p>
    {hasGeometry && <svg className="drawing-cad-preview" role="img" aria-label={label('result')} viewBox={`${bounds.x - padding} ${bounds.y - padding} ${Math.max(bounds.w, 0.001) + padding * 2} ${Math.max(bounds.h, 0.001) + padding * 2}`}>
      {context.length > 0 && <path d={curvePathData(context)} className="drawing-cad-preview-context"
        data-testid="drawing-cad-source-preview" vectorEffect="non-scaling-stroke" />}
      <path d={path} className={!context.length && closed === plan.contours.length ? 'is-closed' : undefined}
        data-inspected-source={inspected?.id} fillRule={inspected?.fillRule ?? plan.fillRule ?? 'evenodd'}
        style={inspected ? { fill: 'var(--brand)', fillOpacity: .18, stroke: 'var(--brand)' } : undefined}
        vectorEffect="non-scaling-stroke" />
      {markers?.map((point, index) => <circle key={index} cx={point.x} cy={point.y} r={padding / 4}
        fill="var(--bg-1)" stroke="var(--ink-primary)" vectorEffect="non-scaling-stroke" />)}
    </svg>}
    {context.length > 0 && <p className="drawing-help">{label('sourcePreviewLegend')}</p>}
    <dl className="drawing-cad-values">
      <dt>{label('contours')}</dt><dd>{plan.contours.length}</dd>
      <dt>{label('closedContours')}</dt><dd>{closed}</dd>
      <dt>{label('openContours')}</dt><dd>{plan.contours.length - closed}</dd>
      <dt>{label('nodeCount')}</dt><dd>{plan.contours.reduce((sum, contour) => sum + contour.nodes.length, 0)}</dd>
      <dt>{label('bounds')}</dt><dd>{format(plan.widthMm)} × {format(plan.heightMm)}</dd>
      <dt>{label('removed')}</dt><dd>{plan.removeIds.length}</dd>
    </dl>
    {!!plan.warnings.length && <ul className="drawing-cad-warnings" aria-label={label('warning')}>{plan.warnings.map((warning, index) => <li key={`${warning}-${index}`}>{label(warningLabel(warning))}</li>)}</ul>}
    {children}
    {stale && <Message value="stale" error />}
    {!hasGeometry && <Message value="empty" error />}
    <button type="button" data-testid="drawing-cad-apply-plan" disabled={disabled || blocked || stale || !hasGeometry} onClick={() => {
      if (disabled || blocked || stale || !hasGeometry || !canChange(editor, plan.sourceIds.length > 0) || cadRevision(editor) !== plan.revision) { onApplied(false); return; }
      onApplied(applyCadPlan(editor, plan));
    }}>{label('apply')}</button>
  </div>;
}

function CurveNodes({ settings, disabled, focus, sequence, onCorner }: SharedProps & { focus: boolean; sequence?: number; onCorner: () => void }) {
  const editor = useEditor(); const { label } = useCadAdvancedText();
  const splineText = useNodeArrangeText();
  const splineEditing = useValue('F10 inspector control polygon mode', () => !!editingBSpline(editor), [editor]);
  const section = useRef<HTMLDetailsElement>(null); useFocusSection(section, focus, sequence);
  const selected = useValue('advanced curve nodes', () => settings ? getCadCurveSelection(editor, settings) : null, [editor, settings]);
  const conversionIssue = useValue('advanced curve conversion availability', () => getCadCurveConversionIssue(editor), [editor]);
  const activeNode = useValue('CAD node inspection', () => getSelectedCadNodes(editor).at(-1), [editor]);
  const contourIndex = activeNode?.contourIndex ?? 0, nodeIndex = activeNode?.nodeIndex ?? 0;
  const setNodeIndex = (index: number) => selectCadNode(editor, contourIndex, index);
  const [values, setValues] = useState<Record<(typeof nodeFields)[number], string>>({ x: '', y: '', inX: '', inY: '', outX: '', outY: '' });
  const [mode, setMode] = useState<CadBezierNode['mode']>('corner'); const [message, setMessage] = useState<CadAdvancedLabel | ''>('');
  const [failed, setFailed] = useState(false); const errorId = useId();
  const [segmentLength, setSegmentLength] = useState(''); const [segmentAngle, setSegmentAngle] = useState('');
  const [division, setDivision] = useState<'parameter' | SegmentDivision>('parameter');
  const [splitPosition, setSplitPosition] = useState('50');
  const [parts, setParts] = useState('2');
  const [distance, setDistance] = useUnitDraft(settings, { amount: '' });
  const unit = settings?.unit ?? 'mm';
  const contour = selected?.contours[Math.min(contourIndex, selected.contours.length - 1)];
  const node = contour?.nodes[Math.min(nodeIndex, contour.nodes.length - 1)];
  const signature = JSON.stringify([selected?.id, contourIndex, nodeIndex, node, settings]);
  useEffect(() => {
    if (node) { setValues(Object.fromEntries(nodeFields.map(key => [key, String(Number(node[key].toPrecision(14)))])) as typeof values); setMode(node.mode); }
  }, [signature]);
  const valid = nodeFields.every(key => Number.isFinite(number(values[key])) && Math.abs(number(values[key])) <= 1_000_000);
  function result(success: boolean, key: CadAdvancedLabel = 'updated') { setFailed(!success); setMessage(success ? key : 'failed'); }
  const hasNext = !!contour && (contour.closed || nodeIndex < contour.nodes.length - 1);
  const next = hasNext ? contour?.nodes[(nodeIndex + 1) % contour.nodes.length] : undefined;
  const isStraight = !!node && !!next && !node.outX && !node.outY && !next.inX && !next.inY;
  const segmentSignature = JSON.stringify([signature, next]);
  useEffect(() => {
    if (node && next) {
      setSegmentLength(String(Number(Math.hypot(next.x - node.x, next.y - node.y).toPrecision(14))));
      setSegmentAngle(String(Number((Math.atan2(next.y - node.y, next.x - node.x) * 180 / Math.PI).toPrecision(14))));
    }
  }, [segmentSignature]);
  const validSegment = Number.isFinite(number(segmentLength)) && number(segmentLength) > 0 &&
    Number.isFinite(number(segmentAngle)) && Math.abs(number(segmentAngle)) <= 360;
  const measured = division !== 'parameter';
  const length = React.useMemo(() => {
    if (!measured || !node || !next || !activeNode) return NaN;
    try { return measureSegment(node, next, SEGMENT_LENGTH_TOLERANCE_MM / unitMm(unit)); }
    catch { return NaN; }
  }, [node, next, measured, activeNode, unit]);
  const splitValue = division === 'parts' ? parts : measured ? distance.amount : splitPosition;
  const amount = number(splitValue);
  const capacity = CAD_CURVE_NODE_LIMIT - (selected?.contours.reduce((sum, c) => sum + c.nodes.length, 0) ?? 0);
  const margin = !isStraight ? SEGMENT_LENGTH_TOLERANCE_MM / unitMm(unit) : Number.EPSILON * Math.max(1, length) * 8;
  const validSplit = !!activeNode && capacity >= 1 && Number.isFinite(amount) && amount > 0 && (
    division === 'parameter' ? amount < 100 :
    division === 'parts' ? Number.isInteger(amount) && amount >= 2 && amount <= capacity + 1 && length / amount > margin :
    amount > margin && amount < length - margin);
  const splitLabel = division === 'parts' ? label('partCount') : measured ? `${label(division)} (${unit})` : label('splitPosition');
  const displayLength = (n: number) => `${Number(n.toFixed(Math.max(settings?.precision ?? 2, 4)))} ${unit}`;
  function applySegment() {
    if (settings && activeNode && !disabled && isStraight && validSegment && canChange(editor))
      result(setCadStraightSegment(editor, settings, contourIndex, nodeIndex, number(segmentLength), number(segmentAngle)));
  }
  function applySplit() {
    if (!settings || disabled || !hasNext || !validSplit || !canChange(editor)) return;
    const success = division === 'parameter'
      ? splitCadCurveSegment(editor, contourIndex, nodeIndex, amount / 100)
      : divideCadCurveSegment(editor, settings, contourIndex, nodeIndex, division, amount);
    if (success && division === 'parameter') setNodeIndex(nodeIndex + 1);
    result(success);
  }
  function inputEnter(event: React.KeyboardEvent, apply: () => void) {
    if (event.key === 'Enter' && (event.target as HTMLElement).tagName === 'INPUT') { event.preventDefault(); apply(); }
  }
  const canConvert = !selected && !conversionIssue;
  const conversionHelp: CadAdvancedLabel | null = conversionIssue === 'conversion-native-style' ? 'convertNativeStyle'
    : conversionIssue === 'conversion-native-label' ? 'convertNativeLabel'
    : conversionIssue === 'bound' ? 'bound' : conversionIssue === 'locked' || conversionIssue === 'readonly' ? 'blocked' : null;
  return <details ref={section} className="drawing-cad-section" data-testid="drawing-cad-nodes" onFocusCapture={() => setCadNodeEditing(editor, true)}>
    <summary>{label('nodes')}</summary>
    {splineEditing ? <p className="drawing-help">{splineText('splineInspector')}</p> : !selected || !contour || !node ? <>
      <p className="drawing-help">{label('noCurve')}</p>
      <p className="drawing-help">{label('convertHelp')}</p>
      {conversionHelp && <p id={errorId} className="drawing-help is-error" role="status">{label(conversionHelp)}</p>}
      <button type="button" aria-describedby={conversionHelp ? errorId : undefined} disabled={disabled || !settings || !canConvert} onClick={() => { if (settings && canChange(editor)) result(convertSelectionToCurves(editor, settings), 'converted'); }}>{label('convert')}</button>
    </> : <form onSubmit={event => {
      event.preventDefault(); if (!activeNode || !valid || !settings || disabled || !canChange(editor)) return;
      const next = { ...Object.fromEntries(nodeFields.map(key => [key, number(values[key])])), mode } as CadBezierNode;
      result(updateCadCurveNode(editor, settings, contourIndex, nodeIndex, next));
    }}>
      <fieldset className="drawing-cad-fields" disabled={disabled || !settings} aria-describedby={errorId}>
        <p className="drawing-help">{label('pickNodeHelp')}</p>
        <Field label={label('contour')}><select value={contourIndex} onChange={event => { selectCadNode(editor, Number(event.target.value), 0); setMessage(''); }}>
          {selected.contours.map((_, index) => <option key={index} value={index}>{index + 1}</option>)}
        </select></Field>
        <Field label={label('node')}><select value={activeNode ? nodeIndex : ''} onChange={event => { setNodeIndex(Number(event.target.value)); setMessage(''); }}>
          {!activeNode && <option disabled value="">—</option>}
          {contour.nodes.map((_, index) => <option key={index} value={index}>{index + 1}</option>)}
        </select></Field>
        {activeNode && <>
        <Field label={label('mode')}><select value={mode} onChange={event => { setMode(event.target.value as CadBezierNode['mode']); setMessage(''); }}>
          {(['corner', 'smooth', 'symmetric'] as const).map(value => <option key={value} value={value}>{label(value)}</option>)}
        </select></Field>
        {nodeFields.map(key => <Field key={key} label={`${label(key)} (${settings?.unit ?? 'mm'})`}><input type="number" step="any" required value={values[key]} aria-invalid={!Number.isFinite(number(values[key])) || Math.abs(number(values[key])) > 1_000_000} onChange={event => { setValues(current => ({ ...current, [key]: event.target.value })); setMessage(''); }} /></Field>)}
        <button type="submit" disabled={!valid}>{label('updateNode')}</button>
        <button type="button" onClick={onCorner}>{label('editNodeCorner')}</button>
        <details className="drawing-node-tools" open><summary>{label('segmentTools')}</summary>
        <div className="drawing-cad-actions">
          <button type="button" disabled={!hasNext || isStraight} onClick={() => { if (canChange(editor)) result(setCadSegmentKind(editor, contourIndex, nodeIndex, 'line')); }}>{label('toLine')}</button>
          <button type="button" disabled={!hasNext || !isStraight} onClick={() => { if (canChange(editor)) result(setCadSegmentKind(editor, contourIndex, nodeIndex, 'curve')); }}>{label('toCurve')}</button>
          <button type="button" disabled={contour.nodes.length <= 2} onClick={() => { if (canChange(editor)) { const success = deleteCadCurveNode(editor, contourIndex, nodeIndex); if (success) setNodeIndex(Math.min(nodeIndex, contour.nodes.length - 2)); result(success); } }}>{label('deleteNode')}</button>
        </div>
        {isStraight && <div className="drawing-cad-fields" onKeyDown={event => inputEnter(event, applySegment)}>
          <Field label={`${label('segmentLength')} (${settings?.unit ?? 'mm'})`}><input type="number" step="any" value={segmentLength} aria-invalid={!Number.isFinite(number(segmentLength)) || number(segmentLength) <= 0} onChange={event => { setSegmentLength(event.target.value); setMessage(''); }} /></Field>
          <Field label={`${label('segmentAngle')} (°)`}><input type="number" step="any" min={-360} max={360} value={segmentAngle} aria-invalid={!Number.isFinite(number(segmentAngle)) || Math.abs(number(segmentAngle)) > 360} onChange={event => { setSegmentAngle(event.target.value); setMessage(''); }} /></Field>
          <button type="button" disabled={!validSegment} onClick={applySegment}>{label('updateSegment')}</button>
          <p className="drawing-help">{label('segmentHelp')}</p>
        </div>}
        {hasNext && <div className="drawing-cad-fields" onKeyDown={event => inputEnter(event, applySplit)}>
          <Field label={label('divisionMethod')}><select data-testid="node-division-method" value={division} onChange={event => {
            setDivision(event.target.value as typeof division); setMessage('');
          }}>
            {(['parameter', 'fromStart', 'fromEnd', 'parts'] as const).map(method =>
              <option key={method} value={method}>{label(method)}</option>)}
          </select></Field>
          {measured && <p className="drawing-help" data-testid="node-division-length">
            {Number.isFinite(length) ? <>{label('segmentLength')} · {displayLength(length)}
              {division === 'parts' && validSplit && <> · {label('partLength')} {displayLength(length / amount)}</>}
            </> : label('failed')}
          </p>}
          <Field label={splitLabel}><input data-testid="node-division-value" type="number" step={division === 'parts' ? 1 : 'any'}
            value={splitValue} aria-invalid={!validSplit} onChange={event => {
              const value = event.target.value;
              if (division === 'parts') setParts(value);
              else if (division === 'parameter') setSplitPosition(value);
              else setDistance({ amount: value });
              setMessage('');
            }} /></Field>
          <button type="button" data-testid="node-division-apply" disabled={!validSplit} onClick={applySplit}>{label(division === 'parts' ? 'divide' : 'split')}</button>
          <p className="drawing-help">{label(measured ? 'divisionHelp' : 'splitPositionHelp')}</p>
        </div>}
        </details>
        <details className="drawing-node-tools"><summary>{label('contourTools')}</summary>
        <div className="drawing-cad-actions">
          <button type="button" disabled={!contour.closed && (nodeIndex === 0 || nodeIndex === contour.nodes.length - 1)} onClick={() => { if (canChange(editor)) result(breakCadCurveAtNode(editor, contourIndex, nodeIndex)); }}>{label('breakNode')}</button>
          <button type="button" onClick={() => { if (canChange(editor)) { result(reverseCadContour(editor, contourIndex)); setNodeIndex(0); } }}>{label('reverse')}</button>
          <button type="button" disabled={!contour.closed || nodeIndex === 0} onClick={() => { if (canChange(editor)) { result(setCadContourStart(editor, contourIndex, nodeIndex)); setNodeIndex(0); } }}>{label('startNode')}</button>
        </div>
        <p className="drawing-help">{label('breakNodeHelp')}</p>
        <p className="drawing-help">{label('directionHelp')}</p>
        <label className="drawing-cad-check"><input type="checkbox" checked={contour.closed} disabled={!contour.closed && contour.nodes.length < 2} onChange={event => { if (canChange(editor)) result(setCadCurveClosed(editor, contourIndex, event.target.checked)); }} /><span>{label('closed')}</span></label>
        </details>
        </>}
      </fieldset>
      <p id={errorId} className={`drawing-help${!valid ? ' is-error' : ''}`} role={!valid ? 'alert' : undefined}>{label(valid ? 'nodeHelp' : 'invalid')}</p>
    </form>}
    <Message value={message} error={failed} />
  </details>;
}

type OutlineMode = 'new' | 'selected' | 'fitPath';

function TextOutlines({ settings, revision, disabled, focus, requestedMode, sequence }: SharedProps & { focus: boolean; requestedMode: OutlineMode; sequence?: number }) {
  const editor = useEditor(); const { label } = useCadAdvancedText(); const fontText=useDrawingFontText();
  const [fontError,setFontError]=useState<DrawingFontLabel|null>(null);
  const fontMessage=(key:DrawingFontLabel)=>fontText(key).replace('{file}',String(MAX_DRAWING_FONT_BYTES/1024/1024)).replace('{total}',String(MAX_DRAWING_FONTS_BYTES/1024/1024)).replace('{count}',String(MAX_DRAWING_FONTS));
  const section = useRef<HTMLDetailsElement>(null); useFocusSection(section, focus, sequence);
  const [mode, setMode] = useState<OutlineMode>('new');
  const { source, guide } = useValue('outline text selection', () => {
    const selected = editor.getSelectedShapes();
    const pair = mode === 'fitPath' && selected.length === 2;
    const textShape = pair ? selected.find(shape => shape.type === 'text') : editor.getOnlySelectedShape();
    const path = pair ? selected.find(isTextGuideShape) : editor.getOnlySelectedShape();
    const editable = canChange(editor);
    return {
      source: textShape?.type === 'text' && (pair || mode !== 'fitPath')
        ? { id: textShape.id, text: (textShape as TLTextShape).props.text, editable } : null,
      guide: path && (pair || mode !== 'fitPath')
        ? { id: path.id, name: drawingObjectName(path), eligible: isTextGuideShape(path), editable } : null,
    };
  }, [editor, mode]);
  const [text, setText] = useState('');
  const [font, setFont] = useState<string>('sans');
  const documentFonts = useValue('outline document fonts', () => readDrawingFonts(editor), [editor]);
  const [fontData, setFontData] = useState<ArrayBuffer>(); const [fontName, setFontName] = useState('');
  const [values, setValues] = useUnitDraft(settings, { height: '20', x: '0', y: '0', radius: '100', guideOffset: '0', guideDistance: '0' });
  const [baseline, setBaseline] = useState<'straight' | 'arc' | 'guide'>('straight');
  const [arcAngle, setArcAngle] = useState('90'); const [arcDirection, setArcDirection] = useState<'clockwise' | 'counterclockwise'>('clockwise');
  const [guideReverse, setGuideReverse] = useState(false);
  const arcRadiusErrorId = useId(), arcAngleErrorId = useId(), arcLineErrorId = useId();
  const guideHeightErrorId = useId(), guideOffsetErrorId = useId(), guideDistanceErrorId = useId();
  const [alignment, setAlignment] = useState<CadTextLayout['align']>('start');
  const [arcAlignment, setArcAlignment] = useState<CadTextLayout['align']>('middle');
  const [guideAlignment, setGuideAlignment] = useState<CadTextLayout['align']>('middle');
  const [tracking, setTracking] = useState(String(DEFAULT_TEXT_LAYOUT.letterSpacing)), [lineHeight, setLineHeight] = useState(String(DEFAULT_TEXT_LAYOUT.lineHeight));
  const [keepSource, setKeepSource] = useState(true); const [review, setReview] = useState<Review<CadTextPlan> | null>(null);
  const [message, setMessage] = useState<CadAdvancedLabel | ''>(''); const [failed, setFailed] = useState(false); const [busy, setBusy] = useState(false);
  const request = useRef(0); const fontRequest = useRef(0); const alive = useRef(true); const fontVersion = useRef(0);
  const [fontBusy, setFontBusy] = useState(false); const consumedFocus = useRef<number>();
  const inputKey = JSON.stringify([mode, source?.id, guide?.id, text, font, fontName, fontVersion.current, values, baseline, arcAngle, arcDirection, guideReverse, alignment, arcAlignment, guideAlignment, tracking, lineHeight, keepSource, settings]);
  const currentKey = useRef(inputKey); currentKey.current = inputKey;
  useEffect(() => { alive.current = true; return () => { alive.current = false; request.current++; }; }, []);
  useEffect(() => {
    if (!focus || sequence === consumedFocus.current) return;
    consumedFocus.current = sequence;
    setMode(requestedMode);
  }, [focus, requestedMode, sequence]);
  useEffect(() => { request.current++; setBusy(false); }, [revision, inputKey]);
  const isArc = mode === 'new' && baseline === 'arc';
  const isGuide = mode === 'fitPath' || mode === 'new' && baseline === 'guide';
  const isCurved = isArc || isGuide;
  const activeAlignment = isGuide ? guideAlignment : isArc ? arcAlignment : alignment;
  const validRadius = Number.isFinite(number(values.radius)) && number(values.radius) > 0 && number(values.radius) <= 1_000_000;
  const validAngle = Number.isFinite(number(arcAngle)) && number(arcAngle) >= -360 && number(arcAngle) <= 360;
  const validHeight = Number.isFinite(number(values.height)) && number(values.height) > 0 && number(values.height) <= 1_000_000;
  const validGuideOffset = Number.isFinite(number(values.guideOffset)) && Math.abs(number(values.guideOffset)) <= 1_000_000;
  const validGuideDistance = Number.isFinite(number(values.guideDistance)) && Math.abs(number(values.guideDistance)) <= 1_000_000;
  const validLine = isCadTextSingleLine(mode === 'fitPath' ? source?.text ?? '' : text);
  const validGuide = !!(guide?.eligible && guide.editable && validLine && validGuideOffset && validGuideDistance);
  const validPosition = isGuide || ['x', 'y'].every(key => Number.isFinite(number(values[key])) && Math.abs(number(values[key])) <= 1_000_000);
  const validNewText = !!text.trim() && [...text].length <= 500 && text.split('\n').length <= 20 &&
    validHeight && validPosition && (font !== 'custom' || !!fontData) && number(tracking) >= -50 && number(tracking) <= 200 &&
    (isGuide ? validGuide : isArc ? validRadius && validAngle && validLine : number(lineHeight) >= 0.5 && number(lineHeight) <= 5);
  const valid = mode === 'new' ? validNewText : !!source?.editable &&
    (mode === 'selected' || !!source.text.trim() && [...source.text].length <= 500 && validGuide);
  async function readFont(file?: File) {
    const id = ++fontRequest.current; setFontData(undefined); setFontName(''); setReview(null); setMessage(''); setFontError(null);
    if (!file) return;
    if (file.size > MAX_DRAWING_FONT_BYTES || !/\.(ttf|otf|woff2?)$/i.test(file.name)) { setFontError(file.size > MAX_DRAWING_FONT_BYTES ? 'font-too-large' : 'font-invalid'); return; }
    setFontBusy(true);
    try {
      const uploaded = await uploadDrawingFont(editor, file);
      const data = await file.arrayBuffer();
      if (!alive.current || id !== fontRequest.current || !canChange(editor, false)) return;
      fontVersion.current++; setFontData(data); setFontName(uploaded.name); setFont(uploaded.id);
    } catch (error) { if (alive.current && id === fontRequest.current) setFontError(drawingFontErrorLabel(error)); }
    finally { if (alive.current && id === fontRequest.current) setFontBusy(false); }
  }
  async function prepare() {
    if (!settings || !valid || disabled || !canChange(editor, mode === 'selected' || isGuide)) return;
    const id = ++request.current; const key = inputKey; const before = cadRevision(editor); setBusy(true); setReview(null); setMessage('');
    try {
      const plan = await prepareCadText(editor, settings, { text, font, fontData: font === 'custom' ? fontData : undefined, height: number(values.height), x: isGuide ? 0 : number(values.x), y: isGuide ? 0 : number(values.y), keepSource, sourceId: mode !== 'new' ? source?.id : undefined, layout: { align: activeAlignment, letterSpacing: number(tracking), lineHeight: isCurved ? DEFAULT_TEXT_LAYOUT.lineHeight : number(lineHeight) }, arc: isArc ? { radius: number(values.radius), angle: number(arcAngle), direction: arcDirection } : undefined, guide: isGuide && guide ? { shapeId: guide.id, offset: number(values.guideOffset), distance: number(values.guideDistance), reverse: guideReverse } : undefined });
      if (!alive.current || id !== request.current) return;
      if (currentKey.current !== key || cadRevision(editor) !== before || !canChange(editor, mode === 'selected' || isGuide)) { setFailed(true); setMessage('stale'); return; }
      setReview({ plan, inputKey: key });
    } catch (error) { if (alive.current && id === request.current) { setFailed(true); setMessage(errorLabel(error)); } }
    finally { if (alive.current && id === request.current) setBusy(false); }
  }
  return <details ref={section} className="drawing-cad-section" data-testid="drawing-cad-text">
    <summary>{label('textOutlines')}</summary>
    <form onSubmit={event => { event.preventDefault(); void prepare(); }} aria-busy={busy || fontBusy}>
      <fieldset className="drawing-cad-fields" disabled={disabled || !settings || busy || fontBusy}>
        <Field label={label('textMode')}><select value={mode} onChange={event => { setMode(event.target.value as typeof mode); setMessage(''); }}><option value="new">{label('newText')}</option><option value="selected">{label('selectedText')}</option><option value="fitPath">{label('fitTextPath')}</option></select></Field>
        {mode === 'new' && <>
          <Field label={label('textBaseline')}><select value={baseline} onChange={event => { setBaseline(event.target.value as typeof baseline); setMessage(''); }}><option value="straight">{label('textStraight')}</option><option value="arc">{label('textArc')}</option><option value="guide">{label('textGuide')}</option></select></Field>
          {isGuide && <>{guide && <p className="drawing-help">{label('guideCurve')}: {guide.name}</p>}<p className="drawing-help">{label('guideSelection')}</p>{guide && !guide.editable && <Message value="blocked" error />}</>}
          <label className="drawing-cad-points"><span>{label('text')}</span><textarea value={text} maxLength={500} rows={3} required aria-invalid={isCurved && !validLine} aria-describedby={isCurved && !validLine ? arcLineErrorId : undefined} onChange={event => { setText(event.target.value); setMessage(''); }} /></label>
          {isCurved && !validLine && <Message id={arcLineErrorId} value="arcTextLine" error />}
          <Field label={label('font')}><select value={font} onChange={event => { setFont(event.target.value as typeof font); setMessage(''); }}>
            {(['sans', 'serif', 'mono', 'draw', 'custom'] as const).map(value => <option key={value} value={value}>{label(value)}</option>)}
            {documentFonts.map(face => <option key={face.id} value={face.id}>{face.name}</option>)}
          </select></Field>
          {font === 'custom' && <><label className="drawing-cad-points"><span>{label('fontFile')}</span><input type="file" accept=".ttf,.otf,.woff,.woff2" onChange={event => { void readFont(event.target.files?.[0]); }} /></label><p className="drawing-help">{fontMessage('limits')} {fontText('embedded')}</p></>}
          {(isGuide ? ['height'] as const : ['height', 'x', 'y'] as const).map(key => <Field key={key} label={`${label(isCurved ? key === 'height' ? 'arcTextHeight' : key === 'x' ? 'centreX' : 'centreY' : key)} (${settings?.unit ?? 'mm'})`}><input type="number" step="any" required min={key === 'height' ? 0 : undefined} max={1_000_000} value={values[key]} aria-invalid={key === 'height' ? !validHeight : !Number.isFinite(number(values[key])) || Math.abs(number(values[key])) > 1_000_000} aria-describedby={isGuide && !validHeight ? guideHeightErrorId : undefined} onChange={event => { setValues(current => ({ ...current, [key]: event.target.value })); setMessage(''); }} /></Field>)}
          {isGuide && !validHeight && <Message id={guideHeightErrorId} value="guideHeightInvalid" error />}
          {isArc && <>
            <Field label={`${label('arcRadius')} (${settings?.unit ?? 'mm'})`}><input type="number" min={0} max={1_000_000} step="any" required value={values.radius} aria-invalid={!validRadius} aria-describedby={!validRadius ? arcRadiusErrorId : undefined} onChange={event => { setValues(current => ({ ...current, radius: event.target.value })); setMessage(''); }} /></Field>
            {!validRadius && <Message id={arcRadiusErrorId} value="arcRadiusInvalid" error />}
            <Field label={`${label('arcAngle')} (°)`}><input type="number" min={-360} max={360} step="any" required value={arcAngle} aria-invalid={!validAngle} aria-describedby={!validAngle ? arcAngleErrorId : undefined} onChange={event => { setArcAngle(event.target.value); setMessage(''); }} /></Field>
            {!validAngle && <Message id={arcAngleErrorId} value="arcAngleInvalid" error />}
            <Field label={label('arcDirection')}><select value={arcDirection} onChange={event => { setArcDirection(event.target.value as typeof arcDirection); setMessage(''); }}><option value="clockwise">{label('clockwise')}</option><option value="counterclockwise">{label('counterclockwise')}</option></select></Field>
          </>}
        </>}
        {mode === 'fitPath' && <>
          <p className="drawing-help">{label('fitTextPathHelp')}</p>
          {source && guide?.eligible && <p className="drawing-help">{source.text} · {guide.name}</p>}
          {!validLine && <Message value="arcTextLine" error />}
        </>}
        {isGuide && <>
          <Field label={`${label('guideShift')} (${settings?.unit ?? 'mm'})`}><input type="number" min={-1_000_000} max={1_000_000} step="any" required value={values.guideOffset} aria-invalid={!validGuideOffset} aria-describedby={!validGuideOffset ? guideOffsetErrorId : undefined} onChange={event => { setValues(current => ({ ...current, guideOffset: event.target.value })); setMessage(''); }} /></Field>
          {!validGuideOffset && <Message id={guideOffsetErrorId} value="guideOffsetInvalid" error />}
          <Field label={`${label('guideDistance')} (${settings?.unit ?? 'mm'})`}><input type="number" min={-1_000_000} max={1_000_000} step="any" required value={values.guideDistance} aria-invalid={!validGuideDistance} aria-describedby={!validGuideDistance ? guideDistanceErrorId : undefined} onChange={event => { setValues(current => ({ ...current, guideDistance: event.target.value })); setMessage(''); }} /></Field>
          {!validGuideDistance && <Message id={guideDistanceErrorId} value="guideOffsetInvalid" error />}
          <label className="drawing-cad-check"><input type="checkbox" checked={guideReverse} onChange={event => { setGuideReverse(event.target.checked); setMessage(''); }} /><span>{label('guideReverse')}</span></label>
        </>}
        {mode !== 'selected' && <Field label={label(isGuide ? 'guidePathAlignment' : isArc ? 'arcAnchor' : 'textAlignment')}><select value={activeAlignment} onChange={event => (isGuide ? setGuideAlignment : isArc ? setArcAlignment : setAlignment)(event.target.value as CadTextLayout['align'])}>{(['start','middle','end'] as const).map(value => <option key={value} value={value}>{label(value === 'start' ? isCurved ? 'textStart' : 'textLeft' : value === 'middle' ? 'textCenter' : isCurved ? 'textEnd' : 'textRight')}</option>)}</select></Field>}
        {mode === 'new' && <>
          <Field label={label('letterSpacing')}><input type="number" min={-50} max={200} step="any" value={tracking} onChange={event => setTracking(event.target.value)}/></Field>
          {!isCurved && <Field label={label('lineSpacing')}><input type="number" min={0.5} max={5} step="any" value={lineHeight} onChange={event => setLineHeight(event.target.value)}/></Field>}
          <p className="drawing-help">{label(isGuide ? 'guideTextSpacingHelp' : isArc ? 'arcTextSpacingHelp' : 'textSpacingHelp')}</p>
        </>}
        {mode !== 'new' && <>
          {mode === 'selected' && <p className="drawing-help">{label(source?.editable ? 'selectedTextHelp' : 'noText')}</p>}
          <label className="drawing-cad-check"><input type="checkbox" checked={keepSource} onChange={event => setKeepSource(event.target.checked)} /><span>{label('keepSource')}</span></label>
        </>}
        <button type="submit" disabled={!valid}>{label('preview')}</button>
      </fieldset>
    </form>
    {mode !== 'fitPath' && <p className="drawing-help">{label(isGuide ? 'guideTextHelp' : isArc ? 'arcTextHelp' : 'textHelp')}</p>}
    {(busy || fontBusy) && <Message value="preparing" />}
    {review && <PlanReview review={review} inputKey={inputKey} revision={revision} disabled={disabled || !settings || busy || fontBusy || mode === 'selected' && !source?.editable || isGuide && (!guide?.eligible || !guide.editable)} onApplied={success => { setFailed(!success); setMessage(success ? 'applied' : 'failed'); if (success) setReview(null); }}>
      {review.plan.arcText && <dl className="drawing-cad-values"><dt>{label('arcBaselineRadius')}</dt><dd>{format(review.plan.arcText.radiusMm)}</dd><dt>{label('arcOccupiedSweep')}</dt><dd>{format(review.plan.arcText.sweepDegrees)}</dd></dl>}
      {review.plan.guideText && <dl className="drawing-cad-values" aria-label={label('guideCurve')}><dt>{label('guidePathLength')}</dt><dd>{format(review.plan.guideText.lengthMm)}</dd><dt>{label('guideTextAdvance')}</dt><dd>{format(review.plan.guideText.advanceMm)}</dd><dt>{label('guideCurve')} · {label(review.plan.guideText.closed ? 'closedContours' : 'openContours')}</dt><dd>1</dd></dl>}
    </PlanReview>}
    {fontError && <p className="drawing-help drawing-font-error" role="alert">{fontMessage(fontError)}</p>}
    <Message value={message} error={failed} />
  </details>;
}

function JoinCurves({ settings, revision, disabled, focus, sequence }: SharedProps & { focus: boolean; sequence?: number }) {
  const editor = useEditor(); const { label } = useCadAdvancedText();
  const section = useRef<HTMLDetailsElement>(null); useFocusSection(section, focus, sequence);
  const [mode, setMode] = useState<CadJoinOptions['mode']>('bridge');
  const [pairing, setPairing] = useState<CadJoinOptions['pairing']>('nearest');
  const [tolerance, setTolerance] = useState('0.01');
  const [review, setReview] = useState<Review<CadJoinPlan> | null>(null);
  const [message, setMessage] = useState<CadAdvancedLabel | ''>(''); const [failed, setFailed] = useState(false);
  const inputKey = JSON.stringify([mode, pairing, tolerance, settings]);
  const valid = mode !== 'merge' || Number.isFinite(number(tolerance)) && number(tolerance) >= 0.001 && number(tolerance) <= 1;
  return <details ref={section} className="drawing-cad-section" data-testid="drawing-cad-join">
    <summary>{label('joinCurves')}</summary><p className="drawing-help">{label('joinHelp')}</p>
    <form onSubmit={event => {
      event.preventDefault(); if (!settings || disabled || !valid || !canChange(editor)) return;
      setMessage(''); setReview(null);
      try { setReview({ plan: prepareCadJoin(editor, settings, { mode, pairing, toleranceMm: number(tolerance) }), inputKey }); }
      catch (error) { setFailed(true); setMessage(errorLabel(error)); }
    }}>
      <fieldset className="drawing-cad-fields" disabled={disabled || !settings}>
        <Field label={label('joinMode')}><select value={mode} onChange={event => setMode(event.target.value as typeof mode)}>
          <option value="bridge">{label('bridge')}</option><option value="merge">{label('merge')}</option>
        </select></Field>
        <Field label={label('pairing')}><select value={pairing} onChange={event => setPairing(event.target.value as typeof pairing)}>
          {(['nearest', 'end-start', 'start-start', 'end-end', 'start-end'] as const).map(value => <option key={value} value={value}>{label(value)}</option>)}
        </select></Field>
        {mode === 'merge' && <Field label={label('joinTolerance')}><input type="number" min="0.001" max="1" step="any" required value={tolerance} aria-invalid={!valid} onChange={event => setTolerance(event.target.value)} /></Field>}
        <p className="drawing-help">{label(mode === 'merge' ? 'joinMergeHelp' : 'joinBridgeHelp')}</p>
        <button type="submit" disabled={!valid}>{label('preview')}</button>
      </fieldset>
    </form>
    {review && <PlanReview review={review} inputKey={inputKey} revision={revision} disabled={disabled || !settings} onApplied={success => { setFailed(!success); setMessage(success ? 'applied' : 'failed'); if (success) setReview(null); }}>
      <dl className="drawing-cad-values"><dt>{label('joinGap')}</dt><dd>{format(review.plan.gapMm)}</dd><dt>{label('pairing')}</dt><dd>{label(review.plan.pairing)}</dd></dl>
    </PlanReview>}
    <Message value={message} error={failed} />
  </details>;
}

const knifeErrors: Record<string, CadAdvancedLabel> = {
  'knife-selection': 'knifeHelp', 'knife-blade': 'knifeBladeError', 'knife-target': 'knifeTargetError',
  'knife-fill': 'knifeFill', 'knife-miss': 'knifeMiss', 'knife-closed': 'knifeClosed', 'knife-overlap': 'knifeOverlap', 'knife-winding': 'knifeWinding',
};

function KnifeCurves({ settings, revision, disabled, focus, sequence }: SharedProps & { focus: boolean; sequence?: number }) {
  const editor = useEditor(); const { label } = useCadAdvancedText();
  const section = useRef<HTMLDetailsElement>(null); useFocusSection(section, focus, sequence);
  const selected = useValue('knife selection', () => editor.getSelectedShapeIds().map(id => editor.getShape(id)), [editor]);
  const drawn = useValue('Drawn blade preview', () => drawnKnifeReview(editor).get(), [editor]);
  const showingDrawn = !!drawn && selected.length === 1 && drawn.target === selected[0]?.id;
  const [swap, setSwap] = useState(false);
  const [remove, setRemove] = useState(true);
  const [review, setReview] = useState<Review<CadKnifePlan> | null>(null);
  const [message, setMessage] = useState<CadAdvancedLabel | ''>('');
  const inputKey = JSON.stringify([swap, remove, settings]);
  const target = selected[swap ? 1 : 0], blade = selected[swap ? 0 : 1];
  const ready = selected.length === 2 && !!target && !!blade && !disabled && !!settings;
  const activeReview = showingDrawn && drawn.plan ? { plan: drawn.plan, inputKey } : ready ? review : null;
  return <details ref={section} className="drawing-cad-section" data-testid="drawing-cad-knife">
    <summary>{label('knife')}</summary>
    {selected.length === 1 && isKnifeTarget(selected[0]) && <button type="button" disabled={disabled || !settings} data-testid="drawing-knife-draw"
      onClick={() => {
        if (!settings || !canChange(editor)) return;
        setMessage(''); setReview(null); setCadNodeEditing(editor, false);
        editor.complete(); editor.setCurrentTool('cad-knife'); editor.focus();
      }}>{label('knifeDraw')}</button>}
    <p className="drawing-help">{label(selected.length === 1 ? 'knifeDrawHint' : 'knifeHelp')}</p>
    <form onSubmit={event => {
      event.preventDefault();
      if (!ready || !settings || !canChange(editor)) return;
      setMessage(''); setReview(null);
      try { setReview({ plan: prepareCadKnife(editor, settings, swap, remove), inputKey }); }
      catch (error) {
        const code = (error as { code?: string })?.code ?? '';
        setMessage(knifeErrors[code] ?? errorLabel(error));
      }
    }}>
      <fieldset className="drawing-cad-fields" disabled={!ready}>
        {selected.length === 2 && target && blade && <dl className="drawing-cad-values">
          <dt>{label('knifeTarget')}</dt><dd>{drawingObjectName(target)}</dd>
          <dt>{label('knifeBlade')}</dt><dd>{drawingObjectName(blade)}</dd>
        </dl>}
        <button type="button" onClick={() => { setSwap(!swap); setMessage(''); }}>{label('knifeSwap')}</button>
        <label className="drawing-cad-check"><input type="checkbox" checked={remove} onChange={event => { setRemove(event.target.checked); setMessage(''); }} />
          <span>{label('knifeRemove')}</span></label>
        <button type="submit" data-testid="drawing-cad-knife-preview">{label('preview')}</button>
      </fieldset>
    </form>
    {activeReview && <PlanReview review={activeReview} inputKey={inputKey} revision={revision} disabled={showingDrawn ? disabled || !settings : !ready} markers={activeReview.plan.cutPoints}
      onApplied={success => { setMessage(success ? 'applied' : 'failed'); if (success) { setReview(null); drawnKnifeReview(editor).set(null); } }}>
      <dl className="drawing-cad-values">
        <dt>{label('knifeObjects')}</dt><dd>{activeReview.plan.shapes?.length}</dd>
        <dt>{label('knifeCrossings')}</dt><dd>{activeReview.plan.cutPoints.length}</dd>
      </dl>
    </PlanReview>}
    {showingDrawn && <button type="button" onClick={() => { drawnKnifeReview(editor).set(null); setMessage(''); }}>{label('knifeDiscard')}</button>}
    {showingDrawn && drawn.error && <Message value={knifeErrors[drawn.error] ?? errorLabel({ code: drawn.error })} error />}
    <Message value={message} error={message !== '' && message !== 'applied'} />
  </details>;
}

function Shaping({ settings, revision, disabled, focus, sequence, requestedOperation }: SharedProps & {
  focus: boolean; sequence?: number; requestedOperation?: ShapingOperation;
}) {
  const editor = useEditor(); const { label } = useCadAdvancedText();
  const section = useRef<HTMLDetailsElement>(null); useFocusSection(section, focus, sequence);
  const selected = useValue('shaping sources', () => [...editor.getShapeAndDescendantIds([...editor.getSelectedShapeIds()])].flatMap(id => {
    const shape = editor.getShape(id); return shape && shape.type !== 'group' ? [{ id: shape.id, name: drawingObjectName(shape) }] : [];
  }), [editor]);
  const [operation, setOperation] = useState<CadShapingOptions['operation']>(requestedOperation ?? 'weld');
  const [tolerance, setTolerance] = useState('0.02'); const [values, setValues] = useUnitDraft(settings, { offset: '1', series: '1' });
  const simplifying = operation === 'simplify';
  const [simplifyFrom, setSimplifyFrom] = useState<'front' | 'back'>('front');
  const [piece, setPiece] = useState('');
  const [confirmCovered, setConfirmCovered] = useState(false);
  const [side, setSide] = useState<ContourSeriesOptions['side'] | 'single'>('single');
  const [steps, setSteps] = useState('3'), [groupSteps, setGroupSteps] = useState(true);
  const [distance, setDistance] = useState<ContourSeriesOptions['distance']>('step');
  const series: ContourSeriesOptions | undefined = operation === 'offset' && side !== 'single' ? {
    side, steps: side === 'center' ? 1 : number(steps), distance: side === 'center' ? 'step' : distance, group: groupSteps
  } : undefined;
  const amount = number(series ? values.series : values.offset);
  const formatDistance = (value: number) => Number(value.toFixed(8));
  let pitch = 0;
  if (series && settings) {
    try { pitch = contourSpacingMm(amount, settings, series) / unitMm(settings.unit); }
    catch { /* Invalid drafts disable preview until corrected. */ }
  }
  const [join, setJoin] = useState<'round' | 'miter' | 'square'>('round'); const [keepSources, setKeepSources] = useState(true); const [targetId, setTargetId] = useState('');
  const [keepTrimTarget, setKeepTrimTarget] = useState(true), [keepTrimCutters, setKeepTrimCutters] = useState(true);
  const difference = isShapingDifference(operation);
  const [midlinePairing, setMidlinePairing] = useState<NonNullable<CadShapingOptions['midlinePairing']>>('auto');
  const [midlineMatching, setMidlineMatching] = useState<NonNullable<CadShapingOptions['midlineMatching']>>('auto');
  const [tangentFamily, setTangentFamily] = useState<NonNullable<CadShapingOptions['tangentFamily']>>('all');
  const tangents = operation === 'commonTangents';
  const blending = operation === 'blend';
  const [swap, setSwap] = useState(false);
  const sources = blending && swap ? [...selected].reverse() : selected;
  const [count, setCount] = useState('3'), [position, setPosition] = useState('50');
  const [spacing, setSpacing] = useState<NonNullable<BlendOptions['spacing']>>('even');
  const [mixColors, setMixColors] = useState(true), [group, setGroup] = useState(true);
  const single = number(count) === 1;
  const blend = blending ? { count: number(count), position: single ? number(position) : undefined, spacing, swap, mixColors, group } : undefined;
  const [review, setReview] = useState<Review | null>(null); const [message, setMessage] = useState<CadAdvancedLabel | ''>(''); const [failed, setFailed] = useState(false);
  useEffect(() => { if (requestedOperation) { setOperation(requestedOperation); setMessage(''); } }, [requestedOperation, sequence]);
  const inputKey = JSON.stringify([operation, tolerance, amount, simplifyFrom, series, join, keepSources, keepTrimTarget, keepTrimCutters, targetId, midlinePairing, midlineMatching, tangentFamily, blend, settings]);
  const stackPlan = simplifying && review?.inputKey === inputKey && review.plan.revision === revision ? review.plan : undefined;
  const covered = stackPlan?.removeIds.filter(id => !stackPlan.shapes?.some(shape => shape.aboveSourceId === id)) ?? [];
  const valid = (tangents || Number.isFinite(number(tolerance)) && number(tolerance) >= 0.001 && number(tolerance) <= 1) &&
    (!blend || Number.isInteger(blend.count) && blend.count >= 1 && blend.count <= MAX_BLEND_STEPS &&
      (!single || number(position) >= .01 && number(position) <= 99.99)) &&
    (operation === 'midline' || blending || tangents ? selected.length === 2 : selected.length >= (operation === 'offset' || operation === 'boundary' ? 1 : 2)) &&
    (operation !== 'offset' || (series ? pitch > 0 : Number.isFinite(amount) && amount !== 0 && Math.abs(amount) <= 1_000_000)) && (operation !== 'trim' || selected.some(shape => shape.id === targetId));
  return <details ref={section} className="drawing-cad-section" data-testid="drawing-cad-shaping">
    <summary>{label('shaping')}</summary>
    <p className="drawing-help">{label(simplifying ? 'simplifyHelp' : series ? 'seriesHelp' : blending ? 'blendHelp' : tangents ? 'tangentHelp' : operation === 'midline' ? 'midlineHelp' : operation === 'boundary' ? 'boundaryHelp' : operation === 'frontMinusBack' ? 'frontMinusBackHelp' : operation === 'backMinusFront' ? 'backMinusFrontHelp' : 'selectionHelp')}</p>
    <form onSubmit={event => {
      event.preventDefault(); if (!settings || !valid || disabled || !canChange(editor)) return;
      setMessage(''); setReview(null);
      setConfirmCovered(false); setPiece('');
      try { setReview({ plan: prepareCadShaping(editor, settings, { operation, simplifyFrom, toleranceMm: number(tolerance), offset: amount, series, join, keepSources, keepTrimTarget, keepTrimCutters, targetId: operation === 'trim' ? targetId : undefined, midlinePairing, midlineMatching, tangentFamily, blend }), inputKey }); }
      catch (error) { setFailed(true); setMessage(errorLabel(error)); }
    }}>
      <fieldset className="drawing-cad-fields" disabled={disabled || !settings}>
        <Field label={label('operation')}><select value={operation} onChange={event => { setOperation(event.target.value as typeof operation); setMessage(''); }}>{shapingOperations.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></Field>
        {simplifying && <Field label={label('simplifyOrder')}><select data-testid="drawing-simplify-order" value={simplifyFrom}
          onChange={event => { setSimplifyFrom(event.target.value as typeof simplifyFrom); setConfirmCovered(false); setMessage(''); }}>
          <option value="front">{label('simplifyFront')}</option>
          <option value="back">{label('simplifyBack')}</option>
        </select></Field>}
        {tangents && <Field label={label('tangentFamily')}><select value={tangentFamily} data-testid="drawing-common-tangent-family"
          onChange={event => { setTangentFamily(event.target.value as typeof tangentFamily); setMessage(''); }}>
          <option value="all">{label('tangentAll')}</option><option value="outer">{label('tangentOuter')}</option><option value="crossed">{label('tangentCrossed')}</option>
        </select></Field>}
        {blending && <>
          <Field label={label('blendCount')}><input data-testid="drawing-blend-count" type="number" required min={1} max={MAX_BLEND_STEPS}
            step={1} value={count} onChange={event => { setCount(event.target.value); setMessage(''); }} /></Field>
          {single ? <Field label={label('blendPosition')}><input data-testid="drawing-blend-position" type="number" required min={.01} max={99.99}
            step="any" value={position} onChange={event => setPosition(event.target.value)} /></Field>
            : <Field label={label('blendSpacing')}><select data-testid="drawing-blend-spacing" value={spacing} onChange={event => setSpacing(event.target.value as typeof spacing)}>
              <option value="even">{label('blendEven')}</option><option value="first">{label('blendFirst')}</option><option value="second">{label('blendSecond')}</option>
            </select></Field>}
          <label className="drawing-cad-check"><input type="checkbox" checked={mixColors} onChange={event => { setMixColors(event.target.checked); setMessage(''); }} /><span>{label('blendMix')}</span></label>
          {!single && <label className="drawing-cad-check"><input data-testid="drawing-blend-group" type="checkbox" checked={group} onChange={event => setGroup(event.target.checked)} /><span>{label('blendGroup')}</span></label>}
        </>}
        {(operation === 'midline' || blending) && <>
          {selected.length === 2 && <p className="drawing-help">{label('midlineSources').replace(/\{(first|second)\}/g, (_match, key) => sources[key === 'first' ? 0 : 1].name)}</p>}
          {blending && selected.length === 2 && <button type="button" data-testid="drawing-blend-swap" onClick={() => setSwap(current => !current)}>{label('knifeSwap')}</button>}
          <Field label={label('midlinePairing')}><select value={midlinePairing} data-testid="drawing-midline-pairing" onChange={event => { setMidlinePairing(event.target.value as typeof midlinePairing); setMessage(''); }}>
            <option value="auto">{label('midlinePairAuto')}</option><option value="same">{label('midlinePairSame')}</option><option value="reverse">{label('midlinePairReverse')}</option>
          </select></Field>
          <Field label={label('midlineMatching')}><select value={midlineMatching} data-testid="drawing-midline-matching" onChange={event => { setMidlineMatching(event.target.value as typeof midlineMatching); setMessage(''); }}>
            <option value="auto">{label('midlineMatchAuto')}</option><option value="length">{label('midlineMatchLength')}</option>
          </select></Field>
          <p className="drawing-help">{label('midlineMatchingHelp')}</p>
        </>}
        {operation === 'trim' && <><Field label={label('target')}><select value={targetId} required onChange={event => setTargetId(event.target.value)}><option value="">{label('chooseTarget')}</option>{selected.map((shape, index) => <option key={shape.id} value={shape.id}>{index + 1}. {shape.name}</option>)}</select></Field><p className="drawing-help">{label('targetHelp')}</p></>}
        {operation === 'offset' && <>
          <Field label={label('seriesMode')}><select data-testid="drawing-contour-side" value={side}
            onChange={event => { setSide(event.target.value as typeof side); setMessage(''); }}>
            <option value="single">{label('seriesSingle')}</option>
            <option value="outside">{label('seriesOutside')}</option>
            <option value="inside">{label('seriesInside')}</option>
            <option value="both">{label('seriesBoth')}</option>
            <option value="center">{label('seriesCenter')}</option>
          </select></Field>
          {series ? <>
            {side !== 'center' && <>
              <Field label={label('seriesSteps')}><input data-testid="drawing-contour-steps" type="number" step={1} required
                min={1} max={MAX_CONTOUR_STEPS} value={steps} onChange={event => { setSteps(event.target.value); setMessage(''); }}/></Field>
              <Field label={label('seriesBy')}><select data-testid="drawing-contour-by" value={distance}
                onChange={event => { setDistance(event.target.value as typeof distance); setMessage(''); }}>
                <option value="step">{label('seriesPitch')}</option><option value="total">{label('seriesSpan')}</option>
              </select></Field>
            </>}
            <Field label={`${label(series.distance === 'step' ? 'seriesPitch' : 'seriesSpan')} (${settings?.unit ?? 'mm'})`}>
              <input data-testid="drawing-contour-amount" type="number" required step="any" min={0} value={values.series} aria-invalid={!pitch}
                onChange={event => { setValues(current => ({ ...current, series: event.target.value })); setMessage(''); }}/>
            </Field>
            {!pitch ? <p className="drawing-help is-error">{label('seriesSpacingError')}</p>
              : side !== 'center' && <p className="drawing-help" data-testid="drawing-contour-pitch">
                {label('seriesPitch')} {formatDistance(pitch)} {settings?.unit} · {label('seriesSpan')} {formatDistance(pitch * series.steps)} {settings?.unit}
              </p>}
            <label className="drawing-cad-check"><input type="checkbox" checked={groupSteps} data-testid="drawing-contour-group"
              onChange={event => setGroupSteps(event.target.checked)} /><span>{label('seriesGroup')}</span></label>
          </> : <Field label={`${label('distance')} (${settings?.unit ?? 'mm'})`}><input type="number" required step="any" value={values.offset} aria-invalid={!Number.isFinite(number(values.offset)) || number(values.offset) === 0} onChange={event => setValues(current => ({ ...current, offset: event.target.value }))} /></Field>}
          <Field label={label('join')}><select value={join} onChange={event => setJoin(event.target.value as typeof join)}>{(['round', 'miter', 'square'] as const).map(value => <option key={value} value={value}>{label(value)}</option>)}</select></Field>
          {!series && <p className="drawing-help">{label('offsetHelp')}</p>}
        </>}
        {!tangents && <Field label={label('tolerance')}><input type="number" required step="any" min="0.001" max="1" value={tolerance} aria-invalid={!Number.isFinite(number(tolerance)) || number(tolerance) < 0.001 || number(tolerance) > 1} onChange={event => setTolerance(event.target.value)} /></Field>}
        {difference ? <>
          <label className="drawing-cad-check"><input type="checkbox" checked={keepTrimTarget} onChange={event => setKeepTrimTarget(event.target.checked)} /><span>{label('keepTrimTarget')}</span></label>
          <label className="drawing-cad-check"><input type="checkbox" checked={keepTrimCutters} onChange={event => setKeepTrimCutters(event.target.checked)} /><span>{label('keepTrimCutters')}</span></label>
        </> : operation !== 'boundary' && !simplifying && !series && !blending && !tangents && <label className="drawing-cad-check"><input type="checkbox" checked={keepSources} onChange={event => setKeepSources(event.target.checked)} /><span>{label('keepSources')}</span></label>}
        <button type="submit" disabled={!valid}>{label('preview')}</button>
      </fieldset>
    </form>
    {operation !== 'midline' && !simplifying && !series && !blending && !tangents && <p className="drawing-help">{label('shapingHelp')}</p>}
    {stackPlan?.reviewPieces && <Field label={label('inspectPiece')}>
      <select value={piece} data-testid="drawing-simplify-piece" onChange={event => setPiece(event.target.value)}>
        <option value="">{label('allPieces')}</option>
        {stackPlan.reviewPieces.map(({ id }, index) => <option key={id} value={id}>
          {index + 1} · {selected.find(shape => shape.id === id)?.name ?? id} · {label(stackPlan.retainedIds?.includes(id) ? 'simplifyKept' : 'simplifyTrimmed')}
        </option>)}
      </select>
    </Field>}
    {review && <PlanReview review={review} inputKey={inputKey} revision={revision} disabled={disabled || !settings}
      blocked={covered.length > 0 && !confirmCovered} piece={piece}
      onApplied={success => { setFailed(!success); setMessage(success ? 'applied' : 'failed'); if (success) setReview(null); }}>
      {stackPlan && <div data-testid="drawing-simplify-results">
        <dl className="drawing-cad-values">
          <dt>{label('simplifyKept')}</dt><dd>{stackPlan.retainedIds?.length}</dd>
          <dt>{label('simplifyTrimmed')}</dt><dd>{stackPlan.shapes?.length}</dd>
          <dt>{label('simplifyRemoved')}</dt><dd>{covered.length}</dd>
        </dl>
        {covered.length > 0 && <>
          <ul className="drawing-cad-warnings">{covered.map(id =>
            <li key={id}>{selected.find(shape => shape.id === id)?.name ?? id}</li>)}</ul>
          <label className="drawing-cad-check"><input type="checkbox" data-testid="drawing-simplify-confirm" checked={confirmCovered}
            disabled={disabled} onChange={event => setConfirmCovered(event.target.checked)} />
            <span>{label('simplifyConfirm')}</span></label>
        </>}
      </div>}
      {series && review.inputKey === inputKey && review.plan.shapes && <p className="drawing-help" data-testid="drawing-contour-result">
        {label('seriesObjects')} {review.plan.shapes.length} · {label('seriesSpan')} {formatDistance(pitch * (side === 'center' ? review.plan.shapes.length : series.steps))} {settings?.unit}
      </p>}
      {blending && review.inputKey === inputKey && review.plan.shapes && <svg role="img" aria-label={label('blendSwatches')}
        data-testid="drawing-blend-swatches" width="100%" height="16" viewBox={`0 0 ${review.plan.shapes.length} 1`} preserveAspectRatio="none">
        {review.plan.shapes.map((shape, index) => {
          const paint = shape.meta?.omsVectorPaint;
          if (!validVectorPaint(paint)) return null;
          const filled = paint.fill !== 'none' && paint.fillOpacity > 0;
          return <rect key={index} x={index} width="1" height="1" fill={filled ? paint.fill : paint.stroke}
            opacity={(shape.opacity ?? 1) * (filled ? paint.fillOpacity : paint.strokeOpacity)}/>;
        })}
      </svg>}
    </PlanReview>}
    <Message value={message} error={failed} />
  </details>;
}

function DxfImport({ settings, revision, disabled, focusRequest, queued }: SharedProps & {
  focusRequest?: Pick<CadFocusRequest, 'sequence' | 'file' | 'dropPoint'>; queued?: QueuedImportControls;
}) {
  const editor = useEditor(); const { label } = useCadAdvancedText();
  const [file, setFile] = useState<File>(); const [unit, setUnit] = useState<CadUnit | ''>(''); const [keepCoordinates, setKeepCoordinates] = useState(true);
  const [dropPoint, setDropPoint] = useState<CadFocusRequest['dropPoint']>();
  const [group, setGroup] = useState(false);
  const [preserveLayers, setPreserveLayers] = useState(false);
  const [projection,setProjection]=useState<'strict'|'xy'|'xz'|'yz'>('strict');
  const [font,setFont]=useState<'sans'|'serif'|'mono'|'custom'>('sans');const [fontFile,setFontFile]=useState<File>();
  const [review, setReview] = useState<(Review<CadImportPlan> & { drawing: DxfDrawing }) | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [layerDestinations, setLayerDestinations] = useState(() => new Map<string, string | null>());
  const productionLayers = useValue('DXF import layers', () => readProductionLayers(editor), [editor]);
  const [message, setMessage] = useState<CadAdvancedLabel | ''>(''); const [failed, setFailed] = useState(false); const [busy, setBusy] = useState(false);
  const request = useRef(0); const alive = useRef(true);
  const parseJob = useRef<AbortController>();
  const section = useRef<HTMLDetailsElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const consumedFocus = useRef<number>();
  const inputKey = JSON.stringify([file?.name, file?.size, file?.lastModified, unit, keepCoordinates, dropPoint, group, preserveLayers, projection, font, fontFile?.name, fontFile?.lastModified, settings]);
  const currentKey = useRef(inputKey); currentKey.current = inputKey;
  useEffect(() => { alive.current = true; return () => { alive.current = false; request.current++; parseJob.current?.abort(); }; }, []);
  useEffect(() => { request.current++; parseJob.current?.abort(); setBusy(false); setAcknowledged(false); }, [revision, inputKey]);
  useEffect(() => {
    if (!focusRequest || !section.current || consumedFocus.current === focusRequest.sequence || (focusRequest.file && disabled)) return;
    consumedFocus.current = focusRequest.sequence;
    section.current.open = true;
    section.current.querySelector('summary')?.focus();
    section.current.scrollIntoView?.({ block: 'nearest' });
    if (!focusRequest.file || disabled) return;
    request.current++; parseJob.current?.abort(); setBusy(false); setFile(focusRequest.file);
    setDropPoint(focusRequest.dropPoint); setKeepCoordinates(!focusRequest.dropPoint);
    setLayerDestinations(new Map());
    setReview(null); setAcknowledged(false); setMessage('');
    if (input.current) input.current.value = '';
  }, [focusRequest, disabled]);
  async function prepare() {
    if (!settings || !file || disabled || !canChange(editor, false)) return;
    if (file.size > FILE_LIMIT || drawingFileKind(file) !== 'dxf') { setFailed(true); setMessage(file.size > FILE_LIMIT ? 'fileTooLarge' : 'invalidDxf'); return; }
    parseJob.current?.abort();
    const job = parseJob.current = new AbortController();
    const id = ++request.current; const key = inputKey; const before = cadRevision(editor); setBusy(true); setReview(null); setAcknowledged(false); setMessage('');
    try {
      const [bytes,fontData]=await Promise.all([file.arrayBuffer(),font==='custom'?fontFile?.arrayBuffer():Promise.resolve(undefined)]);
      const content = await decodeDxfAsync(new Uint8Array(bytes), job.signal);
      // Geometry can import even when a lettering font is unavailable. The
      // importer reports each affected text entity in the omission list.
      const selectedFont = dxfContainsText(content)
        ? await getCadFont(font, fontData).catch(() => undefined) : undefined;
      if (!alive.current || id !== request.current) return;
      if (currentKey.current !== key || cadRevision(editor) !== before || !canChange(editor, false)) { setFailed(true); setMessage('stale'); return; }
      const drawing = await readCadDxfAsync(settings, content, { unit: unit || undefined, keepCoordinates,
        centerAt: dropPoint, font: selectedFont, projection }, job.signal);
      if (!alive.current || id !== request.current) return;
      if (currentKey.current !== key || cadRevision(editor) !== before || !canChange(editor, false)) { setFailed(true); setMessage('stale'); return; }
      const plan = planDxfImport(editor, drawing, { groupName: group ? file.name : undefined, preserveLayers, layerDestinations });
      setReview({ drawing, plan, inputKey: key });
    } catch (error) { if (alive.current && id === request.current) { setFailed(true); setMessage(errorLabel(error, 'invalidDxf')); } }
    finally {
      if (parseJob.current === job) parseJob.current = undefined;
      if (alive.current && id === request.current) setBusy(false);
    }
  }
  function changeDestination(source: string, choice: string) {
    if (!review || disabled || busy || review.inputKey !== inputKey || review.plan.revision !== cadRevision(editor) || !canChange(editor, false)) return;
    const next = new Map(layerDestinations);
    if (choice === 'auto') next.delete(source.toUpperCase());
    else next.set(source.toUpperCase(), choice === 'none' ? null : choice.slice('layer:'.length));
    try {
      const plan = planDxfImport(editor, review.drawing, { groupName: group ? file?.name : undefined, preserveLayers, layerDestinations: next });
      setLayerDestinations(next);
      setAcknowledged(false);
      setMessage('');
      setReview({ ...review, plan });
    } catch (error) {
      setFailed(true);
      setMessage(errorLabel(error, 'invalidDxf'));
    }
  }
  return <details ref={section} className="drawing-cad-section" data-testid="drawing-cad-import">
    <summary>{label('import')}</summary>
    <p className="drawing-help">{label('importHelp')}</p>
    <form onSubmit={event => { event.preventDefault(); void prepare(); }} aria-busy={busy}>
      <fieldset className="drawing-cad-fields" disabled={disabled || !settings || busy}>
        {!queued && <label className="drawing-cad-points"><span>{label('dxfFile')}</span><input ref={input} type="file" accept={DXF_FILE_ACCEPT} onChange={event => {
          request.current++; setFile(event.target.files?.[0]); setDropPoint(undefined); setKeepCoordinates(true);
          setLayerDestinations(new Map());
          setReview(null); setMessage(''); setAcknowledged(false);
        }} /></label>}
        {file && focusRequest?.file === file && <p className="drawing-help" role="status">{file.name}</p>}
        <Field label={label('sourceUnit')}><select value={unit} onChange={event => { setUnit(event.target.value as typeof unit); setMessage(''); }}><option value="">{label('automatic')}</option>{(['mm', 'cm', 'm', 'in'] as const).map(value => <option key={value} value={value}>{value}</option>)}</select></Field>
        <Field label={label('projection')}><select value={projection} onChange={event=>setProjection(event.target.value as typeof projection)}>{(['strict','xy','xz','yz'] as const).map(value=><option key={value} value={value}>{label(value==='strict'?'projection2d':value==='xy'?'projectionTop':value==='xz'?'projectionFront':'projectionSide')}</option>)}</select></Field>
        <Field label={label('importFont')}><select value={font} onChange={event=>setFont(event.target.value as typeof font)}>{(['sans','serif','mono','custom'] as const).map(value=><option key={value} value={value}>{label(value==='custom'?'custom':value)}</option>)}</select></Field>
        {font==='custom'&&<Field label={label('fontFile')}><input type="file" accept=".ttf,.otf,.woff,.woff2" onChange={event=>setFontFile(event.target.files?.[0])}/></Field>}
        <label className="drawing-cad-check"><input type="checkbox" checked={keepCoordinates} onChange={event => setKeepCoordinates(event.target.checked)} /><span>{label('keepCoordinates')}</span></label>
        {!keepCoordinates && dropPoint && <p className="drawing-help">{label('dropPlacement')}</p>}
        <label className="drawing-cad-check"><input type="checkbox" checked={group} onChange={event => setGroup(event.target.checked)} /><span>{label('groupImport')}</span></label>
        <label className="drawing-cad-check"><input type="checkbox" checked={preserveLayers} onChange={event => setPreserveLayers(event.target.checked)} /><span>{label('preserveImportLayers')}</span></label>
        <button type="submit" disabled={!file}>{label('preview')}</button>
      </fieldset>
    </form>
    {queued && <button type="button" disabled={busy} onClick={() => queued.finish(false)}>{queued.skipLabel}</button>}
    {!dropPoint && <p className="drawing-help">{label('coordinatesHelp')}</p>}
    {busy && <Message value="preparing" />}
    {review && <PlanReview review={review} inputKey={inputKey} revision={revision} disabled={disabled || !settings || busy} blocked={review.plan.blocked || (review.plan.omitted.length > 0 || review.plan.warnings.length > 0) && !acknowledged} onApplied={success => {
      setFailed(!success); setMessage(success ? 'applied' : 'failed');
      if (success) {
        setReview(null); setCadNodeEditing(editor, false);
        if (editor.getSelectedShapeIds().length) editor.zoomToSelection();
        editor.focus();
        queued?.finish(true);
      }
    }}>
      <dl className="drawing-cad-values"><dt>{label('sourceUnit')}</dt><dd>{review.plan.sourceUnit || '—'}</dd><dt>{label('omitted')}</dt><dd>{review.plan.omitted.length}</dd></dl>
      {review.plan.requiresUnit && <Message value="chooseUnit" error />}
      {review.plan.layerLimitExceeded && <Message value="importLayerLimit" error />}
      {review.plan.missingLayerDestination && <Message value="importDestinationUnavailable" error />}
      {!!review.plan.layerReview.length && <details open={preserveLayers}>
        <summary>{label('importLayers')} ({review.plan.layerReview.length})</summary>
        <ul className="drawing-cad-omissions">{review.plan.layerReview.map(layer => {
          const choice = layerDestinations.get(layer.sourceName.toUpperCase());
          const value = choice === undefined ? 'auto' : choice === null ? 'none' : `layer:${choice}`;
          return <li key={layer.sourceName}>
            <strong>{layer.sourceName} ({layer.count})</strong>
            {preserveLayers && <Field label={label('importDestination')}>
              <select aria-label={`${label('importDestination')} · ${layer.sourceName}`} value={value}
                disabled={disabled || busy || review.plan.revision !== revision || review.inputKey !== inputKey}
                onChange={event => changeDestination(layer.sourceName, event.target.value)}>
                <option value="auto">{label('automatic')}</option>
                <option value="none">{label('importDestinationUnassigned')}</option>
                {choice && !productionLayers.some(item => item.id === choice) &&
                  <option value={value} disabled>{label('importDestinationUnavailable')}</option>}
                {productionLayers.map(item => <option key={item.id} value={`layer:${item.id}`}>{item.name}</option>)}
              </select>
            </Field>}
            {layer.destination && <span>{layer.destination.name}{layer.created && ` · ${label('importLayerNew')}`}
              {!layer.destination.visible && ` · ${label('importLayerHidden')}`}
              {layer.destination.locked && ` · ${label('importLayerLocked')}`}
              {!layer.destination.includeInDxf && ` · ${label('importLayerExcluded')}`}
            </span>}
          </li>;
        })}</ul>
      </details>}
      {!!review.plan.unassignedCount && <p className="drawing-help">{label('importLayerZero')} ({review.plan.unassignedCount})</p>}
      {review.plan.omitted.length || review.plan.warnings.length ? <>
        <ul className="drawing-cad-omissions">{review.plan.omitted.map((item, index) => <li key={`${item.type}-${index}`}><strong>{item.type}{item.handle ? ` · #${item.handle}` : ''}</strong>{item.layer && <span>{label('importLayer')}: {item.layer}</span>}<span>{label(errorLabel({ code: item.reason }, 'unsupported'))}</span></li>)}</ul>
        <label className="drawing-cad-check"><input type="checkbox" checked={acknowledged} disabled={disabled || busy || review.plan.revision !== revision || review.inputKey !== inputKey} onChange={event => setAcknowledged(event.target.checked)} /><span>{label('acceptOmissions')}</span></label>
      </> : <p className="drawing-help">{label('noOmissions')}</p>}
    </PlanReview>}
    <Message value={message} error={failed} />
  </details>;
}
