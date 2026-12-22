/**
 * OMS Draw command map — the single source of truth for the menu bar, the
 * toolbox, Quick access and the keyboard sheet. Pure data so it can be tested
 * without a browser: every menu entry is a command id, every command has an
 * icon and (optionally) keys, and no two commands claim the same keys.
 *
 * Desktop vector-suite order: File · Edit · View · Layout · Object · Effects ·
 * Bitmaps · Text · Tools · Window · Help.
 */

export const drawingMenuIds = ['file', 'edit', 'view', 'layout', 'object', 'effects', 'bitmaps', 'text', 'tools', 'window', 'help'] as const;
export type DrawingMenuId = typeof drawingMenuIds[number];

export const drawingDockers = ['properties', 'objects', 'text', 'arrange', 'measure', 'guides', 'snap', 'views', 'pen', 'cad', 'clipart'] as const;
export type DrawingDocker = typeof drawingDockers[number];

export const drawingShapingCommands = ['weld', 'trim', 'intersect', 'frontMinusBack', 'backMinusFront', 'simplify', 'boundary'] as const;

export interface DrawingCommandSpec {
  icon: string;
  /** Display keys, `Ctrl` means Ctrl on Windows/Linux and ⌘ on macOS. */
  keys?: string;
  /** Keys handled natively by the canvas engine (listed, never re-bound). */
  native?: boolean;
  /** Toggle commands show a check mark. */
  check?: boolean;
  /** Stable test id for existing tests. */
  testId?: string;
  /** Allowed while the drawing is read-only. */
  readOnly?: boolean;
}

