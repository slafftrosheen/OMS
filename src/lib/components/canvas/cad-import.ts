import { arcExtrema, arcPoint } from "./cad-arc-geometry";
import { projectDxfRecords, type ProjectableDxfRecord } from "./cad-dxf-projection";
import { finishDxfWork, finishDxfWorkAsync } from "./cad-dxf-work";
import { dxfTextContours } from "./cad-dxf-text";
import { CAD_HAIRLINE_FALLBACK_MM, VECTOR_DEFAULT_PAINT } from "./cad-paint";
import { resolveDxfLineweight } from "./cad-dxf-lineweight";
import {
  hatchContours,
  polylineContour,
  matrixScale,
  dxfColor,
} from "./cad-dxf-geometry";
import { splineContours } from "./cad-nurbs";
import { dxfSplineContours } from "./cad-dxf-spline";
import type { Editor } from "@tldraw/tldraw";
import { createUuid } from "$lib/utils/id";
import {
  MAX_PRODUCTION_LAYERS,
  MAX_PRODUCTION_LAYER_NAME,
  productionDxfNames,
  readProductionLayers,
  type ProductionLayer,
} from "./cad-production-layers";
import {
  cadMmPerPixel,
  unitMm,
  validateCadSettings,
  type CadPoint,
  type CadSettings,
  type CadUnit,
} from "./cad-settings";
import {
  arcContour,
  curveBounds,
  mapContours,
  nodeAt,
  validContours,
  type CadContour,
} from "./cad-curves";
import {
  assertCadEditable,
  cadRevision,
  CadOperationError, validCadPlanContours,
  type CadPlan,
  type CadPlannedShape,
} from "./cad-plans";

interface DxfLayerReview {
  sourceName: string;
  count: number;
  destination?: ProductionLayer;
  created?: boolean;
}

export interface CadImportPlan extends CadPlan {
  omitted: { type: string; reason: string; handle?: string; layer?: string }[];
  sourceUnit: string;
  requiresUnit: boolean;
  layerReview: DxfLayerReview[];
  unassignedCount: number;
  layerLimitExceeded: boolean;
  missingLayerDestination: boolean;
}

type DxfShape = CadPlannedShape & { sourceLayer: string };
export type DxfDrawing = Omit<CadImportPlan, 'revision' | 'layerReview' | 'unassignedCount' | 'layerLimitExceeded' | 'missingLayerDestination' | 'shapes'> & {
  shapes: DxfShape[];
};
type Record = ProjectableDxfRecord;
type Matrix = [number, number, number, number, number, number];
const TAU = Math.PI * 2;
const get = (r: Record, code: number, fallback = 0) => {
  const value = r.pairs.find((p) => p[0] === code);
  const n = value ? Number(value[1]) : fallback;
  if (!Number.isFinite(n)) throw new CadOperationError("geometry");
  return n;
};
const word = (r: Record, code: number) =>
  r.pairs.find((p) => p[0] === code)?.[1] ?? "";
