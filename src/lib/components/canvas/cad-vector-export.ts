import { cadPaintHasFill, cadPaintHasStroke, cadShapePaint } from './cad-shape-appearance';
import {
  multiplyMatrix,
  transformAppearance,
  type VectorGradient,
  type VectorMatrix,
} from "./cad-appearance";
import type { VectorPaint } from "./cad-paint";
import type { Editor, TLShapeId } from "@tldraw/tldraw";
import { nativeCubicContour } from "./cad-native-cubic";
import { shapeCadContours } from "./cad-editing";
import {
  contourSegments,
  nodeAt,
  curveBounds,
  mapContours,
  validContours,
} from "./cad-curves";
import {
  scalePaint,
  validVectorPaint,
  type VectorPath,
} from "./cad-vector";
import {
  cadMmPerPixel,
  validateCadSettings,
  type CadSettings,
} from "./cad-settings";
import { cadRevision } from "./cad-plans";
import { drawingObjectName } from "./drawing-operations";
import { drawingPageBounds, readDrawingPageSize, type DrawingPageSize } from "./drawing-pages";
import { attachPressOutputIntent, type PressTransform } from './cad-press-profile';
import { getPrintInk, rgbToProcessCMYK } from './cad-print-ink';
import { activeSpotInks, inkValues, marksPrintPlate, pdfInkName, pdfPageLabel, plateGray, printPlates,
  type PdfColourOutput, type PrintPlate } from './cad-pdf-inks';
import type { ProcessRaster } from './cad-pdf-process-raster';
import { rasterTileMatrices } from "./cad-raster-tiles";

export const MAX_PDF_BLEED_MM = 50;
export type VectorExportScope = "selected" | "all" | { pageBleedMm: number };
type PdfSheet = DrawingPageSize & { bleedMm: number };
const POINTS_PER_MM = 72 / 25.4;
const MAX_PRINT_POINTS = 14400;
const LARGE_PAGE_USER_UNIT = 10;

function pdfPageUserUnit(width: number, height: number): number {
  const longest = Math.max(width, height);
  if (!Number.isFinite(longest) || longest > MAX_PRINT_POINTS * LARGE_PAGE_USER_UNIT + 1e-7)
    throw new Error("page-limit");
  return longest > MAX_PRINT_POINTS ? LARGE_PAGE_USER_UNIT : 1;
}

function pdfSheetFrame({ widthMm, heightMm, bleedMm }: PdfSheet) {
  if (!Number.isFinite(bleedMm) || bleedMm < 0 || bleedMm > MAX_PDF_BLEED_MM)
    throw new Error("bleed-range");
  const bleed = bleedMm * POINTS_PER_MM;
  const w = (widthMm + 2 * bleedMm) * POINTS_PER_MM;
  const h = (heightMm + 2 * bleedMm) * POINTS_PER_MM;
  if (![widthMm, heightMm].every(value => Number.isFinite(value) && value > 0))
    throw new Error("page-limit");
  pdfPageUserUnit(w, h);
  return { x: -bleed, y: -bleed, w, h };
}

const formatNumber = (n: number, digits: number) => {
  if (!Number.isFinite(n) || Math.abs(n) > 1e8) throw new Error("geometry");
  const decimal = n.toFixed(digits).replace(/\.?0+$/, "");
  return decimal === "-0" ? "0" : decimal;
};
const byteHex = Array.from({ length:256 }, (_, i) => i.toString(16).padStart(2, "0"));
function hex(data: string) {
  const decoded = atob(data), blocks: string[] = [];
  for (let start = 0; start < decoded.length; start += 32768) {
    const end = Math.min(start + 32768, decoded.length), block = new Array<string>(end - start);
    for (let i = start; i < end; i++) block[i - start] = byteHex[decoded.charCodeAt(i)];
    blocks.push(block.join(""));
  }
  return blocks.join("") + ">";
}
const num = (n: number) => formatNumber(n, 7);
const rgb = (hex: string) =>
  [1, 3, 5].map((i) => num(parseInt(hex.slice(i, i + 2), 16) / 255)).join(" ");