export const drawingCommands = {
  // File
  import: { icon: 'import', keys: 'Ctrl+I', testId: 'drawing-menu-import' },
  importDxf: { icon: 'dxf' },
  importVector: { icon: 'vector-import' },
  export: { icon: 'export', keys: 'Ctrl+E', readOnly: true },
  exportDxf: { icon: 'dxf', readOnly: true },
  exportCdr: { icon: 'export', readOnly: true },
  printSeparations: { icon: 'pdf', readOnly: true },
  publishPdf: { icon: 'pdf', readOnly: true },
  files: { icon: 'files', readOnly: true },
  preflight: { icon: 'preflight', readOnly: true },
  // Edit
  repeatLast: { icon: 'repeat-last', keys: 'Ctrl+R' },
  undo: { icon: 'undo', keys: 'Ctrl+Z', native: true, testId: 'drawing-action-undo' },
  redo: { icon: 'redo', keys: 'Ctrl+Shift+Z', native: true, testId: 'drawing-action-redo' },
  cut: { icon: 'cut', keys: 'Ctrl+X', native: true },
  copy: { icon: 'copy', keys: 'Ctrl+C', native: true, readOnly: true },
  paste: { icon: 'paste', keys: 'Ctrl+V', native: true },
  duplicate: { icon: 'duplicate', keys: 'Ctrl+D', testId: 'drawing-action-duplicate' },
  duplicateInPlace: { icon: 'duplicate-in-place', keys: '+' },
  repeat: { icon: 'fx-repeat', keys: 'Ctrl+Shift+D' },
  delete: { icon: 'delete', keys: 'Delete', native: true, testId: 'drawing-action-delete' },
  'select-all': { icon: 'select-all', keys: 'Ctrl+A', native: true, readOnly: true, testId: 'drawing-action-select-all' },
  selectText: { icon: 'text', readOnly: true },
  selectBitmaps: { icon: 'trace', readOnly: true },
  selectGroups: { icon: 'group', readOnly: true },
  selectNodes: { icon: 'nodes' },
  selectOpenCurves: { icon: 'cad-bezier', readOnly: true },
  selectClosedCurves: { icon: 'boundary', readOnly: true },
  selectSame: { icon: 'select-same', readOnly: true },
  selectNext: { icon: 'select-next', keys: 'Tab', readOnly: true },
  selectPrevious: { icon: 'select-previous', keys: 'Shift+Tab', readOnly: true },
  replaceColour: { icon: 'replace-colour' },
  findReplace: { icon: 'find', keys: 'Ctrl+F' },
  copyProperties: { icon: 'eyedropper' },
  // View
  'zoom-in': { icon: 'zoom-in', keys: 'Ctrl+=', native: true, readOnly: true },
  zoomArea: { icon: 'zoom', keys: 'F2', readOnly: true },
  'zoom-out': { icon: 'zoom-out', keys: 'F3', readOnly: true },
  fit: { icon: 'fit', keys: 'F4', readOnly: true, testId: 'drawing-action-fit' },
  'fit-selection': { icon: 'fit-selection', keys: 'Shift+F2', readOnly: true, testId: 'drawing-action-fit-selection' },
  fitArtwork: { icon: 'fit', readOnly: true },
  previousView: { icon: 'view-back', readOnly: true },
  nextView: { icon: 'view-next', readOnly: true },
  fitPageWidth: { icon: 'fit-width', readOnly: true },
  fitPageHeight: { icon: 'fit-height', readOnly: true },
  fitPage: { icon: 'fit-page', keys: 'Shift+F4', readOnly: true },
  'zoom-reset': { icon: 'zoom-reset', keys: 'Shift+0', native: true, readOnly: true, testId: 'drawing-action-zoom-reset' },
  fullscreen: { icon: 'fullscreen', keys: 'F9', check: true, readOnly: true },
  rulers: { icon: 'rulers', keys: 'Alt+Shift+R', check: true, readOnly: true, testId: 'drawing-menu-rulers' },
  grid: { icon: 'grid', keys: "Ctrl+'", check: true, readOnly: true },
  guidesVisible: { icon: 'guides', check: true, testId: 'drawing-menu-guides-visible' },
  snap: { icon: 'snap', keys: 'Alt+Q', check: true, readOnly: true },
  snapObjects: { icon: 'objects', keys: 'Alt+Z', check: true },
  snapGrid: { icon: 'grid', keys: 'Alt+Y', check: true },
  snapGuides: { icon: 'guides', check: true },
  snapPage: { icon: 'fit-page', check: true },
  snapOptions: { icon: 'snap', readOnly: true, testId: 'drawing-menu-snap-options' },
  wireframe: { icon: 'wireframe', check: true, readOnly: true, testId: 'drawing-menu-wireframe' },
  surface: { icon: 'surface', check: true, readOnly: true, testId: 'drawing-menu-surface' },
  penSettings: { icon: 'pen', readOnly: true, testId: 'drawing-menu-pen' },
  // Layout
  pageSetup: { icon: 'page-setup', readOnly: true },
  insertPageBefore: { icon: 'page-setup' }, insertPageAfter: { icon: 'page-setup' }, renamePage: { icon: 'text' },
  movePageEarlier: { icon: 'select-previous' }, movePageLater: { icon: 'select-next' },
  previousPage: { icon: 'select-previous', keys: 'PageUp', readOnly: true },
  nextPage: { icon: 'select-next', keys: 'PageDown', readOnly: true },
  document: { icon: 'document', readOnly: true },
  guidesSetup: { icon: 'guides', readOnly: true, testId: 'drawing-menu-guides' },
  measure: { icon: 'measure', readOnly: true },
  boltCircle: { icon: 'cad-bolt-circle' },
  drillRow: { icon: 'cad-drill-row' },
  nest: { icon: 'nest' },
  clipart: { icon: 'clipart', readOnly: true },
  // Object
  group: { icon: 'group', keys: 'Ctrl+G', testId: 'drawing-action-group' },
  ungroup: { icon: 'ungroup', keys: 'Ctrl+U', testId: 'drawing-action-ungroup' },
  combine: { icon: 'combine', keys: 'Ctrl+L' },
  breakApart: { icon: 'break-apart', keys: 'Ctrl+K' },
  lock: { icon: 'lock', testId: 'drawing-action-lock' },
  productionLayers: { icon: 'objects', readOnly: true },
  front: { icon: 'front', keys: 'Ctrl+Home', testId: 'drawing-action-front' },
  back: { icon: 'back', keys: 'Ctrl+End', testId: 'drawing-action-back' },
  frontLayer: { icon: 'front', keys: 'Shift+PageUp' },
  backLayer: { icon: 'back', keys: 'Shift+PageDown' },
  forward: { icon: 'forward', keys: 'Ctrl+PageUp', testId: 'drawing-action-forward' },
  backward: { icon: 'backward', keys: 'Ctrl+PageDown', testId: 'drawing-action-backward' },
  reverseOrder: { icon: 'reverse-order', testId: 'drawing-menu-reverse-order' },
  relativeOrder: { icon: 'objects', readOnly: true },
  transform: { icon: 'transform', keys: 'Alt+F7' },
  'rotate-left': { icon: 'rotate-left', testId: 'drawing-action-rotate-left' },
  'rotate-right': { icon: 'rotate-right', testId: 'drawing-action-rotate-right' },
  'flip-horizontal': { icon: 'flip-horizontal', testId: 'drawing-action-flip-horizontal' },
  'flip-vertical': { icon: 'flip-vertical', testId: 'drawing-action-flip-vertical' },
  mirrorCopy: { icon: 'flip-horizontal' },
  swapPositions: { icon: 'swapPositions' },
  skew: { icon: 'skew', check: true, testId: 'drawing-menu-skew-mode' },
  'align-left': { icon: 'align-left', keys: 'L', testId: 'drawing-action-align-left' },
  'align-right': { icon: 'align-right', keys: 'R', testId: 'drawing-action-align-right' },
  'align-top': { icon: 'align-top', keys: 'T', testId: 'drawing-action-align-top' },
  'align-bottom': { icon: 'align-bottom', keys: 'B', testId: 'drawing-action-align-bottom' },
  'align-center': { icon: 'align-center', keys: 'C', testId: 'drawing-action-align-center' },
  'align-middle': { icon: 'align-middle', keys: 'E', testId: 'drawing-action-align-middle' },
  'distribute-horizontal': { icon: 'distribute-horizontal', testId: 'drawing-action-distribute-horizontal' },
  'distribute-vertical': { icon: 'distribute-vertical', testId: 'drawing-action-distribute-vertical' },
  centerToPage: { icon: 'center-page', keys: 'P' },
  arrange: { icon: 'arrange', keys: 'Ctrl+Shift+A' },
  shaping: { icon: 'fx-shaping' },
  weld: { icon: 'weld' }, trim: { icon: 'trim' }, intersect: { icon: 'intersect' },
  frontMinusBack: { icon: 'frontMinusBack' }, backMinusFront: { icon: 'backMinusFront' }, boundary: { icon: 'boundary' },
  simplify: { icon: 'simplify' },
  join: { icon: 'join' }, joinBatch: { icon: 'joinBatch' },
  knife: { icon: 'knife' },
  corners: { icon: 'corners' },
  convert: { icon: 'text-curves', keys: 'Ctrl+Q' },
  outlineObject: { icon: 'outline-object', keys: 'Ctrl+Shift+Q' },
  artworkClip: { icon: 'artwork-clip' },
  nodes: { icon: 'nodes', keys: 'F10', readOnly: true },
  nodeArrange: { icon: 'node-arrange' },
  nodeReduce: { icon: 'node-reduce' },
  rectangleCorners: { icon: 'corners' },
  polygonShape: { icon: 'polygon' },
  spiral: { icon: 'spiral' },
  blockArrow: { icon: 'block-arrow' },
  ellipseSegments: { icon: 'ellipse-segments' },
  paint: { icon: 'paint', keys: 'Shift+F11', readOnly: true },
  printInks: { icon: 'paint', readOnly: true },
  gradientFill: { icon: 'paint', keys: 'F11', readOnly: true },
  outline: { icon: 'outline', keys: 'F12' },
  outlineColor: { icon: 'outline', keys: 'Shift+F12' },
  // Effects
  contour: { icon: 'fx-contour', keys: 'Ctrl+F9' },
  blend: { icon: 'fx-blend' },
  midline: { icon: 'fx-midline' },
  commonTangents: { icon: 'fx-tangents' },
  radial: { icon: 'fx-radial' },
  repeatPath: { icon: 'fx-repeat' },
  lettering: { icon: 'lettering' },
  fitTextPath: { icon: 'lettering' },
  // Bitmaps
  trace: { icon: 'trace' },
  // Text
  textDocker: { icon: 'text', keys: 'Ctrl+T', readOnly: true },
  fonts: { icon: 'text', readOnly: true },
  togglePick: { icon: 'select', keys: 'Space', native: true, readOnly: true },
  options: { icon: 'options', keys: 'Ctrl+J', readOnly: true },
  // Window
  'dock-properties': { icon: 'properties', keys: 'Alt+Enter', check: true, readOnly: true },
  'dock-objects': { icon: 'objects', check: true, readOnly: true },
  'dock-text': { icon: 'text', check: true, readOnly: true },
  'dock-arrange': { icon: 'arrange', check: true, readOnly: true },
  'dock-measure': { icon: 'measure', check: true, readOnly: true },
  'dock-guides': { icon: 'guides', check: true, readOnly: true },
  'dock-snap': { icon: 'snap', check: true, readOnly: true },
  'dock-views': { icon: 'views', keys: 'Ctrl+F2', check: true, readOnly: true },
  'dock-pen': { icon: 'pen', check: true, readOnly: true },
  'dock-cad': { icon: 'cad', check: true, readOnly: true },
  'dock-clipart': { icon: 'clipart', check: true, readOnly: true },
  closeDocker: { icon: 'close', readOnly: true },
  // Help
  quickAccess: { icon: 'command-search', keys: 'Ctrl+/', readOnly: true },
  shortcuts: { icon: 'shortcuts', keys: 'F1', readOnly: true },
} as const satisfies Record<string, DrawingCommandSpec>;