const point = (r: Record, code = 10): CadPoint => ({
  x: get(r, code),
  y: get(r, code + 10),
});
const transform = (m: Matrix, p: CadPoint): CadPoint => ({
  x: m[0] * p.x + m[2] * p.y + m[4],
  y: m[1] * p.x + m[3] * p.y + m[5],
});
const multiply = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];
const angle = (a: number) => ((a % TAU) + TAU) % TAU;
function vertices(r: Record, code = 10) {
  const list: Array<CadPoint & { bulge: number }> = [];
  for (const [key, value] of r.pairs) {
    if (key === code) list.push({ x: Number(value), y: NaN, bulge: 0 });
    else if (key === code + 10 && list.length) list.at(-1)!.y = Number(value);
    else if (key === 42 && list.length) list.at(-1)!.bulge = Number(value);
  }
  if (list.some((p) => ![p.x, p.y, p.bulge].every(Number.isFinite)))
    throw new CadOperationError("geometry");
  return list;
}
function require2d(r: Record) {
  // Constant elevation is planar. Extrusion along -Z is valid OCS, not 3D.
  const z =
    r.type === "LINE"
      ? [get(r, 30), get(r, 31)]
      : r.type === "3DFACE"
        ? [30, 31, 32, 33].map((c) => get(r, c))
        : r.pairs.filter(([c]) => c === 30).map(([, v]) => Number(v));
  get(r, 38); // Validate elevation even though only XY is retained.
  if (r.type === "ELLIPSE" && Math.abs(get(r, 31)) > 1e-8)
    throw new CadOperationError("unsupported");
  if (
    z.some((v) => !Number.isFinite(v) || Math.abs(v - z[0]) > 1e-8) ||
    get(r, 39) ||
    Math.abs(get(r, 210)) > 1e-8 ||
    Math.abs(get(r, 220)) > 1e-8 ||
    Math.abs(Math.abs(get(r, 230, 1)) - 1) > 1e-8
  )
    throw new CadOperationError("unsupported");
  if (get(r, 67) || get(r, 60)) throw new CadOperationError("unsupported");
}
/** Compatibility helper for single-contour polynomial degree 1-3 splines. */
export function splineContour(
  controls: CadPoint[],
  knots: number[],
  degree: number,
  closed: boolean,
): CadContour {
  if (degree > 3) throw new CadOperationError("spline-degree");
  const result = splineContours(controls, undefined, knots, degree, closed, 1e-8);
  if (result.contours.length !== 1) throw new CadOperationError("spline-discontinuous");
  return result.contours[0];
}
/** Bounds of the created entities, including analytic arcs/ellipses (not preview samples). */
function* plannedBounds(shapes: CadPlannedShape[]) {
  const points: CadPoint[] = [];
  for (const [index, shape] of shapes.entries()) {
    if (index % 16 === 0) yield;
    const p = shape.props as any,
      rotation = shape.rotation ?? 0,
      c = Math.cos(rotation),
      s = Math.sin(rotation);
    if (shape.type === "cad-ellipse") {
      const rx = p.w / 2,
        ry = p.h / 2,
        x = shape.x + c * rx - s * ry,
        y = shape.y + s * rx + c * ry;
      const dx = Math.hypot(rx * c, ry * s),
        dy = Math.hypot(rx * s, ry * c);
      points.push({ x: x - dx, y: y - dy }, { x: x + dx, y: y + dy });
    } else if (shape.type === "cad-arc") {
      for (const parameter of arcExtrema(p, rotation)) {
        const { x, y } = arcPoint(p, parameter);
        points.push({ x: shape.x + c * x - s * y, y: shape.y + s * x + c * y });
      }
    } else {
      const b = curveBounds(p.contours);
      points.push(
        { x: shape.x + b.x, y: shape.y + b.y },
        { x: shape.x + b.x + b.w, y: shape.y + b.y + b.h },
      );
    }
  }
  if (!points.length) return { x: 0, y: 0, w: 0, h: 0 };
  const x = Math.min(...points.map((p) => p.x)),
    y = Math.min(...points.map((p) => p.y));
  return {
    x,
    y,
    w: Math.max(...points.map((p) => p.x)) - x,
    h: Math.max(...points.map((p) => p.y)) - y,
  };
}
/** Consume ASCII groups in file order. Only the current record is buffered;
 * unused TABLES and OBJECTS records can be released during the same pass. */
function* dxfRecords(text: string): Generator<Record | null> {
  if (text.length > 8 * 1024 * 1024) throw new CadOperationError("limit");
  if (text.startsWith("AutoCAD Binary DXF") || text.includes("\0")) throw new CadOperationError("format");
  const content = text.trimEnd();
  const pair = /([^\r\n]*)(?:\r\n|\r|\n)([^\r\n]*)(?:\r\n|\r|\n|$)/gy;
  let record: Record | undefined, groups = 0, records = 0;
  while (pair.lastIndex < content.length) {
    const fields = pair.exec(content);
    if (!fields || ++groups > 250000 || record?.type === "EOF") throw new CadOperationError("format");
    // Checkpoint even when a single polyline or unused header has many groups.
    if (groups % 512 === 0) yield null;
    const codeText = fields[1].trim(), code = Number(codeText);
    if (!codeText || !Number.isInteger(code) || code < 0 || code > 1071)
      throw new CadOperationError("format");
    if (code === 999) continue;
    if (code === 0) {
      if (++records > 20000) throw new CadOperationError("limit");
      if (record) yield record;
      record = { type: fields[2].trim(), pairs: [] };
    } else {
      if (!record) throw new CadOperationError("format");
      record.pairs.push([code, code === 1 || code === 3 ? fields[2] : fields[2].trim()]);
    }
  }
  if (record?.type !== "EOF") throw new CadOperationError("format");
  yield record;
}

