import { computed, DefaultColorStyle, DefaultFillStyle, getDefaultColorTheme, type Editor, type TLDefaultColorStyle, type TLShape } from '@tldraw/tldraw';
import { captureToolkitControls } from './toolkit-controls';
import { drawingTransaction } from './drawing-commands';
import { canWriteCadSnapSettings } from './cad-snap-settings';
import { readCadSettings, DEFAULT_CAD_SETTINGS } from './cad-settings';
import { prepareOutlineDefaultsPlan, applyOutlineDefaultsPlan, useNativeCadOutlineColor, newCadOutlinePaint } from './drawing-outline-defaults';
import { readCadFreehandOptions, setCadFreehandOptions } from './cad-freehand';
import { cadFreehandPreview } from './CadFreehandTool';
import { summarizeDrawingSelection } from './drawing-status';
import { CAD_APPEARANCE_TYPES } from './cad-shape-appearance';
import { cadPalettePatch } from './drawing-palette';
export type PaletteSwatch = { hex: string; name?: TLDefaultColorStyle; exact?: boolean };
export type PaletteTarget = 'fill' | 'stroke';
const theme = getDefaultColorTheme({ isDarkMode: false });
const order = ['black', 'grey', 'white', 'violet', 'light-violet', 'blue', 'light-blue', 'green', 'light-green', 'yellow', 'orange', 'red', 'light-red'];
const namedSwatches: PaletteSwatch[] = [...DefaultColorStyle.values]
  .sort((a, b) => order.indexOf(a) - order.indexOf(b))
  .map(name => ({ name, hex: theme[name].solid }));

// Keep process RGB samples literal. Native annotation styles can share a well
// only when their stored ink is exactly the same RGB value.
const rgbInks = [
  '#000000', '#1a1a1a', '#333333', '#4d4d4d', '#666666', '#808080',
  '#999999', '#b3b3b3', '#cccccc', '#e6e6e6', '#ffffff',
  '#ff0000', '#ff4000', '#ff8000', '#ffbf00', '#ffff00', '#bfff00', '#80ff00',
  '#00ff00', '#00ff80', '#00ffbf', '#00ffff', '#00bfff', '#0080ff', '#0040ff',
  '#0000ff', '#4000ff', '#8000ff', '#bf00ff', '#ff00ff', '#ff00bf', '#ff0080',
];
export const drawingSwatches: PaletteSwatch[] = [
  ...rgbInks.map(hex => ({ hex, name: namedSwatches.find(swatch => swatch.hex.toLowerCase() === hex)?.name, exact: true })),
  ...namedSwatches.filter(swatch => !rgbInks.includes(swatch.hex.toLowerCase())),
];

export function nativePaletteShades(swatch: PaletteSwatch) {
  const families = [['black', 'grey', 'white'], ['red', 'light-red', 'orange', 'yellow'], ['blue', 'light-blue'],
    ['green', 'light-green'], ['violet', 'light-violet']];
  const family = families.find(names => names.includes(swatch.name ?? '')) ?? [];
  return namedSwatches.filter(option => family.includes(option.name!));
}

export function paletteShades(hex: string): PaletteSwatch[] {
  const channels = [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16));
  const mix = (target: number, weight: number) => '#' + channels.map(channel =>
    Math.round(channel + (target - channel) * weight).toString(16).padStart(2, '0')).join('');
  return [...new Set([mix(0, 1), mix(0, .75), mix(0, .5), mix(0, .25), hex,
    mix(255, .25), mix(255, .5), mix(255, .75), mix(255, 1)])].map(value => ({ hex: value }));
}

