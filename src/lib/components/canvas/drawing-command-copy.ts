import { useSyncExternalStore } from 'react';
import { get } from 'svelte/store';
import { locale } from 'svelte-i18n';
import type { DrawingCommandId, DrawingMenuId, DrawingSubmenuId, DrawingToolId, DrawingToolSection } from './drawing-command-map';

type Words = {
  menus: Record<DrawingMenuId, string>;
  submenus: Record<DrawingSubmenuId, string>;
  commands: Record<DrawingCommandId, string>;
  tools: Partial<Record<DrawingToolId, string>>;
  sections: Record<DrawingToolSection, string>;
  groups: Record<string, string>;
  ui: Record<UiKey, string>;
  paper: Record<'columns' | 'rows' | 'width' | 'height' | 'gapX' | 'gapY' | 'output' | 'cells' | 'lines' |
    'fixed' | 'drag' | 'click' | 'invalid' | 'small' | 'failed' | 'double' | 'cell', string>;
  shapes: Record<string, string>;
};
type UiKey = 'viewName' | 'viewSave' | 'viewUpdate' | 'viewRename' | 'viewDelete' | 'viewSaveName'
  | 'viewEmpty' | 'viewDuplicate' | 'viewFailed' | 'viewInvalid' | 'viewLimit'
  | 'trimHover' | 'trimReady' | 'trimProtected' | 'trimFilled' | 'trimUnbounded' | 'trimLimit' | 'trimChanged'
  | 'exportSettings' | 'toolDirectory' | 'quickAccessTitle' | 'quickAccessPlaceholder' | 'quickAccessEmpty' | 'quickAccessHint'
  | 'shortcutsTitle' | 'shortcutsCommands' | 'shortcutsTools' | 'shortcutsContext' | 'alignKeysNote' | 'cursor' | 'fill' | 'outline' | 'noFill'
  | 'noOutline' | 'mixed' | 'objectsSelected' | 'onLayer' | 'noSelection' | 'noColour' | 'noColourHint' | 'menuBar' | 'close' | 'run' | 'more'
  | 'standardCut' | 'standardExport' | 'repeated' | 'pageFrame' | 'nothingToRepeat' | 'disabledHint' | 'tool' | 'command' | 'docker' | 'readOnlyTool' | 'paletteHint' | 'floatTools' | 'movePalette' | 'customizeTools' | 'restoreTools' | 'toolboxLayout' | 'oneColumn' | 'twoColumns';

