import type { Editor, TLShape } from '@tldraw/tldraw';
import { CAD_APPEARANCE_TYPES } from './cad-shape-appearance';

type NativeInks = ReadonlyMap<string, string>;
const rgb = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

/** Reusable source colours only. No geometry, bitmap decoding or asset fetch is needed. */
function shapeInks(shape: TLShape, native: NativeInks): string[] {
  const props = shape.props as { color?: string; closed?: boolean };
  const paint = shape.meta.omsVectorPaint;
  if (!CAD_APPEARANCE_TYPES.has(shape.type) || !paint || typeof paint !== 'object' || Array.isArray(paint)) {
    const ink = native.get(props.color ?? (CAD_APPEARANCE_TYPES.has(shape.type) ? 'black' : ''));
    return ink ? [ink] : [];
  }
  const colours = new Set<string>();
  const add = (value: unknown) => { if (rgb(value)) colours.add(value.toLowerCase()); };
  if (typeof paint.strokeWidth === 'number' && paint.strokeWidth > 0 && paint.strokeOpacity !== 0) add(paint.stroke);
  if (paint.fillOpacity !== 0 && shape.type !== 'cad-arc' && !(shape.type === 'cad-path' && !props.closed) && !paint.raster) {
    const gradient = paint.gradient;
    if (gradient && typeof gradient === 'object' && !Array.isArray(gradient) && Array.isArray(gradient.stops) && gradient.stops.length <= 256) {
      for (const stop of gradient.stops) if (stop && typeof stop === 'object' && !Array.isArray(stop)) add(stop.color);
    } else add(paint.fill);
  }
  return [...colours];
}

/** All pages share one store. Position, selection, zoom and pointer changes cannot rescan the document. */
export function observeDocumentColours(editor: Editor, native: NativeInks, publish: (colours: string[]) => void) {
  const counts = new Map<string, number>();
  const owners = new Map<string, string[]>();
  function update(id: string, after: string[]) {
    const before = owners.get(id) ?? [];
    if (before.length === after.length && before.every((ink, index) => ink === after[index])) return false;
    let changed = false;
    const next = new Set(after);
    for (const ink of before) {
      if (next.has(ink)) { next.delete(ink); continue; }
      const left = counts.get(ink)! - 1;
      if (left) counts.set(ink, left);
      else { counts.delete(ink); changed = true; }
    }
    for (const ink of next) {
      const count = counts.get(ink) ?? 0;
      counts.set(ink, count + 1);
      if (!count) changed = true;
    }
    if (after.length) owners.set(id, after);
    else owners.delete(id);
    return changed;
  }
  const stop = editor.store.listen(({ changes }) => {
    let changed = false;
    for (const record of Object.values(changes.removed))
      if (record.typeName === 'shape' && update(record.id, [])) changed = true;
    for (const record of Object.values(changes.added))
      if (record.typeName === 'shape' && update(record.id, shapeInks(record, native))) changed = true;
    for (const [before, after] of Object.values(changes.updated)) {
      if (after.typeName !== 'shape' || before.typeName !== 'shape') continue;
      const oldProps = before.props as { color?: string; closed?: boolean };
      const newProps = after.props as typeof oldProps;
      if (before.type === after.type && before.meta.omsVectorPaint === after.meta.omsVectorPaint &&
        oldProps.color === newProps.color && oldProps.closed === newProps.closed) continue;
      if (update(after.id, shapeInks(after, native))) changed = true;
    }
    if (changed) publish([...counts.keys()]);
  }, { scope: 'document' });
  // Yield between initial batches. Re-read each record before indexing it so edits
  // and removals that arrive while later batches are pending cannot restore stale inks.
  let records = editor.store.allRecords();
  let offset = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function seed() {
    const end = Math.min(records.length, offset + 768);
    for (; offset < end; offset++) {
      const original = records[offset];
      if (original.typeName !== 'shape') continue;
      const shape = editor.getShape(original.id);
      if (shape) update(shape.id, shapeInks(shape, native));
    }
    if (offset < records.length) timer = setTimeout(seed, 0);
    else { records = []; publish([...counts.keys()]); }
  }
  seed();
  return () => { clearTimeout(timer); stop(); };
}