export type DrawingCommandId = keyof typeof drawingCommands;
export const drawingSubmenuIds = ['pages', 'zoomViews', 'selection', 'importFormats', 'appearance', 'order', 'transformations', 'alignDistribute', 'shapingTools', 'nodeTools', 'shapeProperties', 'snapTo', 'options', 'dockers'] as const;
export type DrawingSubmenuId = typeof drawingSubmenuIds[number];

export type DrawingMenuEntry = DrawingCommandId | '-' | { sub: DrawingSubmenuId; items: readonly DrawingMenuEntry[] } | { embed: 'toolDirectory' };

export const drawingMenuBar: ReadonlyArray<{ id: DrawingMenuId; items: readonly DrawingMenuEntry[] }> = [
  { id: 'file', items: ['import', { sub: 'importFormats', items: ['importDxf', 'importVector'] }, '-', 'export', 'exportDxf', 'exportCdr', 'publishPdf', 'printSeparations', '-', 'files', 'preflight'] },
  { id: 'edit', items: ['undo', 'redo', 'repeatLast', '-', 'cut', 'copy', 'paste', 'duplicate', 'duplicateInPlace', 'repeat', 'delete', '-', { sub: 'selection', items: ['select-all', 'selectText', 'selectBitmaps', 'selectGroups', 'selectNodes', '-', 'selectNext', 'selectPrevious', '-', 'selectOpenCurves', 'selectClosedCurves', 'selectSame'] }, 'findReplace', 'replaceColour', '-', 'copyProperties'] },
  { id: 'view', items: ['wireframe', '-', { sub: 'zoomViews', items: ['zoom-in', 'zoomArea', 'zoom-out', 'previousView', 'nextView', '-', 'fit', 'fitArtwork', 'fit-selection', 'fitPage', 'fitPageWidth', 'fitPageHeight', 'zoom-reset'] }, 'fullscreen', 'rulers', 'grid', 'guidesVisible', 'surface', '-', { sub: 'snapTo', items: ['snapObjects', 'snapGrid', 'snapGuides', 'snapPage'] }, 'snap', 'snapOptions', 'penSettings'] },
  { id: 'layout', items: ['pageSetup', 'document', { sub: 'pages', items: ['insertPageBefore', 'insertPageAfter', 'renamePage', '-', 'movePageEarlier', 'movePageLater', '-', 'previousPage', 'nextPage'] }, '-', 'guidesSetup', 'measure', 'drillRow', 'boltCircle', '-', 'nest', 'clipart'] },
  { id: 'object', items: [
    'group', 'ungroup', 'combine', 'breakApart', 'lock', 'productionLayers', '-',
    { sub: 'order', items: ['front', 'back', 'frontLayer', 'backLayer', 'forward', 'backward', '-', 'reverseOrder', 'relativeOrder'] },
    { sub: 'transformations', items: ['transform', 'rotate-left', 'rotate-right', 'flip-horizontal', 'flip-vertical', 'mirrorCopy', 'swapPositions', '-', 'skew'] },
    { sub: 'alignDistribute', items: ['align-left', 'align-center', 'align-right', 'align-top', 'align-middle', 'align-bottom', '-', 'distribute-horizontal', 'distribute-vertical', '-', 'centerToPage', 'arrange'] },
    { sub: 'shapingTools', items: [...drawingShapingCommands, '-', 'shaping', 'join', 'joinBatch', 'knife', 'corners'] },
    'artworkClip', '-', 'convert', 'outlineObject', '-',
    { sub: 'nodeTools', items: ['nodes', 'nodeArrange', 'nodeReduce'] },
    { sub: 'shapeProperties', items: ['rectangleCorners', 'polygonShape', 'spiral', 'blockArrow', 'ellipseSegments'] },
    '-', { sub: 'appearance', items: ['paint', 'gradientFill', 'replaceColour', 'printInks', '-', 'outline', 'outlineColor', 'copyProperties'] },
  ] },
  { id: 'effects', items: ['contour', 'blend', 'midline', 'commonTangents', '-', 'repeat', 'repeatPath', 'radial', '-', 'lettering'] },
  { id: 'bitmaps', items: ['trace'] },
  { id: 'text', items: ['textDocker', 'fonts', 'findReplace', '-', 'fitTextPath', 'convert', 'lettering'] },
  { id: 'tools', items: [
    'options',
    { sub: 'options', items: ['pageSetup', 'document', 'snapOptions', 'penSettings'] },
    'togglePick', 'pageSetup', 'preflight', 'nest', '-', { embed: 'toolDirectory' },
  ] },
  { id: 'window', items: [
    { sub: 'dockers', items: ['dock-properties', 'dock-objects', 'dock-text', 'dock-arrange', 'dock-measure', 'dock-guides', 'dock-snap', 'dock-views', 'dock-pen', 'dock-cad', 'dock-clipart'] },
    'closeDocker', '-', 'rulers', 'fullscreen',
  ] },
  { id: 'help', items: ['quickAccess', 'shortcuts'] },
];