const en: Words = {
  menus: { file: 'File', edit: 'Edit', view: 'View', layout: 'Layout', object: 'Object', effects: 'Effects', bitmaps: 'Bitmaps', text: 'Text', tools: 'Tools', window: 'Window', help: 'Help' },
  submenus: { pages: 'Pages', zoomViews: 'Zoom', selection: 'Select', importFormats: 'Import by format', appearance: 'Fill and outline', snapTo: 'Snap to', order: 'Order', transformations: 'Transformations', alignDistribute: 'Align and distribute', shapingTools: 'Shaping', nodeTools: 'Nodes', shapeProperties: 'Shape properties', options: 'Options', dockers: 'Dockers' },
  commands: {
    import: 'Import…', importDxf: 'Import DXF…', importVector: 'Import PDF, SVG, EPS or CDR…', export: 'Export…', exportDxf: 'Review and export DXF', publishPdf: 'Export PDF or EPS…', exportCdr: 'Export CorelDRAW (CDR)…', printSeparations: 'Print separations…', printInks: 'Process and spot inks…', files: 'Order files', preflight: 'Preflight check',
    undo: 'Undo', redo: 'Redo', cut: 'Cut', copy: 'Copy', paste: 'Paste', duplicate: 'Duplicate', repeat: 'Step and repeat…', delete: 'Delete', 'select-all': 'Select all', selectText: 'All text on page', selectBitmaps: 'All bitmap objects on page', selectGroups: 'All artwork groups on page', selectNodes: 'All nodes of selected curve', selectOpenCurves: 'Open curves on page', selectClosedCurves: 'Closed curves on page', selectSame: 'Select similar…', findReplace: 'Find and replace…', replaceColour: 'Replace colour…', copyProperties: 'Copy properties from…',
    wireframe: 'Wireframe', 'zoom-in': 'Zoom in', zoomArea: 'Zoom once', 'zoom-out': 'Zoom out', fit: 'Zoom to all objects', 'fit-selection': 'Zoom to selection', fitArtwork: 'Zoom to artwork', previousView: 'Previous view', nextView: 'Next view', fitPageWidth: 'Zoom to page width', fitPageHeight: 'Zoom to page height', fitPage: 'Zoom to page', 'zoom-reset': 'Actual size (100%)', fullscreen: 'Full screen', rulers: 'Rulers', grid: 'Grid', guidesVisible: 'Guidelines', snap: 'Snap off', snapObjects: 'Objects', snapGrid: 'Document grid', snapGuides: 'Guidelines', snapPage: 'Page', snapOptions: 'Snap options…', surface: 'Blueprint surface', penSettings: 'Pen and tablet…',
    insertPageBefore: 'Insert page before', insertPageAfter: 'Insert page after', renamePage: 'Rename page…', movePageEarlier: 'Move page earlier', movePageLater: 'Move page later',
    pageSetup: 'Page setup', previousPage: 'Previous page', nextPage: 'Next page', document: 'Document units and scale', guidesSetup: 'Guidelines setup…', measure: 'Dimensions and construction', drillRow: 'Drill row…', boltCircle: 'Bolt circle…', nest: 'Nest on sheet…', clipart: 'Production clipart',
    group: 'Group', ungroup: 'Ungroup', combine: 'Combine', breakApart: 'Break apart', lock: 'Lock selection', productionLayers: 'Production layers', front: 'To front', back: 'To back', frontLayer: 'To front of layer', backLayer: 'To back of layer', forward: 'Forward one', backward: 'Back one', reverseOrder: 'Reverse order', relativeOrder: 'In front of or behind…',
    transform: 'Position, scale and rotate…', 'rotate-left': 'Rotate 90° left', 'rotate-right': 'Rotate 90° right', 'flip-horizontal': 'Mirror horizontally', 'flip-vertical': 'Mirror vertically', mirrorCopy: 'Mirror copy across line…', skew: 'Rotate and skew handles',
    'align-left': 'Align left', 'align-right': 'Align right', 'align-top': 'Align top', 'align-bottom': 'Align bottom', 'align-center': 'Align centres horizontally', 'align-middle': 'Align centres vertically', 'distribute-horizontal': 'Distribute horizontally', 'distribute-vertical': 'Distribute vertically', arrange: 'Align and distribute…',
    shaping: 'Shaping options…', weld: 'Weld', trim: 'Trim', intersect: 'Intersect', frontMinusBack: 'Front minus back', backMinusFront: 'Back minus front', boundary: 'Create boundary', join: 'Join curves…', joinBatch: 'Join multiple curves…', simplify: 'Simplify overlaps', swapPositions: 'Swap positions…', knife: 'Knife…', convert: 'Convert to curves', outlineObject: 'Convert outline to object', artworkClip: 'Clip artwork to shape…', nodes: 'Edit nodes', nodeArrange: 'Align nodes…', nodeReduce: 'Reduce nodes…',
    corners: 'Fillet and chamfer…', rectangleCorners: 'Rectangle corners…', polygonShape: 'Polygon and star…', blockArrow: 'Block arrow…', spiral: 'Spiral…', ellipseSegments: 'Pie and arc…', paint: 'Uniform fill…', gradientFill: 'Fountain fill…', outline: 'Outline pen…', outlineColor: 'Outline colour…',
    contour: 'Contour (offset)…', blend: 'Blend…', midline: 'Centreline…', commonTangents: 'Common tangents…', radial: 'Radial repeat…', repeatPath: 'Repeat along path…', lettering: 'Lettering…', fitTextPath: 'Fit text to path…', trace: 'Trace bitmap…', textDocker: 'Text', fonts: 'Fonts…',
    'dock-properties': 'Properties', 'dock-objects': 'Objects', 'dock-text': 'Text', 'dock-arrange': 'Arrange', 'dock-measure': 'Dimensions', 'dock-guides': 'Guidelines', 'dock-snap': 'Snapping', 'dock-views': 'View Manager', 'dock-pen': 'Pen and tablet', 'dock-cad': 'CAD and production', 'dock-clipart': 'Production clipart',
    repeatLast: 'Repeat last command', duplicateInPlace: 'Duplicate in place', selectNext: 'Select next object', selectPrevious: 'Select previous object', centerToPage: 'Centre to page', togglePick: 'Switch to Pick and back', options: 'Options…',
    closeDocker: 'Close docker', quickAccess: 'Quick access…', shortcuts: 'Keyboard shortcuts',
  },
  tools: { 'cad-graph-paper': 'Graph paper', 'cad-dimension': 'Parallel dimension', 'cad-dimension-horizontal': 'Horizontal dimension', 'cad-dimension-vertical': 'Vertical dimension', 'cad-guide-two': 'Two-point guideline', 'cad-bspline': 'B-spline', 'cad-curve-three': '3-point curve', 'cad-rectangle-three': '3-point rectangle', 'cad-ellipse-three': '3-point ellipse', select: 'Pick', 'free-transform': 'Free transform', knife: 'Knife', 'cad-segment-trim': 'Virtual segment delete', zoom: 'Zoom', highlight: 'Highlighter', star: 'Star', triangle: 'Triangle', diamond: 'Diamond', frame: 'Frame', 'fx-contour': 'Contour', 'fx-blend': 'Blend', 'cad-drill-row': 'Drill row', 'cad-bolt-circle': 'Bolt circle', spiral: 'Spiral', 'fx-repeat': 'Step and repeat', 'fx-radial': 'Radial repeat', 'fx-shaping': 'Shaping', eyedropper: 'Attributes eyedropper', outline: 'Outline pen', pentagon: 'Polygon' },
  sections: { selectTools: 'Select and edit', drawTools: 'Draw and construct', annotateTools: 'Text and dimensions', effectTools: 'Interactive effects', productionTools: 'Production and finishes' },
  groups: { select: 'Pick tools', nodes: 'Shape', cut: 'Knife and eraser', hand: 'Zoom and pan', curves: 'Curves', artistic: 'Artistic media', rectangle: 'Rectangle', ellipse: 'Circles and ellipses', shapes: 'Polygons and stars', text: 'Text', dimension: 'Dimensions', annotations: 'Connectors', effects: 'Interactive effects', eyedropper: 'Eyedropper', outline: 'Outline', paint: 'Fill', clipart: 'Production clipart' },
  paper: {
    columns: 'Columns', rows: 'Rows', width: 'Cell width', height: 'Cell height', gapX: 'Gap X', gapY: 'Gap Y',
    output: 'Output', cells: 'Closed cells', lines: 'Shared lines', cell: 'Cell', fixed: 'Fixed cell size',
    drag: 'Drag to draw. Shift makes square cells. Alt draws from the centre.',
    click: 'Click to place the top left corner. Hold Alt to place the centre.',
    invalid: 'Check the dimensions. Use 1–64 per axis and up to 400 closed cells.',
    small: 'Check the grid bounds and gaps.', failed: 'Could not create the grid. Check page and file limits.',
    double: 'Touching cells have duplicate edges. Choose Shared lines for a single cut.'
  },
  ui: {
    viewName: 'View name', viewSave: 'Save current view', viewUpdate: 'Update from current view',
    viewRename: 'Rename view', viewDelete: 'Delete view', viewSaveName: 'Save name',
    viewEmpty: 'No views saved on this page.', viewDuplicate: 'Choose a unique name.', viewLimit: 'View limit reached.',
    viewFailed: 'Could not change the view. Check the current page and drawing limits.', viewInvalid: 'Saved views could not be read.',
    trimHover: 'Move over an outline to preview the segment between intersections.',
    trimReady: 'Click to remove the highlighted segment. Esc returns to Pick.',
    trimProtected: 'This outline is locked, linked, or uses an unsupported line style.',
    trimFilled: 'Clear the fill before trimming this outline.',
    trimUnbounded: 'An open path needs an intersection. A closed path needs two.',
    trimLimit: 'This outline or its intersections exceed the tool limits.',
    trimChanged: 'The trim could not be saved. Check the drawing and try again.',
    repeated: 'Repeated', pageFrame: 'Page frame added', nothingToRepeat: 'Nothing to repeat yet',
    exportSettings: 'Export settings', toolDirectory: 'All tools', quickAccessTitle: 'Quick access', quickAccessPlaceholder: 'Type a command or tool…', quickAccessEmpty: 'Nothing matches. Try another word.',
    quickAccessHint: '↑ ↓ to move · Enter to run · Esc to close', shortcutsTitle: 'Keyboard shortcuts', shortcutsCommands: 'Commands', shortcutsTools: 'Tools', shortcutsContext: 'With two or more objects selected',
    alignKeysNote: 'L, R, T, B, C and E align the selection to the last selected object.', cursor: 'Cursor', fill: 'Fill', outline: 'Outline', noFill: 'No fill', noOutline: 'No outline', mixed: 'Mixed',
    objectsSelected: 'objects selected', onLayer: 'on', noSelection: 'Nothing selected', noColour: 'No colour', noColourHint: 'Click: remove fill. Right-click: remove outline.', menuBar: 'Menu bar', close: 'Close', run: 'Run',
    more: 'More', standardCut: 'Cut', standardExport: 'Export', disabledHint: 'Not available for the current selection', tool: 'Tool', command: 'Command', docker: 'Docker', readOnlyTool: 'Not available in read-only mode',
    toolboxLayout: 'Toolbox layout', oneColumn: 'Single column', twoColumns: 'Two columns',
    customizeTools: 'Customize toolbox', restoreTools: 'Restore all tools',
    floatTools: 'Float this tool group', movePalette: 'Move tool palette',
    paletteHint: 'Click a colour to fill, right-click to outline.',
  },
  shapes: { rectangle: 'Rectangle', ellipse: 'Ellipse', triangle: 'Triangle', diamond: 'Diamond', pentagon: 'Polygon', star: 'Star', geo: 'Shape', text: 'Text', group: 'Group', line: 'Line', arrow: 'Connector', draw: 'Artistic stroke', highlight: 'Highlight', image: 'Bitmap', frame: 'Frame', 'cad-bezier': 'Curve', 'cad-path': 'Curve', 'cad-polyline': 'Polyline', 'cad-arc': 'Arc', 'cad-circle': 'Circle', 'cad-dimension': 'Dimension', 'order-annotation': 'Order note', curve: 'Object' },
};