export function drawingPaletteState(editor: Editor) {
  // Pointer flags are plain values; observe the native state transition so
  // releasing Pick invalidates the cached permissions from pointerdown.
  editor.getPath();
  const controls = captureToolkitControls(editor);
  const tool = editor.getCurrentToolId();
  const selection = tool === 'select' ? [...editor.getShapeAndDescendantIds([...editor.getSelectedShapeIds()])]
    .map(id => editor.getShape(id)).filter((shape): shape is TLShape => !!shape && shape.type !== 'group') : [];
  const cad = selection.filter(shape => CAD_APPEARANCE_TYPES.has(shape.type));
  const native = selection.filter(shape => !CAD_APPEARANCE_TYPES.has(shape.type) &&
    DefaultColorStyle.values.includes((shape.props as {color?: any}).color));
  const freehand = tool === 'cad-freehand';
  const cadTool = tool.startsWith('cad-') && !freehand && !['cad-dimension', 'cad-dimension-angular'].includes(tool);
  const nextCadOutline = cadTool || tool === 'select' && controls.selected === 0 && !!readCadSettings(editor);
  const enabled = controls.canStyle && canWriteCadSnapSettings(editor) && (!freehand || !cadFreehandPreview(editor).get()) &&
    (!selection.length || !!cad.length || !!native.length);
  const paint = selection.length ? summarizeDrawingSelection(selection, theme) : undefined;
  const next = selection.length ? undefined : freehand ? readCadFreehandOptions(editor).color : nextCadOutline ? newCadOutlinePaint(editor).stroke :
    theme[editor.getStyleForNextShape(DefaultColorStyle)]?.solid;
  const active = (channel: import('./drawing-status').DrawingStatusPaint | null | undefined) =>
    channel?.kind === 'colour' ? channel.hex.toLowerCase() : channel?.kind === 'none' ? 'none' : undefined;
  return { enabled, freehand, cadTool, nextCadOutline, selection, cad, native,
    custom: freehand || nextCadOutline || !!cad.length && !native.length,
    clearFill: !!cad.length || native.some(shape => 'fill' in shape.props),
    clearStroke: !!cad.length,
    fill: paint ? active(paint.fill) : !nextCadOutline && !freehand ? next?.toLowerCase() : undefined,
    stroke: paint ? active(paint.outline) : nextCadOutline || freehand ? next?.toLowerCase() : undefined,
  };
}

const paletteStates = new WeakMap<Editor, { get(): ReturnType<typeof drawingPaletteState> }>();
/** The standard and document palettes inspect the same selection and tool. */
export function getDrawingPaletteState(editor: Editor) {
  let state = paletteStates.get(editor);
  if (!state) {
    state = computed('Palette selection and next colour', () => drawingPaletteState(editor));
    paletteStates.set(editor, state);
  }
  return state.get();
}

/** tldraw native shapes have one ink. CAD artwork carries independent fill and stroke. */
export function applyPaletteSwatch(editor: Editor, swatch: PaletteSwatch, target: PaletteTarget): boolean {
  const state = drawingPaletteState(editor);
  const clear = swatch.hex === 'none';
  if (!state.enabled || clear && !(target === 'fill' ? state.clearFill : state.clearStroke) ||
    !clear && !swatch.name && !state.custom) return false;
  if (state.freehand) {
    return setCadFreehandOptions(editor, { color: swatch.hex });
  }
  if (state.nextCadOutline && (!swatch.name || swatch.exact)) {
    try {
      const settings = readCadSettings(editor) ?? DEFAULT_CAD_SETTINGS;
      return applyOutlineDefaultsPlan(editor, prepareOutlineDefaultsPlan(editor, { stroke: swatch.hex }, settings));
    } catch { return false; }
  }
  return drawingTransaction(editor, () => {
    for (const shape of state.cad) {
      const patch = cadPalettePatch(shape, swatch.hex, target);
      if (patch) editor.updateShape(patch);
      else if (swatch.name && 'color' in shape.props) editor.updateShape({ id: shape.id, type: shape.type, props: { color: swatch.name } });
      else throw new Error('palette');
    }
    if (clear) {
      if (target === 'fill') editor.setStyleForSelectedShapes(DefaultFillStyle, 'none');
      return;
    }
    if (!swatch.name) return;
    if (state.native.length) {
      editor.setStyleForSelectedShapes(DefaultColorStyle, swatch.name);
      if (target === 'fill') for (const shape of state.native) {
        if (shape.type === 'geo' && (shape.props as { fill?: string }).fill === 'none')
          editor.updateShape({ id: shape.id, type: shape.type, props: { fill: 'solid' } });
      }
    }
    if ((state.cadTool || editor.isIn('select') && !state.selection.length) && !useNativeCadOutlineColor(editor))
      throw new Error('palette');
    editor.setStyleForNextShapes(DefaultColorStyle, swatch.name);
  });
}