/** Toolbox in desktop vector-suite order. Group ids are stable test hooks. */
export const drawingToolIds = [
  'select', 'free-transform', 'nodes', 'knife', 'cad-segment-trim', 'eraser', 'hand', 'zoom',
  'cad-freehand', 'line', 'cad-bezier', 'cad-polyline', 'cad-bspline', 'cad-curve-three', 'draw', 'highlight',
  'rectangle', 'cad-rectangle-three', 'ellipse', 'cad-ellipse-three', 'cad-circle', 'cad-circle-three', 'cad-arc-three',
  'pentagon', 'star', 'triangle', 'diamond', 'cad-graph-paper', 'spiral', 'block-arrow',
  'text', 'cad-guide-two', 'cad-dimension', 'cad-dimension-horizontal', 'cad-dimension-vertical', 'cad-dimension-angular', 'cad-measure-tools', 'cad-drill-row', 'cad-bolt-circle', 'arrow', 'frame',
  'fx-contour', 'fx-blend', 'fx-repeat', 'fx-radial', 'fx-shaping',
  'eyedropper', 'paint', 'gradient-fill', 'outline', 'outline-color', 'outline-object', 'node-arrange', 'node-reduce', 'corners', 'clipart',
] as const;
export type DrawingToolId = typeof drawingToolIds[number];

