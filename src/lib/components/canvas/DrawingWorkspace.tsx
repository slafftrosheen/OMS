import { canInsertNode, finishNodeInsertion, nodeInsertState } from './CadNodeInsertTool';
import { segmentTrimHover } from './CadSegmentTrimTool';
import {cadSnapIndicator} from './cad-snap';
import { CadProductionClipart, CadStraightEdgeTools } from './CadProductionTools';
import { NestPanel } from './NestPanel';
import { PathRepeatPanel } from './PathRepeatPanel';
import { DrawingSwapPanel } from './DrawingSwapPanel';
import { MirrorCopyPanel } from './MirrorCopyPanel';
import { ArtworkClipPanel } from './ArtworkClipPanel';
import { useProductionToolsText } from './production-tools-copy';
import { setCanvasSurface, useCanvasSurface } from './canvas-surface';
import { isKnifeTarget } from './cad-knife';
import { cadConstruction, threePointHintKey } from './cad-construction';
import { CadBSplineProperties } from './CadBSplineProperties';
import { changeBSplineCount, editingBSpline, leaveBSplineControls, placeBSplineControls, selectBSplineControls } from './cad-bspline-edit';
import { CadSegmentControls } from './CadSegmentControls';
import { getSelectedCadNodes, isCadNodeEditing, selectAllCadNodes, setCadNodeEditing } from './cad-node-selection';
import { GraphPaperControls } from './GraphPaperControls';
import { graphPaperSession } from './CadGraphPaperTool';
import {CadPointEntry} from './CadPointEntry';
import {newCadOutlineMeta} from './drawing-outline-defaults';
import {RepeatGrid} from './RepeatGrid';
import {DrawingAppearancePanel} from './DrawingAppearancePanel';
import { DrawingEyedropperBar } from './DrawingEyedropperBar';
import { appearanceBrush } from './DrawingEyedropperTool';
import { applyDrawingAppearance, copyDrawingAppearance } from './drawing-appearance';
import {useAppearanceText} from './appearance-copy';
import {DrawingFindReplacePanel} from './DrawingFindReplacePanel';
import {useFindReplaceText} from './find-replace-copy';
import { DrawingReplaceColourPanel } from './DrawingReplaceColourPanel';
import {DrawingSelectSamePanel} from './SelectSamePanel';
import { canSelectPageArtwork, selectPageArtwork } from './drawing-contour-selection';
import {useSelectSameText} from './select-same-copy';
import {useParametricShapeText} from './parametric-shape-copy';
import {useRectangleShapeText} from './rectangle-shape-copy';
import {DrawingObjectsPanel} from './DrawingObjectsPanel';
import {DrawingPanelSession} from './DrawingPanelSession';
import { DrawingDockerResize } from './DrawingDockerResize';
import { DrawingDockerTabs, DrawingDockerTitle, drawingDockerModes } from './DrawingDockers';
import { DrawingSelectionPaint } from './DrawingSelectionPaint';
import { readPropertyPaintSelection } from './drawing-solid-fill';
import { installDrawingToolboxHold } from './drawing-toolbox-hold';
import {DrawingTransformPanel} from './DrawingTransformPanel';
import {DrawingGuidesPanel} from './DrawingGuidesPanel';
import {DrawingGuideAlignment} from './DrawingGuideAlignment';
import {useGuideText} from './guide-copy';
import {twoPointGuideDraft, type GuideReferenceRequest} from './CadGuideTool';
import {MAX_DRAWING_GUIDES, applyDrawingGuideChange, prepareDrawingGuideChange, readDrawingGuides, drawingGuidesAreValid, drawingGuidesBusy} from './drawing-guides';
import {beginDrawingGuideDrag, drawingGuideNotice} from './drawing-guide-drag';
import {isDrawingPointerGestureActive} from './drawing-pointer-gesture';
import {isDrawingSkewMode, setDrawingSkewMode, drawingSkewGesture, drawingSkewNotice, readDrawingPickSelection} from './drawing-pick-skew';
import {usePickSkewText} from './pick-skew-copy';
import {drawingRotationNotice, drawingRotationPreview} from './drawing-pick-rotation';
import {useRotationPivotText} from './rotation-pivot-copy';
import {drawingPickGuideSnap} from './drawing-pick-guide-snap';
import {DrawingPenPanel} from './DrawingPenPanel';
import {DrawingFreehandControls} from './DrawingFreehandControls';
import {cadFreehandHover, cadFreehandNotice, cadFreehandPreview} from './CadFreehandTool';
import {drawingPenDiagnostics} from './drawing-pen-input';
import {enPen, usePenText} from './pen-copy';
import {enSkew, useSkewText} from './skew-copy';
import {openDrawingContextMenu} from './DrawingContextMenu';
import { DRAWING_UI_REQUEST, isDrawingUiRequest, routeCanvasCadImport, type DrawingImportEntry } from './drawing-ui-requests';
import { DRAWING_FILE_ACCEPT } from './drawing-file-types';
import {useObjectTreeText} from './object-tree-copy';
import {captureDrawingObjectStack, prepareDrawingObjectOrder, applyDrawingObjectOrder} from './drawing-object-tree';
import {RadialArrange} from './RadialArrange';
import {useArrangeTaskText, type ArrangeTask} from './arrange-task-copy';
import {useOutlineToObjectText} from './outline-object-copy';
import {useNodeArrangeText} from './node-arrange-copy';
import {usePreflightText} from './preflight-copy';
import {TextPanel,ArrangePanel,MeasurePanel,FormScaleControl} from './WorkbenchPanels';
import {useWorkbenchText} from './workbench-copy';
import { enArrange } from './arrange-copy';
import { CadOperationError } from './cad-plans';
import {NextTextProperties, SelectedTextStyleFields} from './DrawingTextControls';
import {CadSnapPanel} from './CadSnapPanel';
import { convertSelectionToCurves, deleteCadCurveNodes, getCadCurveConversionIssue, nudgeCadCurveNodes } from './cad-editing';
import { hasCanvasDraft } from './canvas-document';
import { drawingGridVisible } from './drawing-grid-state';
import { canWriteCadSnapSettings, isCadSnapSuppressed, setCadSnapSuppressed, readCadSnapSettings, writeCadSnapSettings } from './cad-snap-settings';
import {useSnapText} from './snap-copy';
import {DrawingFontPicker, NextDrawingFontPicker} from './DrawingFonts';
import {applySelectedDrawingFont, clearSelectedDrawingFontOverrides, drawingFontValue, setNextDrawingFont} from './drawing-fonts';
import {ProductionSaveButton} from './ProductionSaveButton';
import React, { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import {
  ArrowShapeArrowheadEndStyle, ArrowShapeArrowheadStartStyle, DefaultDashStyle,
  DefaultFillStyle, DefaultFontStyle, DefaultHorizontalAlignStyle, DefaultSizeStyle, DefaultTextAlignStyle,
  DefaultVerticalAlignStyle, GeoShapeGeoStyle, LineShapeSplineStyle, createShapeId,
  getDefaultColorTheme, useEditor, useRelevantStyles, useValue,
  type TLEventInfo, type EnumStyleProp, type TLShapeId, type TLTextShape,
} from '@tldraw/tldraw';
import { captureToolkitControls } from './toolkit-controls';
import { applyDrawingCommand, drawingTransaction, type DrawingTransformField } from './drawing-commands';
import { duplicateDrawingSelection } from './drawing-duplicate';
import { useDrawingText, type DrawingLabel } from './drawing-copy';
import { DrawingToolbox } from './DrawingToolbox';
import { DrawingSnapMenu } from './DrawingSnapMenu';
import { closedShapingSelection } from './cad-editing';
import { DrawingPickProperties } from './DrawingPickProperties';
import { DrawingStatusBar } from './DrawingStatusBar';
import { DrawingDocumentPalette } from './DrawingDocumentPalette';
import { DrawingColourPalette } from './DrawingColourPalette';
import { DrawingPageNavigator } from './DrawingPageSetup';
import { CanvasModeContext } from './canvas-mode';
import { createDrawingViewHistory } from './drawing-camera';
import { fitDrawingPageAxis, readDrawingViews, recallDrawingView } from './drawing-views';
import { DrawingViewsPanel, DrawingViewTools } from './DrawingViewsPanel';
import { addNumberedDrawingPage, drawingPageBounds, fitDrawingPage, moveDrawingPage, renameDrawingPage, switchDrawingPage } from './drawing-pages';
import { fitDrawingArtwork, isDrawingArtwork, planDrawingExport, type DrawingExportOptions } from './drawing-operations';
import { exportDrawingArtwork } from './drawing-artwork-export';
import { applyCadCompound, type CadCompoundOperation } from './cad-compound';
import { applyArrangePlan, arrangementRoots, prepareArrangePlan, type ArrangeOptions } from './drawing-arrange';
import { arrangementRepeatTitle, canRepeatArrangement, rememberArrangement, type ArrangeRepeat } from './drawing-arrange-repeat';
import { CadPanel } from './CadPanel';
import { cadCompoundFeedback, useCadAdvancedText } from './cad-advanced-copy';
import type { CadFocusRequest } from './CadAdvancedPanel';
import { useCadText, type CadLabel } from './cad-copy';
import { canvasLengthToUnit, canvasPointToCad, readCadSettings, cadNudgeDistance, canvasNudgeDistance, type CadSettings } from './cad-settings';
import { getCadSelection, nudgeCadSelection, transformCadSelection, type CadAnchor } from './cad-geometry';
import { useVectorText } from './cad-vector-copy';
import { DrawingIcon } from './drawing-icons';
import {
  ariaDrawingKeys, drawingCommands, drawingCycleIndex, drawingEventKeys, drawingOwnCommandForKeys,
  drawingReadOnlyTools, drawingRepeatable, drawingShapingCommands, drawingToolbox, drawingToolForKeys, drawingToolKeys,
  drawingToolTargets, drawingToolAlias, formatDrawingKeys, isDrawingToolId,
  type DrawingCommandId, type DrawingCommandSpec, type DrawingDocker, type DrawingMenuId, type DrawingToolId,
} from './drawing-command-map';
import { useDrawingCommandText } from './drawing-command-copy';
import { DrawingMenuBar, DrawingExportDialog, DrawingQuickAccess, buildQuickAccessItems, type DrawingCommandState } from './DrawingCommandUi';
import { summarizeDrawingSelection } from './drawing-status';
import { useActions } from '@tldraw/tldraw';
import { drawingMotion, drawingMoves } from './drawing-motion';
import './drawing-workspace.css';
import './drawing-wireframe.css';
import './drawing-command-menus.css';

type Alignment = Pick<Extract<ArrangeOptions, { kind: 'align' }>, 'axis' | 'alignment'>;
const alignments = {
  'align-left': { axis: 'x', alignment: 'start' },
  'align-center': { axis: 'x', alignment: 'center' },
  'align-right': { axis: 'x', alignment: 'end' },
  'align-top': { axis: 'y', alignment: 'start' },
  'align-middle': { axis: 'y', alignment: 'center' },
  'align-bottom': { axis: 'y', alignment: 'end' },
} as const satisfies Partial<Record<DrawingCommandId, Alignment>>;
type AlignmentCommand = keyof typeof alignments;
const alignmentKeys = new Map((Object.keys(alignments) as AlignmentCommand[]).map(id => [drawingCommands[id].keys as string, id]));
function isAlignmentCommand(id: string): id is AlignmentCommand {
  return Object.hasOwn(alignments, id);
}
const editorCommands = ['undo', 'redo', 'duplicate', 'delete', 'select-all', 'group', 'ungroup', 'front', 'back', 'forward', 'backward', 'lock',
  'rotate-left', 'rotate-right', 'flip-horizontal', 'flip-vertical', 'fit', 'fit-selection', 'zoom-reset',
  'align-left', 'align-right', 'align-top', 'align-bottom', 'align-center', 'align-middle', 'distribute-horizontal', 'distribute-vertical'] as const satisfies readonly DrawingCommandId[];
function isEditorCommand(id: DrawingCommandId): id is typeof editorCommands[number] {
  return (editorCommands as readonly DrawingCommandId[]).includes(id);
}
const selectionShortcuts: ReadonlySet<DrawingCommandId> = new Set([
  'selectNext', 'selectPrevious', 'centerToPage', 'duplicateInPlace', 'combine', 'breakApart', 'group', 'ungroup',
  'front', 'back', 'frontLayer', 'backLayer', 'forward', 'backward',
]);
const arrowDelta = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1],
} as const;

type Slot = 'commands' | 'standard' | 'properties' | 'tools' | 'docker' | 'dockerTabs' | 'palette' | 'status' | 'navigator' | 'rulerX' | 'rulerY' | 'rulerOrigin';
type Panel = DrawingDocker | null;
interface WorkspaceContext {
  hosts: Partial<Record<Slot, HTMLElement>>;
  panel: Panel;
  setPanel: (panel: Panel) => void;
  root: React.RefObject<HTMLDivElement>;
  order: boolean;
  fullscreen: boolean;
  toggleFullscreen: () => Promise<void>;
  wireframe: boolean;
  setWireframe: (enabled: boolean) => void;
  rulers: boolean;
  setRulers: (visible: boolean) => void;
  onImport?: (files: File[], point: { x: number; y: number }) => void | Promise<void>;
}
const Context = createContext<WorkspaceContext | null>(null);

/** One physical layout for both editors. The actual editor occupies only the
 * central viewport, so zoom-to-fit, drop coordinates and forms avoid the chrome. */
export function DrawingWorkspace({ children, order, hidden, onImport, accountId }: {
  children: ReactNode; order: boolean; hidden: boolean; accountId?: string; onImport?: WorkspaceContext['onImport'];
}) {
  const root = useRef<HTMLDivElement>(null);
  const [hosts, setHosts] = useState<WorkspaceContext['hosts']>({});
  const [panel, setPanel] = useState<Panel>('properties');
  const [compact, setCompact] = useState(false);
  const dockerId = useId();
  const [dockerWidthLimit, setDockerWidthLimit] = useState(560);
  const [nativeFullscreen, setNativeFullscreen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [wireframe, setWireframeState] = useState(() => {
    try { return globalThis.localStorage?.getItem('oms-draw-wireframe') === 'on'; } catch { return false; }
  });
  function setWireframe(enabled: boolean) {
    setWireframeState(enabled);
    try { globalThis.localStorage?.setItem('oms-draw-wireframe', enabled ? 'on' : 'off'); } catch { /* This view still works without storage. */ }
  }
  const [rulers, setRulersState] = useState(() => {
    try { return globalThis.localStorage?.getItem('oms-draw-rulers') !== 'off'; } catch { return true; }
  });
  const setRulers = (visible: boolean) => {
    setRulersState(visible);
    try { globalThis.localStorage?.setItem('oms-draw-rulers', visible ? 'on' : 'off'); } catch { /* private mode */ }
  };
  const fullscreenPending = useRef(false);
  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const owner = node.ownerDocument;
    let wasFullscreen = false;
    const update = () => {
      setNativeFullscreen(owner.fullscreenElement === node);
      if (wasFullscreen && !owner.fullscreenElement && !node.contains(owner.activeElement))
        node.querySelector<HTMLButtonElement>('[data-testid="drawing-fullscreen"]')?.focus();
      wasFullscreen = owner.fullscreenElement === node;
    };
    owner.addEventListener('fullscreenchange', update);
    return () => owner.removeEventListener('fullscreenchange', update);
  }, []);
  useEffect(() => {
    if (!expanded) return;
    const node = root.current;
    const owner = node?.ownerDocument;
    // A transformed or clipped order panel can contain a fixed-position child.
    // Move the mounted workspace into the top layer when native fullscreen is unavailable.
    if (node?.showPopover) {
      node.setAttribute('popover', 'manual');
      try { node.showPopover(); }
      catch { node.removeAttribute('popover'); }
    }
    const exit = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      setExpanded(false);
      node?.querySelector<HTMLButtonElement>('[data-testid="drawing-fullscreen"]')?.focus();
    };
    owner?.addEventListener('keydown', exit);
    return () => {
      owner?.removeEventListener('keydown', exit);
      if (node?.hasAttribute('popover')) {
        if (node.matches(':popover-open')) node.hidePopover();
        node.removeAttribute('popover');
      }
    };
  }, [expanded]);
  async function toggleFullscreen() {
    const node = root.current;
    if (!node || fullscreenPending.current) return;
    const owner = node.ownerDocument;
    if (expanded) { setExpanded(false); return; }
    fullscreenPending.current = true;
    try {
      if (owner.fullscreenElement === node) {
        await owner.exitFullscreen();
      } else {
        // An embed can forbid native fullscreen. Keep a view-filling mode in that document.
        try {
          if (owner.fullscreenEnabled && node.requestFullscreen) await node.requestFullscreen();
          else if (node.isConnected) setExpanded(true);
        } catch {
          if (node.isConnected) setExpanded(true);
        }
      }
    } finally { fullscreenPending.current = false; }
  }
  const refs = useMemo(() => Object.fromEntries(
    ['commands', 'standard', 'properties', 'tools', 'docker', 'dockerTabs', 'palette', 'status', 'navigator', 'rulerX', 'rulerY', 'rulerOrigin'].map(name => [name,
      (node: HTMLElement | null) => setHosts(previous => previous[name] === node ? previous : { ...previous, [name]: node })])
  ) as Record<Slot, (node: HTMLElement | null) => void>, []);
  useEffect(() => {
    if (!root.current) return;
    // Embedded order panels can be narrow even on a desktop screen.
    let initialized = false;
    const observer = new ResizeObserver(entries => {
      const width = entries[0]?.contentRect.width;
      if (width) { setCompact(width < 880); setDockerWidthLimit(Math.floor(width * 0.45)); }
      if (width && !initialized) { initialized = true; if (width < 880) setPanel(null); }
    });
    observer.observe(root.current);
    return () => observer.disconnect();
  }, []);
  const { label } = useDrawingText();
  return <Context.Provider value={{ hosts, panel, setPanel, root, order, onImport, fullscreen: nativeFullscreen || expanded, toggleFullscreen, rulers, setRulers, wireframe, setWireframe }}>
    <div ref={root} className={`drawing-workspace ${hidden ? 'drawing-workspace--hidden' : ''} ${panel ? 'has-docker' : ''} ${compact ? 'is-compact' : ''} ${rulers ? '' : 'no-rulers'}`}
      data-testid="drawing-workspace" data-drawing-wireframe={(!hidden && wireframe) || undefined} data-fullscreen={nativeFullscreen || expanded} data-expanded={expanded || undefined} data-mode={order ? 'order' : 'idea'} role="region" aria-label={`OMSDraw · ${label('workspace')}`}>
      {!hidden && <><div className="drawing-commands" ref={refs.commands} />
        <div className="drawing-standard" role="toolbar" aria-label={label('standardToolbar')} ref={refs.standard} />
        <div className="drawing-properties" ref={refs.properties} />
        <div className="drawing-toolbox" ref={refs.tools} />
      </>}
      <div className="drawing-page">
        {!hidden && <><span className="drawing-ruler-origin" ref={refs.rulerOrigin} />
          <div className="drawing-ruler drawing-ruler-x" ref={refs.rulerX} />
          <div className="drawing-ruler drawing-ruler-y" ref={refs.rulerY} />
        </>}
        <div className="drawing-viewport">{children}</div>
        {!hidden && <div className="drawing-navigation" ref={refs.navigator} />}
      </div>
      {!hidden && <><aside id={dockerId} className="drawing-docker" hidden={!panel} ref={refs.docker} />
        {panel && !compact && <DrawingDockerResize key={accountId ?? ''} accountId={accountId} controls={dockerId}
          label={label('resizeDocker')} widthLimit={dockerWidthLimit} />}
        <div className="drawing-docker-rail" ref={refs.dockerTabs} />
        <div className="drawing-palette" ref={refs.palette} />
        <div className="drawing-status" ref={refs.status} />
      </>}
    </div>
  </Context.Provider>;
}