function* parse(text: string) {
  const hiddenLayers = new Set<string>();
  const layers = new Map<string, Record>();
  const styles = new Map<string, Record>();
  const entities: Record[] = [],
    blocks = new Map<string, { base: CadPoint & {z?:number}; records: Record[] }>();
  let section = "",
    block: { base: CadPoint & {z?:number}; records: Record[] } | null = null,
    units = 0, hasEntities = false;
  for (const r of dxfRecords(text)) {
    if (!r) { yield; continue; }
    if (r.type === "SECTION") {
      if (section) throw new CadOperationError("format");
      section = word(r, 2);
      if (section === "ENTITIES") hasEntities = true;
      if (section === "HEADER") {
        const index = r.pairs.findIndex(
          (p) => p[0] === 9 && p[1] === "$INSUNITS",
        );
        if (index >= 0) units = Number(r.pairs[index + 1]?.[1]);
      }
      continue;
    }
    if (r.type === "ENDSEC") {
      section = "";
      block = null;
      continue;
    }
    if(section === "TABLES" && r.type === "STYLE") styles.set(word(r,2),r);
    if (section === "TABLES" && r.type === "LAYER") {
      const name = word(r, 2).toUpperCase();
      layers.set(name, r);
      if (get(r, 70) & 1 || get(r, 62, 7) < 0) hiddenLayers.add(name);
    }
    if (section === "ENTITIES") entities.push(r);
    else if (section === "BLOCKS") {
      if (r.type === "BLOCK") {
        block = { base: {...point(r),z:get(r,30)}, records: [] };
        blocks.set(word(r, 2), block);
      } else if (r.type === "ENDBLK") block = null;
      else block?.records.push(r);
    }
  }
  if (section || !hasEntities)
    throw new CadOperationError("format");
  return { entities, blocks, units, hiddenLayers, layers, styles };
}
/** Bounded ASCII DXF intake. Unsupported entities remain visible in the review report. */
type CadImportOptions = {
  unit?: CadUnit; keepCoordinates: boolean; font?: any; projection?: "strict" | "xy" | "xz" | "yz";
  centerAt?: CadPoint;
};

type DxfLayerOptions = {
  groupName?: string;
  preserveLayers?: boolean;
  /** Case-insensitive source name to an existing layer ID, or null for unassigned geometry. */
  layerDestinations?: ReadonlyMap<string, string | null>;
};

function reviewDxfLayers(shapes: DxfShape[], currentLayers?: ProductionLayer[], destinations?: DxfLayerOptions['layerDestinations']) {
  const layerReview = new Map<string, DxfLayerReview>();
  let unassignedCount = 0;
  for (const shape of shapes) {
    if (shape.sourceLayer === "0") {
      unassignedCount++;
      continue;
    }
    const key = shape.sourceLayer.toUpperCase();
    const current = layerReview.get(key);
    if (current) current.count++;
    else layerReview.set(key, { sourceName: shape.sourceLayer, count: 1 });
  }

  const layers = currentLayers?.slice();
  let layerLimitExceeded = false, missingLayerDestination = false;
  if (layers) {
    const byId = new Map(layers.map(layer => [layer.id, layer]));
    const overrides = new Map([...(destinations ?? [])].map(([source, destination]) => [source.toUpperCase(), destination]));
    const byName = new Map(layers.map(layer => [layer.name.toUpperCase(), layer]));
    const exportedNames = productionDxfNames(layers);
    const byExportedName = new Map(layers.map(layer => [exportedNames.get(layer.id)!, layer]));
    const occupied = new Set(byName.keys());

    for (const [key, review] of layerReview) {
      const override = overrides.get(key);
      if (override !== undefined) {
        if (override !== null) {
          review.destination = byId.get(override);
          if (!review.destination) missingLayerDestination = true;
        }
        continue;
      }
      const existing = byExportedName.get(key) ?? byName.get(key);
      if (existing) {
        review.destination = existing;
        continue;
      }
      if (layers.length >= MAX_PRODUCTION_LAYERS) {
        layerLimitExceeded = true;
        continue;
      }
      const base = review.sourceName.replace(/^OMS_JOB_(?=[A-Z0-9_]+$)/i, "")
        .replace(/[\x00-\x1f\x7f]/g, " ").trim() || "DXF layer";
      let name = base.slice(0, MAX_PRODUCTION_LAYER_NAME).trimEnd();
      for (let index = 2; occupied.has(name.toUpperCase()); index++) {
        const suffix = ` (${index})`;
        name = base.slice(0, MAX_PRODUCTION_LAYER_NAME - suffix.length).trimEnd() + suffix;
      }
      const layer = { id: createUuid(), name, includeInDxf: true, visible: true, locked: false };
      occupied.add(name.toUpperCase());
      layers.push(layer);
      review.destination = layer;
      review.created = true;
    }
  }
  return { layerReview, unassignedCount, layerLimitExceeded, missingLayerDestination, layers };
}