type DrawingToolTarget =
  | { kind: 'editor'; tool: string; calibratedTool?: string; panel?: DrawingDocker }
  | { kind: 'geometry'; shape: 'rectangle' | 'ellipse' | 'pentagon' | 'star' | 'triangle' | 'diamond'; calibratedTool?: string }
  | { kind: 'command'; command: DrawingCommandId; propertyTool?: string };

export const drawingToolTargets = {
  select: { kind: 'editor', tool: 'select' },
  'free-transform': { kind: 'command', command: 'skew' },
  nodes: { kind: 'command', command: 'nodes', propertyTool: 'cad-node-insert' },
  knife: { kind: 'editor', tool: 'cad-knife' },
  'cad-segment-trim': { kind: 'editor', tool: 'cad-segment-trim' },
  eraser: { kind: 'editor', tool: 'eraser' },
  hand: { kind: 'editor', tool: 'hand' },
  zoom: { kind: 'editor', tool: 'zoom' },
  'cad-freehand': { kind: 'editor', tool: 'cad-freehand' },
  line: { kind: 'editor', tool: 'line', calibratedTool: 'cad-line' },
  'cad-bezier': { kind: 'editor', tool: 'cad-bezier' },
  'cad-bspline': { kind: 'editor', tool: 'cad-bspline' },
  'cad-curve-three': { kind: 'editor', tool: 'cad-curve-three' },
  'cad-polyline': { kind: 'editor', tool: 'cad-polyline' },
  draw: { kind: 'editor', tool: 'draw' },
  highlight: { kind: 'editor', tool: 'highlight' },
  rectangle: { kind: 'geometry', shape: 'rectangle', calibratedTool: 'cad-rectangle' },
  ellipse: { kind: 'geometry', shape: 'ellipse', calibratedTool: 'cad-ellipse' },
  'cad-guide-two': { kind: 'editor', tool: 'cad-guide-two' },
  'cad-rectangle-three': { kind: 'editor', tool: 'cad-rectangle-three' },
  'cad-ellipse-three': { kind: 'editor', tool: 'cad-ellipse-three' },
  'cad-circle': { kind: 'editor', tool: 'cad-circle', panel: 'measure' },
  'cad-circle-three': { kind: 'editor', tool: 'cad-circle-three', panel: 'measure' },
  'cad-arc-three': { kind: 'editor', tool: 'cad-arc-three', panel: 'measure' },
  pentagon: { kind: 'geometry', shape: 'pentagon', calibratedTool: 'cad-pentagon' },
  star: { kind: 'geometry', shape: 'star', calibratedTool: 'cad-star' },
  triangle: { kind: 'geometry', shape: 'triangle', calibratedTool: 'cad-triangle' },
  diamond: { kind: 'geometry', shape: 'diamond', calibratedTool: 'cad-diamond' },
  'cad-graph-paper': { kind: 'editor', tool: 'cad-graph-paper' },
  spiral: { kind: 'command', command: 'spiral' },
  'cad-bolt-circle': { kind: 'command', command: 'boltCircle' },
  'block-arrow': { kind: 'command', command: 'blockArrow' },
  text: { kind: 'editor', tool: 'text', panel: 'text' },
  'cad-dimension': { kind: 'editor', tool: 'cad-dimension', panel: 'measure' },
  'cad-dimension-horizontal': { kind: 'editor', tool: 'cad-dimension-horizontal', panel: 'measure' },
  'cad-dimension-vertical': { kind: 'editor', tool: 'cad-dimension-vertical', panel: 'measure' },
  'cad-dimension-angular': { kind: 'editor', tool: 'cad-dimension-angular', panel: 'measure' },
  'cad-measure-tools': { kind: 'command', command: 'measure' },
  arrow: { kind: 'editor', tool: 'arrow' },
  frame: { kind: 'editor', tool: 'frame' },
  'cad-drill-row': { kind: 'command', command: 'drillRow' },
  'fx-blend': { kind: 'command', command: 'blend' },
  'fx-contour': { kind: 'command', command: 'contour' },
  'fx-repeat': { kind: 'command', command: 'repeat' },
  'fx-radial': { kind: 'command', command: 'radial' },
  'fx-shaping': { kind: 'command', command: 'shaping' },
  eyedropper: { kind: 'editor', tool: 'eyedropper' },
  paint: { kind: 'command', command: 'paint' },
  outline: { kind: 'command', command: 'outline' },
  'gradient-fill': { kind: 'command', command: 'gradientFill' },
  'outline-color': { kind: 'command', command: 'outlineColor' },
  'outline-object': { kind: 'command', command: 'outlineObject' },
  'node-arrange': { kind: 'command', command: 'nodeArrange' },
  'node-reduce': { kind: 'command', command: 'nodeReduce' },
  corners: { kind: 'command', command: 'corners' },
  clipart: { kind: 'command', command: 'clipart' },
} as const satisfies Record<DrawingToolId, DrawingToolTarget>;