const lv: Words = {
  menus: { file: 'Fails', edit: 'Rediģēt', view: 'Skats', layout: 'Izkārtojums', object: 'Objekts', effects: 'Efekti', bitmaps: 'Rastrs', text: 'Teksts', tools: 'Rīki', window: 'Logs', help: 'Palīdzība' },
  submenus: { pages: 'Lapas', zoomViews: 'Tālummaiņa', selection: 'Atlasīt', importFormats: 'Importēt pēc formāta', appearance: 'Aizpildījums un kontūra', snapTo: 'Piesaistīt pie', order: 'Secība', transformations: 'Transformācijas', alignDistribute: 'Līdzināt un izkliedēt', shapingTools: 'Formēšana', nodeTools: 'Mezgli', shapeProperties: 'Formas īpašības', options: 'Iestatījumi', dockers: 'Paneļi' },
  commands: {
    import: 'Importēt…', importDxf: 'Importēt DXF…', importVector: 'Importēt PDF, SVG, EPS vai CDR…', export: 'Eksportēt…', exportDxf: 'Pārbaudīt un eksportēt DXF', publishPdf: 'Eksportēt PDF vai EPS…', exportCdr: 'Eksportēt CorelDRAW (CDR)…', printSeparations: 'Drukas krāsu dalījumi…', printInks: 'Proceskrāsas un papildkrāsas…', files: 'Pasūtījuma faili', preflight: 'Pirmsdrukas pārbaude',
    undo: 'Atsaukt', redo: 'Atcelt atsaukšanu', cut: 'Izgriezt', copy: 'Kopēt', paste: 'Ielīmēt', duplicate: 'Dublēt', repeat: 'Solis un atkārtot…', delete: 'Dzēst', 'select-all': 'Atlasīt visu', selectText: 'Visi lapas teksti', selectBitmaps: 'Visi lapas rastra attēli', selectGroups: 'Visas lapas grafikas grupas', selectNodes: 'Visi atlasītās līknes mezgli', selectOpenCurves: 'Atvērtās līknes lapā', selectClosedCurves: 'Slēgtās līknes lapā', selectSame: 'Atlasīt līdzīgos…', findReplace: 'Atrast un aizstāt…', replaceColour: 'Aizstāt krāsu…', copyProperties: 'Kopēt īpašības no…',
    wireframe: 'Kontūrskats', 'zoom-in': 'Tuvināt', zoomArea: 'Vienreizēja tālummaiņa', 'zoom-out': 'Tālināt', fit: 'Tuvināt visiem objektiem', 'fit-selection': 'Tuvināt atlasei', fitArtwork: 'Tuvināt zīmējuma objektiem', previousView: 'Iepriekšējais skats', nextView: 'Nākamais skats', fitPageWidth: 'Ietilpināt lapas platumu', fitPageHeight: 'Ietilpināt lapas augstumu', fitPage: 'Tuvināt lapai', 'zoom-reset': 'Faktiskais izmērs (100%)', fullscreen: 'Pilnekrāns', rulers: 'Lineāli', grid: 'Režģis', guidesVisible: 'Palīglīnijas', snap: 'Izslēgt piesaisti', snapObjects: 'Objekti', snapGrid: 'Dokumenta režģis', snapGuides: 'Vadlīnijas', snapPage: 'Lapa', snapOptions: 'Piesaistes iestatījumi…', surface: 'Rasējuma virsma', penSettings: 'Pildspalva un planšete…',
    insertPageBefore: 'Ievietot lapu pirms pašreizējās', insertPageAfter: 'Ievietot lapu pēc pašreizējās', renamePage: 'Pārdēvēt lapu…', movePageEarlier: 'Pārvietot lapu agrāk', movePageLater: 'Pārvietot lapu vēlāk',
    pageSetup: 'Lapas iestatījumi', previousPage: 'Iepriekšējā lapa', nextPage: 'Nākamā lapa', document: 'Dokumenta mērvienības un mērogs', guidesSetup: 'Palīglīniju iestatīšana…', measure: 'Izmēri un konstruēšana', drillRow: 'Urbumu rinda…', boltCircle: 'Urbumi pa apli…', nest: 'Izkārtot loksnē…', clipart: 'Ražošanas sagataves',
    group: 'Grupēt', ungroup: 'Atgrupēt', combine: 'Apvienot', breakApart: 'Sadalīt', lock: 'Bloķēt atlasi', productionLayers: 'Ražošanas slāņi', front: 'Uz priekšu', back: 'Uz aizmuguri', frontLayer: 'Uz slāņa priekšplānu', backLayer: 'Uz slāņa aizmuguri', forward: 'Vienu uz priekšu', backward: 'Vienu atpakaļ', reverseOrder: 'Apgriezt secību', relativeOrder: 'Priekšā vai aiz…',
    transform: 'Pozīcija, mērogs un pagrieziens…', 'rotate-left': 'Pagriezt 90° pa kreisi', 'rotate-right': 'Pagriezt 90° pa labi', 'flip-horizontal': 'Spoguļot horizontāli', 'flip-vertical': 'Spoguļot vertikāli', mirrorCopy: 'Spoguļkopija pret līniju…', skew: 'Pagrieziena un slīpuma turi',
    'align-left': 'Līdzināt pa kreisi', 'align-right': 'Līdzināt pa labi', 'align-top': 'Līdzināt augšā', 'align-bottom': 'Līdzināt apakšā', 'align-center': 'Līdzināt centrus horizontāli', 'align-middle': 'Līdzināt centrus vertikāli', 'distribute-horizontal': 'Izkliedēt horizontāli', 'distribute-vertical': 'Izkliedēt vertikāli', arrange: 'Līdzināt un izkliedēt…',
    shaping: 'Formēšanas iestatījumi…', weld: 'Sapludināt', trim: 'Apgriezt', intersect: 'Veidot šķēlumu', frontMinusBack: 'No priekšējā atņemt aizmugurējos', backMinusFront: 'No aizmugurējā atņemt priekšējos', boundary: 'Izveidot ārējo kontūru', join: 'Savienot līknes…', joinBatch: 'Savienot vairākas līknes…', simplify: 'Noņemt pārklājumus', swapPositions: 'Apmainīt vietām…', knife: 'Nazis…', convert: 'Pārvērst līknēs', outlineObject: 'Kontūru pārvērst objektā', artworkClip: 'Maskēt objektus ar formu…', nodes: 'Rediģēt mezglus', nodeArrange: 'Līdzināt mezglus…', nodeReduce: 'Samazināt mezglus…',
    corners: 'Noapaļot un nošķelt stūrus…', rectangleCorners: 'Taisnstūra stūri…', polygonShape: 'Daudzstūris un zvaigzne…', blockArrow: 'Bloka bulta…', spiral: 'Spirāle…', ellipseSegments: 'Sektors un loks…', paint: 'Vienkrāsains aizpildījums…', gradientFill: 'Gradienta aizpildījums…', outline: 'Kontūras pildspalva…', outlineColor: 'Kontūras krāsa…',
    contour: 'Kontūra (nobīde)…', blend: 'Pāreja…', midline: 'Viduslīnija…', commonTangents: 'Kopīgās pieskares…', radial: 'Radiāls atkārtojums…', repeatPath: 'Atkārtot pa līkni…', lettering: 'Burtu izkārtojums…', fitTextPath: 'Pielāgot tekstu līknei…', trace: 'Vektorizēt rastru…', textDocker: 'Teksts', fonts: 'Fonti…',
    'dock-properties': 'Īpašības', 'dock-objects': 'Objekti', 'dock-text': 'Teksts', 'dock-arrange': 'Izkārtot', 'dock-measure': 'Izmēri', 'dock-guides': 'Palīglīnijas', 'dock-snap': 'Piesaiste', 'dock-views': 'Skatu pārvaldnieks', 'dock-pen': 'Pildspalva un planšete', 'dock-cad': 'CAD un ražošana', 'dock-clipart': 'Ražošanas sagataves',
    repeatLast: 'Atkārtot pēdējo komandu', duplicateInPlace: 'Dublēt vietā', selectNext: 'Atlasīt nākamo objektu', selectPrevious: 'Atlasīt iepriekšējo objektu', centerToPage: 'Centrēt lapā', togglePick: 'Pārslēgt uz atlasi un atpakaļ', options: 'Iestatījumi…',
    closeDocker: 'Aizvērt paneli', quickAccess: 'Ātrā piekļuve…', shortcuts: 'Īsinājumtaustiņi',
  },
  tools: { 'cad-graph-paper': 'Rūtiņu tīkls', 'cad-dimension': 'Paralēlais izmērs', 'cad-dimension-horizontal': 'Horizontālais izmērs', 'cad-dimension-vertical': 'Vertikālais izmērs', 'cad-guide-two': 'Vadlīnija caur diviem punktiem', 'cad-bspline': 'B-splains', 'cad-curve-three': 'Trīs punktu līkne', 'cad-rectangle-three': 'Trīs punktu taisnstūris', 'cad-ellipse-three': 'Trīs punktu elipse', select: 'Atlase', 'free-transform': 'Brīvā transformācija', knife: 'Nazis', 'cad-segment-trim': 'Posma dzēšana starp krustpunktiem', zoom: 'Tālummaiņa', highlight: 'Marķieris', star: 'Zvaigzne', triangle: 'Trijstūris', diamond: 'Rombs', frame: 'Rāmis', 'fx-contour': 'Kontūra', 'fx-blend': 'Pāreja', 'cad-drill-row': 'Urbumu rinda', 'cad-bolt-circle': 'Urbumi pa apli', spiral: 'Spirāle', 'fx-repeat': 'Solis un atkārtot', 'fx-radial': 'Radiāls atkārtojums', 'fx-shaping': 'Formēšana', eyedropper: 'Īpašību pipete', outline: 'Kontūras pildspalva', pentagon: 'Daudzstūris' },
  sections: { selectTools: 'Atlase un rediģēšana', drawTools: 'Zīmēšana un konstruēšana', annotateTools: 'Teksts un izmēri', effectTools: 'Interaktīvie efekti', productionTools: 'Ražošana un apdare' },
  groups: { select: 'Atlases rīki', nodes: 'Forma', cut: 'Nazis un dzēšgumija', hand: 'Tālummaiņa un pārvietošana', curves: 'Līknes', artistic: 'Mākslinieciskie rīki', rectangle: 'Taisnstūris', ellipse: 'Riņķi un elipses', shapes: 'Daudzstūri un zvaigznes', text: 'Teksts', dimension: 'Izmēri', annotations: 'Savienotāji', effects: 'Interaktīvie efekti', eyedropper: 'Pipete', outline: 'Kontūra', paint: 'Aizpildījums', clipart: 'Ražošanas sagataves' },
  paper: {
    columns: 'Kolonnas', rows: 'Rindas', width: 'Šūnas platums', height: 'Šūnas augstums', gapX: 'Atstarpe X', gapY: 'Atstarpe Y',
    output: 'Rezultāts', cells: 'Slēgtas šūnas', lines: 'Kopīgas līnijas', cell: 'Šūna', fixed: 'Fiksēts šūnas izmērs',
    drag: 'Velciet, lai zīmētu. Shift veido kvadrātveida šūnas. Alt zīmē no centra.',
    click: 'Noklikšķiniet, lai novietotu augšējo kreiso stūri. Turiet Alt, lai novietotu centru.',
    invalid: 'Pārbaudiet izmērus. Katrā virzienā var būt 1–64 šūnas, kopā līdz 400 slēgtām šūnām.',
    small: 'Pārbaudiet tīkla robežas un atstarpes.', failed: 'Tīklu neizdevās izveidot. Pārbaudiet lapas un faila ierobežojumus.',
    double: 'Saskares vietās malas dublējas. Vienam griezumam izvēlieties kopīgās līnijas.'
  },
  ui: {
    viewName: 'Skata nosaukums', viewSave: 'Saglabāt pašreizējo skatu', viewUpdate: 'Atjaunināt ar pašreizējo skatu',
    viewRename: 'Pārdēvēt skatu', viewDelete: 'Dzēst skatu', viewSaveName: 'Saglabāt nosaukumu',
    viewEmpty: 'Šajā lapā nav saglabātu skatu.', viewDuplicate: 'Izvēlieties unikālu nosaukumu.', viewLimit: 'Sasniegts skatu skaita ierobežojums.',
    viewFailed: 'Neizdevās mainīt skatu. Pārbaudiet pašreizējo lapu un zīmējuma ierobežojumus.', viewInvalid: 'Saglabātos skatus nevar nolasīt.',
    trimHover: 'Novietojiet rādītāju uz kontūras, lai priekšskatītu posmu starp krustpunktiem.',
    trimReady: 'Noklikšķiniet, lai dzēstu iezīmēto posmu. Esc atgriež atlases rīku.',
    trimProtected: 'Kontūra ir bloķēta, saistīta vai izmanto neatbalstītu līnijas stilu.',
    trimFilled: 'Pirms kontūras apgriešanas noņemiet aizpildījumu.',
    trimUnbounded: 'Atvērtai līnijai vajag vienu krustpunktu, bet slēgtai kontūrai divus.',
    trimLimit: 'Kontūra vai tās krustpunkti pārsniedz rīka ierobežojumus.',
    trimChanged: 'Apgriešanu neizdevās saglabāt. Pārbaudiet zīmējumu un mēģiniet vēlreiz.',
    repeated: 'Atkārtots', pageFrame: 'Lapas rāmis pievienots', nothingToRepeat: 'Vēl nav ko atkārtot',
    exportSettings: 'Eksporta iestatījumi', toolDirectory: 'Visi rīki', quickAccessTitle: 'Ātrā piekļuve', quickAccessPlaceholder: 'Ierakstiet komandu vai rīku…', quickAccessEmpty: 'Nekas neatbilst. Mēģiniet citu vārdu.',
    quickAccessHint: '↑ ↓ pārvietoties · Enter izpildīt · Esc aizvērt', shortcutsTitle: 'Īsinājumtaustiņi', shortcutsCommands: 'Komandas', shortcutsTools: 'Rīki', shortcutsContext: 'Ja atlasīti divi vai vairāk objekti',
    alignKeysNote: 'L, R, T, B, C un E līdzina atlasi pēc pēdējā atlasītā objekta.', cursor: 'Kursors', fill: 'Aizpildījums', outline: 'Kontūra', noFill: 'Bez aizpildījuma', noOutline: 'Bez kontūras', mixed: 'Jaukts',
    objectsSelected: 'objekti atlasīti', onLayer: 'slānī', noSelection: 'Nekas nav atlasīts', noColour: 'Bez krāsas', noColourHint: 'Klikšķis: noņemt aizpildījumu. Labais klikšķis: noņemt kontūru.', menuBar: 'Izvēlņu josla', close: 'Aizvērt', run: 'Izpildīt',
    more: 'Vairāk', standardCut: 'Izgriezt', standardExport: 'Eksportēt', disabledHint: 'Nav pieejams pašreizējai atlasei', tool: 'Rīks', command: 'Komanda', docker: 'Panelis', readOnlyTool: 'Nav pieejams tikai lasīšanas režīmā',
    toolboxLayout: 'Rīklodziņa izkārtojums', oneColumn: 'Viena kolonna', twoColumns: 'Divas kolonnas',
    customizeTools: 'Pielāgot rīklodziņu', restoreTools: 'Atjaunot visus rīkus',
    floatTools: 'Atdalīt rīku grupu', movePalette: 'Pārvietot rīku paleti',
    paletteHint: 'Klikšķis — aizpildījums, labais klikšķis — kontūra.',
  },
  shapes: { rectangle: 'Taisnstūris', ellipse: 'Elipse', triangle: 'Trijstūris', diamond: 'Rombs', pentagon: 'Daudzstūris', star: 'Zvaigzne', geo: 'Forma', text: 'Teksts', group: 'Grupa', line: 'Līnija', arrow: 'Savienotājs', draw: 'Mākslinieciska līnija', highlight: 'Marķējums', image: 'Rastrs', frame: 'Rāmis', 'cad-bezier': 'Līkne', 'cad-path': 'Līkne', 'cad-polyline': 'Lauzta līnija', 'cad-arc': 'Loks', 'cad-circle': 'Riņķis', 'cad-dimension': 'Izmērs', 'order-annotation': 'Pasūtījuma piezīme', curve: 'Objekts' },
};