/** Keys belong to a text field only while someone types in it. The canvas keeps a
 * hidden label field focused after selection; that is not typing unless a shape is
 * actually being edited. */
function isTypingTarget(editor: { getEditingShapeId: () => unknown }, target: Element): boolean {
  const field = target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])');
  if (!field) return false;
  if (field.matches('textarea.tl-text-input') && !editor.getEditingShapeId()) return false;
  return true;
}
function Icon({ name }: { name: string }) { return <DrawingIcon name={name} />; }
function ToolButton({ label, icon, active, disabled, onClick, onDoubleClick, children, testId }: {
  label: string; icon?: string; active?: boolean; disabled?: boolean; onClick: () => void; onDoubleClick?: () => void; children?: ReactNode; testId?: string;
}) {
  return <button type="button" title={label} aria-label={label} aria-pressed={active} disabled={disabled}
    onClick={onClick} onDoubleClick={onDoubleClick} className={`drawing-button ${active ? 'is-active' : ''}`} data-testid={testId}>
    {icon && <Icon name={icon} />}{children}
  </button>;
}

function NodeInsertionProperties() {
  const editor = useEditor();
  const { label } = useCadAdvancedText();
  const state = nodeInsertState(editor);
  const midpoint = useValue('Insert mode', () => state.midpoint.get(), [editor]);
  const hint = useValue<'failed' | 'insertNodeHint' | 'insertBlocked'>('Insert status', () => state.failed.get() ? 'failed' :
    canInsertNode(editor) ? 'insertNodeHint' : 'insertBlocked', [editor]);
  return <div className="drawing-property-actions" data-testid="drawing-insert-properties">
    <ToolButton label={label('insertMidpoint')} active={midpoint} testId="drawing-insert-midpoint"
      onClick={() => { state.hover.set(null); state.midpoint.set(!midpoint); editor.focus(); }}>{label('insertMidpoint')}</ToolButton>
    <ToolButton label={label('insertDone')} icon="check" testId="drawing-insert-done"
      onClick={() => finishNodeInsertion(editor)}>{label('insertDone')}</ToolButton>
    <span className="drawing-unit" role="status">{label(hint)}</span>
  </div>;
}

const toolCategories = drawingToolbox;
const toolGroups = toolCategories.flatMap(category => category.groups);
const toolKeys: Record<string, string> = { select: 'toolkit.draw.selectTitle', draw: 'toolkit.draw.drawTitle', text: 'toolkit.draw.textTitle', arrow: 'toolkit.draw.arrowTitle' };
const shortcut: Record<string, string> = Object.fromEntries(Object.entries(drawingToolKeys).map(([tool, keys]) => [tool, formatDrawingKeys(keys)]));
/** Tool name with its key, without repeating a key the name already carries. */
const withKey = (name: string, tool: string) => shortcut[tool] && !name.endsWith(`(${shortcut[tool]})`) ? `${name} (${shortcut[tool]})` : name;

function SelectedTextProperties({ shapes, disabled, onEdit, onOutlines, onFonts }: {
  shapes: TLTextShape[]; disabled: boolean; onEdit: () => void; onOutlines: () => void; onFonts: () => void;
}) {
  const { label } = useDrawingText(), workbenchLabel = useWorkbenchText();
  return <div className="drawing-context-properties" role="group" aria-label={label('selectedText')} data-testid="drawing-selected-text-properties">
    <SelectedTextStyleFields shapes={shapes} disabled={disabled} onFonts={onFonts} />
    <span className="drawing-divider" />
    <div className="drawing-property-actions">
      <ToolButton icon="text" label={label('editText')} disabled={disabled || shapes.length !== 1} onClick={onEdit} testId="drawing-text-edit">{label('editText')}</ToolButton>
      <ToolButton icon="text-curves" label={workbenchLabel('outlines')} disabled={disabled || shapes.length !== 1} onClick={onOutlines} testId="drawing-text-outlines">{workbenchLabel('outlines')}</ToolButton>
    </div>
  </div>;
}

function CadNumberField({ field, value, disabled, label, settings, anchor, proportional }: {
  field: DrawingTransformField; value: number | undefined; disabled: boolean; label: string;
  settings: CadSettings | null; anchor: CadAnchor; proportional: boolean;
}) {
  const editor = useEditor(); const { label: cadLabel } = useCadText(); const errorId = useId();
  const precision = settings?.precision ?? 2, unit = settings?.unit ?? 'px';
  const displayed = value === undefined ? '' : String(Number(value.toFixed(precision)));
  const [draft, setDraft] = useState(displayed); const [failed, setFailed] = useState(false);
  const [editedFor, setEditedFor] = useState<string | null>(null);
  const editIdentity = JSON.stringify([value, precision, unit, settings?.scale, anchor]);
  const cancelBlur = useRef(false);
  const editingShape = useRef<TLShapeId | undefined>();
  useEffect(() => { setDraft(displayed); setFailed(false); setEditedFor(null); }, [value, precision, unit, settings?.scale, anchor]);
  const valid = !!draft.trim() && Number.isFinite(Number(draft)) && Math.abs(Number(draft)) <= 1_000_000 && (!['w', 'h'].includes(field) || Number(draft) > 0);
  // A horizontal or vertical line legitimately displays a zero extent. Validate
  // edited input only; selecting existing geometry must not announce an error.
  const hasError = value !== undefined && editedFor === editIdentity && ((draft !== displayed && !valid) || failed);
  function commit() {
    if (cancelBlur.current) { cancelBlur.current = false; return; }
    if (disabled || !editingShape.current || editor.getOnlySelectedShape()?.id !== editingShape.current) return;
    if (draft === displayed) return;
    if (!valid) return;
    if (!transformCadSelection(editor, field, Number(draft), settings, anchor, proportional)) { setFailed(true); return; }
    setFailed(false);
  }
  return <label className="drawing-number"><span>{field === 'rotation' ? '∠' : field.toUpperCase()}</span>
    <input type="number" aria-label={settings ? `${label} (${field === 'rotation' ? '°' : unit})` : label} aria-invalid={hasError}
      aria-describedby={hasError ? errorId : undefined} title={hasError && failed ? cadLabel('failed') : label}
      value={draft} disabled={disabled || value === undefined} step={field === 'rotation' ? 1 : settings?.nudge ?? 1}
      onFocus={() => { editingShape.current = editor.getOnlySelectedShape()?.id; }}
      onChange={event => { setDraft(event.target.value); setFailed(false); setEditedFor(editIdentity); }} onBlur={commit}
      onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') { cancelBlur.current = true; setDraft(displayed); setFailed(false); setEditedFor(null); event.currentTarget.blur(); } }} />
    {hasError && <span className="drawing-sr-only" id={errorId} role="alert">{cadLabel(failed ? 'failed' : 'invalidNumber')}</span>}
  </label>;
}

const cadAnchors: Array<[CadAnchor, CadLabel]> = [
  ['top-left', 'anchorTopLeft'], ['top', 'anchorTop'], ['top-right', 'anchorTopRight'],
  ['left', 'anchorLeft'], ['center', 'anchorCenter'], ['right', 'anchorRight'],
  ['bottom-left', 'anchorBottomLeft'], ['bottom', 'anchorBottom'], ['bottom-right', 'anchorBottomRight'],
];
function CadAnchorControl({ value, onChange, name }: { value: CadAnchor; onChange: (anchor: CadAnchor) => void; name?: string }) {
  const { label } = useCadText();
  return <label className="drawing-cad-anchor" title={label('anchor')}>
    <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">{cadAnchors.map(([anchor], index) =>
      <rect key={anchor} x={4 + index % 3 * 8} y={4 + Math.floor(index / 3) * 8} width="4" height="4" fill={anchor === value ? 'var(--brand)' : 'currentColor'} opacity={anchor === value ? 1 : .35} />)}</svg>
    <select value={value} aria-label={name ?? label('anchor')} onChange={event => onChange(event.target.value as CadAnchor)}>
      {cadAnchors.map(([anchor, key]) => <option key={anchor} value={anchor}>{label(key)}</option>)}
    </select>
  </label>;
}

function DrawingStatusCursor({ settings, label }: { settings: CadSettings | null; label: string }) {
  const editor = useEditor();
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const container = editor.getContainer();
    let frame = 0;
    let screen = { x: 0, y: 0 };
    const move = (event: PointerEvent) => {
      screen = { x: event.clientX, y: event.clientY };
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; setCursor(screen); });
    };
    const leave = () => { if (frame) cancelAnimationFrame(frame); frame = 0; setCursor(null); };
    container.addEventListener('pointermove', move);
    container.addEventListener('pointerleave', leave);
    return () => { container.removeEventListener('pointermove', move); container.removeEventListener('pointerleave', leave); if (frame) cancelAnimationFrame(frame); };
  }, [editor]);
  const page = useValue('Drawing cursor position', () => cursor ? editor.screenToPage(cursor) : null, [editor, cursor]);
  const point = page && settings ? canvasPointToCad(page, settings) : page;
  const digits = settings ? Math.min(3, settings.precision) : 0;
  return <span className="drawing-status-cursor" title={label} aria-label={label} data-testid="drawing-status-cursor">
    {point ? `${point.x.toFixed(digits)}, ${point.y.toFixed(digits)}${settings ? ` ${settings.unit}` : ''}` : '—'}
  </span>;
}

function DrawingZoomOptions({ label, children, onChange }: { label: string; children: ReactNode; onChange: (value: string) => void }) {
  const editor = useEditor();
  const zoom = useValue('Drawing zoom percentage', () => editor.getZoomLevel(), [editor]);
  const steps = editor.getCameraOptions().zoomSteps.map(step => step * editor.getBaseZoom());
  const percent = (factor: number) => Number((factor * 100).toPrecision(4));
  const preset = steps.find(step => Math.abs(step - zoom) <= step * 1e-9);
  const [draft, setDraft] = useState<string | null>(null);
  const shown = `${percent(zoom)}%`;
  function apply(text: string | null) {
    setDraft(null);
    if (text === null) return;
    const match = /^\s*(\d+(?:[.,]\d+)?|[.,]\d+)\s*%?\s*$/.exec(text);
    const factor = match ? Number(match[1].replace(',', '.')) / 100 : NaN;
    if (!Number.isFinite(factor) || factor <= 0 || !steps.length) return;
    const bounded = Math.min(Math.max(factor, Math.min(...steps)), Math.max(...steps));
    if (Math.abs(bounded - zoom) > 1e-9) onChange(String(bounded));
  }
  return <div className="drawing-zoom-value">
    <input type="text" inputMode="decimal" aria-label={label + ' (%)'} value={draft ?? shown}
      onFocus={event => event.currentTarget.select()} onChange={event => setDraft(event.target.value)}
      onBlur={() => apply(draft)} onKeyDown={event => {
        if (event.key === 'Enter') { event.preventDefault(); apply(draft); event.currentTarget.select(); }
        if (event.key === 'Escape') { event.preventDefault(); setDraft(null); event.currentTarget.select(); }
      }}/>
    <span className="drawing-zoom-presets"><span className="drawing-drop-arrow" aria-hidden="true"/>
      <select aria-label={label} value={preset ?? 'current'} onChange={event => { setDraft(null); onChange(event.target.value); }}>
        {preset === undefined && <option value="current" disabled>{percent(zoom)}%</option>}
        {steps.map(value => <option key={value} value={value}>{percent(value)}%</option>)}
        {children}
      </select>
    </span>
  </div>;
}

function Ruler({ vertical = false, settings, onGuides }: { vertical?: boolean; settings: CadSettings | null; onGuides: () => void }) {
  const editor = useEditor();
  const t = useGuideText();
  const bounds = useValue('drawing ruler', () => editor.getViewportPageBounds(), [editor]);
  const zoom = useValue('drawing ruler zoom', () => editor.getZoomLevel(), [editor]);
  const canvasOrigin = vertical ? bounds.y : bounds.x;
  const length = vertical ? bounds.h : bounds.w;
  const unitsPerCanvas = settings ? canvasLengthToUnit(1, settings) : 1;
  const unitPixels = zoom / unitsPerCanvas;
  const start = settings ? canvasPointToCad({ x: bounds.x, y: bounds.y }, settings)[vertical ? 'y' : 'x'] : canvasOrigin;
  const end = start + length * unitsPerCanvas * (vertical && settings ? -1 : 1);
  const magnitude = Math.pow(10, Math.floor(Math.log10(70 / unitPixels)));
  const step = [1, 2, 5, 10].map(n => n * magnitude).find(n => n * unitPixels >= 60) ?? magnitude * 10;
  const first = Math.ceil(Math.min(start, end) / step) * step;
  const ticks: ReactNode[] = [];
  const precision = Math.min(6, Math.max(settings?.precision ?? 2, -Math.floor(Math.log10(step))));
  for (let value = first, count = 0; value <= Math.max(start, end) && count < 100; value += step, count++) {
    const point = (value - start) * unitPixels * (vertical && settings ? -1 : 1);
    const text = Number(value.toFixed(precision));
    ticks.push(<g key={count}>{vertical ? <><path d={`M13 ${point}h7`} /><text x="9" y={point + 3} transform={`rotate(-90 9 ${point + 3})`}>{text}</text></> :
      <><path d={`M${point} 13v7`} /><text x={point + 3} y="10">{text}</text></>}</g>);
  }
  const description = t(vertical ? 'dragVertical' : 'dragHorizontal');
  return <div className={`drawing-ruler-guide-control${vertical ? ' is-vertical' : ''}`} role="button" tabIndex={0}
    aria-label={description} title={description} data-testid={vertical ? 'drawing-ruler-vertical' : 'drawing-ruler-horizontal'}
    onPointerDown={event => {
      if (beginDrawingGuideDrag(editor, { axis: vertical ? 'x' : 'y' }, event.nativeEvent, event.currentTarget)) {
        event.preventDefault(); event.stopPropagation(); event.currentTarget.focus();
      }
    }}
    onDoubleClick={onGuides} onKeyDown={event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); onGuides(); }
    }}>
    <svg width={vertical ? '20' : '100%'} height={vertical ? '100%' : '20'} aria-hidden="true">{ticks}</svg>
  </div>;
}

const styleFields = [
  { id: 'fill', style: DefaultFillStyle }, { id: 'dash', style: DefaultDashStyle }, { id: 'size', style: DefaultSizeStyle },
  { id: 'font', values: 'font', style: DefaultFontStyle }, { id: 'textAlign', values: 'horizontal', style: DefaultTextAlignStyle },
  { id: 'horizontalAlign', values: 'horizontal', style: DefaultHorizontalAlignStyle },
  { id: 'verticalAlign', values: 'vertical', style: DefaultVerticalAlignStyle },
  { id: 'spline', values: 'spline', style: LineShapeSplineStyle },
  { id: 'arrowheadStart', values: 'arrowhead', style: ArrowShapeArrowheadStartStyle },
  { id: 'arrowheadEnd', values: 'arrowhead', style: ArrowShapeArrowheadEndStyle },
  { id: 'geo', values: 'geo', style: GeoShapeGeoStyle },
] as Array<{ id: string; values?: string; style: EnumStyleProp<string> }>;