function gradientShading(g: VectorGradient, space: string, components: (hex: string) => string) {
  const radial = g.type === "radial";
  const deltaRadius = g.r1 - g.r0;
  const parameter = (n: number) => formatNumber(n, 10);
  const stops: VectorGradient["stops"] = [];
  for (const stop of g.stops) {
    const previous = stops.at(-1);
    const rounded = Number(parameter(stop.offset));
    // A PostScript consumer can store shading bounds as single precision.
    const offset = Math.fround(rounded) === 1 ? 1 : rounded;
    const sharesBound = previous && Math.fround(offset) === Math.fround(previous.offset);
    stops.push({ ...stop, offset: sharesBound ? previous.offset : offset });
  }
  // Preserve the pad colours when there is a discontinuity at either end.
  // A radial start can extend inwards only until the radius reaches zero.
  const first = stops[0], last = stops.at(-1)!;
  const startJump = first.color !== stops.findLast(stop => stop.offset === 0)!.color;
  const endJump = last.color !== stops.find(stop => stop.offset === 1)!.color;
  const inward = radial ? Math.min(1, g.r0 / deltaRadius) : 1;
  const low = startJump ? Number(parameter(-inward)) : 0;
  const high = endJump ? 2 : 1;
  const domain = `[${parameter(low)} ${parameter(high)}]`;
  if (low < 0) stops.unshift({ ...first, offset: low });
  if (high > 1) stops.push({ ...last, offset: high });

  // Stitch only spans of positive length. At a shared stop position the
  // incoming span ends with the first colour and the outgoing uses the last.
  const functions: string[] = [], bounds: string[] = [];
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1], b = stops[i];
    if (a.offset === b.offset) continue;
    if (functions.length) bounds.push(parameter(a.offset));
    functions.push(`<< /FunctionType 2 /Domain [0 1] /C0 [${components(a.color)}] /C1 [${components(b.color)}] /N 1 >>`);
  }
  const fn = functions.length === 1 ? functions[0]
    : `<< /FunctionType 3 /Domain ${domain} /Functions [${functions.join(" ")}] /Bounds [${bounds.join(" ")}] /Encode [${functions.map(() => "0 1").join(" ")}] >>`;
  const at = (t: number) => {
    const point = t === 0 ? [...g.start] : t === 1 ? [...g.end]
      : g.start.map((start, i) => start + (g.end[i] - start) * t);
    if (radial) point.push(t === 0 ? g.r0 : t === 1 ? g.r1 : Math.max(0, g.r0 + deltaRadius * t));
    return point;
  };
  return `<< /ShadingType ${radial ? 3 : 2} /ColorSpace /${space} /Coords [${[...at(low), ...at(high)].map(num).join(" ")}] /Domain ${domain} /Function ${fn} /Extend [true true] >>`;
}

function paintedPathBounds(path: VectorPath) {
  const { paint, contours } = path;
  const stroke = cadPaintHasStroke(paint);
  if (!stroke && !cadPaintHasFill(paint)) return null;
  const geometry = curveBounds(contours);
  const joins = contours.some(contour => contour.closed || contour.nodes.length > 2);
  const reach = stroke ? Math.max(paint.lineCap === "square" ? Math.SQRT2 : 1,
    joins && paint.lineJoin === "miter" ? paint.miterLimit : 1) * paint.strokeWidth / 2 : 0;
  let left = geometry.x - reach, top = geometry.y - reach;
  let right = geometry.x + geometry.w + reach, bottom = geometry.y + geometry.h + reach;
  // Intersect in output coordinates after adding stroke reach. Ink can enter a
  // clip even when the centerline is completely outside it.
  for (const clip of paint.clips ?? []) {
    const b = curveBounds(clip.contours);
    left = Math.max(left, b.x); top = Math.max(top, b.y);
    right = Math.min(right, b.x + b.w); bottom = Math.min(bottom, b.y + b.h);
    if (right <= left || bottom <= top) return null;
  }
  return right > left && bottom > top ? { left, top, right, bottom } : null;
}

