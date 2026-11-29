import type { Editor } from '@tldraw/tldraw';
import { drawingTransaction } from './drawing-commands';

export type CadUnit = 'mm' | 'cm' | 'm' | 'in';
export interface CadSettings {
  version: 1; unit: CadUnit; scale: number; precision: number;
  originX: number; originY: number; nudge: number;
  superNudge: number; microNudge: number;
}
export interface CadPoint { x: number; y: number }
export const CAD_META_KEY = 'omsCad';
import { CAD_MAX_COORDINATE } from './cad-limits';
export { CAD_MAX_COORDINATE } from './cad-limits';
export const CAD_MAX_POINTS = 256;
export const DEFAULT_CAD_SETTINGS: CadSettings = {
  version: 1, unit: 'mm', scale: 1, precision: 2, originX: 0, originY: 0, nudge: 1, superNudge: 10, microNudge: 10
};

export function validateCadSettings(value: unknown): CadSettings | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const s = value as CadSettings;
  // Version 1 drawings made before configurable nudges use the original tenfold steps.
  const superNudge = s.superNudge === undefined ? DEFAULT_CAD_SETTINGS.superNudge : s.superNudge;
  const microNudge = s.microNudge === undefined ? DEFAULT_CAD_SETTINGS.microNudge : s.microNudge;
  if (![superNudge, microNudge].every(validNudgeFactor)) return null;
  if (s.version !== 1 || !['mm', 'cm', 'm', 'in'].includes(s.unit) ||
      !Number.isFinite(s.scale) || s.scale < 0.001 || s.scale > 10_000 ||
      !Number.isInteger(s.precision) || s.precision < 0 || s.precision > 6 ||
      ![s.originX, s.originY].every(n => Number.isFinite(n) && Math.abs(n) <= CAD_MAX_COORDINATE) ||
      !Number.isFinite(s.nudge) || s.nudge <= 0 || s.nudge > maxCadNudge(s.unit)) return null;
  return { version: 1, unit: s.unit, scale: s.scale, precision: s.precision,
    originX: s.originX, originY: s.originY, nudge: s.nudge, superNudge, microNudge };
}
// The largest legacy setting was 10,000 metres. Keep the physical limit stable across units.
export function maxCadNudge(unit: CadUnit): number { return 10_000_000 / unitMm(unit); }
export function validNudgeFactor(value: number): boolean {
  return Number.isFinite(value) && value >= 1 && value <= 1000;
}
type NudgeKeys = { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean };
export function cadNudgeDistance(settings: CadSettings | null, keys: NudgeKeys): number {
  const { nudge, superNudge, microNudge } = settings ?? DEFAULT_CAD_SETTINGS;
  if (keys.shiftKey) return nudge * superNudge;
  if (keys.ctrlKey || keys.metaKey) return nudge / microNudge;
  return nudge;
}
export function canvasNudgeDistance(settings: CadSettings | null, keys: NudgeKeys): number {
  const distance = cadNudgeDistance(settings, keys);
  return settings ? unitLengthToCanvas(distance, settings) : distance;
}
export function convertCadUnit(value: number, from: CadUnit, to: CadUnit): number {
  return Number((value * unitMm(from) / unitMm(to)).toPrecision(15));
}
export function readCadSettings(editor: Editor): CadSettings | null {
  return validateCadSettings(editor.getCurrentPage().meta[CAD_META_KEY]);
}
export function writeCadSettings(editor: Editor, value: CadSettings): boolean {
  const settings = validateCadSettings(value);
  if (!settings || editor.getInstanceState().isReadonly) return false;
  const page = editor.getCurrentPage();
  if (JSON.stringify(settings) === JSON.stringify(readCadSettings(editor))) return true;
  return drawingTransaction(editor, () => { editor.updatePage({ id: page.id, meta: { ...page.meta, [CAD_META_KEY]: { ...settings } } }); });
}
export function unitMm(unit: CadUnit): number { return { mm: 1, cm: 10, m: 1000, in: 25.4 }[unit]; }
/** Document space uses 96 px/in; zoom and the physical screen DPI never enter this conversion. */
export function cadMmPerPixel(settings: CadSettings): number { return 25.4 / 96 * settings.scale; }
export function canvasLengthToUnit(px: number, settings: CadSettings): number { return px * cadMmPerPixel(settings) / unitMm(settings.unit); }
export function unitLengthToCanvas(value: number, settings: CadSettings): number { return value * unitMm(settings.unit) / cadMmPerPixel(settings); }
export function canvasPointToCad(point: CadPoint, settings: CadSettings): CadPoint {
  return { x: canvasLengthToUnit(point.x - settings.originX, settings), y: canvasLengthToUnit(settings.originY - point.y, settings) };
}
export function cadPointToCanvas(point: CadPoint, settings: CadSettings): CadPoint {
  return { x: settings.originX + unitLengthToCanvas(point.x, settings), y: settings.originY - unitLengthToCanvas(point.y, settings) };
}
export function validCadPoint(point: CadPoint): boolean {
  return !!point && [point.x, point.y].every(n => Number.isFinite(n) && Math.abs(n) <= CAD_MAX_COORDINATE);
}
export function validCadPoints(points: CadPoint[], closed: boolean): boolean {
  return Array.isArray(points) && points.length >= (closed ? 3 : 2) && points.length <= CAD_MAX_POINTS &&
    points.every(validCadPoint) && points.every((p, i) => !i || Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) > 1e-8) &&
    (!closed || Math.hypot(points[0].x - points.at(-1)!.x, points[0].y - points.at(-1)!.y) > 1e-8);
}