export function prepareCadImport(
  editor: Editor,
  settings: CadSettings,
  text: string,
  options: CadImportOptions & DxfLayerOptions,
): CadImportPlan {
  assertCadEditable(editor);
  return planDxfImport(editor, readCadDxf(settings, text, options), options);
}

export function planDxfImport(editor: Editor, drawing: DxfDrawing, options: DxfLayerOptions): CadImportPlan {
  assertCadEditable(editor);
  const { shapes, ...plan } = drawing;
  const currentLayers = options.preserveLayers ? readProductionLayers(editor) : undefined;
  const { layerReview, unassignedCount, layerLimitExceeded, missingLayerDestination, layers } =
    reviewDxfLayers(shapes, currentLayers, options.layerDestinations);
  const blocked = plan.blocked || layerLimitExceeded || missingLayerDestination;
  return {
    ...plan,
    revision: cadRevision(editor),
    shapes: shapes.map(({ sourceLayer, ...shape }) => {
      const destination = layerReview.get(sourceLayer.toUpperCase())?.destination;
      return destination ? { ...shape, meta: { ...shape.meta, omsProductionLayer: destination.id } } : shape;
    }),
    layerReview: [...layerReview.values()],
    unassignedCount,
    layerLimitExceeded,
    missingLayerDestination,
    blocked,
    ...(layers && !blocked && [...layerReview.values()].some(layer => layer.destination) ? { productionLayers: layers } : {}),
    ...(options.groupName ? { groupResult: true, groupName: options.groupName } : {}),
  };
}

/** Read geometry without creating an editor or changing a saved drawing. */
export function readCadDxf(
  settings: CadSettings,
  text: string,
  options: CadImportOptions,
): DxfDrawing {
  return finishDxfWork(readDxfSteps(settings, text, options));
}

export function readCadDxfAsync(
  settings: CadSettings, text: string, options: CadImportOptions, signal: AbortSignal,
): Promise<DxfDrawing> {
  return finishDxfWorkAsync(readDxfSteps(settings, text, options), signal);
}