export function serializeVectorDocument(
  input: VectorPath[],
  format: "pdf" | "eps",
  sheet?: PdfSheet,
  output: PdfColourOutput = 'document',
  rasterData?: Map<string, ProcessRaster>,
  press?: PressTransform,
) {
  if (
    !input.length ||
    input.length > 2000 ||
    input.some((p) => !validContours(p.contours) || !validVectorPaint(p.paint))
  )
    throw new Error("geometry");
  if (output !== "document" && format !== "pdf") throw new Error("page-scope");
  if (sheet && format !== "pdf") throw new Error("page-scope");
  const frame = sheet ? pdfSheetFrame(sheet) : undefined;
  const paths: VectorPath[] = [];
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const path of input) {
    const b = paintedPathBounds(path);
    if (!b || frame && !intersectsSheet(b, frame)) continue;
    paths.push(path);
    left = Math.min(left, b.left); top = Math.min(top, b.top);
    right = Math.max(right, b.right); bottom = Math.max(bottom, b.bottom);
  }
  if (!paths.length) throw new Error("geometry");
  if (paths.some(p => p.paint.raster?.external)) throw new Error("asset-fetch");
  const bounds = frame ?? { x: left, y: top, w: right - left, h: bottom - top };
  const padding = frame ? 0 : 0.01, width = bounds.w + 2 * padding, height = bounds.h + 2 * padding;
  const pdf = format === "pdf";
  const userUnit = pdf ? pdfPageUserUnit(width, height) : 1;
  const convertHex = press?.convertHex ?? rgbToProcessCMYK;
  const spots = activeSpotInks(paths);
  const spotKeys = new Map(Array.from(spots.keys(), (name, index) => [name, `CS${index + 1}`]));
  const spotResources = Array.from(spots.values(), ink =>
    `/${spotKeys.get(ink.name)} [/Separation ${pdfInkName(ink.name)} /DeviceCMYK << /FunctionType 2 /Domain [0 1] /C0 [0 0 0 0] /C1 [${inkValues(ink.alternate).map(num).join(' ')}] /N 1 >>]`
  ).join(' ');
  const plates = output === 'plates' ? printPlates(spots) : undefined;
  const labelTree = plates ? ` /PageLabels << /Nums [${plates.map((p, i) => `${i} << /P ${pdfPageLabel(p.name)} >>`).join(' ')}] >>` : '';
  const objects = [`<< /Type /Catalog /Pages 2 0 R${labelTree} >>`, ''];
  const pages: number[] = [];
  let documentBytes = 0;
  for (const plate of plates ?? [undefined]) {
    const pageId = objects.length + 1;
    const page = renderPage(pageId, plate);
    if (typeof page === 'string') return page;
    documentBytes += page.reduce((bytes, object) => bytes + object.length, 0);
    if (documentBytes > 128 * 1024 * 1024) throw new Error('limit');
    pages.push(pageId);
    objects.push(...page);
  }
  objects[1] = `<< /Type /Pages /Kids [${pages.map(p => `${p} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  if (press && output === 'press') attachPressOutputIntent(objects, press.profile);
  return pdfFile(objects);

  function renderPage(pageId: number, plate?: PrintPlate) {
    const body: string[] = [],
      shadings: string[] = [],
      images: string[] = [],
      extraObjects: string[] = [];
    // Keep content in physical points. The outer transform maps all artwork into the scaled page.
    if (userUnit !== 1) body.push(`${num(1 / userUnit)} 0 0 ${num(1 / userUnit)} 0 0 cm`);
    if (frame) body.push("q", `0 0 ${num(width)} ${num(height)} re W n`);
    const pageMatrix: VectorMatrix = [
      1,
      0,
      0,
      -1,
      -bounds.x + padding,
      height + bounds.y - padding,
    ];
    const pathData = (cs: VectorPath["contours"]) => {
      const lines: string[] = [];
      if (!pdf) lines.push("newpath");
      for (const c of mapContours(cs, (q) => ({
        x: q.x - bounds.x + padding,
        y: height - (q.y - bounds.y + padding),
      }))) {
        lines.push(
          `${num(c.nodes[0].x)} ${num(c.nodes[0].y)} ${pdf ? "m" : "moveto"}`,
        );
        for (const [start, first, second, end] of contourSegments(c)) {
          if (start.x === first.x && start.y === first.y && second.x === end.x && second.y === end.y) {
            lines.push(`${num(end.x)} ${num(end.y)} ${pdf ? "l" : "lineto"}`);
            continue;
          }
          lines.push(
            `${[first, second, end]
              .map((q) => `${num(q.x)} ${num(q.y)}`)
              .join(" ")} ${pdf ? "c" : "curveto"}`,
          );
        }
        if (c.closed) lines.push(pdf ? "h" : "closepath");
      }
      return lines.join("\n");
    };
    const clip = (cs: VectorPath["contours"], rule: string) =>
      `${pathData(cs)}\n${pdf ? (rule === "evenodd" ? "W* n" : "W n") : rule === "evenodd" ? "eoclip newpath" : "clip newpath"}`;
    const imageObject = (
      r: NonNullable<VectorPaint["raster"]>,
      maskImage: boolean,
      mask?: number,
    ) => {
      const converted = rasterData?.get(r.rgb!);
      const encoded = maskImage ? r.alpha : output === 'document' ? r.rgb
        : plate ? converted?.gray?.[plate.kind === 'spot' ? 'blank' : plate.key] : converted?.composite;
      if (!encoded) throw new Error('asset-fetch');
      const space = maskImage || plate ? 'DeviceGray' : output === 'press' ? 'DeviceCMYK' : 'DeviceRGB';
      const data = hex(encoded), ref = pageId + 2 + extraObjects.length;
      extraObjects.push(
        `<< /Type /XObject /Subtype /Image /Width ${r.width} /Height ${r.height} /ColorSpace /${space} /BitsPerComponent 8 /Filter [/ASCIIHexDecode /FlateDecode] ${mask ? `/SMask ${mask} 0 R` : ""} /Length ${data.length} >>\nstream\n${data}\nendstream`,
      );
      return ref;
    };
    function colourCommand(paint: VectorPaint, channel: 'fill' | 'stroke') {
      const stroke = channel === 'stroke';
      const assigned = getPrintInk(paint, channel);
      if (output === 'document' && !assigned)
        return `${rgb(paint[channel])} ${pdf ? stroke ? 'RG' : 'rg' : 'setrgbcolor'}`;
      const ink = assigned ?? { kind: 'process' as const, ...convertHex(paint[channel]) };
      if (plate) return `${num(plateGray(ink, plate))} ${stroke ? 'G' : 'g'}`;
      const overprint = !pdf && ink.overprint ? 'true setoverprint systemdict /setoverprintmode known { true setoverprintmode } if ' : '';
      if (ink.kind === 'process')
        return `${overprint}${inkValues(ink).map(num).join(' ')} ${pdf ? stroke ? 'K' : 'k' : 'setcmykcolor'}`;
      if (pdf) return `/${spotKeys.get(ink.name)} ${stroke ? 'CS' : 'cs'} ${num(ink.tint / 100)} ${stroke ? 'SCN' : 'scn'}`;
      const transform = inkValues(ink.alternate).map(v => `t ${num(v)} mul`).join(' ');
      return `${overprint}[/Separation ${pdfInkName(ink.name)} /DeviceCMYK { 1 dict begin /t exch def ${transform} end }] setcolorspace ${num(ink.tint / 100)} setcolor`;
    }
    let placements = 0;
    for (const [i, path] of paths.entries()) {
      const p = path.paint,
        fill = cadPaintHasFill(p) && marksPrintPlate(getPrintInk(p, "fill"), plate),
        stroke = cadPaintHasStroke(p) && marksPrintPlate(getPrintInk(p, "stroke"), plate);
      if (
        !pdf &&
        ((fill && p.fillOpacity !== 1) ||
          (stroke && p.strokeOpacity !== 1) ||
          (fill && (p.raster?.alpha || p.raster?.hasAlpha)))
      )
        throw new Error("eps-opacity");
      body.push(pdf ? "q" : "gsave");
      if (pdf) body.push(`/GS${i} gs`);
      for (const c of p.clips ?? []) body.push(clip(c.contours, c.fillRule));
      body.push(
        `${num(p.hairline ? 0 : p.strokeWidth)} ${pdf ? "w" : "setlinewidth"}`,
        `${["butt", "round", "square"].indexOf(p.lineCap)} ${pdf ? "J" : "setlinecap"}`,
        `${["miter", "round", "bevel"].indexOf(p.lineJoin)} ${pdf ? "j" : "setlinejoin"}`,
        `${num(p.miterLimit)} ${pdf ? "M" : "setmiterlimit"}`,
        `[${p.dash.map(num).join(" ")}] ${num(p.dashOffset)} ${pdf ? "d" : "setdash"}`,
      );
      if (fill && (p.gradient || p.raster)) {
        body.push(pdf ? "q" : "gsave", clip(path.contours, path.fillRule));
        if (p.gradient) {
          const g = p.gradient;
          const shading = gradientShading(g, plate ? 'DeviceGray' : output === 'press' ? 'DeviceCMYK' : 'DeviceRGB',
            hex => plate ? num(plateGray({ kind: 'process', ...convertHex(hex) }, plate))
              : output === 'press' ? inkValues(convertHex(hex)).map(num).join(' ') : rgb(hex));
          if (g.bounds) {
            const [x, y, r, b] = g.bounds,
              m = g.matrix;
            body.push(
              clip(
                [
                  {
                    closed: true,
                    nodes: [
                      [x, y],
                      [r, y],
                      [r, b],
                      [x, b],
                    ].map(([x, y]) =>
                      nodeAt({
                        x: m[0] * x + m[2] * y + m[4],
                        y: m[1] * x + m[3] * y + m[5],
                      }),
                    ),
                  },
                ],
                "nonzero",
              ),
            );
          }
          const matrix = multiplyMatrix(pageMatrix, g.matrix).map(num).join(" ");
          if (pdf) {
            shadings.push(`/Sh${i} ${shading}`);
            body.push(`${matrix} cm`, `/Sh${i} sh`);
          } else body.push(`[${matrix}] concat`, `${shading} shfill`);
        } else if (p.raster) {
          const r = p.raster, matrices = rasterTileMatrices(r, path.contours);
          placements += matrices.length;
          if (placements > 10000) throw new Error("material-tiles");
          if (pdf) {
            const mask = r.alpha ? imageObject(r, true) : undefined,
              ref = imageObject(r, false, mask);
            images.push(`/Im${i} ${ref} 0 R`);
          } else if (r.repeat) {
            // LanguageLevel 3 reusable stream decodes the original once. Rewind it
            // for each placement instead of duplicating compressed pixels per tile.
            body.push(`/OMSImage${i} currentfile /ASCIIHexDecode filter /FlateDecode filter << /AsyncRead false >> /ReusableStreamDecode filter`, hex(r.rgb!), "def");
          }
          for (const tile of matrices) {
            const matrix = multiplyMatrix(multiplyMatrix(pageMatrix, tile), [1,0,0,-1,0,1]).map(num).join(" ");
            body.push(pdf ? "q" : "gsave");
            if (pdf) body.push(`${matrix} cm`, `/Im${i} Do`);
            else {
              if (r.repeat) body.push(`OMSImage${i} 0 setfileposition`);
              body.push(`[${matrix}] concat`, "/DeviceRGB setcolorspace",
                `<< /ImageType 1 /Width ${r.width} /Height ${r.height} /BitsPerComponent 8 /ImageMatrix [${r.width} 0 0 -${r.height} 0 ${r.height}] /Decode [0 1 0 1 0 1] /DataSource ${r.repeat ? `OMSImage${i}` : "currentfile /ASCIIHexDecode filter /FlateDecode filter"} >> image`);
              if (!r.repeat) body.push(hex(r.rgb!));
            }
            body.push(pdf ? "Q" : "grestore");
          }
          if (!pdf && r.repeat) body.push(`OMSImage${i} closefile`);
        }
        body.push(pdf ? "Q" : "grestore");
      }
      if (stroke || (fill && !p.gradient && !p.raster)) {
        body.push(pathData(path.contours));
        const plainFill = fill && !p.gradient && !p.raster;
        if (pdf) {
          if (plainFill) body.push(colourCommand(p, "fill"));
          if (stroke) body.push(colourCommand(p, "stroke"));
          body.push(
            plainFill
              ? stroke
                ? path.fillRule === "evenodd"
                  ? "B*"
                  : "B"
                : path.fillRule === "evenodd"
                  ? "f*"
                  : "f"
              : stroke
                ? "S"
                : "n",
          );
        } else {
          if (plainFill)
            body.push(
              `gsave ${colourCommand(p, "fill")} ${path.fillRule === "evenodd" ? "eofill" : "fill"} grestore`,
            );
          if (stroke) body.push(`${colourCommand(p, "stroke")} stroke`);
        }
      }
      body.push(pdf ? "Q" : "grestore");
    }
    if (frame) body.push("Q");
    const stream = body.join("\n") + "\n";
    if (stream.length + extraObjects.reduce((size, obj) => size + obj.length, 0) > 128 * 1024 * 1024)
      throw new Error("limit");
    if (!pdf)
      return `%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 ${Math.ceil(width)} ${Math.ceil(height)}\n%%HiResBoundingBox: 0 0 ${num(width)} ${num(height)}\n%%LanguageLevel: 3\n%%Pages: 1\n%%EndComments\n${stream}showpage\n%%EOF\n`;
    const states = paths
      .map(
        (p, i) => {
          const fill = !!getPrintInk(p.paint, 'fill')?.overprint, stroke = !!getPrintInk(p.paint, 'stroke')?.overprint;
          const overprint = (fill || stroke) && !plate ? ` /OP ${stroke} /op ${fill} /OPM 1` : '';
          return `/GS${i} << /Type /ExtGState /ca ${num(p.paint.fillOpacity)} /CA ${num(p.paint.strokeOpacity)}${overprint} >>`;
        },
      )
      .join(" ");
    const pageValue = (points: number) => num(points / userUnit);
    const mediaBox = `[0 0 ${pageValue(width)} ${pageValue(height)}]`;
    const boxes = frame
      ? ` /TrimBox [${pageValue(-frame.x)} ${pageValue(-frame.y)} ${pageValue(width + frame.x)} ${pageValue(height + frame.y)}] /BleedBox ${mediaBox}`
      : "";
    const units = userUnit === 1 ? "" : ` /UserUnit ${userUnit}`;
    return [
      `<< /Type /Page /Parent 2 0 R /MediaBox ${mediaBox}${boxes}${units} /Resources << /ExtGState << ${states} >> /ColorSpace << ${plate ? '' : spotResources} >> /Shading << ${shadings.join(" ")} >> /XObject << ${images.join(" ")} >> >> /Contents ${pageId + 1} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
      ...extraObjects,
    ];
  }
}

function pdfFile(objects: string[]) {
  let text = "%PDF-1.7\n";
  const offsets = [0];
  objects.forEach((obj, i) => {
    offsets.push(text.length);
    text += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xref = text.length;
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((n) => String(n).padStart(10, "0") + " 00000 n \n")
    .join("")}`;
  return (
    text +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  );
}

function intersectsSheet(bounds: NonNullable<ReturnType<typeof paintedPathBounds>>, frame: ReturnType<typeof pdfSheetFrame>) {
  return bounds.right > frame.x && bounds.bottom > frame.y &&
    bounds.left < frame.x + frame.w && bounds.top < frame.y + frame.h;
}

export function prepareVectorExport(
  editor: Editor,
  settings: CadSettings,
  scope: VectorExportScope,
  format: "pdf" | "eps",
  deferRaster = false,
) {
  if (!validateCadSettings(settings)) throw new Error("settings");
  let sheet: PdfSheet | undefined;
  if (typeof scope === "object") {
    if (format !== "pdf") throw new Error("page-scope");
    const size = readDrawingPageSize(editor);
    if (!size || !drawingPageBounds(editor)) throw new Error("sheet-size");
    sheet = { ...size, bleedMm: scope.pageBleedMm };
  }
  const frame = sheet ? pdfSheetFrame(sheet) : undefined;
  const selected = scope === "selected"
    ? editor.getShapeAndDescendantIds([...editor.getSelectedShapeIds()])
    : null;
  const shapes = editor
    .getCurrentPageShapesSorted()
    .filter((s) => !selected || selected.has(s.id));
  const factor = (cadMmPerPixel(settings) * 72) / 25.4,
    paths: VectorPath[] = [],
    omitted: string[] = [],
    sourceIds: TLShapeId[] = [];
  let total = 0;
  for (const shape of shapes) {
    if (["group", "frame"].includes(shape.type)) continue;
    try {
      const mask = editor.getShapeMask(shape.id);
      if (mask && mask.length < 3) throw new Error("clipped");
      const transform = editor.getShapePageTransform(shape);
      const nativeSpline = shape.type === "line" && (shape.props as { spline?: string }).spline === "cubic";
      const cubic = nativeSpline ? nativeCubicContour(editor, shape, point => transform.applyToPoint(point)) : null;
      if (nativeSpline && !cubic) throw new Error("geometry");
      const contours = mapContours(
        cubic ? [cubic] : shapeCadContours(editor, shape, 0.005 / cadMmPerPixel(settings)),
        (p) => ({ x: p.x * factor, y: p.y * factor }),
      );
      const origin = transform.applyToPoint({ x: 0, y: 0 }),
        x = transform.applyToPoint({ x: 1, y: 0 }),
        y = transform.applyToPoint({ x: 0, y: 1 });
      const paint = transformAppearance(
        scalePaint(cadShapePaint(shape), factor),
        [
          x.x - origin.x,
          x.y - origin.y,
          y.x - origin.x,
          y.y - origin.y,
          origin.x * factor,
          origin.y * factor,
        ],
      );
      if (mask) {
        paint.clips = [...(paint.clips ?? []), {
          contours: [{ closed: true, nodes: mask.map(point => nodeAt({ x: point.x * factor, y: point.y * factor })) }],
          fillRule: "nonzero",
        }];
      }
      let opacity = shape.opacity ?? 1,
        ancestor = editor.getShape(shape.parentId);
      while (ancestor) {
        opacity *= ancestor.opacity ?? 1;
        ancestor = editor.getShape(ancestor.parentId);
      }
      paint.fillOpacity *= opacity;
      paint.strokeOpacity *= opacity;
      if (
        format === "eps" &&
        ((cadPaintHasFill(paint) && (paint.fillOpacity !== 1 || paint.raster?.alpha || paint.raster?.hasAlpha)) ||
          (cadPaintHasStroke(paint) && paint.strokeOpacity !== 1))
      )
        throw new Error("opacity");
      const path: VectorPath = {
        contours,
        paint,
        fillRule: (shape.props as any).fillRule ?? "evenodd",
      };
      if (!validVectorPaint(paint)) throw new Error("clipped");
      const bounds = paintedPathBounds(path);
      if (!bounds) throw new Error("clipped");
      if (frame && !intersectsSheet(bounds, frame)) continue;
      if (shape.type === "geo" && (shape.props as any).fill !== "none")
        throw new Error("style");
      total += contours.reduce((n, c) => n + c.nodes.length, 0);
      if (total > 20000) throw new Error("limit");
      paths.push(path);
      sourceIds.push(shape.id);
    } catch (error) {
      if ((error as Error).message === "limit") throw error;
      omitted.push(drawingObjectName(shape));
    }
  }
  return {
    text: paths.length && !deferRaster ? serializeVectorDocument(paths, format, sheet) : "",
    paths,
    sourceIds,
    omitted,
    sheet,
    revision: cadRevision(editor),
  };
}