const ru: Words = {
  menus: { file: 'Файл', edit: 'Правка', view: 'Вид', layout: 'Макет', object: 'Объект', effects: 'Эффекты', bitmaps: 'Растр', text: 'Текст', tools: 'Инструменты', window: 'Окно', help: 'Справка' },
  submenus: { pages: 'Страницы', zoomViews: 'Масштаб', selection: 'Выделение', importFormats: 'Импорт по формату', appearance: 'Заливка и абрис', snapTo: 'Привязать к', order: 'Порядок', transformations: 'Преобразования', alignDistribute: 'Выровнять и распределить', shapingTools: 'Формирование', nodeTools: 'Узлы', shapeProperties: 'Свойства фигуры', options: 'Параметры', dockers: 'Докеры' },
  commands: {
    import: 'Импорт…', importDxf: 'Импорт DXF…', importVector: 'Импорт PDF, SVG, EPS или CDR…', export: 'Экспорт…', exportDxf: 'Проверить и экспортировать DXF', publishPdf: 'Экспорт PDF или EPS…', exportCdr: 'Экспорт CorelDRAW (CDR)…', printSeparations: 'Цветоделение…', printInks: 'Триадные и плашечные краски…', files: 'Файлы заказа', preflight: 'Предпечатная проверка',
    undo: 'Отменить', redo: 'Повторить', cut: 'Вырезать', copy: 'Копировать', paste: 'Вставить', duplicate: 'Дублировать', repeat: 'Шаг и повтор…', delete: 'Удалить', 'select-all': 'Выделить всё', selectText: 'Весь текст на странице', selectBitmaps: 'Все растровые изображения на странице', selectGroups: 'Все группы графики на странице', selectNodes: 'Все узлы выделенной кривой', selectOpenCurves: 'Незамкнутые кривые на странице', selectClosedCurves: 'Замкнутые кривые на странице', selectSame: 'Выделить похожие…', findReplace: 'Найти и заменить…', replaceColour: 'Заменить цвет…', copyProperties: 'Копировать свойства от…',
    wireframe: 'Каркасный вид', 'zoom-in': 'Увеличить', zoomArea: 'Разовое масштабирование', 'zoom-out': 'Уменьшить', fit: 'Масштаб по всем объектам', 'fit-selection': 'Масштаб по выделению', fitArtwork: 'Масштаб по графике', previousView: 'Предыдущий вид', nextView: 'Следующий вид', fitPageWidth: 'По ширине страницы', fitPageHeight: 'По высоте страницы', fitPage: 'Масштаб по странице', 'zoom-reset': 'Реальный размер (100%)', fullscreen: 'Во весь экран', rulers: 'Линейки', grid: 'Сетка', guidesVisible: 'Направляющие', snap: 'Отключить привязку', snapObjects: 'Объекты', snapGrid: 'Сетка документа', snapGuides: 'Направляющие', snapPage: 'Страница', snapOptions: 'Параметры привязки…', surface: 'Чертёжная подложка', penSettings: 'Перо и планшет…',
    insertPageBefore: 'Вставить страницу перед текущей', insertPageAfter: 'Вставить страницу после текущей', renamePage: 'Переименовать страницу…', movePageEarlier: 'Переместить страницу назад', movePageLater: 'Переместить страницу вперёд',
    pageSetup: 'Параметры страницы', previousPage: 'Предыдущая страница', nextPage: 'Следующая страница', document: 'Единицы и масштаб документа', guidesSetup: 'Настройка направляющих…', measure: 'Размеры и построения', drillRow: 'Ряд отверстий…', boltCircle: 'Отверстия по окружности…', nest: 'Раскладка на листе…', clipart: 'Производственные шаблоны',
    group: 'Сгруппировать', ungroup: 'Разгруппировать', combine: 'Объединить', breakApart: 'Разъединить', lock: 'Заблокировать выделенное', productionLayers: 'Производственные слои', front: 'На передний план', back: 'На задний план', frontLayer: 'На передний план слоя', backLayer: 'На задний план слоя', forward: 'На один вперёд', backward: 'На один назад', reverseOrder: 'Обратный порядок', relativeOrder: 'Перед или за…',
    transform: 'Положение, масштаб и поворот…', 'rotate-left': 'Повернуть на 90° влево', 'rotate-right': 'Повернуть на 90° вправо', 'flip-horizontal': 'Отразить по горизонтали', 'flip-vertical': 'Отразить по вертикали', mirrorCopy: 'Зеркальная копия относительно линии…', skew: 'Маркеры поворота и наклона',
    'align-left': 'Выровнять по левому краю', 'align-right': 'Выровнять по правому краю', 'align-top': 'Выровнять по верху', 'align-bottom': 'Выровнять по низу', 'align-center': 'Выровнять центры по горизонтали', 'align-middle': 'Выровнять центры по вертикали', 'distribute-horizontal': 'Распределить по горизонтали', 'distribute-vertical': 'Распределить по вертикали', arrange: 'Выровнять и распределить…',
    shaping: 'Параметры формирования…', weld: 'Объединение', trim: 'Исключение', intersect: 'Пересечение', frontMinusBack: 'Передний минус задние', backMinusFront: 'Задний минус передние', boundary: 'Создать границу', join: 'Соединить кривые…', joinBatch: 'Соединить несколько кривых…', simplify: 'Упростить перекрытия', swapPositions: 'Поменять местами…', knife: 'Нож…', convert: 'Преобразовать в кривые', outlineObject: 'Абрис в объект', artworkClip: 'Маска по фигуре…', nodes: 'Редактировать узлы', nodeArrange: 'Выровнять узлы…', nodeReduce: 'Сократить узлы…',
    corners: 'Скругление и фаска…', rectangleCorners: 'Углы прямоугольника…', polygonShape: 'Многоугольник и звезда…', blockArrow: 'Блочная стрелка…', spiral: 'Спираль…', ellipseSegments: 'Сектор и дуга…', paint: 'Однородная заливка…', gradientFill: 'Градиентная заливка…', outline: 'Перо абриса…', outlineColor: 'Цвет абриса…',
    contour: 'Контур (смещение)…', blend: 'Перетекание…', midline: 'Осевая линия…', commonTangents: 'Общие касательные…', radial: 'Радиальный повтор…', repeatPath: 'Повтор вдоль кривой…', lettering: 'Надпись…', fitTextPath: 'Текст вдоль кривой…', trace: 'Трассировать растр…', textDocker: 'Текст', fonts: 'Шрифты…',
    'dock-properties': 'Свойства', 'dock-objects': 'Объекты', 'dock-text': 'Текст', 'dock-arrange': 'Упорядочить', 'dock-measure': 'Размеры', 'dock-guides': 'Направляющие', 'dock-snap': 'Привязка', 'dock-views': 'Диспетчер видов', 'dock-pen': 'Перо и планшет', 'dock-cad': 'CAD и производство', 'dock-clipart': 'Производственные шаблоны',
    repeatLast: 'Повторить последнюю команду', duplicateInPlace: 'Дублировать на месте', selectNext: 'Выделить следующий объект', selectPrevious: 'Выделить предыдущий объект', centerToPage: 'По центру страницы', togglePick: 'Переключиться на выбор и обратно', options: 'Параметры…',
    closeDocker: 'Закрыть докер', quickAccess: 'Быстрый доступ…', shortcuts: 'Сочетания клавиш',
  },
  tools: { 'cad-graph-paper': 'Разлинованная бумага', 'cad-dimension': 'Параллельный размер', 'cad-dimension-horizontal': 'Горизонтальный размер', 'cad-dimension-vertical': 'Вертикальный размер', 'cad-guide-two': 'Направляющая по двум точкам', 'cad-bspline': 'B-сплайн', 'cad-curve-three': 'Кривая по трём точкам', 'cad-rectangle-three': 'Прямоугольник по 3 точкам', 'cad-ellipse-three': 'Эллипс по 3 точкам', select: 'Выбор', 'free-transform': 'Свободное преобразование', knife: 'Нож', 'cad-segment-trim': 'Удаление виртуального сегмента', zoom: 'Масштаб', highlight: 'Маркер', star: 'Звезда', triangle: 'Треугольник', diamond: 'Ромб', frame: 'Рамка', 'fx-contour': 'Контур', 'fx-blend': 'Перетекание', 'cad-drill-row': 'Ряд отверстий', 'cad-bolt-circle': 'Отверстия по окружности', spiral: 'Спираль', 'fx-repeat': 'Шаг и повтор', 'fx-radial': 'Радиальный повтор', 'fx-shaping': 'Формирование', eyedropper: 'Пипетка свойств', outline: 'Перо абриса', pentagon: 'Многоугольник' },
  sections: { selectTools: 'Выбор и правка', drawTools: 'Рисование и построение', annotateTools: 'Текст и размеры', effectTools: 'Интерактивные эффекты', productionTools: 'Производство и отделка' },
  groups: { select: 'Инструменты выбора', nodes: 'Форма', cut: 'Нож и ластик', hand: 'Масштаб и панорама', curves: 'Кривые', artistic: 'Художественные средства', rectangle: 'Прямоугольник', ellipse: 'Окружности и эллипсы', shapes: 'Многоугольники и звёзды', text: 'Текст', dimension: 'Размеры', annotations: 'Соединители', effects: 'Интерактивные эффекты', eyedropper: 'Пипетка', outline: 'Абрис', paint: 'Заливка', clipart: 'Производственные шаблоны' },
  paper: {
    columns: 'Столбцы', rows: 'Строки', width: 'Ширина ячейки', height: 'Высота ячейки', gapX: 'Зазор X', gapY: 'Зазор Y',
    output: 'Результат', cells: 'Замкнутые ячейки', lines: 'Общие линии', cell: 'Ячейка', fixed: 'Задать размер ячейки',
    drag: 'Протяните сетку. Shift задаёт квадратные ячейки. Alt рисует от центра.',
    click: 'Щёлкните, чтобы задать левый верхний угол. Удерживайте Alt для привязки по центру.',
    invalid: 'Проверьте размеры. От 1 до 64 ячеек по каждой оси, до 400 замкнутых ячеек.',
    small: 'Проверьте границы сетки и зазоры.', failed: 'Не удалось создать сетку. Проверьте ограничения страницы и файла.',
    double: 'У смежных ячеек дублируются рёбра. Для одного реза выберите «Общие линии».'
  },
  ui: {
    viewName: 'Название вида', viewSave: 'Сохранить текущий вид', viewUpdate: 'Обновить по текущему виду',
    viewRename: 'Переименовать вид', viewDelete: 'Удалить вид', viewSaveName: 'Сохранить название',
    viewEmpty: 'На этой странице нет сохранённых видов.', viewDuplicate: 'Выберите уникальное название.', viewLimit: 'Достигнут лимит видов.',
    viewFailed: 'Не удалось изменить вид. Проверьте текущую страницу и ограничения чертежа.', viewInvalid: 'Не удалось прочитать сохранённые виды.',
    trimHover: 'Наведите указатель на контур, чтобы увидеть сегмент между пересечениями.',
    trimReady: 'Щёлкните, чтобы удалить выделенный сегмент. Esc возвращает инструмент выбора.',
    trimProtected: 'Контур заблокирован, связан с другим объектом или имеет неподдерживаемый стиль линии.',
    trimFilled: 'Перед обрезкой контура уберите заливку.',
    trimUnbounded: 'Для открытого контура нужно одно пересечение, для замкнутого — два.',
    trimLimit: 'Контур или его пересечения превышают ограничения инструмента.',
    trimChanged: 'Не удалось сохранить обрезку. Проверьте чертёж и повторите попытку.',
    repeated: 'Повторено', pageFrame: 'Рамка страницы добавлена', nothingToRepeat: 'Пока нечего повторить',
    exportSettings: 'Параметры экспорта', toolDirectory: 'Все инструменты', quickAccessTitle: 'Быстрый доступ', quickAccessPlaceholder: 'Введите команду или инструмент…', quickAccessEmpty: 'Ничего не найдено. Попробуйте другое слово.',
    quickAccessHint: '↑ ↓ — перемещение · Enter — выполнить · Esc — закрыть', shortcutsTitle: 'Сочетания клавиш', shortcutsCommands: 'Команды', shortcutsTools: 'Инструменты', shortcutsContext: 'Если выделено два объекта или больше',
    alignKeysNote: 'L, R, T, B, C и E выравнивают выделение по последнему выбранному объекту.', cursor: 'Курсор', fill: 'Заливка', outline: 'Абрис', noFill: 'Без заливки', noOutline: 'Без абриса', mixed: 'Разные',
    objectsSelected: 'объектов выделено', onLayer: 'на', noSelection: 'Ничего не выделено', noColour: 'Без цвета', noColourHint: 'Щелчок: убрать заливку. Правый щелчок: убрать абрис.', menuBar: 'Строка меню', close: 'Закрыть', run: 'Выполнить',
    more: 'Ещё', standardCut: 'Вырезать', standardExport: 'Экспорт', disabledHint: 'Недоступно для текущего выделения', tool: 'Инструмент', command: 'Команда', docker: 'Докер', readOnlyTool: 'Недоступно в режиме просмотра',
    toolboxLayout: 'Вид панели', oneColumn: 'Один столбец', twoColumns: 'Два столбца',
    customizeTools: 'Настроить панель инструментов', restoreTools: 'Восстановить все инструменты',
    floatTools: 'Отделить группу инструментов', movePalette: 'Переместить палитру инструментов',
    paletteHint: 'Щелчок по цвету — заливка, правый щелчок — абрис.',
  },
  shapes: { rectangle: 'Прямоугольник', ellipse: 'Эллипс', triangle: 'Треугольник', diamond: 'Ромб', pentagon: 'Многоугольник', star: 'Звезда', geo: 'Фигура', text: 'Текст', group: 'Группа', line: 'Линия', arrow: 'Соединитель', draw: 'Художественный штрих', highlight: 'Выделение', image: 'Растр', frame: 'Рамка', 'cad-bezier': 'Кривая', 'cad-path': 'Кривая', 'cad-polyline': 'Ломаная', 'cad-arc': 'Дуга', 'cad-circle': 'Окружность', 'cad-dimension': 'Размер', 'order-annotation': 'Заметка заказа', curve: 'Объект' },
};

export const drawingCommandDictionaries = { en, lv, ru } as const;
const subscribe = (notify: () => void) => locale.subscribe(notify);

export function useDrawingCommandText(): Words {
  const language = useSyncExternalStore(subscribe, () => get(locale), () => 'en');
  return language?.startsWith('lv') ? lv : language?.startsWith('ru') ? ru : en;
}