export function DrawingChrome() {
  const context = useContext(Context);
  const editor = useEditor();
  useEffect(() => () => setCadSnapSuppressed(editor, false), [editor]);
  const dockerContentId = useId();
  const { label, tr } = useDrawingText();
  const productionLabel = useProductionToolsText();
  const { label: cadLabel } = useCadText();
  const { label: advancedLabel } = useCadAdvancedText();
  const vectorLabel = useVectorText();
  const appearanceLabel = useAppearanceText();
  const findReplaceLabel = useFindReplaceText();
  const selectSameLabel = useSelectSameText();
  const parametricShapeLabel = useParametricShapeText();
  const rectangleShapeLabel = useRectangleShapeText();
  const arrangeTaskLabel = useArrangeTaskText();
  const outlineObjectLabel = useOutlineToObjectText();
  const objectTreeLabel = useObjectTreeText();
  const guideLabel = useGuideText();
  const pickSkewLabel = usePickSkewText();
  const rotationLabel = useRotationPivotText();
  const penLabel = usePenText();
  const skewLabel = useSkewText();
  const skewErrorText = (code: string) => skewLabel(Object.hasOwn(enSkew, code) ? code as keyof typeof enSkew : 'failed');
  const nodeArrangeLabel = useNodeArrangeText();
  const preflightLabel = usePreflightText();
  const [arrangeTask, setArrangeTask] = useState<ArrangeTask>('align');
  const [swapRequest, setSwapRequest] = useState(0);
  const [transformFocusRequest, setTransformFocusRequest] = useState(0);
  const workbenchLabel = useWorkbenchText();
  const snapLabel = useSnapText();
  const words = useDrawingCommandText();
  const nativeActions = useActions();
  const [quick, setQuick] = useState<null | 'search' | 'shortcuts'>(null);
  const commandRef = useRef<(id: DrawingCommandId, fromKeyboard?: boolean) => boolean>(() => false);
  const [lastCommand, setLastCommand] = useState<DrawingCommandId | ArrangeRepeat | null>(null);
  const previousTool = useRef<DrawingToolId | null>(null);
  const oneShotZoom = useRef<string | null>(null);
  const spaceRef = useRef<{ at: number; moved: boolean } | null>(null);
  const toolRef = useRef<(tool: DrawingToolId, fromKeyboard?: boolean) => void>(() => undefined);
  const [hud, setHud] = useState<{ text: string; keys?: string; serial: number } | null>(null);
  useEffect(() => {
    if (!hud) return;
    const timer = setTimeout(() => setHud(current => current?.serial === hud.serial ? null : current), 1300);
    return () => clearTimeout(timer);
  }, [hud]);
  // Motion: docker content slides in when you switch dockers; the property bar
  // cross-fades when its context changes; pressed tools give a small spring.
  const motionPanel = context?.panel ?? null;
  useEffect(() => {
    if (motionPanel) drawingMotion(context?.hosts.docker?.querySelector('.drawing-docker-content'), drawingMoves.dockerSwap, { duration: 200 });
  }, [motionPanel]);
  const motionTool = useValue('motion tool', () => editor.getCurrentToolId(), [editor]);
  const motionSelection = useValue('motion selection kind', () => {
    const shapes = editor.getSelectedShapes();
    return shapes.length ? `${shapes.length > 1 ? 'n' : '1'}:${shapes.every(shape => shape.type === 'text') ? 'text' : 'shape'}` : 'none';
  }, [editor]);
  useEffect(() => {
    const host = context?.hosts.properties;
    if (host) for (const child of Array.from(host.children).slice(1)) drawingMotion(child, drawingMoves.contextSwap, { duration: 160 });
  }, [motionTool, motionSelection]);
  useEffect(() => {
    const pressed = context?.hosts.tools?.querySelector('.drawing-tool-group .drawing-button[aria-pressed="true"]');
    drawingMotion(pressed, drawingMoves.press, { duration: 220 });
  }, [motionTool]);
  const activeSnap = useValue('CAD snap target', () => editor.snaps.getIndicators().some(value => value.id === 'oms-cad-snap') ? cadSnapIndicator(editor).get() : null, [editor]);
  const construction = useValue('CAD construction status', () => cadConstruction(editor).get(), [editor]);
  const nodeEditing = useValue('CAD node editing mode', () => isCadNodeEditing(editor), [editor]);
  const splineEditing = useValue('Shape tool B-spline controls', () => nodeEditing && !!editingBSpline(editor), [editor, nodeEditing]);
  const nodeCount = useValue('Selected CAD node count', () =>
    nodeEditing && editor.getOnlySelectedShape()?.type === 'cad-bezier' ? getSelectedCadNodes(editor).length : null,
    [editor, nodeEditing]);
  const constructionHint = construction?.kind === 'angle'
    ? cadLabel(construction.points.length === 0 ? 'dimensionPickVertex' : construction.points.length === 1 ? 'dimensionPickFirstRay' : 'dimensionPickSecondRay')
    : construction ? workbenchLabel(threePointHintKey(construction)) : '';
  const [toolGroup, setToolGroup] = useState<string | null>(null);
  const [groupTools, setGroupTools] = useState<Partial<Record<string, DrawingToolId>>>({});
  const [flyoutPosition, setFlyoutPosition] = useState({ left: 0, top: 0, maxHeight: 0 });
  const flyoutTrigger = useRef<HTMLButtonElement | null>(null);
  const openHeldGroup = useRef<(id: string, button: HTMLButtonElement) => void>(() => {});
  openHeldGroup.current = (id, button) => {
    const group = toolGroups.find(entry => entry.id === id);
    if (group && toolGroup !== id) toggleToolGroup(group, button);
  };
  const toolboxHost = context?.hosts.tools;
  useEffect(() => {
    if (toolboxHost) return installDrawingToolboxHold(toolboxHost, (id, button) => openHeldGroup.current(id, button), () => setToolGroup(null));
  }, [toolboxHost]);
  const [saveFormat,setSaveFormat]=useState<'svg'|'png'>('png');
  const [lastPanel, setLastPanel] = useState<Exclude<Panel, null>>('properties');
  const [fontFocusRequest, setFontFocusRequest] = useState(0);
  const [repeatFocusRequest, setRepeatFocusRequest] = useState(0);
  const [appearanceFocusRequest, setAppearanceFocusRequest] = useState(0);
  const [findFocusRequest, setFindFocusRequest] = useState(0);
  const [replaceColourRequest, setReplaceColourRequest] = useState(0);
  const [selectSameFocusRequest, setSelectSameFocusRequest] = useState(0);
  const [objectOrderFocusRequest, setObjectOrderFocusRequest] = useState(0);
  const [layerFocusRequest, setLayerFocusRequest] = useState(0);
  const [boltRequest, setBoltRequest] = useState(0);
  const [drillRequest, setDrillRequest] = useState(0);
  const [guidesFocusRequest, setGuidesFocusRequest] = useState(0);
  useEffect(() => { if (context?.panel) setLastPanel(context.panel); }, [context?.panel]);
  const [cadFocus, setCadFocus] = useState<CadFocusRequest>();
  const [drawingImports, setDrawingImports] = useState(() => new Map<string, DrawingImportEntry[]>());
  const nextImport = useRef(0);
  const multiplePages = useContext(CanvasModeContext) === 'toolkit';
  const pages = useValue('drawing page list', () => editor.getPages(), [editor]);
  const [renamingPage, setRenamingPage] = useState<Pick<typeof pages[number], 'id' | 'name'> | null>(null);
  const viewHistory = useMemo(() => createDrawingViewHistory(editor), [editor]);
  const savedViews = useValue('Zoom presets for this page', () => readDrawingViews(editor), [editor]);
  const hasNextView = useValue('can restore next view', viewHistory.hasNext, [viewHistory]);
  const hasPreviousView = useValue('can restore previous view', viewHistory.available, [viewHistory]);
  useEffect(() => {
    const root = context?.root.current;
    if (root) return viewHistory.listen(root);
  }, [viewHistory, context?.root]);
  const hasArtwork = useValue('drawing contains artwork', () => editor.getCurrentPageShapesSorted().some(shape => shape.opacity > 0 && isDrawingArtwork(shape)), [editor]);
  const pageBounds = useValue('drawing page for export', () => drawingPageBounds(editor), [editor]);
  const settings = useValue('drawing cad settings', () => readCadSettings(editor), [editor]);
  const [cadAnchor, setCadAnchor] = useState<CadAnchor>('bottom-left');
  const [proportional, setProportional] = useState(false);
  const cadSelection = useValue('drawing cad transform', () => getCadSelection(editor, settings, cadAnchor), [editor, settings, cadAnchor]);
  const canvasSurface = useCanvasSurface();
  const styles = useRelevantStyles();
  const shapingSources = useValue('closed shaping selection', () => closedShapingSelection(editor), [editor]);
  const arrangeCount = useValue('independent selected objects', () => {
    const count = editor.getSelectedShapeIds().length;
    return count < 2 ? count : arrangementRoots(editor).length;
  }, [editor]);
  const controls = useValue('drawing controls', () => captureToolkitControls(editor, editor.getStyleForNextShape(GeoShapeGeoStyle)), [editor]);
  const activePage = useValue('drawing page identity', () => editor.getCurrentPage(), [editor]);
  useEffect(() => {
    if (renamingPage && (controls.readOnly || renamingPage.id !== activePage.id || renamingPage.name !== activePage.name)) setRenamingPage(null);
  }, [renamingPage, controls.readOnly, activePage.id, activePage.name]);
  const state = useValue('drawing display', () => ({ page: editor.getCurrentPageId(), shapes: editor.getCurrentPageShapesSorted(), selected: editor.getSelectedShapeIds(), selectedShapes: editor.getSelectedShapes(),
    grid: drawingGridVisible(editor).get(), snap: editor.user.getIsSnapMode(), snapTargets: readCadSnapSettings(editor),
    opacity: editor.getSharedOpacity(), single: editor.getOnlySelectedShape() }), [editor]);
  const inspectedPaint = useValue('Properties vector paint', () =>
    context?.panel === 'properties' && editor.isIn('select.idle') && editor.getSelectedShapeIds().length
      ? readPropertyPaintSelection(editor) : null, [editor, context?.panel]);
  const selectionSummary = useMemo(() => summarizeDrawingSelection(state.selectedShapes, getDefaultColorTheme({ isDarkMode: false }) as any), [state.selectedShapes]);
  const [notification, setNotice] = useState<string | { text: string; selection: readonly TLShapeId[] }>('');
  const notice = typeof notification === 'string' ? notification
    : notification.selection === editor.getSelectedShapeIds() ? notification.text : '';
  const guides = useValue('Guidelines toolbar state', () => ({ ...readDrawingGuides(editor), valid: drawingGuidesAreValid(editor) }), [editor]);
  const guideRelation = useValue('Guideline construction direction', () => twoPointGuideDraft(editor).get()?.reference?.relation, [editor]);
  const guideNotice = useValue('Guideline editing message', () => drawingGuideNotice(editor).get(), [editor]);
  const skewMode = useValue('Pick rotate skew state', () => isDrawingSkewMode(editor), [editor]);
  const skewSelection = useValue('Pick transform eligibility', () => readDrawingPickSelection(editor), [editor]);
  const skewGesture = useValue('Pick skew preview', () => drawingSkewGesture(editor).get(), [editor]);
  const skewNotice = useValue('Pick skew message', () => drawingSkewNotice(editor).get(), [editor]);
  const rotationPreview = useValue('Custom rotation status', () => drawingRotationPreview(editor).get(), [editor]);
  const rotationNotice = useValue('Custom rotation notice', () => drawingRotationNotice(editor).get(), [editor]);
  const pickGuideSnap = useValue('Pick guideline target', () => drawingPickGuideSnap(editor).get(), [editor]);
  const rotationNoticeText = rotationNotice ? rotationLabel(rotationNotice) : '';
  const freehandStatus = useValue('Freehand gesture status', () => {
    const preview = cadFreehandPreview(editor).get();
    return preview ? preview.error ?? (preview.continuation ? preview.continuation.closing ? 'closing' : 'continuing' : 'drawing') : null;
  }, [editor]);
  const freehandHover = useValue('Freehand continuation target', () => editor.getCurrentToolId() === 'cad-freehand' && !!cadFreehandHover(editor).get(), [editor]);
  const freehandNotice = useValue('Freehand completion notice', () => cadFreehandNotice(editor).get(), [editor]);
  const penNotice = useValue('Pen interruption notice', () => drawingPenDiagnostics(editor).get().notice, [editor]);
  const penMessage = (code: string) => penLabel(Object.hasOwn(enPen, code) ? code as keyof typeof enPen : 'failed');
  const freehandHint = freehandStatus ? freehandStatus === 'drawing' ? penLabel('drawHelp') : penMessage(freehandStatus) : freehandHover ? penLabel('continueStart') : null;
  const freehandNoticeText = freehandNotice ? penMessage(freehandNotice) : '';
  const penNoticeText = penNotice ? penMessage(penNotice) : '';
  const guideNoticeText = guideNotice ? guideLabel(guideNotice) : '';
  const skewNoticeText = skewNotice ? skewNotice === 'canceled' ? pickSkewLabel('canceled') : skewErrorText(skewNotice) : '';
  useEffect(() => { if (guideNoticeText) setNotice(guideNoticeText); }, [guideNoticeText]);
  useEffect(() => { if (skewNoticeText) setNotice(skewNoticeText); }, [skewNoticeText]);
  useEffect(() => { if (rotationNoticeText) setNotice(rotationNoticeText); }, [rotationNoticeText]);
  useEffect(() => { if (freehandNoticeText) setNotice(freehandNoticeText); }, [freehandNoticeText]);
  useEffect(() => { if (penNoticeText) setNotice(penNoticeText); }, [penNoticeText]);
  const [busy, setBusy] = useState(false);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const hoveredMenu = useRef<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportOptions, setExportOptions] = useState<DrawingExportOptions>({ scope: 'selected', scale: 1, background: false, padding: 24 });
  const exportPlans = useValue('drawing export eligibility', () => exportOpen ? {
    svg: planDrawingExport(editor, 'svg', exportOptions),
    png: planDrawingExport(editor, 'png', exportOptions),
  } : null, [editor, exportOpen, exportOptions]);
  const [exportError, setExportError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  const exportLifetime = useRef<AbortController>();
  useEffect(() => {
    alive.current = true; const controller = new AbortController(); exportLifetime.current = controller;
    return () => { alive.current = false; controller.abort(); };
  }, []);
  useEffect(() => {
    const container = editor.getContainer();
    const listen = (event: Event) => { const detail = (event as CustomEvent).detail; setNotice(detail?.message ?? ''); setBusy(!!detail?.busy); };
    container.addEventListener('oms:canvas-upload', listen);
    return () => container.removeEventListener('oms:canvas-upload', listen);
  }, [editor]);

  function toolLabel(tool: string): string {
    if (isDrawingToolId(tool)) {
      const named = words.tools[tool];
      if (named) return named;
      const route = drawingToolTargets[tool];
      if (route.kind === 'command' && !['nodes', 'paint', 'clipart', 'cad-measure-tools'].includes(tool)) return words.commands[route.command];
    }
    return tool === 'paint' ? vectorLabel('paint') : tool === 'clipart' ? productionLabel('clipart') : tool === 'cad-measure-tools' ? productionLabel('construction') :
    tool === 'cad-freehand' ? penLabel('freehand') : tool === 'draw' ? penLabel('sketch') : tool === 'cad-arc-three' ? workbenchLabel('arcThree') :
    tool === 'cad-circle-three' ? workbenchLabel('circleThree') : tool === 'cad-circle' ? workbenchLabel('circle') : tool === 'cad-dimension' ? workbenchLabel('dimension') : tool === 'cad-dimension-angular' ? cadLabel('drawAngularDimension') :
    tool === 'nodes' ? workbenchLabel('nodes') : tool === 'cad-polyline' ? cadLabel('drawPolyline') : tool === 'cad-bezier' ? advancedLabel('bezierTool') :
    tr(toolKeys[tool] ?? `toolkit.toolbar.${tool}`);
  }
  function toolEnabled(tool: DrawingToolId): boolean {
    if (tool === 'knife') return !!settings && !controls.readOnly;
    if (tool === 'cad-guide-two') return !controls.readOnly && guides.valid && !guides.locked && guides.guides.length < MAX_DRAWING_GUIDES;
    const route = drawingToolTargets[tool];
    return route.kind === 'command' ? commandState(route.command).enabled : !controls.readOnly || drawingReadOnlyTools.has(tool);
  }
  function chooseTool(tool: string, guideReference?: GuideReferenceRequest) {
    if (!isDrawingToolId(tool) || !toolEnabled(tool) ||
        (editor.getInstanceState().isReadonly && !drawingReadOnlyTools.has(tool))) return false;
    const route = drawingToolTargets[tool];
    if (tool === 'zoom') oneShotZoom.current = null;
    setToolGroup(null);
    closeMenus();
    const group = toolGroups.find(group => group.tools.includes(tool));
    if (group) setGroupTools(previous => ({ ...previous, [group.id]: tool }));
    if (tool === 'knife' && editor.getSelectedShapeIds().length === 2) return commandRef.current('knife');
    if (route.kind === 'command') return commandRef.current(route.command);
    setDrawingSkewMode(editor, false);
    setCadNodeEditing(editor, false);
    if ('panel' in route && route.panel) context?.setPanel(route.panel);
    editor.complete();
    const calibrated = !!readCadSettings(editor);
    if (calibrated && route.kind === 'geometry') {
      editor.setStyleForNextShapes(DefaultDashStyle, 'solid'); editor.setStyleForNextShapes(DefaultFillStyle, 'none');
    }
    if (calibrated && 'calibratedTool' in route) {
      editor.setCurrentTool(route.calibratedTool);
    } else if (route.kind === 'geometry') {
      editor.setStyleForNextShapes(GeoShapeGeoStyle, route.shape);
      editor.setCurrentTool('geo');
    } else editor.setCurrentTool(route.tool, guideReference ? { guideReference } : undefined);
    editor.focus();
    return true;
  }
  function toggleToolGroup(group: typeof toolGroups[number], trigger: HTMLButtonElement, focusFirst = false) {
    const focus = () => context?.root.current?.querySelector<HTMLButtonElement>('.drawing-tool-flyout button:not(:disabled)')?.focus();
    if (toolGroup === group.id) { if (focusFirst) focus(); else setToolGroup(null); return; }
    const rootBounds = context?.root.current?.getBoundingClientRect();
    const toolboxBounds = context?.hosts.tools?.getBoundingClientRect();
    if (!rootBounds || !toolboxBounds) return;
    const maxHeight = Math.max(0, toolboxBounds.height - 8);
    const iconStrip = window.matchMedia('(pointer: fine) and (min-width: 700px)').matches && rootBounds.width >= 520;
    const flyoutHeight = Math.min(maxHeight, iconStrip ? 66 : group.tools.length * 44 + 34);
    const top = Math.max(toolboxBounds.top + 4, Math.min(trigger.getBoundingClientRect().top, toolboxBounds.bottom - flyoutHeight - 4));
    flyoutTrigger.current = trigger;
    setFlyoutPosition({ left: toolboxBounds.right - rootBounds.left, top: top - rootBounds.top, maxHeight: Math.max(0, toolboxBounds.bottom - top - 4) });
    setToolGroup(group.id);
    if (focusFirst) requestAnimationFrame(focus);
  }
  useEffect(() => {
    if (toolGroup === null) return;
    const closeOutside = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('.drawing-toolbox, .drawing-tool-flyout')) setToolGroup(null);
    };
    const close = () => setToolGroup(null);
    document.addEventListener('pointerdown', closeOutside);
    context?.hosts.tools?.addEventListener('scroll', close);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      context?.hosts.tools?.removeEventListener('scroll', close);
      window.removeEventListener('resize', close);
    };
  }, [toolGroup, context?.hosts.tools]);
  function arrangeSelection(options: ArrangeOptions) {
    try {
      const plan = prepareArrangePlan(editor, options);
      if (!applyArrangePlan(editor, plan)) throw new CadOperationError('arrangeFailed');
      setNotice(plan.moved ? '' : workbenchLabel('arrangeUnchanged'));
      editor.focus();
      return true;
    } catch (error) {
      const code = error instanceof CadOperationError ? error.code : '';
      setNotice(workbenchLabel(Object.hasOwn(enArrange, code) ? code as keyof typeof enArrange : 'arrangeFailed'));
      return false;
    }
  }
  function command(action: DrawingCommandId): boolean {
    if (isAlignmentCommand(action)) return arrangeSelection({ kind: 'align', ...alignments[action], reference: 'last' });
    if (action === 'distribute-horizontal' || action === 'distribute-vertical') {
      return arrangeSelection({ kind: 'distribute', axis: action === 'distribute-horizontal' ? 'x' : 'y', mode: 'gaps' });
    }
    const applied = applyDrawingCommand(editor, action);
    setNotice(applied ? '' : label('changedFailed'));
    return applied;
  }
  function focusCad(section: CadFocusRequest['section'], file?: File, dropPoint?: CadFocusRequest['dropPoint']) {
    if (section === 'nodes' || section === 'nodeArrange' || section === 'nodeReduce' ||
        (section === 'convert' && editor.getOnlySelectedShape()?.type !== 'text')) {
      setDrawingSkewMode(editor, false);
      editor.complete(); editor.setCurrentTool('select'); setCadNodeEditing(editor, true);
    } else if (section === 'blockArrow' || section === 'spiral' || section === 'polygon') {
      setDrawingSkewMode(editor, false);
      setCadNodeEditing(editor, false);
      if (!editor.isIn('select.idle')) { editor.complete(); editor.setCurrentTool('select'); }
    } else if (section === 'convert') {
      setCadNodeEditing(editor, false);
    }
    context?.setPanel('cad'); closeMenus();
    setCadFocus(previous => ({ section, file, dropPoint, sequence: (previous?.sequence ?? 0) + 1 }));
  }
  function compound(operation: CadCompoundOperation) {
    const settings = readCadSettings(editor);
    let code: string | undefined;
    const applied = !!settings && applyCadCompound(editor, settings, operation, issue => { code = issue; });
    setNotice(advancedLabel(applied && !code ? 'applied' : settings ? cadCompoundFeedback(code) : 'settingsRequired'));
    closeMenus();
    return applied && !code;
  }
  function closeMenus(restoreFocus = false) {
    const trigger = restoreFocus && openMenu ? context?.root.current?.querySelector<HTMLElement>(`[data-drawing-menu="${openMenu}"] > summary`) : null;
    setOpenMenu(null); trigger?.focus();
  }
  function openArrange(task: ArrangeTask = 'align') {
    context?.setPanel('arrange');
    setArrangeTask(task);
    closeMenus();
  }
  function openTransform() {
    openArrange('transform');
    setTransformFocusRequest(value => value + 1);
  }
  function openRepeat() {
    openArrange('repeat');
    setRepeatFocusRequest(value => value + 1);
    closeMenus();
  }
  function openAppearance() {
    if (editor.getCurrentToolId() === 'eyedropper') editor.setCurrentTool('select');
    context?.setPanel('properties');
    setAppearanceFocusRequest(value => value + 1);
    closeMenus();
  }
  function openFindReplace() {
    context?.setPanel('text');
    setFindFocusRequest(value => value + 1);
    closeMenus();
  }
  function openSelectSame() {
    context?.setPanel('objects');
    setSelectSameFocusRequest(value => value + 1);
    closeMenus();
  }
  function openObjectOrder() {
    context?.setPanel('objects');
    setObjectOrderFocusRequest(value => value + 1);
    closeMenus();
  }
  function openProductionLayers() {
    context?.setPanel('objects');
    setLayerFocusRequest(value => value + 1);
  }
  function openGuides() {
    context?.setPanel('guides');
    setGuidesFocusRequest(value => value + 1);
    closeMenus();
  }
  function toggleGuides() {
    try {
      const plan = prepareDrawingGuideChange(editor, { kind: 'settings', visible: !readDrawingGuides(editor).visible });
      if (!applyDrawingGuideChange(editor, plan)) setNotice(guideLabel('failed'));
    } catch { setNotice(guideLabel('failed')); }
    closeMenus();
  }
  function togglePickSkew() {
    setToolGroup(null); closeMenus(); drawingGuideNotice(editor).set(null);
    if (setDrawingSkewMode(editor, !isDrawingSkewMode(editor))) { setNotice(''); editor.focus(); }
    else setNotice(skewErrorText(readDrawingPickSelection(editor).error ?? 'failed'));
  }
  function reverseObjectOrder() {
    const plan = prepareDrawingObjectOrder(editor, { kind: 'reverse' });
    setNotice(plan && applyDrawingObjectOrder(editor, plan) ? '' : label('changedFailed'));
    closeMenus();
  }
  useEffect(() => {
    const container = editor.getContainer();
    const requested = (event: Event) => {
      const request = (event as CustomEvent<unknown>).detail;
      if (!isDrawingUiRequest(request)) return;
      setToolGroup(null); closeMenus();
      if (request.kind === 'command') commandRef.current(request.action);
      else if (request.kind === 'cad') focusCad(request.action, request.file, request.dropPoint);
      else if (request.kind === 'import') {
        if (editor.getInstanceState().isReadonly) return;
        const pageId = editor.getCurrentPageId();
        const incoming = request.files.map(file => ({ sequence: ++nextImport.current, file, dropPoint: request.dropPoint }));
        setDrawingImports(current => new Map(current).set(pageId, [...(current.get(pageId) ?? []), ...incoming]));
        focusCad('files');
      }
      else if (request.kind === 'appearance') {
        if (request.action === 'options') { openAppearance(); return; }
        if (!editor.isIn('select.idle') || editor.getInstanceState().isReadonly) return;
        const action = request.action;
        const result = action === 'copy' ? copyDrawingAppearance(editor) :
          applyDrawingAppearance(editor, action === 'apply' ? undefined :
            { fill: action === 'fill', outline: action === 'outline', opacity: action === 'opacity' });
        const message = appearanceLabel(result.ok === false ? result.error :
          action === 'copy' ? 'copied' : result.count ? 'applied' : 'unchanged');
        flash(message);
        setNotice(result.ok ? '' : message);
      }
      else if (request.kind === 'objects') {
        if (request.action === 'reverse') reverseObjectOrder(); else openObjectOrder();
      }
      else if (request.action === 'transform') openTransform();
      else if (request.action === 'repeat') openRepeat();
      else if (request.action === 'guides') openGuides();
      else if (request.action === 'align' || request.action === 'radial') openArrange(request.action);
      else context?.setPanel(request.action);
    };
    container.addEventListener(DRAWING_UI_REQUEST, requested);
    return () => container.removeEventListener(DRAWING_UI_REQUEST, requested);
  }, [editor, context?.setPanel, label, appearanceLabel]);
  function menuSummary(name: string, text: string) {
    return <summary aria-expanded={openMenu === name}
      onPointerEnter={event => {
        if (event.pointerType === 'mouse' && !event.buttons && openMenu && name !== openMenu) {
          hoveredMenu.current = name;
          setOpenMenu(name);
        }
      }}
      onClick={event => {
        event.preventDefault();
        const switchedByHover = event.detail > 0 && hoveredMenu.current === name;
        hoveredMenu.current = null;
        setOpenMenu(openMenu === name && !switchedByHover ? null : name);
      }}
      onKeyDown={event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault(); event.stopPropagation();
          const trigger = event.currentTarget;
          // Focus must be inside the menu before the next key. Deferring it to
          // the next paint loses typed prefixes and can steal focus back later.
          flushSync(() => setOpenMenu(name));
          const level = trigger.parentElement?.querySelector(':scope > .drawing-menu-popover');
          const choices = Array.from(level?.querySelectorAll<HTMLElement>('button:not(:disabled), summary') ?? [])
            .filter(choice => choice.closest('.drawing-submenu-popover, .drawing-menu-popover') === level && choice.getClientRects().length);
          choices[event.key === 'ArrowUp' ? choices.length - 1 : 0]?.focus();
        }
      }}>{text}</summary>;
  }
  function navigateMenus(event: React.KeyboardEvent<HTMLElement>) {
    if (!(event.target instanceof HTMLElement) || event.altKey || event.ctrlKey || event.metaKey ||
        event.target.closest('input,textarea,select,[contenteditable="true"]')) return;
    const menu = event.target.closest<HTMLElement>('[data-drawing-menu]');
    if (!menu || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key)) return;
    const trigger = menu.querySelector<HTMLElement>(':scope > summary');
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.target === trigger && ['Home','End'].includes(event.key)) {
      const menus = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-drawing-menu]'));
      const index = menus.indexOf(menu);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? menus.length - 1
        : (index + (event.key === 'ArrowRight' ? 1 : -1) + menus.length) % menus.length;
      event.preventDefault(); event.stopPropagation();
      if (openMenu) setOpenMenu(menus[next].dataset.drawingMenu ?? null);
      menus[next].querySelector<HTMLElement>(':scope > summary')?.focus();
      return;
    }
    if (!event.target.matches('button,summary')) return;
    const level = event.target.closest('.drawing-submenu-popover, .drawing-menu-popover');
    if (!level) return;
    const choices = Array.from(level.querySelectorAll<HTMLElement>('button:not(:disabled), summary'))
      .filter(choice => choice.closest('.drawing-submenu-popover, .drawing-menu-popover') === level &&
        choice.getClientRects().length > 0 && !choice.closest('fieldset:disabled'));
    const index = choices.indexOf(event.target);
    if (index < 0 || !choices.length) return;
    event.preventDefault(); event.stopPropagation();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length;
    choices[next]?.focus();
  }
  useEffect(() => {
    const root = context?.root.current;
    if (!root) return;
    const guardControlKeys = (event: KeyboardEvent) => {
      // Custom page-space controls own their keyboard events. Mark the native
      // event before tldraw's container listener; let the control handle it.
      const target = event.target instanceof Element ? event.target : null;
      const toolbarKey = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Tab', 'Escape', 'Enter', ' '].includes(event.key) &&
        target?.closest('.drawing-snap-menu,.drawing-snap-trigger,.drawing-page-strip,.drawing-floating-palette,.drawing-corel-tools,.drawing-corel-flyout,.drawing-colour-dock,.drawing-colour-variations,.drawing-document-palette,.drawing-pick-origin,.drawing-docker-tabs,.drawing-docker-resize');
      if (toolbarKey || isDrawingPointerGestureActive(editor) || target?.closest('[data-drawing-guide-control],[data-drawing-skew-edge],[data-drawing-rotation-pivot],[data-drawing-rotate-corner][data-custom-pivot="true"]')) {
        if (['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return false;
        (event as KeyboardEvent & { isKilled?: boolean }).isKilled = true;
        if (isDrawingPointerGestureActive(editor)) event.preventDefault();
        return true;
      }
      return false;
    };
    const restoreZoomTool = () => {
      const previous = oneShotZoom.current;
      oneShotZoom.current = null;
      if (previous && editor.isIn('zoom')) editor.setCurrentTool(previous);
    };
    const afterZoom = (event: TLEventInfo) => {
      if (!oneShotZoom.current) return;
      if (!editor.isIn('zoom')) oneShotZoom.current = null;
      else if (event.type === 'pointer' && event.name === 'pointer_up' && event.button === 0 && editor.isIn('zoom.idle')) restoreZoomTool();
    };
    const keys = (event: KeyboardEvent) => {
      if (guardControlKeys(event)) return;
      // Radix handles menu navigation. Arrows here must not nudge the artwork
      // underneath a context menu or trigger single-letter drawing shortcuts.
      if (event.target instanceof Element && event.target.closest('.tlui-menu')) {
        // Radix handles Escape in document capture and removes openMenus before
        // tldraw's bubble listener sees it. Mark the same event handled so closing
        // a menu cannot also cancel the selection or a drawing interaction.
        (event as KeyboardEvent & { isKilled?: boolean }).isKilled = true;
        return;
      }
      if(event.key==='Escape' && toolGroup!==null){event.preventDefault();event.stopPropagation();setToolGroup(null);flyoutTrigger.current?.focus();return;}
      if (event.key === 'Escape' && openMenu) {
        event.preventDefault(); event.stopPropagation();
        const submenu = event.target instanceof Element ? event.target.closest<HTMLDetailsElement>('details.drawing-submenu[open]') : null;
        if (submenu) {
          submenu.open = false;
          submenu.querySelector<HTMLElement>(':scope > summary')?.focus();
        } else closeMenus(true);
        return;
      }
      const snapPanelShortcut = event.altKey && event.target instanceof Element &&
        !!event.target.closest('[data-testid="drawing-snap-options"] input[type="checkbox"]');
      if (!(event.target instanceof Element) || !snapPanelShortcut && isTypingTarget(editor, event.target) || event.isComposing ||
          event.target.closest('[role="dialog"],dialog[open]')) return;
      const modifier = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      const shortcutKeys = drawingEventKeys(event);
      const inDrawing = !!event.target.closest('.drawing-viewport');
      if (inDrawing && !modifier && !event.altKey &&
          (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10')) {
        event.preventDefault(); event.stopPropagation();
        if (!event.repeat) openDrawingContextMenu(editor);
        return;
      }
      if (openMenu || toolGroup !== null) {
        (event as KeyboardEvent & { isKilled?: boolean }).isKilled = true;
        return;
      }
      const canvasFocus = inDrawing && !event.target.closest('button,a[href],[role="button"],[role="textbox"]');
      if (canvasFocus && (event.code === 'KeyQ' || key === 'q') && !modifier && !event.altKey) {
        setCadSnapSuppressed(editor, true);
        event.preventDefault();
        // Let native Translating see Q, so it immediately refreshes the same
        // pointer with all snap targets disabled, even without a mouse move.
        return;
      }
      if (canvasFocus && event.key === 'Escape' && editor.getCurrentToolId() === 'cad-node-insert') {
        event.preventDefault(); event.stopPropagation(); finishNodeInsertion(editor); return;
      }
      if (canvasFocus && event.key === 'Escape' && oneShotZoom.current && editor.isIn('zoom')) {
        event.preventDefault(); event.stopPropagation(); restoreZoomTool(); return;
      }
      const arrow = arrowDelta[event.key as keyof typeof arrowDelta], cad = readCadSettings(editor);
      if (canvasFocus && editor.isIn('select.idle') && isCadNodeEditing(editor) && !event.altKey) {
        const allNodes = shortcutKeys === 'Ctrl+A';
        const removeNodes = !modifier && !event.shiftKey && ['Delete', 'Backspace'].includes(event.key);
        if (allNodes || removeNodes || arrow) {
          event.preventDefault(); event.stopPropagation();
          const spline = editingBSpline(editor);
          if (spline) {
            if (allNodes && !event.repeat) selectBSplineControls(editor, [...spline.controls.keys()]);
            else if (spline.indices.length && !editor.getInstanceState().isReadonly && (arrow || removeNodes && !event.repeat)) {
              const step = canvasNudgeDistance(cad, event);
              const applied = arrow ? placeBSplineControls(editor, { x: arrow[0] * step, y: -arrow[1] * step }, true)
                : changeBSplineCount(editor, 'remove');
              setNotice(applied ? '' : label('changedFailed'));
            }
            return;
          }
          if (allNodes && !event.repeat) selectAllCadNodes(editor);
          else if (!editor.getInstanceState().isReadonly && (arrow || removeNodes && !event.repeat)) {
            const nodes = getSelectedCadNodes(editor);
            if (nodes.length) {
              const step = canvasNudgeDistance(cad, event);
              const applied = arrow ? nudgeCadCurveNodes(editor, arrow[0] * step, -arrow[1] * step) : deleteCadCurveNodes(editor, nodes);
              setNotice(applied ? '' : label('changedFailed'));
            }
          }
          return;
        }
      }
      const pickIdle = canvasFocus && editor.isIn('select.idle') && !isCadNodeEditing(editor);
      const alignment = alignmentKeys.get(shortcutKeys);
      if (pickIdle && alignment && arrangementRoots(editor).length > 1) {
        event.preventDefault(); event.stopPropagation();
        if (!event.repeat) commandRef.current(alignment, true);
        return;
      }
      if (inDrawing && captureToolkitControls(editor).selectionLocked &&
          (['Delete', 'Backspace', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key) ||
            modifier && ['x', 'd', 'g', 'u', '[', ']'].includes(key))) {
        // Native shortcuts cannot move or delete a group with protected descendants.
        event.preventDefault(); event.stopPropagation();
        return;
      }
      if (cad && pickIdle && editor.getSelectedShapeIds().length && arrow && !event.altKey) {
        const amount = cadNudgeDistance(cad, event);
        event.preventDefault(); event.stopPropagation();
        if (!nudgeCadSelection(editor, arrow[0] * amount, arrow[1] * amount, cad)) setNotice(cadLabel('failed'));
        return;
      }
      const ownCommand = drawingOwnCommandForKeys(shortcutKeys);
      if (ownCommand && (!selectionShortcuts.has(ownCommand) || pickIdle)) {
        const cycle = ownCommand === 'selectNext' || ownCommand === 'selectPrevious';
        const page = ownCommand === 'previousPage' || ownCommand === 'nextPage';
        // Preserve ordinary focus navigation when there are no objects to cycle.
        if (cycle && !commandRef.current(ownCommand, true)) return;
        if (page && (!canvasFocus || event.repeat || !commandRef.current(ownCommand, true))) return;
        event.preventDefault(); event.stopPropagation();
        if (!cycle && !page && !event.repeat) commandRef.current(ownCommand, true);
        return;
      }
      const ownTool = drawingToolForKeys(shortcutKeys);
      if (ownTool && (canvasFocus || !inDrawing && /^F[5-8]$/.test(shortcutKeys))) {
        event.preventDefault(); event.stopPropagation();
        if (!event.repeat) toolRef.current(ownTool, true);
      }
    };
    const outside = (event: PointerEvent) => { if (event.target instanceof Element && !event.target.closest('.drawing-menu')) closeMenus(); };
    // Kept in a ref: this effect re-subscribes on renders between key-down and key-up.
    const spaceState = spaceRef;
    const spaceDown = (event: KeyboardEvent) => {
      if (event.key !== ' ' || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      if (!(event.target instanceof Element) || !event.target.closest('.drawing-viewport') ||
          event.target.closest('button,a[href],[role="button"],[role="dialog"]') || isTypingTarget(editor, event.target)) return;
      if (editor.getEditingShapeId()) return;
      spaceState.current = { at: performance.now(), moved: false };
    };
    const clearSpace = () => { spaceState.current = null; };
    const clearSnapBypass = () => setCadSnapSuppressed(editor, false);
    const releaseSnapBypass = (event: KeyboardEvent) => {
      if (event.code === 'KeyQ' || event.key.toLowerCase() === 'q') {
        if (isCadSnapSuppressed(editor)) setCadSnapSuppressed(editor, false);
      }
    };
    const spaceMove = (event: PointerEvent) => { if (spaceState.current && (event.movementX || event.movementY)) spaceState.current.moved = true; };
    const spaceUp = (event: KeyboardEvent) => {
      const space = spaceState.current;
      if (event.key !== ' ' || !space) return;
      const tap = !space.moved && performance.now() - space.at < 280;
      spaceState.current = null;
      // Let the canvas finish its own space-pan release first, then switch.
      if (tap) requestAnimationFrame(() => commandRef.current('togglePick'));
    };
    const keyUp = (event: KeyboardEvent) => {
      if (event.code === 'KeyZ' && editor.isIn('zoom')) {
        // The native zoom state exits on Z release. OMS offers persistent Z
        // zoom and the separate F2 one-shot.
        (event as KeyboardEvent & { isKilled?: boolean }).isKilled = true;
      }
      guardControlKeys(event);
    };
    editor.on('event', afterZoom);
    root.addEventListener('keydown', spaceDown, true);
    // Key-up can land outside the workspace once the canvas arms panning; the
    // document sees it either way, and `space` is only set by a canvas key-down.
    root.ownerDocument.addEventListener('keyup', spaceUp, true);
    root.ownerDocument.addEventListener('keyup', releaseSnapBypass, true);
    root.addEventListener('pointermove', spaceMove, true);
    root.addEventListener('keydown', keys, true);
    root.addEventListener('keyup', keyUp, true);
    window.addEventListener('blur', clearSpace);
    window.addEventListener('blur', clearSnapBypass);
    document.addEventListener('pointerdown', outside);
    return () => { root.removeEventListener('keydown', spaceDown, true); root.ownerDocument.removeEventListener('keyup', spaceUp, true); root.ownerDocument.removeEventListener('keyup', releaseSnapBypass, true); root.removeEventListener('pointermove', spaceMove, true); root.removeEventListener('keydown', keys, true); root.removeEventListener('keyup', keyUp, true); editor.off('event', afterZoom); window.removeEventListener('blur', clearSpace); window.removeEventListener('blur', clearSnapBypass); document.removeEventListener('pointerdown', outside); };
  }, [context?.root, context?.setPanel, editor, openMenu, toolGroup, cadLabel, advancedLabel, label]);
  if (!context) return null;
  const { hosts, panel, setPanel, order, onImport } = context;
  const activePanel = panel ?? lastPanel;
  function focusFonts() { setPanel('text'); setFontFocusRequest(value => value + 1); }
  function portal(slot: Slot, children: ReactNode) { const host = hosts[slot]; return host ? createPortal(children, host, slot) : null; }
  const canResize = !!state.single && state.single.type !== 'group' && controls.canEditSelection && editor.getShapeUtil(state.single).canResize(state.single);
  const canRotate = !!state.single && controls.canEditSelection && (state.single.type === 'cad-arc' || !editor.getShapeUtil(state.single).hideRotateHandle(state.single));
  const protectedForm = !!state.single && ['order-details', 'order-address', 'profile-7st'].includes(state.single.type);
  const selectedText = controls.tool === 'select' && state.selectedShapes.length > 0 && state.selectedShapes.every(shape => shape.type === 'text')
    ? state.selectedShapes as TLTextShape[] : null;
  const nextText = controls.tool === 'text';
  const textProperties = !!selectedText || nextText;
  const cadStyleSelection = controls.tool === 'select' && [...editor.getShapeAndDescendantIds([...state.selected])]
    .some(id => editor.getShape(id)?.type.startsWith('cad-'));
  const nativePropertyFields = !cadStyleSelection && !controls.tool.startsWith('cad-')
    ? styleFields.filter(field => ['fill', 'dash', 'size', 'spline', 'arrowheadStart', 'arrowheadEnd'].includes(field.id) && styles?.get(field.style)) : [];

  function styleChange(style: EnumStyleProp<string>, value: string) {
    if (!style.values.includes(value) || !captureToolkitControls(editor).canStyle) return;
    const changed = drawingTransaction(editor, () => {
      if (style === DefaultFontStyle && editor.isIn('select')) clearSelectedDrawingFontOverrides(editor);
      if (editor.isIn('select')) editor.setStyleForSelectedShapes(style, value);
      if (style === DefaultFontStyle) setNextDrawingFont(editor, value);
      else editor.setStyleForNextShapes(style, value);
    });
    if (!changed) setNotice(label('changedFailed'));
  }
  function renderStyleSelect(field: typeof styleFields[number], compact = false) {
    if (field.id === 'font' && nextText) return <NextDrawingFontPicker key={field.id} compact={compact} disabled={!controls.canStyle} onManage={focusFonts} />;
    if (field.id === 'font' && selectedText) {
      const first = drawingFontValue(selectedText[0]);
      const value = selectedText.every(shape => drawingFontValue(shape) === first) ? first : undefined;
      return <DrawingFontPicker key={field.id} value={value} compact={compact} disabled={!controls.canStyle} testId={`drawing-${compact ? 'property' : 'style'}-font`}
        onChange={font => { if (!applySelectedDrawingFont(editor, state.selected, font)) setNotice(label('changedFailed')); }} />;
    }
    const shared = styles?.get(field.style);
    if (!shared) return null;
    const value = shared.type === 'shared' ? shared.value.replace(/-legacy$/, '') : '';
    const name = compact && field.id === 'dash' ? label('outlinePattern') : compact && field.id === 'size' ? label(nextText ? 'textSizePreset' : 'sizePreset')
      : ['fill', 'dash', 'size'].includes(field.id) ? label(field.id as DrawingLabel) : tr(`toolkit.toolbar.styleFields.${field.id}`);
    const labelValue = (value: string) => field.values ? tr(`toolkit.toolbar.styleValues.${field.values}.${value}`)
      : label(({ s: 'small', m: 'medium', l: 'large', xl: 'extraLarge', fill: 'solid' } as Record<string, DrawingLabel>)[value] ?? value as DrawingLabel);
    return <label key={field.id} className={compact ? `drawing-property-field${field.id === 'font' ? ' drawing-property-font' : ''}` : undefined}>
      <span>{name}</span><select aria-label={name} value={value} disabled={!controls.canStyle} data-testid={`drawing-${compact ? 'property' : 'style'}-${field.id}`}
        onChange={event => styleChange(field.style, event.target.value)}>
        {shared.type === 'mixed' && <option value="" disabled>{tr('toolkit.toolbar.styleFields.mixed')}</option>}
        {field.style.values.filter(value => !value.endsWith('-legacy')).map(value => <option key={value} value={value}>{labelValue(value)}</option>)}
      </select>
    </label>;
  }
  async function importFiles(files: File[]) {
    if (!files.length || !onImport || editor.getInstanceState().isReadonly) return;
    setNotice('');
    const attachments = routeCanvasCadImport(editor, files, undefined, true);
    if (!attachments.length) return;
    setBusy(true);
    try { await onImport(attachments, editor.getViewportPageBounds().center); }
    catch { if (alive.current) setNotice(label('uploadFailed')); }
    finally { if (alive.current) setBusy(false); }
  }
  const queuedImports = drawingImports.get(state.page);
  function finishQueuedImport(sequence: number, imported: boolean) {
    if (queuedImports?.[0]?.sequence !== sequence) return;
    setDrawingImports(current => {
      const entries = current.get(state.page);
      if (entries?.[0]?.sequence !== sequence) return current;
      const next = new Map(current);
      if (entries.length > 1) next.set(state.page, entries.slice(1));
      else next.delete(state.page);
      return next;
    });
    if (imported) setNotice(vectorLabel('done'));
  }
  function exportFailure(error: unknown) {
    const code = error instanceof Error ? error.message : '';
    if (['asset-fetch', 'limit', 'cancelled'].includes(code)) return vectorLabel(code);
    if (code === 'stale') return workbenchLabel('changed');
    return label(['invalidOptions', 'exportEmpty', 'exportTooLarge', 'exportReduced', 'pageNeedsSize'].includes(code) ? code as DrawingLabel : 'exportFailed');
  }
  async function exportDrawing(format: 'svg' | 'png') {
    if (busy) return;
    setBusy(true); setExportError(''); setNotice(label('exportPreparing'));
    try {
      const { blob, plan, reduced, ...output } = await exportDrawingArtwork(editor, format, exportOptions, exportLifetime.current!.signal);
      if (!alive.current) return;
      const url = URL.createObjectURL(blob); const anchor = document.createElement('a');
      anchor.href = url; anchor.download = `oms-drawing.${format}`; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      const size = output.physical ? `${output.physical.widthMm.toFixed(3)} × ${output.physical.heightMm.toFixed(3)} mm` : `${output.width} × ${output.height}`;
      setNotice(`${label(output.physical ? 'exportPhysicalSize' : 'exportSize')}: ${size}. ${label('exportOmitted')}: ${plan.omitted}.${reduced ? ` ${label('exportReduced')}` : ''}`);
      setExportOpen(false);
    } catch (error) { if (alive.current) { const message = exportFailure(error); setExportError(message); setNotice(message); } }
    finally { if (alive.current) setBusy(false); }
  }
  function annotation(kind: 'comment' | 'warning' | 'explanation') {
    if (editor.getInstanceState().isReadonly) return;
    const center = editor.getViewportPageBounds().center; const id = createShapeId();
    editor.complete(); editor.setCurrentTool('select');
    drawingTransaction(editor, () => { editor.createShape({ id, type: 'order-annotation', x: center.x - 150, y: center.y - 100,
      props: { kind, icon: kind === 'warning' ? '⚠' : kind === 'explanation' ? 'ℹ' : '✎', text: '' } } as any); editor.select(id); });
    editor.focus();
  }
  const actionLabel = (action: string) => ({
    undo: tr('toolkit.canvas.undoTitle'), redo: tr('toolkit.canvas.redoTitle'), delete: tr('toolkit.canvas.deleteSelected'),
    'select-all': label('selectAll'), 'rotate-left': label('rotateLeft'), 'rotate-right': label('rotateRight'),
    'flip-horizontal': label('flipHorizontal'), 'flip-vertical': label('flipVertical'), forward: label('forward'), backward: label('backward'),
    lock: label('lock'), fit: tr('toolkit.canvas.fit'), 'fit-selection': tr('toolkit.toolbar.fitSelection'), 'zoom-reset': tr('toolkit.toolbar.actualSize'),
    'distribute-horizontal': tr('toolkit.toolbar.distributeHorizontal'), 'distribute-vertical': tr('toolkit.toolbar.distributeVertical'),
  } as Record<string, string>)[action] ?? (action.startsWith('align-') ? tr(`toolkit.toolbar.align.${action.slice(6)}`) : tr(`toolkit.toolbar.${action}`));
  const actionEnabled = (action: string) => {
    if (action === 'undo') return controls.canUndo; if (action === 'redo') return controls.canRedo;
    if (['fit', 'select-all'].includes(action)) return controls.hasShapes;
    if (action === 'fit-selection') return controls.canFitSelection;
    if (action === 'zoom-reset') return true;
    if (action === 'group') return controls.canGroup; if (action === 'ungroup') return controls.canUngroup;
    if (isAlignmentCommand(action)) return controls.canAlign && arrangeCount > 1;
    if (action.startsWith('distribute-')) return controls.canDistribute && arrangeCount >= 3;
    return controls.canEditSelection;
  };
  const menuActions = (actions: readonly DrawingCommandId[]) => actions.map(action => {
    const key = (drawingCommands[action] as DrawingCommandSpec).keys;
    const name = actionLabel(action);
    const state = commandState(action);
    return <button type="button" key={action} disabled={!state.enabled}
      aria-keyshortcuts={key ? ariaDrawingKeys(key) : undefined} title={key ? `${name} (${formatDrawingKeys(key)})` : undefined}
      onClick={state.run} data-testid={`drawing-action-${action}`}>
      {name}
    </button>;
  });
  const fieldNames = { x: 'positionX', y: 'positionY', w: 'width', h: 'height', rotation: 'rotation' } as const;
  function transformField(field: DrawingTransformField, inspector = false) {
    const fieldLabel = label(fieldNames[field]);
    const name = inspector ? `${label('properties')} · ${fieldLabel}` : fieldLabel;
    const key = `${state.single?.id ?? ''}-${field}`;
    const disabled = protectedForm || (field === 'w' || field === 'h' ? !canResize : field === 'rotation' ? !canRotate : !controls.canEditSelection);
    return <CadNumberField key={key} field={field} label={name} value={cadSelection?.[field]}
      settings={settings} anchor={cadAnchor} proportional={proportional} disabled={disabled}/>;
  }
  const panelLabel = (mode: Exclude<Panel, null>) => mode === 'views' ? words.commands['dock-views'] : mode === 'clipart' ? productionLabel('clipart') : mode === 'pen' ? penLabel('title') : mode === 'guides' ? guideLabel('title') : mode === 'snap' ? snapLabel('title') : mode === 'cad' ? cadLabel('cad') : mode === 'properties' || mode === 'objects' ? label(mode) : workbenchLabel(mode);
  function switchDocker(mode: Panel) {
    setToolGroup(null);
    setPanel(mode);
  }
  const groupLabel = (group: typeof toolGroups[number]) => {
    if (words.groups[group.id]) return words.groups[group.id];
    if (group.id === 'nodes') return productionLabel('editShapeTools');
    if (group.id === 'ellipse') return productionLabel('circles');
    if (group.id === 'dimension') return workbenchLabel('measure');
    return group.id === 'curves' || group.id === 'shapes' || group.id === 'annotations' ? workbenchLabel(group.id) : toolLabel(group.tools[0]);
  };
  const toolActive = (tool: DrawingToolId) => {
    if (tool === 'nodes') return nodeEditing || controls.tool === drawingToolTargets.nodes.propertyTool;
    if (tool === 'free-transform') return skewMode;
    if (['fx-contour', 'fx-blend', 'cad-drill-row', 'cad-bolt-circle', 'spiral', 'fx-repeat', 'fx-radial', 'fx-shaping', 'outline'].includes(tool)) return false;
    if (tool === 'select') return controls.tool === 'select' && !nodeEditing && !skewMode;
    if (tool === 'clipart') return panel === 'clipart';
    if (tool === 'cad-measure-tools') return panel === 'measure';
    return drawingToolAlias(controls.tool) === tool;
  };
  const fullscreenLabel = productionLabel(context.fullscreen ? 'exitFullscreen' : 'fullscreen');
  function toggleFullscreen() {
    closeMenus(true);
    setToolGroup(null);
    void context?.toggleFullscreen().catch(() => setNotice(productionLabel('fullscreenFailed')));
  }
  /** Every menu, Quick access and shortcut resolves through here, so they never disagree. */
  function commandState(id: DrawingCommandId): DrawingCommandState {
    const spec: DrawingCommandSpec = drawingCommands[id];
    const copyOrRepeat = id === 'duplicate' || id === 'duplicateInPlace' || id === 'repeatLast';
    const blocked = (controls.readOnly && !spec.readOnly) || (copyOrRepeat && nodeEditing);
    const make = (enabled: boolean, action: () => boolean | void, checked?: boolean, keepMenu = false): DrawingCommandState => ({
      enabled: enabled && !blocked, checked,
      run: () => {
        if (!enabled || blocked || (!spec.readOnly && editor.getInstanceState().isReadonly)) return false;
        // The key handler still consumes Ctrl+D/R to suppress bookmarks and reload.
        // Draft and pointer ownership can change between the last render and keydown.
        if (copyOrRepeat && (hasCanvasDraft(editor) || editor.inputs.isPointing || editor.inputs.isDragging ||
            isDrawingPointerGestureActive(editor) || isCadNodeEditing(editor) || editor.getEditingShapeId() ||
            (editor.isIn('select') && !editor.isIn('select.idle')) || captureToolkitControls(editor).selectionLocked)) return false;
        if (!keepMenu) closeMenus();
        if (action() === false) return false;
        if (drawingRepeatable.has(id)) setLastCommand(id);
        return true;
      },
    });
    const cad = (section: CadFocusRequest['section'], enabled = true) => make(enabled, () => focusCad(section));
    if (isEditorCommand(id)) return make(actionEnabled(id), () => command(id));
    switch (id) {
      case 'dock-properties': case 'dock-objects': case 'dock-text': case 'dock-arrange': case 'dock-measure':
      case 'dock-guides': case 'dock-snap': case 'dock-views': case 'dock-pen': case 'dock-cad': case 'dock-clipart': {
        const mode = id.slice(5) as DrawingDocker;
        return make(true, () => { setToolGroup(null); setPanel(panel === mode ? null : mode); }, panel === mode);
      }
      case 'import': return make(!busy && !!onImport, () => input.current?.click());
      case 'importDxf': return cad('importDxf');
      case 'importVector': return cad('importVector');
      case 'export': return make(true, () => setExportOpen(true));
      case 'exportCdr': case 'printSeparations': case 'printInks': return cad(id);
      case 'publishPdf': return cad('publishPdf');
      case 'exportDxf': return cad('exportDxf');
      case 'files': return cad('files');
      case 'preflight': return cad('preflight');
      case 'cut': return make(!!nativeActions.cut && controls.canEditSelection, () => { nativeActions.cut?.onSelect('menu'); });
      case 'copy': return make(!!nativeActions.copy && controls.selected > 0, () => { nativeActions.copy?.onSelect('menu'); });
      case 'paste': return make(!!nativeActions.paste, () => { nativeActions.paste?.onSelect('menu'); });
      case 'repeat': return make(true, openRepeat);
      case 'selectNodes': return make(controls.canEditSelection && state.single?.type === 'cad-bezier' && canSelectPageArtwork(editor), () => {
        if (!canSelectPageArtwork(editor) || !selectAllCadNodes(editor)) return false;
        leaveBSplineControls(editor);
        focusCad('nodes');
        editor.focus();
        return true;
      });
      case 'selectText': case 'selectBitmaps': case 'selectGroups':
      case 'selectOpenCurves': case 'selectClosedCurves': return make(controls.hasShapes && canSelectPageArtwork(editor), () => {
        const kinds = { selectText: 'text', selectBitmaps: 'image', selectGroups: 'group', selectOpenCurves: 'open', selectClosedCurves: 'closed' } as const;
        const kind = kinds[id];
        const count = selectPageArtwork(editor, kind);
        if (count === null) { setNotice(selectSameLabel('pickRequired')); return false; }
        if (!count) { setNotice(selectSameLabel('noMatches')); return false; }
        setCadNodeEditing(editor, false);
        setDrawingSkewMode(editor, false);
        setNotice({ text: selectSameLabel(kind === 'open' ? 'openMatches' : kind === 'closed' ? 'closedMatches' : 'selected').replace('{count}', String(count)),
          selection: editor.getSelectedShapeIds() });
        editor.focus();
        return true;
      });
      case 'replaceColour': return make(true, () => { setPanel('objects'); setReplaceColourRequest(value => value + 1); });
      case 'selectSame': return make(true, openSelectSame);
      case 'findReplace': return make(true, openFindReplace);
      case 'copyProperties': return make(true, openAppearance);
      case 'zoom-in': return make(true, () => command('zoom-in'));
      case 'zoomArea': return make(true, () => {
        const previous = editor.root.getCurrent()?.id;
        if (!previous || previous === 'zoom' || hasCanvasDraft(editor) || editor.inputs.isPointing || editor.inputs.isDragging) return false;
        oneShotZoom.current = previous;
        editor.setCurrentTool('zoom');
        editor.focus();
      });
      case 'zoom-out': return make(true, () => command('zoom-out'));
      case 'previousView': return make(hasPreviousView, viewHistory.restore);
      case 'nextView': return make(hasNextView, viewHistory.next);
      case 'fitPageWidth': case 'fitPageHeight': return make(!!pageBounds, () => {
        const ok = fitDrawingPageAxis(editor, id === 'fitPageWidth' ? 'width' : 'height');
        if (!ok) setNotice(label('changedFailed'));
        return ok;
      });
      case 'fitArtwork': return make(hasArtwork, () => { if (fitDrawingArtwork(editor)) return true; setNotice(label('noVisibleArtwork')); return false; });
      case 'fitPage': return make(!!pageBounds, () => { if (!fitDrawingPage(editor)) setNotice(label('changedFailed')); });
      case 'fullscreen': return make(true, toggleFullscreen, context!.fullscreen);
      case 'rulers': return make(true, () => context!.setRulers(!context!.rulers), context!.rulers);
      case 'grid': return make(true, () => command('grid'), state.grid);
      case 'snap': return make(true, () => command('snap'), !state.snap);
      case 'snapObjects':
      case 'snapGrid':
      case 'snapGuides':
      case 'snapPage': {
        const targets = { snapObjects: 'objects', snapGrid: 'grid', snapGuides: 'guidelines', snapPage: 'page' } as const;
        const target = targets[id];
        return make(canWriteCadSnapSettings(editor), () => writeCadSnapSettings(editor, { [target]: !readCadSnapSettings(editor)[target] }), state.snapTargets[target]);
      }
      case 'guidesVisible': return make(guides.valid && !drawingGuidesBusy(editor), toggleGuides, guides.visible);
      case 'snapOptions': return make(true, () => setPanel('snap'));
      case 'wireframe': return make(!!context, () => context?.setWireframe(!context.wireframe), context?.wireframe ?? false);
      case 'surface': return make(true, () => setCanvasSurface(canvasSurface === 'blueprint' ? 'paper' : 'blueprint'), canvasSurface === 'blueprint');
      case 'penSettings': return make(true, () => setPanel('pen'));
      case 'pageSetup': return cad('pageSetup');
      case 'renamePage': return make(true, () => setRenamingPage({ id: activePage.id, name: activePage.name }));
      case 'insertPageBefore':
      case 'insertPageAfter':
        return make(multiplePages && pages.length < editor.options.maxPages, () =>
          addNumberedDrawingPage(editor, label('pageNew'), id === 'insertPageBefore' ? 'before' : 'after'));
      case 'movePageEarlier':
      case 'movePageLater': {
        const index = pages.findIndex(page => page.id === activePage.id);
        const earlier = id === 'movePageEarlier';
        return make(multiplePages && index >= 0 && !!pages[index + (earlier ? -1 : 1)], () => moveDrawingPage(editor, earlier ? 'earlier' : 'later'));
      }
      case 'previousPage':
      case 'nextPage': {
        const index = pages.findIndex(page => page.id === editor.getCurrentPageId());
        const target = index < 0 ? undefined : pages[index + (id === 'previousPage' ? -1 : 1)];
        return make(multiplePages && !!target, () => {
          if (!target || !switchDrawingPage(editor, target.id)) return false;
          editor.focus();
        });
      }
      case 'document': return cad('document');
      case 'guidesSetup': return make(true, openGuides);
      case 'boltCircle': return make(true, () => { setPanel('measure'); setBoltRequest(value => value + 1); });
      case 'drillRow': return make(true, () => { setPanel('measure'); setDrillRequest(value => value + 1); });
      case 'measure': return make(true, () => setPanel('measure'));
      case 'nest': return make(true, () => openArrange('nest'));
      case 'clipart': return make(true, () => setPanel('clipart'));
      case 'combine': return make(controls.canEditSelection && !!settings, () => compound('combine'));
      case 'breakApart': return make(controls.canEditSelection && !!settings, () => compound('breakApart'));
      case 'reverseOrder': return make((captureDrawingObjectStack(editor)?.selected.length ?? 0) >= 2, reverseObjectOrder);
      case 'frontLayer':
      case 'backLayer': {
        const plan = prepareDrawingObjectOrder(editor, { kind: 'layer-edge', side: id === 'frontLayer' ? 'front' : 'behind' });
        return make(!!plan, () => {
          if (!plan || !applyDrawingObjectOrder(editor, plan)) return false;
          editor.focus();
        });
      }
      case 'relativeOrder': return make(true, openObjectOrder);
      case 'productionLayers': return make(true, openProductionLayers);
      case 'transform': return make(true, openTransform);
      case 'swapPositions': return make(true, () => { openArrange('swap'); setSwapRequest(value => value + 1); });
      case 'mirrorCopy': return make(true, () => openArrange('mirror'));
      case 'skew': return { ...make(skewMode || !skewSelection.error, togglePickSkew, skewMode), title: skewSelection.error ? skewErrorText(skewSelection.error) : pickSkewLabel('help') };
      case 'arrange': return make(true, () => openArrange('align'));
      case 'weld': case 'trim': case 'intersect': case 'frontMinusBack': case 'backMinusFront': case 'boundary':
        return cad(id, !!settings && !!(id === 'boundary' ? shapingSources?.boundary : shapingSources?.multiple));
      case 'shaping': return cad('shaping');
      case 'join': return cad('join');
      case 'joinBatch': return cad('joinBatch');
      case 'simplify': return cad('simplify', !!settings && !!shapingSources?.multiple && shapingSources.boundary);
      case 'knife': return cad('knife');
      case 'corners': return cad('corners');
      case 'convert': return make(controls.canEditSelection, () => {
        const calibration = readCadSettings(editor);
        if (!calibration || getCadCurveConversionIssue(editor)) {
          focusCad('convert');
          return;
        }
        const applied = convertSelectionToCurves(editor, calibration);
        setNotice(advancedLabel(applied ? 'converted' : 'failed'));
        if (applied) editor.focus();
        return applied;
      });
      case 'outlineObject': return cad('outlineObject');
      case 'artworkClip': return make(true, () => openArrange('artworkClip'));
      case 'nodes': return cad('nodes');
      case 'nodeArrange': return cad('nodeArrange');
      case 'nodeReduce': return cad('nodeReduce');
      case 'rectangleCorners': return cad('rectangle');
      case 'polygonShape': return cad('polygon');
      case 'spiral': return cad('spiral');
      case 'blockArrow': return cad('blockArrow');
      case 'ellipseSegments': return cad('ellipse');
      case 'paint': return cad('paint');
      case 'gradientFill': return cad('gradientFill');
      case 'outline': return cad('outline');
      case 'outlineColor': return cad('outlineColor');
      case 'contour': return cad('offset');
      case 'blend': return cad('blend');
      case 'midline': return cad('midline');
      case 'commonTangents': return cad('commonTangents');
      case 'radial': return make(true, () => openArrange('radial'));
      case 'repeatPath': return make(true, () => openArrange('pathRepeat'));
      case 'lettering': return cad('lettering');
      case 'fitTextPath': return cad('fitTextPath');
      case 'trace': return cad('trace');
      case 'textDocker': return make(true, () => setPanel('text'));
      case 'fonts': return make(true, focusFonts);
      case 'closeDocker': return make(!!panel, () => setPanel(null));
      case 'repeatLast': {
        if (!lastCommand || lastCommand === 'repeatLast') return { ...make(false, () => false), title: words.ui.nothingToRepeat };
        const title = typeof lastCommand === 'string' ? words.commands[lastCommand] : arrangementRepeatTitle(lastCommand, workbenchLabel, settings);
        const target = typeof lastCommand === 'string' ? commandState(lastCommand) : {
          enabled: canRepeatArrangement(editor, lastCommand),
          run: () => canRepeatArrangement(editor, lastCommand) && arrangeSelection(lastCommand.options),
        };
        return { ...make(target.enabled, () => {
          if (!target.run()) return false;
          flash(`${words.ui.repeated}: ${title}`, 'Ctrl+R');
          return true;
        }), title: `${words.commands.repeatLast}: ${title}` };
      }
      case 'duplicateInPlace': return make(controls.canEditSelection, duplicateInPlace);
      case 'selectNext': return make(controls.hasShapes, () => cycleSelection(1));
      case 'selectPrevious': return make(controls.hasShapes, () => cycleSelection(-1));
      case 'centerToPage': return make(controls.canEditSelection && !!pageBounds, () => arrangeSelection({ kind: 'center-page' }));
      case 'togglePick': return make(controls.tool !== 'select' || nodeEditing || skewMode || !!previousTool.current, togglePick);
      case 'options': return cad('document');
      case 'quickAccess': return make(true, () => setQuick('search'));
      case 'shortcuts': return make(true, () => setQuick('shortcuts'));
      default: {
        const unhandled: never = id;
        throw new Error(`Unhandled drawing command: ${unhandled}`);
      }
    }
  }
  commandRef.current = (id, fromKeyboard = false) => {
    const item = commandState(id);
    if (!item.run()) return false;
    const spec: DrawingCommandSpec = drawingCommands[id];
    if (fromKeyboard && id !== 'repeatLast' && id !== 'quickAccess' && id !== 'shortcuts') flash(words.commands[id].replace(/…$/, ''), spec.keys);
    return true;
  };
  toolRef.current = (tool, fromKeyboard = false) => {
    if (chooseTool(tool) && fromKeyboard) flash(toolLabel(tool), drawingToolKeys[tool]);
  };
  function flash(text: string, keys?: string) { setHud(previous => ({ text, keys, serial: (previous?.serial ?? 0) + 1 })); }
  /** Desktop "+": a copy exactly on top, selected, ready to move. */
  function duplicateInPlace() {
    const applied = duplicateDrawingSelection(editor, { x: 0, y: 0 });
    setNotice(applied ? '' : label('changedFailed'));
    return applied;
  }
  /** Tab / Shift+Tab walk through top-level objects in stacking order. */
  function cycleSelection(direction: 1 | -1) {
    const page = editor.getCurrentPageId();
    const candidates = editor.getCurrentPageShapesSorted().filter(shape => shape.parentId === page && !editor.isShapeOrAncestorLocked(shape));
    if (!candidates.length) return false;
    const selected = editor.getSelectedShapeIds();
    const index = selected.length ? candidates.findIndex(shape => shape.id === selected[selected.length - 1]) : -1;
    const next = candidates[drawingCycleIndex(candidates.length, index, direction)];
    editor.complete(); editor.setCurrentTool('select'); editor.select(next.id);
    editor.focus();
    return true;
  }
  /** Space tap: jump to Pick, tap again to return to the tool you were using. */
  function togglePick() {
    const nativeTool = editor.getCurrentToolId();
    const current = isCadNodeEditing(editor) ? 'nodes' : isDrawingSkewMode(editor) ? 'free-transform' :
      nativeTool === 'geo' ? String(editor.getStyleForNextShape(GeoShapeGeoStyle)) : drawingToolAlias(nativeTool);
    if (current !== 'select') {
      previousTool.current = isDrawingToolId(current) ? current : null;
      if (chooseTool('select')) { flash(toolLabel('select'), 'Space'); return true; }
    } else if (previousTool.current) {
      const back = previousTool.current; previousTool.current = null;
      if (chooseTool(back)) { flash(toolLabel(back), 'Space'); return true; }
    }
    return false;
  }
  /** Double-click on a toolbox tool, as on the desktop: the tool's "big" action or its options. */
  function toolDoubleClick(tool: string) {
    const actions: Record<string, () => void> = {
      select: () => { command('select-all'); flash(words.commands['select-all'], 'Ctrl+A'); },
      nodes: () => focusCad('nodes'), zoom: () => command('fit'), hand: () => { if (!pageBounds || !fitDrawingPage(editor)) command('fit'); },
      rectangle: () => pageFrame(), ellipse: () => focusCad('ellipse'), pentagon: () => focusCad('polygon'), star: () => focusCad('polygon'),
      'block-arrow': () => focusCad('blockArrow'), spiral: () => focusCad('spiral'),
      'cad-bolt-circle': () => commandRef.current('boltCircle'), 'cad-drill-row': () => commandRef.current('drillRow'),
      'cad-graph-paper': () => context.root.current?.querySelector<HTMLInputElement>('[data-testid="graph-paper-columns"]')?.select(),
      text: () => setPanel('text'), 'cad-freehand': () => setPanel('pen'), draw: () => setPanel('pen'), 'cad-dimension': () => setPanel('measure'), 'cad-dimension-horizontal': () => setPanel('measure'), 'cad-dimension-vertical': () => setPanel('measure'), 'cad-dimension-angular': () => setPanel('measure'),
      paint: () => focusCad('paint'), outline: () => focusCad('outline'), eyedropper: () => openAppearance(), clipart: () => setPanel('clipart'),
    };
    (actions[tool] ?? (() => setPanel('properties')))();
  }
  /** Double-click Rectangle: an outline exactly the size of the page. */
  function pageFrame() {
    if (controls.readOnly) return;
    const page = drawingPageBounds(editor);
    if (!page) { focusCad('pageSetup'); return; }
    const id = createShapeId();
    editor.complete(); editor.setCurrentTool('select');
    const created = drawingTransaction(editor, () => {
      const calibrated = readCadSettings(editor);
      if (calibrated) editor.createShape({ id, type: 'cad-path', x: page.x, y: page.y,
        props: { closed: true, points: [{ x: 0, y: 0 }, { x: page.w, y: 0 }, { x: page.w, y: page.h }, { x: 0, y: page.h }] },
        meta: newCadOutlineMeta(editor, calibrated) } as any);
      else editor.createShape({ id, type: 'geo', x: page.x, y: page.y, props: { geo: 'rectangle', w: page.w, h: page.h, fill: 'none', dash: 'solid' } } as any);
      if (!editor.getShape(id)) throw new Error('Page frame could not be created');
      editor.select(id);
    });
    if (created) flash(words.ui.pageFrame); else setNotice(label('changedFailed'));
  }
  const quickItems = quick ? buildQuickAccessItems(commandState, toolCategories.flatMap(section => section.groups.flatMap(group => group.tools.map(tool => ({
    id: tool, label: toolLabel(tool), icon: tool, active: toolActive(tool), section: section.id, family: group.id,
    enabled: toolEnabled(tool), run: () => chooseTool(tool),
  })))), words) : [];
  const shapeName = (type: string | null) => type ? words.shapes[type] ?? words.shapes.curve : words.shapes.curve;
  const selectionText = !selectionSummary.count ? words.ui.noSelection
    : selectionSummary.count === 1 ? `${shapeName(selectionSummary.type)}${cadSelection && settings ? ` · ${Number(cadSelection.w?.toFixed(settings.precision) ?? 0)} × ${Number(cadSelection.h?.toFixed(settings.precision) ?? 0)} ${settings.unit}` : ''}`
    : `${selectionSummary.count} ${words.ui.objectsSelected}${selectionSummary.type ? ` · ${shapeName(selectionSummary.type)}` : ''}`;
  const inspectingSelection = controls.tool === 'select' && state.selected.length > 0;
  const inspectingPage = controls.tool === 'select' && !inspectingSelection;
  const activeToolName = controls.tool === 'cad-node-insert' ? advancedLabel('insertNodes')
    : controls.tool === 'cad-guide-two' && guideRelation
    ? guideLabel(guideRelation === 'parallel' ? 'parallelThroughPoint' : 'perpendicularThroughPoint')
    : toolLabel(nodeEditing ? 'nodes' : drawingToolAlias(controls.tool));
  const inspectorTarget = inspectingSelection ? selectionText
    : controls.tool === 'select' ? pages.find(page => page.id === state.page)?.name ?? label('pageNavigator')
    : activeToolName;
  const inspectorStyles = [
    { id: 'appearance', name: label(inspectingPage ? 'nextObject' : 'appearance'), ids: ['fill', 'dash', 'size'] },
    { id: 'text', name: workbenchLabel('text'), ids: ['font', 'textAlign', 'horizontalAlign', 'verticalAlign'] },
    { id: 'geometry', name: label('geometry'), ids: ['geo', 'spline', 'arrowheadStart', 'arrowheadEnd'] },
  ];
  const propertyLink = (icon: string, name: string, open: () => void) =>
    <button type="button" onClick={open}><Icon name={icon}/><span>{name}</span><Icon name="chevron"/></button>;
  const guideHint = guideRelation === 'parallel' ? 'parallelPointHint' : guideRelation === 'perpendicular' ? 'perpendicularPointHint' : 'twoPointHint';
  const knifeHint = controls.tool === 'cad-knife' ? advancedLabel(isKnifeTarget(state.single) ? 'knifeDrawHint' : 'knifePickTarget') : '';
  const trimStatus = useValue('Segment trim status', () => {
    if (editor.getCurrentToolId() !== 'cad-segment-trim' || editor.getInstanceState().isReadonly) return null;
    const { review, issue } = segmentTrimHover(editor).get();
    if (review?.scene === editor.getCurrentPageShapesSorted()) return 'trimReady';
    return issue ? ({
      protected: 'trimProtected', filled: 'trimFilled', unbounded: 'trimUnbounded',
      limit: 'trimLimit', changed: 'trimChanged'
    } as const)[issue] : 'trimHover';
  }, [editor]);
  const brushHint = useValue('Eyedropper status', () => {
    if (editor.getCurrentToolId() !== 'eyedropper') return null;
    const brush = appearanceBrush(editor).get();
    return brush.notice ?? (brush.phase === 'apply' ? 'brushHint' : 'sampleHint');
  }, [editor]);
  const paperHint = useValue('Graph paper instructions', () => {
    if (editor.getCurrentToolId() !== 'cad-graph-paper') return '';
    const draft = graphPaperSession(editor).draft.get();
    const touching = !draft.shared && (Number(draft.columns) > 1 && Number(draft.gapX) === 0 ||
      Number(draft.rows) > 1 && Number(draft.gapY) === 0);
    return (draft.fixed ? words.paper.click : words.paper.drag) + (touching ? ' ' + words.paper.double : '');
  }, [editor, words]);
  const statusText = paperHint || (brushHint ? appearanceLabel(brushHint) : trimStatus ? words.ui[trimStatus] : knifeHint ? knifeHint : controls.tool === 'cad-guide-two' ? guideLabel(guideHint) : freehandHint ? freehandHint : rotationPreview ? rotationPreview.error ? rotationLabel(rotationPreview.error) : rotationPreview.kind === 'pivot' ? rotationLabel('help') : `${pickSkewLabel('mode')}: ${Number(rotationPreview.angle.toFixed(2))}°` : skewGesture ? skewGesture.error ? skewErrorText(skewGesture.error) : `${pickSkewLabel('mode')}: ${Number(skewGesture.angle.toFixed(2))}°${skewGesture.limited ? ` · ${pickSkewLabel('limit')}` : ''}` : pickGuideSnap ? snapLabel(pickGuideSnap.feature?.kind ?? (pickGuideSnap.page ? 'page' : 'guidelines')) : notice || (activeSnap ? snapLabel(activeSnap.kind) : controls.readOnly ? label('readOnly') : controls.tool === 'cad-freehand' ? penLabel('drawHelp') : controls.selectionLocked ? label('locked') : skewMode ? pickSkewLabel('help') : constructionHint ? `${constructionHint} · ${workbenchLabel('constructionKeys')}` : controls.tool === 'cad-polyline' ? cadLabel('polylineKeys') : controls.tool === 'cad-bezier' ? advancedLabel('bezierKeys') : ''));

  return <>
    {portal('commands', <>
      <strong className="drawing-title">OMS<span>Draw</span></strong>
      <DrawingMenuBar label={words.ui.menuBar} resolve={commandState} openMenu={openMenu} onKeyDown={navigateMenus}
        summary={(id: DrawingMenuId, text: string) => menuSummary(id, text)}
        toolSections={toolCategories.map(category => ({
          id: category.id, label: words.sections[category.id], tools: category.groups.flatMap(group => group.tools),
        }))}
        toolRow={tool => <button type="button" key={tool} className="drawing-menu-item" aria-pressed={toolActive(tool)} disabled={!toolEnabled(tool)}
          onClick={() => chooseTool(tool)} data-drawing-tool={tool}>
          <span className="drawing-menu-item-icon"><Icon name={tool} /></span><span className="drawing-menu-item-label">{toolLabel(tool)}</span>
          {shortcut[tool] && <kbd>{shortcut[tool]}</kbd>}
        </button>} />
      <div className="drawing-fullscreen-action">
        <ToolButton icon={context.fullscreen ? 'exit-fullscreen' : 'fullscreen'} testId="drawing-fullscreen"
          label={fullscreenLabel} active={context.fullscreen} onClick={toggleFullscreen}>
          <span>{fullscreenLabel}</span>
        </ToolButton>
      </div>
    </>)}
    {portal('standard', <>
      <ToolButton icon="import" testId="drawing-import" label={`${label('import')} (${formatDrawingKeys('Ctrl+I')})`} disabled={!commandState('import').enabled} onClick={() => commandRef.current('import')} />
      {!!queuedImports?.length && <ToolButton icon="files" testId="drawing-import-queue-open" label={label('reviewQueuedDrawings')} onClick={() => focusCad('files')} />}
      <ToolButton icon="export" testId="drawing-export" label={`${words.ui.standardExport} (${formatDrawingKeys('Ctrl+E')})`} onClick={() => commandRef.current('export')} />
      <span className="drawing-divider" />
      <ToolButton icon="undo" testId="drawing-undo" label={`${actionLabel('undo')} (Ctrl+Z)`} disabled={!commandState('undo').enabled} onClick={() => commandRef.current('undo')} />
      <ToolButton icon="redo" testId="drawing-redo" label={`${actionLabel('redo')} (Ctrl+Shift+Z)`} disabled={!commandState('redo').enabled} onClick={() => commandRef.current('redo')} />
      <span className="drawing-divider" />
      {(['cut', 'copy', 'paste'] as const).map(id => { const item = commandState(id); return <ToolButton key={id} icon={id} testId={`drawing-${id}`}
        label={`${words.commands[id]} (${formatDrawingKeys(drawingCommands[id].keys)})`} disabled={!item.enabled} onClick={item.run} />; })}
      <ToolButton icon="duplicate" testId="drawing-duplicate" label={`${actionLabel('duplicate')} (${formatDrawingKeys('Ctrl+D')})`} disabled={!commandState('duplicate').enabled} onClick={() => commandRef.current('duplicate')} />
      <span className="drawing-divider" />
      <ToolButton icon="fit" testId="drawing-fit" label={`${actionLabel('fit')} (F4)`} disabled={!actionEnabled('fit')} onClick={() => command('fit')} />
      <ToolButton icon="fit-selection" testId="drawing-fit-selection" label={`${actionLabel('fit-selection')} (Shift+F2)`} disabled={!actionEnabled('fit-selection')} onClick={() => command('fit-selection')} />
      <span className="drawing-divider" />
      <div className="drawing-zoom" aria-label={label('zoom')} title={label('zoomWheel')}>
        <ToolButton label={label('zoomOut')} onClick={() => command('zoom-out')}>−</ToolButton>
        <DrawingZoomOptions label={label('zoom')} onChange={value => {
          const actions: Record<string, DrawingCommandId> = {
            page: 'fitPage', width: 'fitPageWidth', height: 'fitPageHeight', previous: 'previousView', next: 'nextView',
            artwork: 'fitArtwork', fit: 'fit', selection: 'fit-selection'
          };
          if (value === 'views') { switchDocker('views'); return; }
          if (Object.hasOwn(actions, value)) { commandRef.current(actions[value]); return; }
          if (value.startsWith('view:')) {
            if (!savedViews || !recallDrawingView(editor, savedViews, Number(value.slice(5)))) setNotice(label('changedFailed'));
            return;
          }
          if (!Number.isFinite(Number(value)) || Number(value) <= 0) return;
          const center = editor.getViewportPageBounds().center, viewport = editor.getViewportScreenBounds();
          const z = Number(value);
          editor.setCamera({ x: viewport.w / (2 * z) - center.x, y: viewport.h / (2 * z) - center.y, z });
        }}>
          <option value="previous" disabled={!hasPreviousView}>{words.commands.previousView}</option>
          <option value="next" disabled={!hasNextView}>{words.commands.nextView}</option>
          <option value="artwork" disabled={!hasArtwork}>{words.commands.fitArtwork}</option>
          {pageBounds && <option value="page">{label('pageFit')}</option>}
          <option value="fit" disabled={!controls.hasShapes}>{actionLabel('fit')}</option><option value="selection" disabled={!controls.canFitSelection}>{actionLabel('fit-selection')}</option>
          {pageBounds && <><option value="width">{words.commands.fitPageWidth}</option>
            <option value="height">{words.commands.fitPageHeight}</option></>}
          <option value="views">{words.commands['dock-views']}</option>
          {!!savedViews?.views.length && <optgroup label={words.commands['dock-views']}>
            {savedViews.views.map((view, i) => <option key={view.name} value={'view:' + i}>{view.name}</option>)}
          </optgroup>}
        </DrawingZoomOptions>
        <ToolButton label={label('zoomIn')} onClick={() => command('zoom-in')}>+</ToolButton>
      </div>
      <span className="drawing-divider" />
      <DrawingSnapMenu root={context.root} resolve={commandState}/>
      <ToolButton icon="grid" testId="drawing-standard-grid" label={words.commands.grid} active={state.grid} onClick={() => command('grid')}/>
      <ToolButton icon="rulers" testId="drawing-standard-rulers" label={words.commands.rulers} active={context.rulers} onClick={() => context.setRulers(!context.rulers)} />
      <span className="drawing-divider" />
      <ToolButton icon="files" testId="drawing-files" label={vectorLabel('files')} onClick={() => focusCad('files')} />
      <ToolButton icon="preflight" testId="drawing-standard-preflight" label={words.commands.preflight} onClick={() => focusCad('preflight')} />
      <button type="button" className="drawing-quick-trigger" onClick={() => setQuick('search')} aria-keyshortcuts={ariaDrawingKeys('Ctrl+/')} data-testid="drawing-quick-trigger"
        title={`${words.ui.quickAccessTitle} (${formatDrawingKeys('Ctrl+/')})`}>
        <Icon name="command-search" /><span>{words.ui.quickAccessPlaceholder}</span><kbd>{formatDrawingKeys('Ctrl+/')}</kbd>
      </button>
      <input ref={input} type="file" hidden multiple accept={[
        DRAWING_FILE_ACCEPT,
        order ? '.png,.jpg,.jpeg,.webp,.gif' :
          'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,audio/mpeg,audio/wav,audio/ogg,audio/mp4,.mp3,.wav,.ogg,.m4a',
      ].join(',')}
        onChange={event => { void importFiles(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
    </>)}
    {portal('properties', <>
      {textProperties ? <span className="drawing-property-caption">{label(nextText ? 'nextText' : 'selectedText')}{selectedText && selectedText.length > 1 ? ` · ${selectedText.length}` : ''}</span>
        : <span className="drawing-tool-name" title={controls.tool === 'select' ? label(nodeEditing ? 'nodeMarquee' : 'pickMarquee') : undefined}>
          {activeToolName}</span>}<span className="drawing-divider" />
      {controls.tool === 'select' && !nodeEditing && <DrawingPickProperties settings={settings} anchor={cadAnchor} onAnchor={setCadAnchor}
        proportional={proportional} onProportional={() => setProportional(value => !value)} disabled={!controls.canEditSelection || protectedForm}/>}
      {controls.tool === 'select' && !nodeEditing && arrangeCount >= 2 &&
        <div className="drawing-property-actions" role="group" aria-label={words.submenus.alignDistribute} data-testid="drawing-pick-layout">
          <ToolButton icon={drawingCommands.arrange.icon} label={`${words.commands.arrange} (${formatDrawingKeys(drawingCommands.arrange.keys)})`}
            active={panel === 'arrange' && arrangeTask === 'align'} disabled={!commandState('arrange').enabled}
            onClick={() => commandRef.current('arrange')} testId="drawing-pick-arrange"/>
          {arrangeCount >= 3 && (['distribute-horizontal', 'distribute-vertical'] as const).map(id =>
            <ToolButton key={id} icon={drawingCommands[id].icon} label={`${words.commands[id]} · ${workbenchLabel('arrangeEqualGaps')}`}
              disabled={!commandState(id).enabled} onClick={() => commandRef.current(id)} testId={`drawing-pick-${id}`}/>)}
        </div>}
      {controls.tool === 'select' && !nodeEditing && settings && shapingSources?.multiple &&
        <div className="drawing-property-actions" role="group" aria-label={words.submenus.shapingTools} data-testid="drawing-pick-shaping">
          {drawingShapingCommands.map(id => <ToolButton key={id} icon={drawingCommands[id].icon} label={words.commands[id]}
            disabled={(id === 'boundary' || id === 'simplify') && !shapingSources.boundary} onClick={() => commandRef.current(id)} testId={`drawing-pick-${id}`}/>)}
        </div>}
      {controls.tool === 'zoom' ? <div className="drawing-property-actions" data-testid="drawing-zoom-properties">
        <DrawingViewTools resolve={commandState}/>
        <ToolButton icon="views" label={words.commands['dock-views']} active={panel === 'views'}
          onClick={() => commandRef.current('dock-views')}>{words.commands['dock-views']}</ToolButton>
      </div>
      : controls.tool === 'cad-graph-paper' ? <GraphPaperControls settings={settings}/>
      : controls.tool === 'cad-node-insert' ? <NodeInsertionProperties />
      : controls.tool === 'eyedropper' ? <DrawingEyedropperBar />
      : selectedText ? <SelectedTextProperties key={state.selected.join('|')} shapes={selectedText} disabled={!controls.canEditSelection}
        onEdit={() => setPanel('text')} onOutlines={() => focusCad('convert')} onFonts={focusFonts} />
      : nextText ? <NextTextProperties disabled={!controls.canStyle} onFonts={focusFonts} />
      : controls.tool === 'cad-freehand' ? <><DrawingFreehandControls compact /><ToolButton icon="pen" label={penLabel('title')} onClick={() => setPanel('pen')} testId="drawing-property-pen" /></>
      : controls.tool === 'cad-polyline' || controls.tool === 'cad-line' ? <CadPointEntry key={controls.tool} settings={settings} singleSegment={controls.tool === 'cad-line'}/>
      : nodeEditing ? <div className="drawing-property-actions" data-testid="drawing-node-properties">
        {nodeCount === null ? <>{controls.selected ? <ToolButton icon="text-curves" label={words.commands.convert} disabled={!controls.canEditSelection}
          onClick={() => commandRef.current('convert')} testId="drawing-property-node-convert">{words.commands.convert}</ToolButton>
          : <span className="drawing-unit">{nodeArrangeLabel('none')}</span>}</> : <>
          <CadBSplineProperties disabled={!controls.canEditSelection} onResult={ok => setNotice(ok ? '' : label('changedFailed'))}/>
          {!splineEditing && <><span className="drawing-unit" data-testid="drawing-node-selection-count">{nodeArrangeLabel('selection')} · {nodeCount}</span>
          <ToolButton icon="insert-node" label={advancedLabel('insertNodes')} testId="drawing-insert-node"
            disabled={!controls.canEditSelection || !canInsertNode(editor)} onClick={() => {
              if (!canInsertNode(editor) || !editor.isIn('select.idle')) return;
              editor.complete(); editor.setCurrentTool(drawingToolTargets.nodes.propertyTool); editor.focus();
            }} />
          <CadSegmentControls disabled={!controls.canEditSelection} onResult={ok => setNotice(ok ? '' : label('changedFailed'))}/>
          <ToolButton icon="corners" label={words.commands.corners} disabled={!nodeCount || !controls.canEditSelection}
            onClick={() => focusCad('corners')} testId="drawing-property-node-corners" />
          <ToolButton icon="nodes" label={advancedLabel('nodeCoordinates')} onClick={() => focusCad('nodes')} testId="drawing-property-node-coordinates">{advancedLabel('nodeCoordinates')}</ToolButton>
          <ToolButton icon="arrange" label={nodeArrangeLabel('title')} onClick={() => focusCad('nodeArrange')} testId="drawing-property-node-arrange">{nodeArrangeLabel('title')}</ToolButton>
          <ToolButton label={advancedLabel('reduceNodes')} disabled={!controls.canEditSelection} onClick={() => focusCad('nodeReduce')} testId="drawing-property-node-reduce">{advancedLabel('reduceNodes')}</ToolButton>
        </>}</>}
      </div> : <>
      {controls.tool !== 'select' && <>{settings && <CadAnchorControl value={cadAnchor} onChange={setCadAnchor} />}
      <div className="drawing-property-pair">{transformField('x')}{transformField('y')}</div>
      <span className="drawing-divider" />
      <div className="drawing-property-pair">{transformField('w')}{transformField('h')}</div>
      {settings && <ToolButton icon={proportional ? 'lock' : 'unlock'} label={cadLabel('proportional')} active={proportional} onClick={() => setProportional(value => !value)} testId="drawing-cad-proportional" />}
      <span className="drawing-divider" />
      {transformField('rotation')}</>}
      {controls.tool === 'select' && controls.selected > 0 && !nodeEditing && <ToolButton icon="skew" label={skewSelection.error ? `${pickSkewLabel('mode')}: ${skewErrorText(skewSelection.error)}` : pickSkewLabel('mode')}
        active={skewMode} disabled={!skewMode && !!skewSelection.error} onClick={togglePickSkew} testId="drawing-skew-mode">{pickSkewLabel('mode')}</ToolButton>}
      {controls.tool !== 'select' && <span className="drawing-unit">{settings ? `${settings.unit} · 1:${settings.scale}` : label('units')}</span>}
      {cadStyleSelection ? <div className="drawing-property-actions"><ToolButton icon="paint" label={vectorLabel('paint')}
        onClick={() => state.single && state.single.type !== 'group' ? focusCad('paint') : setPanel('properties')}
        testId="drawing-property-paint">{vectorLabel('paint')}</ToolButton></div>
        : !inspectingPage && nativePropertyFields.length > 0 && <><span className="drawing-divider" /><fieldset className="drawing-context-properties" disabled={!controls.canStyle}
          aria-label={label(controls.selected && controls.tool === 'select' ? 'selectionStyle' : 'nextObject')} data-testid="drawing-native-properties">
          {nativePropertyFields.map(field => renderStyleSelect(field, true))}
        </fieldset></>}
      {order && <div className="drawing-annotations">{(['comment', 'warning', 'explanation'] as const).map((kind, index) =>
        <button type="button" key={kind} aria-label={label((['orderNote', 'orderWarning', 'orderExplain'] as const)[index])} disabled={controls.readOnly} onClick={() => annotation(kind)}>{['✎', '⚠', 'ℹ'][index]} {label((['orderNote', 'orderWarning', 'orderExplain'] as const)[index])}</button>)}</div>}
      </>}
    </>)}
    {portal('tools', <DrawingToolbox namesLabel={label('showToolNames')} name={label('toolbox')} floatLabel={words.ui.floatTools} moveLabel={words.ui.movePalette} closeLabel={words.ui.close} moreLabel={workbenchLabel('more')}
      sectionLabel={id => words.sections[id]} groupLabel={groupLabel} toolLabel={toolLabel}
      buttonLabel={tool => withKey(toolLabel(tool), tool)} shortcuts={shortcut} currentTool={controls.tool}
      remembered={groupTools} active={toolActive} enabled={toolEnabled} choose={chooseTool} doubleClick={toolDoubleClick}
      openId={toolGroup} toggle={toggleToolGroup} close={() => setToolGroup(null)} root={context.root.current} position={flyoutPosition}/>)}

    {portal('rulerOrigin', settings?.unit ?? 'px')}
    {portal('rulerX', <Ruler settings={settings} onGuides={openGuides} />)}{portal('rulerY', <Ruler vertical settings={settings} onGuides={openGuides} />)}
    {portal('docker', <>
      <DrawingDockerTitle activePanel={activePanel} label={label} panelLabel={panelLabel} onSelect={switchDocker}
        onClose={() => {
          setPanel(null);
          if (panel) context.root.current?.querySelector<HTMLButtonElement>(`[data-testid="drawing-${panel}-toggle"]`)?.focus();
        }}/>
      <div id={dockerContentId} className="drawing-docker-content" role="region" aria-label={panelLabel(activePanel)}>
        {/* Pen preferences persist outside its panel; unmount the test pad on
            deactivation so an in-progress diagnostic stroke releases capture. */}
        {drawingDockerModes.map(mode => <DrawingPanelSession key={`${editor.store.id}:${state.page}:${mode}`} active={activePanel === mode}>
        {mode === 'guides' ? <DrawingGuidesPanel settings={settings} focusRequest={guidesFocusRequest} twoPointTool={{ label: toolLabel('cad-guide-two'), activate: reference => chooseTool('cad-guide-two', reference) }} onDocument={() => focusCad('document')}
          renderAlignment={guide => <DrawingGuideAlignment key={guide?.id ?? 'none'} guide={guide}/>}/>
        : mode === 'views' ? <DrawingViewsPanel resolve={commandState}/>
        : mode === 'pen' ? panel === 'pen' && <DrawingPenPanel onFreehand={() => chooseTool('cad-freehand')} />
        : mode === 'snap' ? <CadSnapPanel settings={settings} onPageSetup={() => focusCad('pageSetup')}/> : mode === 'text' ? <><DrawingFindReplacePanel focusRequest={findFocusRequest}/><TextPanel onOutlines={()=>focusCad('convert')} onLettering={()=>focusCad('lettering')} fontFocusRequest={fontFocusRequest}/></> : mode === 'measure' ? <>
          <MeasurePanel active={panel === 'measure'} settings={settings} onTool={chooseTool} onDocument={() => focusCad('document')} />
          <CadStraightEdgeTools settings={settings} drillRequest={drillRequest} boltRequest={boltRequest} />
        </> : mode === 'clipart' ? <CadProductionClipart settings={settings} onSetup={() => focusCad('document')} /> : mode === 'arrange' ? <>
          <label className="drawing-cad-task"><span>{arrangeTaskLabel('task')}</span><select value={arrangeTask} data-testid="drawing-arrange-task" onChange={event => setArrangeTask(event.target.value as ArrangeTask)}>
            {(['transform','align','swap','mirror','artworkClip','repeat','pathRepeat','radial','nest'] as const).map(task => <option key={task} value={task}>{arrangeTaskLabel(task)}</option>)}
          </select></label>
          <div hidden={arrangeTask !== 'transform'}><DrawingTransformPanel settings={settings} focusRequest={arrangeTask === 'transform' ? transformFocusRequest : 0}/></div>
          <div hidden={arrangeTask !== 'align'}><ArrangePanel settings={settings} onApplied={plan => {
            const repeat = rememberArrangement(editor, plan);
            if (repeat) setLastCommand(repeat);
          }}><details><summary>{label('object')}</summary><div className="drawing-align-grid">{menuActions(['front','back','forward','backward','rotate-left','rotate-right','flip-horizontal','flip-vertical','group','ungroup'])}</div></details></ArrangePanel></div>
          <div hidden={arrangeTask !== 'repeat'}><RepeatGrid selected={state.selected} disabled={!controls.canEditSelection} settings={settings}
            active={panel === 'arrange' && arrangeTask === 'repeat'} focusRequest={arrangeTask === 'repeat' ? repeatFocusRequest : 0}
            onSetup={() => focusCad('pageSetup')} expanded/></div>
          <div hidden={arrangeTask !== 'radial'}><RadialArrange settings={settings} expanded/></div>
          {arrangeTask === 'pathRepeat' && panel === 'arrange' && <PathRepeatPanel settings={settings} onSetup={() => focusCad('document')} />}
          {arrangeTask === 'swap' && <DrawingSwapPanel settings={settings} active={panel === 'arrange'} focusRequest={swapRequest}/>}
          {arrangeTask === 'mirror' && panel === 'arrange' && <MirrorCopyPanel settings={settings} onSetup={() => focusCad('document')} />}
          {arrangeTask === 'artworkClip' && panel === 'arrange' && <ArtworkClipPanel />}
          <div hidden={arrangeTask !== 'nest'}>{arrangeTask === 'nest' && <NestPanel settings={settings} disabled={!controls.canEditSelection} onSetup={() => focusCad('document')}/>}</div>
        </> : mode === 'cad' ? <CadPanel settings={settings} focusRequest={cadFocus} multiplePages={multiplePages}
          importQueue={queuedImports?.length ? { entries: queuedImports, finish: finishQueuedImport } : undefined} /> : mode === 'objects' ? <>
          <DrawingObjectsPanel focusRequest={objectOrderFocusRequest} layerFocusRequest={layerFocusRequest}/>
          <DrawingSelectSamePanel focusRequest={selectSameFocusRequest}/>
          <DrawingReplaceColourPanel active={panel === 'objects'} focusRequest={replaceColourRequest}/>
          <section className="drawing-selection-actions" aria-label={label('selectionActions')}>{menuActions(['fit-selection', 'duplicate', 'delete'])}</section>
        </> : <>
          <div className="drawing-inspector-target" data-testid="drawing-inspector-target">
            <Icon name={inspectingSelection ? 'select' : controls.tool === 'select' ? 'document' : controls.tool}/>
            <strong>{inspectorTarget}</strong>
            {inspectingPage && pageBounds && settings && <span>{Number(canvasLengthToUnit(pageBounds.w, settings).toFixed(settings.precision))} × {Number(canvasLengthToUnit(pageBounds.h, settings).toFixed(settings.precision))} {settings.unit}</span>}
          </div>
          {(controls.readOnly || controls.selectionLocked) && <p className="drawing-help">{label(controls.readOnly ? 'readOnly' : 'locked')}</p>}
          <FormScaleControl/>
          {inspectingSelection && state.single && !protectedForm && <fieldset className="drawing-inspector-fields drawing-inspector-transform"
            data-testid="drawing-inspector-transform" disabled={!controls.canEditSelection}>
            <legend>{label('positionAndSize')} <span>{settings?.unit ?? 'px'}</span></legend>
            <div className="drawing-inspector-coordinates">
              {transformField('x', true)}{transformField('y', true)}
              {transformField('w', true)}{transformField('h', true)}
              {transformField('rotation', true)}
              <ToolButton icon={proportional ? 'lock' : 'unlock'}
                label={`${label('properties')} · ${cadLabel('proportional')}`} disabled={!canResize} active={proportional}
                onClick={() => setProportional(value => !value)} testId="drawing-inspector-proportional"/>
            </div>
            <CadAnchorControl value={cadAnchor} onChange={setCadAnchor} name={`${label('properties')} · ${cadLabel('anchor')}`}/>
          </fieldset>}
          <div className="drawing-inspector-links">
            {inspectingSelection && !protectedForm && propertyLink('transform', arrangeTaskLabel('transform'), openTransform)}
            {controls.tool === 'cad-freehand' && propertyLink('pen', penLabel('title'), () => setPanel('pen'))}
            {!inspectingSelection && controls.tool === 'select' && propertyLink('page-setup', label('pageSetup'), () => focusCad('pageSetup'))}
          </div>
          {inspectorStyles.map(group => {
            const appearance = group.id === 'appearance';
            const fields = inspectedPaint || (appearance && cadStyleSelection) ? [] : styleFields.filter(field => group.ids.includes(field.id)).map(field => renderStyleSelect(field)).filter(Boolean);
            const paintLinks = appearance && inspectingSelection && !protectedForm && !inspectedPaint && (!cadStyleSelection || state.single) && (selectionSummary.fill || selectionSummary.outline);
            const textLink = group.id === 'text' && textProperties;
            if (!fields.length && !(appearance && (inspectedPaint || state.opacity)) && !paintLinks && !textLink) return null;
            return <fieldset key={group.id} className="drawing-style-fields drawing-inspector-fields">
              <legend>{group.name}</legend>
              {appearance && inspectedPaint && <DrawingSelectionPaint sources={inspectedPaint} selectedIds={state.selected}
                settings={settings} disabled={!controls.canEditSelection} onOpen={focusCad} onError={() => setNotice(label('changedFailed'))}/>}
              {fields}
              {appearance && state.opacity && <label><span>{label('opacity')}</span><select aria-label={label('opacity')} disabled={!controls.canStyle} value={state.opacity.type === 'shared' ? state.opacity.value : ''}
                onChange={event => { if (!captureToolkitControls(editor).canStyle) return; const value = Number(event.target.value); drawingTransaction(editor, () => { if (editor.isIn('select')) editor.setOpacityForSelectedShapes(value); editor.setOpacityForNextShapes(value); }); }}>
                {state.opacity.type === 'mixed' && <option value="" disabled>{tr('toolkit.toolbar.styleFields.mixed')}</option>}
                {[1, 0.75, 0.5, 0.25, 0.1].map(value => <option key={value} value={value}>{value * 100}%</option>)}
              </select></label>}
              {(paintLinks || textLink) && <div className="drawing-inspector-links">
                {paintLinks && selectionSummary.fill && propertyLink('paint', words.ui.fill, () => focusCad('paint'))}
                {paintLinks && selectionSummary.outline && propertyLink('outline', words.ui.outline, () => focusCad('outline'))}
                {textLink && propertyLink('text', workbenchLabel('text'), () => setPanel('text'))}
              </div>}
            </fieldset>;
          })}
          <DrawingAppearancePanel focusRequest={appearanceFocusRequest}/>
        </>}
        </DrawingPanelSession>)}
      </div>
    </>)}
    {portal('dockerTabs', <DrawingDockerTabs panel={panel} contentId={dockerContentId} label={label} panelLabel={panelLabel} onSelect={switchDocker}/>)}
    {portal('palette', <DrawingColourPalette onFailure={() => setNotice(label('changedFailed'))}/>)}
    {portal('navigator', <><DrawingPageNavigator pages={pages} active={state.page} multiple={multiplePages}
      canAdd={!controls.readOnly && pages.length < editor.options.maxPages}
      renaming={controls.readOnly ? null : renamingPage} closeRename={() => setRenamingPage(null)}
      onRename={name => {
        const ok = !!renamingPage && renameDrawingPage(editor, renamingPage.id, renamingPage.name, name);
        setNotice(ok ? '' : label('changedFailed'));
        return ok;
      }}
      onSelect={id => { const ok = switchDrawingPage(editor, id); setNotice(ok ? '' : label('changedFailed')); return ok; }}
      onAdd={() => { if (!addNumberedDrawingPage(editor, label('pageNew'))) setNotice(label('changedFailed')); }}
      onSetup={() => focusCad('pageSetup')} />
      <DrawingDocumentPalette onFailure={() => setNotice(label('changedFailed'))}/></>)}
    {portal('status', <DrawingStatusBar cursor={<DrawingStatusCursor settings={settings} label={words.ui.cursor}/>}
      settings={settings} selection={selectionSummary} selectionText={selectionText}
      tool={nodeEditing ? 'nodes' : drawingToolAlias(controls.tool)} toolName={activeToolName}
      message={statusText} onMeasure={() => commandRef.current('measure')} canSwitchHandles={!skewSelection.error} onPaint={kind => focusCad(kind === 'fill' ? 'paint' : 'outline')}/>)}
    {hud && context.root.current && createPortal(<div key={hud.serial} className="drawing-key-hud" role="status" aria-live="polite" data-testid="drawing-key-hud">
      <span>{hud.text}</span>{hud.keys && <kbd>{formatDrawingKeys(hud.keys)}</kbd>}
    </div>, context.root.current, 'key-hud')}
    {context.root.current && createPortal(<DrawingExportDialog open={exportOpen} title={words.ui.exportSettings} closeLabel={words.ui.close}
      onClose={() => setExportOpen(false)}>
      <div className="drawing-export-block"><fieldset className="drawing-export-options" disabled={busy}>
            <label><span>{label('exportScope')}</span><select value={exportOptions.scope} onChange={event => { setExportOptions(previous => ({ ...previous, scope: event.target.value as DrawingExportOptions['scope'] })); setExportError(''); }}>
              <option value="selected">{label('selectedOnly')}</option><option value="all">{label('allArtwork')}</option>
              <option value="page" disabled={!pageBounds}>{label('pageExport')}</option>
            </select></label>
            <label><span>{label('pngScale')}</span><select value={exportOptions.scale} onChange={event => { setExportOptions(previous => ({ ...previous, scale: Number(event.target.value) as 1 | 2 | 4 })); setExportError(''); }}>
              {[1, 2, 4].map(scale => <option key={scale} value={scale}>{scale}×</option>)}
            </select></label>
            <label><span>{label('background')}</span><select value={exportOptions.background ? 'solid' : 'transparent'} onChange={event => setExportOptions(previous => ({ ...previous, background: event.target.value === 'solid' }))}>
              <option value="transparent">{label('transparent')}</option><option value="solid">{label('solidBackground')}</option>
            </select></label>
            {exportOptions.scope !== 'page' && <label><span>{label('padding')}</span><input type="number" min="0" max="1000" step="1" value={Number.isNaN(exportOptions.padding) ? '' : exportOptions.padding}
              onChange={event => { setExportOptions(previous => ({ ...previous, padding: event.target.value.trim() ? Number(event.target.value) : NaN })); setExportError(''); }} /></label>}
          </fieldset>
          <div className="drawing-export-actions"><button type="button" disabled={busy || !exportPlans?.svg.ok} onClick={() => void exportDrawing('svg')}>{label('exportSvg')}</button>
          <button type="button" disabled={busy || !exportPlans?.png.ok} onClick={() => void exportDrawing('png')}>{label('exportPng')}</button></div>
          <div className="drawing-export-actions">{(['exportCdr', 'printSeparations'] as const).map(id =>
            <button key={id} type="button" onClick={() => { setExportOpen(false); commandRef.current(id); }}>{words.commands[id]}</button>)}</div>
          {exportError && <p role="alert">{exportError}</p>}
          {exportPlans && <p className="drawing-help" role="status">{exportPlans.svg.ok === false ? label(exportPlans.svg.error) : exportPlans.png.ok === false ? label(exportPlans.png.error) : `${label('exportOmitted')}: ${exportPlans.svg.value.omitted}`}</p>}
          <p>{label('exportHint')}</p>
          <p>{label('exportScaleHint')}</p></div>
      {order && <div className="drawing-export-save"><label className="drawing-export-format">{workbenchLabel('exportFormat')}<select value={saveFormat} onChange={e=>setSaveFormat(e.target.value as 'svg'|'png')}><option value="png">PNG</option><option value="svg">SVG</option></select></label><ProductionSaveButton extension={saveFormat} source={JSON.stringify(exportOptions)} disabled={busy||!!exportPlans&&!exportPlans[saveFormat].ok} errorMessage={exportFailure} onStatus={setNotice} createFile={async(signal)=>{
            const output=await exportDrawingArtwork(editor,saveFormat,exportOptions,signal);
            if(output.reduced)throw new Error('exportReduced');
            return output.blob;
          }}/></div>}
    </DrawingExportDialog>, context.root.current, 'export-settings')}
    {quick && context.root.current && createPortal(<DrawingQuickAccess mode={quick} items={quickItems} onMode={setQuick} onClose={() => setQuick(null)} />, context.root.current, 'quick-access')}
  </>;
}