export function isDrawingToolId(value: string): value is DrawingToolId {
  return Object.hasOwn(drawingToolTargets, value);
}

/** Editor-only calibrated modes share their toolbar names, active states and
 * return-to-tool behavior with the corresponding uncalibrated tool. */
export function drawingToolAlias(editorTool: string): string {
  if (editorTool === 'cad-knife') return 'knife';
  return Object.entries(drawingToolTargets).find(([, target]) =>
    ('calibratedTool' in target && target.calibratedTool === editorTool) ||
    ('propertyTool' in target && target.propertyTool === editorTool))?.[0] ?? editorTool;
}

export type DrawingToolSection = 'selectTools' | 'drawTools' | 'annotateTools' | 'effectTools' | 'productionTools';
export const drawingToolbox: ReadonlyArray<{ id: DrawingToolSection; groups: ReadonlyArray<{ id: string; tools: readonly DrawingToolId[] }> }> = [
  { id: 'selectTools', groups: [
    { id: 'select', tools: ['select', 'free-transform'] },
    { id: 'nodes', tools: ['nodes', 'node-arrange', 'node-reduce', 'corners'] },
    { id: 'cut', tools: ['knife', 'cad-segment-trim', 'eraser'] },
    { id: 'hand', tools: ['zoom', 'hand'] },
  ] },
  { id: 'drawTools', groups: [
    { id: 'curves', tools: ['cad-freehand', 'line', 'cad-bezier', 'cad-polyline', 'cad-bspline', 'cad-curve-three'] },
    { id: 'artistic', tools: ['draw', 'highlight'] },
    { id: 'rectangle', tools: ['rectangle', 'cad-rectangle-three'] },
    { id: 'ellipse', tools: ['ellipse', 'cad-ellipse-three', 'cad-circle', 'cad-circle-three', 'cad-arc-three'] },
    { id: 'shapes', tools: ['pentagon', 'star', 'triangle', 'diamond', 'cad-graph-paper', 'spiral', 'block-arrow'] },
  ] },
  { id: 'annotateTools', groups: [
    { id: 'text', tools: ['text'] },
    { id: 'dimension', tools: ['cad-dimension', 'cad-dimension-horizontal', 'cad-dimension-vertical', 'cad-dimension-angular', 'cad-guide-two', 'cad-measure-tools', 'cad-drill-row', 'cad-bolt-circle'] },
    { id: 'annotations', tools: ['arrow', 'frame'] },
  ] },
  { id: 'effectTools', groups: [
    { id: 'effects', tools: ['fx-contour', 'fx-blend', 'fx-repeat', 'fx-radial', 'fx-shaping'] },
  ] },
  { id: 'productionTools', groups: [
    { id: 'eyedropper', tools: ['eyedropper'] },
    { id: 'outline', tools: ['outline', 'outline-color', 'outline-object'] },
    { id: 'paint', tools: ['paint', 'gradient-fill'] },
    { id: 'clipart', tools: ['clipart'] },
  ] },
];

