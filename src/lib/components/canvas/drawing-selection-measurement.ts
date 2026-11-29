import { computed, type Editor } from '@tldraw/tldraw';
import { measureCadSelection } from './cad-measurements';
import { canvasLengthToUnit, readCadSettings, type CadSettings } from './cad-settings';

type LengthMeasurement = ReturnType<typeof measureCadSelection>;
const measurements = new WeakMap<Editor, { get(): LengthMeasurement }>();

/** The status bar and Measure docker consume the same reactive calculation. */
export function readSelectionLengthMeasurement(editor: Editor): LengthMeasurement {
  let measurement = measurements.get(editor);
  if (!measurement) {
    measurement = computed('Selected contour lengths', () => measureCadSelection(editor, readCadSettings(editor)));
    measurements.set(editor, measurement);
  }
  return measurement.get();
}

export function formatMeasurementLength(value: number, settings: CadSettings | null, approximate = false): string {
  const length = settings ? canvasLengthToUnit(value, settings) : value;
  return `${approximate ? '≈ ' : ''}${length.toFixed(settings?.precision ?? 2)} ${settings?.unit ?? 'px'}`;
}