function* readDxfSteps(settings: CadSettings, text: string, options: CadImportOptions): Generator<void, DxfDrawing> {
  if (!validateCadSettings(settings)) throw new CadOperationError("geometry");
  const parsed = yield* parse(text);
  const known: { [key: number]: [string, number] } = {
      1: ["in", 25.4],
      2: ["ft", 304.8],
      4: ["mm", 1],
      5: ["cm", 10],
      6: ["m", 1000],
      7: ["km", 1e6],
      9: ["mil", 0.0254],
      10: ["yd", 914.4],
      13: ["µm", 0.001],
    };
  if (options.unit && !["mm", "cm", "m", "in"].includes(options.unit))
    throw new CadOperationError("unit");
  const sourceUnit = options.unit ?? known[parsed.units]?.[0] ?? "",
    requiresUnit = !sourceUnit;
  const factor =
    (options.unit ? unitMm(options.unit) : (known[parsed.units]?.[1] ?? 1)) /
    cadMmPerPixel(settings);
  const root: Matrix = [
    factor,
    0,
    0,
    -factor,
    settings.originX,
    settings.originY,
  ];
  const contours: CadContour[] = [],
    shapes: DxfShape[] = [],
    omitted: CadImportPlan["omitted"] = [];
  const mmPerPixel = cadMmPerPixel(settings);
  const appendShape = (r: Record, shape: CadPlannedShape) => {
    const paint = shape.meta?.omsVectorPaint;
    if (paint && paint.stroke !== "none") {
      const weight = get(r, 370);
      paint.strokeWidth = (weight === 0 ? CAD_HAIRLINE_FALLBACK_MM : weight / 100) / mmPerPixel;
      if (weight === 0) paint.hairline = true;
    }
    shapes.push({ ...shape, sourceLayer: word(r, 8) || "0" });
  };
  let seen = 0,
    approximated = false;
  const extraWarnings = new Set<string>();
  const appendCurves = (
    curves: CadContour[],
    m: Matrix,
    r: Record,
    filled = false,
    fillRule: "evenodd"|"nonzero" = "evenodd",
  ) => {
    const mapped = mapContours(curves, (p) => transform(m, p));
    if (!validContours(mapped)) throw new CadOperationError("geometry");
    const color = dxfColor(get(r, 420, -1), get(r, 62, 7));
    contours.push(...mapped);
    appendShape(r, {
      type: "cad-bezier",
      x: 0,
      y: 0,
      props: { contours: mapped, fillRule },
      meta: {
        omsObjectName: word(r, 8) || r.type,
        omsVectorPaint: {
          ...VECTOR_DEFAULT_PAINT,
          dash: [],
          fill: filled ? color : "none",
          stroke: filled ? "none" : color,
        },
      },
    });
  };
  const appendCurve = (curve: CadContour, m: Matrix, r: Record) =>
    appendCurves([curve], m, r);
  function* walk(
    records: Record[],
    parent: Matrix,
    ancestors: string[],
    inherited?: Record,
  ): Generator<void> {
    for (let index = 0; index < records.length; index++) {
      const original = records[index];
      if (++seen > 4000) throw new CadOperationError("limit");
      if (seen % 8 === 0 || original.type === 'SPLINE' || original.type === 'HATCH') yield;
      const originalLayer = word(original, 8);
      const layerName = originalLayer && originalLayer !== "0"
        ? originalLayer
        : word(inherited ?? original, 8) || "0";
      try {
        const layerKey = layerName.toUpperCase();
        const layer = parsed.layers.get(layerKey);
        const style =
          get(original, 62, 256) === 0
            ? inherited
            : get(original, 62, 256) === 256
              ? layer
              : original;
        const r: Record = {
          ...original,
          pairs: original.pairs
            .filter(([c]) => ![8, 62, 370, 420].includes(c))
            .concat(
              [
                [8, layerName],
                [370, String(resolveDxfLineweight(original, layer, inherited))],
                [
                  62,
                  String(
                    get(original, 62, 256) > 0 && get(original, 62, 256) < 256
                      ? get(original, 62)
                      : get(style ?? original, 62, 7),
                  ),
                ],
              ],
              word(original, 420) || word(style ?? original, 420)
                ? [[420, word(original, 420) || word(style ?? original, 420)]]
                : [],
            ),
        };
        const ocs = [
          "INSERT",
          "CIRCLE",
          "ARC",
          "LWPOLYLINE",
          "POLYLINE",
          "SOLID",
          "TRACE",
          "HATCH", "TEXT", "ATTRIB", "ATTDEF",
        ].includes(r.type);
        const m =
          r.projectedMatrix ? multiply(root,r.projectedMatrix) : ocs && get(r, 230, 1) < 0
            ? multiply(parent, [-1, 0, 0, 1, 0, 0])
            : parent;
        if(!r.projectedMatrix)require2d(r);
        if (
          r.pairs.some(
            ([c, v]) => [30, 31, 32, 33, 38].includes(c) && Number(v) !== 0,
          )
        )
          extraWarnings.add("import-elevation");
        if (parsed.hiddenLayers.has(layerKey))
          throw new CadOperationError("unsupported");
        if(r.projectedContours){appendCurves(r.projectedContours,m,r);approximated ||= r.type === "ELLIPSE";continue;}
        if (r.type === "SEQEND" || (r.type === "ATTDEF" && (!(get(r,70)&2)||!!(get(r,70)&1))))
          continue;
        if (r.type === "INSERT" || r.type === "DIMENSION") {
          const name = word(r, 2),
            block = parsed.blocks.get(name);
          if (!block || ancestors.includes(name) || ancestors.length >= 8)
            throw new CadOperationError("unsupported");
          if (r.type === "DIMENSION") {
            // Anonymous dimension blocks are already in WCS. Group 10 is a definition point, not insertion.
            yield* walk(block.records, parent, [...ancestors, name], r);
            extraWarnings.add("import-dimension");
            continue;
          }
          const sx = get(r, 41, 1),
            sy = get(r, 42, 1),
            rotation = (get(r, 50) * Math.PI) / 180,
            c = Math.cos(rotation),
            s = Math.sin(rotation),
            location = point(r),
            columns = get(r, 70, 1),
            rows = get(r, 71, 1);
          if (
            !sx ||
            !sy ||
            !Number.isSafeInteger(columns) ||
            !Number.isSafeInteger(rows) ||
            columns < 1 ||
            rows < 1
          )
            throw new CadOperationError("geometry");
          if (columns * rows > 2000) throw new CadOperationError("limit");
          for (let row = 0; row < rows; row++)
            for (let col = 0; col < columns; col++) {
              // Array spacing rotates with the block but is not multiplied by its scale.
              const dx = col * get(r, 44),
                dy = row * get(r, 45);
              const local: Matrix = [
                c * sx,
                s * sx,
                -s * sy,
                c * sy,
                location.x -
                  c * sx * block.base.x +
                  s * sy * block.base.y +
                  c * dx -
                  s * dy,
                location.y -
                  s * sx * block.base.x -
                  c * sy * block.base.y +
                  s * dx +
                  c * dy,
              ];
              yield* walk(block.records, multiply(m, local), [...ancestors, name], r);
            }
          continue;
        }
        if (["TEXT","MTEXT","ATTRIB","ATTDEF"].includes(r.type)) {
          const text=dxfTextContours(r,options.font,parsed.styles.get(word(r,7)||'STANDARD'));
          if(text.contours.length){
            appendCurves(text.contours,m,r,true,'nonzero');
            shapes.at(-1)!.meta={...shapes.at(-1)!.meta,omsSourceText:text.text,omsFontName:options.font.fullName??'Selected font'};
            extraWarnings.add('import-font-substitution');
            if(text.formatting)extraWarnings.add('text-layout-review');
          }
          continue;
        }
        if (["SOLID", "TRACE", "3DFACE"].includes(r.type)) {
          if (r.type === "3DFACE" && get(r, 70))
            throw new CadOperationError("unsupported");
          const ps = (
            r.type === "3DFACE" ? [10, 11, 12, 13] : [10, 11, 13, 12]
          ).map((c) => point(r, c));
          const unique = ps.filter(
            (p, i) =>
              !i || Math.hypot(p.x - ps[i - 1].x, p.y - ps[i - 1].y) > 1e-9,
          );
          if (
            unique.length > 2 &&
            Math.hypot(
              unique[0].x - unique.at(-1)!.x,
              unique[0].y - unique.at(-1)!.y,
            ) < 1e-9
          )
            unique.pop();
          if (unique.length < 3) throw new CadOperationError("geometry");
          appendCurves(
            [{ closed: true, nodes: unique.map(nodeAt) }],
            m,
            r,
            true,
          );
          continue;
        }
        if (r.type === "HATCH") {
          const result = hatchContours(
            r.pairs,
            0.002 / cadMmPerPixel(settings) / matrixScale(m),
          );
          appendCurves(result.contours, m, r, get(r, 70) === 1 && !get(r, 450));
          approximated ||= result.approximated;
          if (get(r, 70) !== 1 || get(r, 450))
            extraWarnings.add("import-hatch-boundary");
          continue;
        }
        if (r.type === "LINE") {
          appendCurve(
            { closed: false, nodes: [nodeAt(point(r)), nodeAt(point(r, 11))] },
            m,
            r,
          );
          continue;
        }
        if (r.type === "LWPOLYLINE" || r.type === "POLYLINE") {
          if (
            get(r, 70) & ~(r.type === 'POLYLINE' ? 137 : 129) ||
            r.pairs.some(
              ([code, value]) =>
                [40, 41, 43].includes(code) && Number(value) !== 0,
            )
          )
            throw new CadOperationError("unsupported");
          const closed = !!(get(r, 70) & 1);
          let points = vertices(r);
          if (r.type === "POLYLINE") {
            points = [];
            let elevation: number | undefined;
            while (records[index + 1]?.type === "VERTEX") {
              const vertex = records[++index];
              if(!r.projectedMatrix)require2d(vertex);
              if (
                elevation !== undefined &&
                Math.abs(get(vertex, 30) - elevation) > 1e-8
              )
                throw new CadOperationError("unsupported");
              elevation = get(vertex, 30);
              if (get(vertex, 70) & ~32 || get(vertex, 40) || get(vertex, 41))
                throw new CadOperationError("unsupported");
              points.push({ ...point(vertex), bulge: get(vertex, 42) });
            }
            if (records[index + 1]?.type !== "SEQEND")
              throw new CadOperationError("geometry");
            index++;
          }
          if (
            points.length < 2 ||
            points.length > 4096 ||
            (r.type === "LWPOLYLINE" &&
              get(r, 90, points.length) !== points.length)
          )
            throw new CadOperationError("geometry");
          if (
            closed &&
            Math.hypot(
              points[0].x - points.at(-1)!.x,
              points[0].y - points.at(-1)!.y,
            ) < 1e-9
          )
            points.pop();
          const curve = polylineContour(
            points,
            closed,
            0.002 / cadMmPerPixel(settings) / matrixScale(m),
          );
          approximated ||= points.some((p) => p.bulge !== 0);
          appendCurve(curve, m, r);
          continue;
        }
        if (r.type === "SPLINE") {
          const result = dxfSplineContours(
            r.pairs,
            0.002 / cadMmPerPixel(settings) / matrixScale(m),
          );
          appendCurves(result.contours, m, r);
          if (result.reconstructed) extraWarnings.add("import-fit-spline-reconstructed");
          approximated ||= result.approximated;
          continue;
        }
        if (["CIRCLE", "ARC", "ELLIPSE"].includes(r.type)) {
          const center = point(r),
            origin = transform(m, center),
            isEllipse = r.type === "ELLIPSE",
            major = isEllipse ? point(r, 11) : { x: get(r, 40), y: 0 },
            radius = Math.hypot(major.x, major.y),
            ratio = isEllipse ? get(r, 40) : 1;
          if (!(radius > 0) || !(ratio > 0) || ratio > 1)
            throw new CadOperationError("geometry");
          const vector = {
              x: m[0] * major.x + m[2] * major.y,
              y: m[1] * major.x + m[3] * major.y,
            },
            a = Math.atan2(vector.y, vector.x),
            rx = Math.hypot(vector.x, vector.y),
            ry = rx * ratio;
          const start = isEllipse ? get(r, 41) : (get(r, 50) * Math.PI) / 180,
            rawEnd = isEllipse ? get(r, 42, TAU) : (get(r, 51) * Math.PI) / 180,
            full =
              r.type === "CIRCLE" ||
              (isEllipse && Math.abs(rawEnd - start) >= TAU - 1e-9);
          const sweep = full ? TAU : angle(rawEnd - start);
          if (!sweep) throw new CadOperationError("geometry");
          const rotation = Math.atan2(major.y, major.x),
            c = Math.cos(rotation),
            s = Math.sin(rotation);
          const step = Math.min(
            Math.PI / 2,
            Math.pow(
              (0.002 / cadMmPerPixel(settings) / (radius * matrixScale(m))) *
                10000,
              1 / 6,
            ),
          );
          const curve = arcContour(
              0,
              0,
              radius,
              radius * ratio,
              start,
              sweep,
              step,
            ),
            mapped = mapContours([curve], (p) =>
              transform(m, {
                x: center.x + c * p.x - s * p.y,
                y: center.y + s * p.x + c * p.y,
              }),
            );
          if (!validContours(mapped)) throw new CadOperationError("geometry");
          const similar =
            Math.abs(Math.hypot(m[0], m[1]) - Math.hypot(m[2], m[3])) < 1e-8 &&
            Math.abs(m[0] * m[2] + m[1] * m[3]) < 1e-8;
          if (!similar || (isEllipse && get(r, 230, 1) < 0)) {
            const minorSign = isEllipse ? get(r, 230, 1) : 1;
            appendCurve(
              curve,
              multiply(m, [
                c,
                s,
                -s * minorSign,
                c * minorSign,
                center.x,
                center.y,
              ]),
              r,
            );
            approximated = true;
          } else if (full) {
            contours.push(...mapped);
            appendShape(r, {
              type: "cad-ellipse",
              x: origin.x - rx * Math.cos(a) + ry * Math.sin(a),
              y: origin.y - rx * Math.sin(a) - ry * Math.cos(a),
              rotation: a,
              props: { w: 2 * rx, h: 2 * ry },
              meta: {
                omsObjectName: word(r, 8) || r.type,
                omsVectorPaint: {
                  ...VECTOR_DEFAULT_PAINT,
                  dash: [],
                  stroke: dxfColor(get(r, 420, -1), get(r, 62, 7)),
                },
              },
            });
          } else if (!isEllipse) {
            const mirrored = m[0] * m[3] - m[1] * m[2] > 0,
              endpoint = transform(m, {
                x: center.x + radius * Math.cos(mirrored ? rawEnd : start),
                y: center.y + radius * Math.sin(mirrored ? rawEnd : start),
              });
            const startAngle =
              (angle(
                Math.atan2(-(endpoint.y - origin.y), endpoint.x - origin.x),
              ) *
                180) /
              Math.PI;
            contours.push(...mapped);
            appendShape(r, {
              type: "cad-arc",
              x: origin.x,
              y: origin.y,
              props: {
                radius: rx,
                startAngle,
                endAngle: startAngle + (sweep * 180) / Math.PI,
              },
              meta: {
                omsObjectName: word(r, 8) || r.type,
                omsVectorPaint: {
                  ...VECTOR_DEFAULT_PAINT,
                  dash: [],
                  stroke: dxfColor(get(r, 420, -1), get(r, 62, 7)),
                },
              },
            });
          } else {
            const mirrored = m[0] * m[3] - m[1] * m[2] > 0;
            const startAngle = angle(mirrored ? -rawEnd : start) * 180 / Math.PI;
            contours.push(...mapped);
            appendShape(r, {
              type: "cad-arc",
              x: origin.x, y: origin.y, rotation: a,
              props: { radius: rx, radiusY: ry, startAngle, endAngle: startAngle + sweep * 180 / Math.PI },
              meta: {
                omsObjectName: word(r, 8) || r.type,
                omsVectorPaint: { ...VECTOR_DEFAULT_PAINT, dash: [], stroke: dxfColor(get(r, 420, -1), get(r, 62, 7)) },
              },
            });
          }
          continue;
        }
        throw new CadOperationError("unsupported");
      } catch (error) {
        if (
          (error as CadOperationError).code === "limit" ||
          (error as Error).message === "limit"
        )
          throw new CadOperationError("limit");
        omitted.push({
          type: original.type,
          reason: (error as CadOperationError).code ?? "geometry",
          ...(word(original, 5) ? { handle: word(original, 5) } : {}),
          ...(layerName !== "0" || originalLayer ? { layer: layerName } : {}),
        });
        // Discard remaining children of a rejected legacy POLYLINE as one omitted entity.
        if (original.type === "POLYLINE") {
          while (["VERTEX", "SEQEND"].includes(records[index + 1]?.type))
            index++;
        }
      }
    }
  }
  if(options.projection && options.projection !== 'strict') {
    const projected=projectDxfRecords(parsed.entities,parsed.blocks,options.projection,0.002/(options.unit?unitMm(options.unit):(known[parsed.units]?.[1]??1)),parsed.hiddenLayers,parsed.layers);
    omitted.push(...projected.omitted);yield* walk(projected.records,root,[]);extraWarnings.add('import-3d-projection');
  } else yield* walk(parsed.entities, root, []);
  if (shapes.length > 2000 || (contours.length && !validCadPlanContours(contours, shapes)))
    throw new CadOperationError("limit");
  let finalContours = contours;
  const bounds = yield* plannedBounds(shapes);
  if (!options.keepCoordinates && contours.length) {
    const center = options.centerAt;
    const dx = center ? center.x - bounds.x - bounds.w / 2 : settings.originX - bounds.x;
    const dy = center ? center.y - bounds.y - bounds.h / 2 : settings.originY - bounds.y - bounds.h;
    finalContours = mapContours(contours, (p) => ({
      x: p.x + dx,
      y: p.y + dy,
    }));
    for (const shape of shapes) {
      shape.x += dx;
      shape.y += dy;
    }
  }
  if (finalContours !== contours && !validCadPlanContours(finalContours, shapes))
    throw new CadOperationError("geometry");
  return {
    contours: finalContours,
    sourceIds: [],
    removeIds: [],
    name: "DXF import",
    warnings: [
      ...(approximated ? ["import-curves-approximated"] : []),
      ...extraWarnings,
    ],
    widthMm: bounds.w * cadMmPerPixel(settings),
    heightMm: bounds.h * cadMmPerPixel(settings),
    shapes: shapes.map(shape => ({ ...shape, opacity: 1 })),
    omitted,
    sourceUnit,
    requiresUnit,
    blocked: requiresUnit || !contours.length,
  };
}