/** Tool keys after contextual drawing commands have had priority. */
export const drawingToolKeys: Partial<Record<DrawingToolId, string>> = {
  select: 'V', nodes: 'F10', eraser: 'X', hand: 'H', zoom: 'Z',
  'cad-freehand': 'F5', rectangle: 'F6', ellipse: 'F7', pentagon: 'Y', 'cad-graph-paper': 'D',
  text: 'F8', paint: 'Shift+F11', outline: 'F12', 'fx-contour': 'Ctrl+F9',
};
/** Tools that only open a docker or a task instead of drawing on the canvas. */
export const drawingTaskTools: ReadonlySet<DrawingToolId> = new Set(drawingToolIds.filter(id => drawingToolTargets[id].kind === 'command'));
export const drawingReadOnlyTools: ReadonlySet<DrawingToolId> = new Set(drawingToolIds.filter(id => {
  const route = drawingToolTargets[id];
  return route.kind === 'command' ? (drawingCommands[route.command] as DrawingCommandSpec).readOnly === true :
    id === 'select' || id === 'hand' || id === 'zoom';
}));
export const drawingToolIcon = (tool: DrawingToolId) => tool === 'outline' ? 'outline' : tool;

export function drawingMenuCommands(entries: readonly DrawingMenuEntry[] = drawingMenuBar.flatMap(menu => menu.items)): DrawingCommandId[] {
  return entries.flatMap(entry => typeof entry === 'string' ? entry === '-' ? [] : [entry] : 'sub' in entry ? drawingMenuCommands(entry.items) : []);
}

/** The first menu path of a command, for Quick access breadcrumbs. */
export function drawingCommandPath(command: DrawingCommandId): Array<DrawingMenuId | DrawingSubmenuId> | null {
  const walk = (entries: readonly DrawingMenuEntry[], path: Array<DrawingMenuId | DrawingSubmenuId>): typeof path | null => {
    for (const entry of entries) {
      if (entry === command) return path;
      if (typeof entry === 'object' && 'sub' in entry) { const found = walk(entry.items, [...path, entry.sub]); if (found) return found; }
    }
    return null;
  };
  for (const menu of drawingMenuBar) { const found = walk(menu.items, [menu.id]); if (found) return found; }
  return null;
}

/** Single-letter align keys act only with two or more objects selected. */
export const drawingAlignKeys: ReadonlySet<string> = new Set(['L', 'R', 'T', 'B', 'C', 'E']);
/** Commands that Ctrl+R can repeat (desktop "Repeat last"). */
export const drawingRepeatable: ReadonlySet<string> = new Set(['duplicate', 'duplicateInPlace', 'rotate-left', 'rotate-right', 'flip-horizontal', 'flip-vertical',
  'front', 'back', 'frontLayer', 'backLayer', 'forward', 'backward', 'group', 'ungroup', 'combine', 'breakApart', 'centerToPage',
  'align-left', 'align-right', 'align-top', 'align-bottom', 'align-center', 'align-middle', 'distribute-horizontal', 'distribute-vertical']);

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
/** "Ctrl+Shift+D" → "Ctrl+Shift+D" or "⌘⇧D" on macOS. */
export function formatDrawingKeys(keys: string, mac = isMac()): string {
  if (keys === '+') return '+';
  if (!mac) return keys.replace('PageUp', 'PgUp').replace('PageDown', 'PgDn');
  const symbols: Record<string, string> = { Ctrl: '⌘', Shift: '⇧', Alt: '⌥', Enter: '↩', Delete: '⌫', PageUp: '⇞', PageDown: '⇟', Home: '↖', End: '↘' };
  return keys.split('+').map(part => symbols[part] ?? part).join('');
}
/** "Ctrl+Shift+D" → "Control+Shift+D Meta+Shift+D" for aria-keyshortcuts. */
export function ariaDrawingKeys(keys: string): string {
  if (keys === '+') return 'Shift+Equal Add';
  const parts = keys.split('+').map(part => part === "'" ? 'Quote' : part === '/' ? 'Slash' : part === '=' ? 'Equal' : part);
  if (!parts.includes('Ctrl')) return parts.join('+');
  return [parts.map(part => part === 'Ctrl' ? 'Control' : part).join('+'), parts.map(part => part === 'Ctrl' ? 'Meta' : part).join('+')].join(' ');
}

export interface DrawingKeyEvent { key: string; code?: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }
/** Normalises a keyboard event to the command-map key notation. */
export function drawingEventKeys(event: DrawingKeyEvent): string {
  const named: Record<string, string> = { ' ': 'Space', Del: 'Delete' };
  let key = named[event.key] ?? event.key;
  // "+" from the number pad or Shift+= is the same key to people: duplicate in place.
  if (key === '+' || event.code === 'NumpadAdd') {
    if (!event.ctrlKey && !event.metaKey && !event.altKey) return '+';
    key = 'Add';
  }
  // Cyrillic layouts and Alt/Option change the printed letter. Keep physical
  // shortcuts there, but honour the typed letter on Latin layouts like QWERTZ.
  if ((event.altKey || /^\p{Script=Cyrillic}$/u.test(key)) && event.code && /^Key[A-Z]$/.test(event.code))
    key = event.code.slice(3);
  if (key.length === 1) key = key.toUpperCase();
  if (event.shiftKey && /^[)!@#$%^&*(]$/.test(event.key)) key = ')!@#$%^&*('.indexOf(event.key).toString();
  return [event.ctrlKey || event.metaKey ? 'Ctrl' : '', event.altKey ? 'Alt' : '', event.shiftKey ? 'Shift' : '', key]
    .filter(Boolean).join('+');
}
const canonical = (keys: string) => {
  if (keys === '+') return '+';
  const parts = keys.split('+'); const key = parts.pop()!;
  return [parts.includes('Ctrl') ? 'Ctrl' : '', parts.includes('Alt') ? 'Alt' : '', parts.includes('Shift') ? 'Shift' : '', key.length === 1 ? key.toUpperCase() : key].filter(Boolean).join('+');
};
/** Commands our workspace binds itself (not native, not a single-letter alignment key). */
export function drawingOwnCommandForKeys(keys: string): DrawingCommandId | undefined {
  const wanted = canonical(keys);
  for (const [id, spec] of Object.entries(drawingCommands) as Array<[DrawingCommandId, DrawingCommandSpec]>) {
    if (!spec.keys || spec.native || drawingAlignKeys.has(spec.keys)) continue;
    if (canonical(spec.keys) === wanted) return id;
  }
  return undefined;
}

export function drawingToolForKeys(keys: string): DrawingToolId | undefined {
  return drawingToolIds.find(tool => drawingToolKeys[tool] === keys);
}

export function drawingCycleIndex(length: number, current: number, direction: 1 | -1): number {
  if (!length) return -1;
  if (current < 0) return direction === 1 ? 0 : length - 1;
  return (current + direction + length) % length;
}

/** Every key binding in the workspace, for conflict tests and the keyboard sheet. */
export function drawingKeyBindings(): Array<{ keys: string; kind: 'command' | 'tool'; id: string }> {
  return [
    ...(Object.entries(drawingCommands) as Array<[DrawingCommandId, DrawingCommandSpec]>).filter(([, spec]) => spec.keys).map(([id, spec]) => ({ keys: canonical(spec.keys!), kind: 'command' as const, id })),
    ...(Object.entries(drawingToolKeys) as Array<[DrawingToolId, string]>).map(([id, keys]) => ({ keys: canonical(keys), kind: 'tool' as const, id })),
  ];
}
