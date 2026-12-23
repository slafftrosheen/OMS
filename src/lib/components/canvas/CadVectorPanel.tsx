import { DrawingPaintCatalog } from './DrawingPaintCatalog';
import { CadPdfSourcePage, useImportPdf } from './CadPdfPagePicker';
import type { VectorPdfSession } from './cad-pdf-client';
import { readVectorDrawingFile } from "./cad-vector-import-client";
import { drawingFileKind, VECTOR_FILE_ACCEPT } from "./drawing-file-types";
import {drawingSolidFillSource, applyDrawingSolidFill} from './drawing-solid-fill';
import {useSolidFillText} from './solid-fill-copy';
import { prepareEllipseSegment, type EllipseSegmentKind } from './cad-ellipse-segments';
import {ProductionSaveButton} from './ProductionSaveButton';
import { createVectorImportImages } from "./cad-vector-import-images";
import { prepareVectorExportWithAssets } from "./cad-vector-export-client";
import { PdfPlatePreview } from './PdfPlatePreview';
import { MAX_PRESS_PROFILE_BYTES, readPressProfile, type PressProfile } from './cad-press-profile';
import type { PdfColourOutput } from './cad-pdf-inks';
import { VectorArtwork, VectorPathArtwork } from "./VectorArtwork";
import React, { useEffect, useRef, useState } from "react";
import { useEditor, useValue } from "@tldraw/tldraw";
import { cadArcBounds, degreesToRadians, type CadArcGeometry } from "./cad-arc-geometry";
import { cadArcPath } from "./cad-shape-appearance";
import { curveBounds, curvePathData } from "./cad-curves";
import {
  applyCadPlan,
  cadRevision,
  type CadPlan,
} from "./cad-plans";
import { canvasPointToCad, unitMm, type CadSettings } from "./cad-settings";
import {
  prepareVectorImport,
  vectorPaint,
} from "./cad-vector";
import { MAX_PDF_BLEED_MM } from "./cad-vector-export";
import { drawingPageBounds } from "./drawing-pages";
import { prepareCorners } from "./cad-corners";
import { prepareNodeCorner, prepareSelectedNodeCorners, applyNodeCorner, type CadNodeCornerPlan } from './cad-node-corners';
import { getSelectedCadNodes, isCadNodeEditing, setCadNodeEditing } from './cad-node-selection';
import { getOrderBridge } from './state-bridge';
import { prepareCdrOriginal, recordCdrImport } from './cad-cdr-source';
import { useVectorText, vectorError } from "./cad-vector-copy";
import { MaterialTexturePanel } from './MaterialTexturePanel';
import { GradientFillPanel } from './GradientFillPanel';
import type { QueuedImportControls } from './drawing-ui-requests';

type Props = {
  settings: CadSettings | null;
  revision: string;
  disabled: boolean;
  focusSequence?: number;
};
type Review = { plan: CadPlan; key: string; original?: string; originalContours?: CadPlan['contours']; previewBounds?: ReturnType<typeof curveBounds>;
  corners?: Array<{ contourIndex: number; nodeIndex: number; bounds: ReturnType<typeof curveBounds> }>;
};
type VectorImportImages = ReturnType<typeof createVectorImportImages>;
function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="drawing-cad-field">
      <span>{label}</span>
      {children}
    </label>
  );
}
function useWork() {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const controller = useRef<AbortController>();
  useEffect(
    () => () => {
      const previous = controller.current;
      controller.current = undefined;
      previous?.abort();
    },
    [],
  );
  return {
    busy,
    message,
    setMessage,
    cancel: () => {
      const previous = controller.current;
      if (!previous) return;
      controller.current = undefined;
      previous.abort();
      setBusy(false);
      setMessage('cancelled');
    },
    run: async <T,>(action: (signal: AbortSignal) => Promise<T>): Promise<T | undefined> => {
      controller.current?.abort();
      const next = new AbortController();
      controller.current = next;
      setBusy(true);
      setMessage("");
      try {
        const result = await action(next.signal);
        if (controller.current === next && !next.signal.aborted) return result;
      } catch (error) {
        if (controller.current === next)
          setMessage(next.signal.aborted ? "cancelled" : vectorError(error));
      } finally {
        if (controller.current === next) {
          controller.current = undefined;
          setBusy(false);
        }
      }
    },
  };
}
function WorkStatus({ work }: { work: ReturnType<typeof useWork> }) {
  const t = useVectorText();
  return (
    <>
      {work.busy && (
        <p role="status">
          {t("working")}{" "}
          <button type="button" onClick={work.cancel}>
            {t("cancel")}
          </button>
        </p>
      )}
      {work.message && (
        <p className="drawing-help" role="status">
          {t(work.message)}
        </p>
      )}
    </>
  );
}
function Preview({
  review,
  inputKey,
  revision,
  disabled,
  onApplied,
  onApply,
}: {
  review: Review;
  inputKey: string;
  revision: string;
  disabled: boolean;
  onApplied: () => void;
  onApply?: () => boolean | Promise<boolean | undefined>;
}) {
  const editor = useEditor(),
    t = useVectorText();
  const [detail, setDetail] = useState(0);
  const corners = review.corners;
  const [ack, setAck] = useState(false),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    setAck(false);
    setFailed(false);
    setDetail(0);
  }, [review]);
  const { plan } = review;
  const nativeArc = plan.shapes?.length === 1 && plan.shapes[0].type === 'cad-arc' ? plan.shapes[0] : null;
  const arc = nativeArc ? nativeArc.props as unknown as CadArcGeometry : null;
  const analyticBounds = nativeArc && arc ? cadArcBounds(arc, nativeArc, nativeArc.rotation ?? 0) : null;
  const bounds = corners?.[detail - 1]?.bounds ?? review.previewBounds ?? analyticBounds ?? curveBounds(plan.contours),
    minimumSpan = review.previewBounds || analyticBounds ? 1e-6 : 1,
    padding = Math.max(bounds.w, bounds.h, minimumSpan) * 0.05;
  // Keep fine cutting outlines legible when fitting a full-size sheet in
  // the review panel. Only the screen preview gets a one-pixel minimum.
  const previewRef = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = previewRef.current;
    if (!svg || typeof ResizeObserver === "undefined") return;
    const sync = () => {
      const scale = svg.getScreenCTM()?.a;
      if (scale && scale > 0) svg.style.setProperty("--tl-scale", String(1 / scale));
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [review, detail]);
  const stale = review.key !== inputKey || plan.revision !== revision;
  return (
    <div className="drawing-cad-report" data-testid="vector-review">
      {corners && corners.length > 1 && <div className="drawing-corner-inspection">
        <select aria-label={t('cornerInspect')} data-testid="corner-inspect" value={detail}
          onChange={event => setDetail(Number(event.target.value))}>
          <option value={0}>{t('cornerOverview')} · {corners.length}</option>
          {corners.map(({ contourIndex, nodeIndex }, index) =>
            <option key={index} value={index + 1}>{index + 1}/{corners.length} · {t('cornerTarget')} {contourIndex + 1}:{nodeIndex + 1}</option>)}
        </select>
        <button type="button" aria-label={t('cornerPrevious')} title={t('cornerPrevious')}
          disabled={detail === 0} onClick={() => setDetail(detail - 1)}>‹</button>
        <button type="button" aria-label={t('cornerNext')} title={t('cornerNext')}
          disabled={detail >= corners.length} onClick={() => setDetail(detail + 1)}>›</button>
      </div>}
      <div className="drawing-vector-comparison">
        {review.original && (
          <figure>
            <figcaption>{t("original")}</figcaption>
            <img src={review.original} alt={t("original")} />
          </figure>
        )}
        <figure>
          <figcaption>{t("result")}</figcaption>
          <svg
            ref={previewRef}
            role="img"
            aria-label={t("result")}
            viewBox={`${bounds.x - padding} ${bounds.y - padding} ${Math.max(bounds.w, minimumSpan) + 2 * padding} ${Math.max(bounds.h, minimumSpan) + 2 * padding}`}
          >
            {review.originalContours && <path d={curvePathData(review.originalContours)} fill="none" stroke="#6b7280" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" opacity={0.7} />}
            {arc && nativeArc ? (
              <g transform={`translate(${nativeArc.x} ${nativeArc.y}) rotate(${(nativeArc.rotation ?? 0) / degreesToRadians})`}>
                <VectorPathArtwork id="preview-arc" data={cadArcPath(arc)} fillRule="nonzero"
                  paint={{ ...vectorPaint(nativeArc.meta ?? {}), fill: "none" }} />
              </g>
            ) : plan.shapes?.map((s, i) => {
              if (s.type !== "cad-bezier") return null;
              const p = vectorPaint(s.meta ?? {});
              return (
                <VectorArtwork
                  key={i}
                  live
                  id={`preview-${i}`}
                  contours={s.props.contours as any}
                  fillRule={s.props.fillRule as any}
                  paint={p}
                />
              );
            }) ?? (
              <path
                d={curvePathData(plan.contours)}
                fill="none"
                stroke={review.originalContours ? '#1d4ed8' : 'currentColor'}
                vectorEffect="non-scaling-stroke"
              />
            )}
          </svg>
        </figure>
      </div>
      {review.originalContours && <p className="drawing-help">{t('cornerCompare')}</p>}
      <dl className="drawing-cad-values">
        {plan.sourceSheet && <>
          <dt>{t('cdrSheetDimensions')}</dt>
          <dd>{Number(plan.sourceSheet.widthMm.toFixed(3))} × {Number(plan.sourceSheet.heightMm.toFixed(3))} mm</dd>
        </>}
        <dt>{t("paths")}</dt>
        <dd>{plan.contours.length}</dd>
        {!nativeArc && <>
          <dt>{t("nodes")}</dt>
          <dd>{plan.contours.reduce((n, c) => n + c.nodes.length, 0)}</dd>
        </>}
        <dt>{t("bounds")}</dt>
        <dd>
          {Number(plan.widthMm.toFixed(3))} × {Number(plan.heightMm.toFixed(3))}
        </dd>
      </dl>
      {!!plan.warnings.length && (
        <>
          <ul className="drawing-cad-warnings">
            {plan.warnings.map((w, i) => (
              <li key={i}>{t(w)}</li>
            ))}
          </ul>
          <label className="drawing-vector-check">
            <input
              type="checkbox"
              checked={ack}
              onChange={(e) => setAck(e.target.checked)}
            />
            {t("omissions")}
          </label>
        </>
      )}
      {stale && <p role="status">{t("stale")}</p>}
      <button
        type="button"
        data-testid="vector-apply"
        disabled={disabled || stale || (!!plan.warnings.length && !ack)}
        onClick={async () => {
          if (disabled || stale || plan.warnings.length && !ack) return;
          setFailed(false);
          const result = onApply ? await onApply() : applyCadPlan(editor, plan);
          if (result === true) onApplied();
          else if (result === false) setFailed(true);
        }}
      >
        {t("apply")}
      </button>
      {failed && <p role="alert">{t("failed")}</p>}
    </div>
  );
}
export { RasterTrace } from "./RasterTrace";

async function loadVectorDrawing(file: File, page: number, outline: boolean, signal: AbortSignal,
  options: import('./cad-pdf-page').PdfImportOptions, session?: VectorPdfSession) {
  if (session && !outline) return { ...await session.review(page, signal, options), sourcePage: page, kind: 'pdf' as const };
  const source = await readVectorDrawingFile(file, page, outline, signal);
  if ('document' in source && source.document) return { ...source, preview: undefined };
  const { readVectorPdf } = await import('./cad-pdf-client');
  return { ...await readVectorPdf(source.bytes, source.selectedPage, signal, options),
    sourcePage: source.sourcePage, kind: source.kind };
}

export function VectorImport({ settings, revision, disabled, focusRequest, queued }: Props & {
  focusRequest?: { sequence: number; file?: File; dropPoint?: { x: number; y: number } };
  queued?: QueuedImportControls;
}) {
  const editor = useEditor(),
    t = useVectorText(),
    work = useWork();
  const [file, setFile] = useState<File>(),
    [page, setPage] = useState("1"),
    [outline, setOutline] = useState(false),
    [mode,setMode]=useState<"auto"|"editable"|"appearance">("auto"),
    [dpi,setDpi]=useState(300),
    [review, setReview] = useState<Review & { images: VectorImportImages; cdr?: ReturnType<typeof prepareCdrOriginal> }>();
  const [attachOriginal, setAttachOriginal] = useState(true);
  const [useSourceSheet, setUseSourceSheet] = useState(false);
  const bridge = getOrderBridge(editor);
  const canAttachOriginal = !!(bridge?.toolkitBoardId || bridge?.orderId || bridge?.onStoreCanvasFile);
  const [dropPoint, setDropPoint] = useState<{ x: number; y: number }>();
  const [group, setGroup] = useState(true);
  const section = useRef<HTMLDetailsElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const stagedImages = useRef<VectorImportImages>();
  const consumedFocus = useRef<number>();
  const kind = drawingFileKind(file);
  const pdf = useImportPdf(kind === 'pdf' ? file : undefined);
  const automaticOutlines = kind === 'eps' || kind === 'cdr';
  const svg = kind === 'svg';
  const singlePage = svg || kind === 'eps';
  const pageNumber = Number(page);
  const maxPage = pdf.session && !outline ? pdf.session.pages : Math.min(pdf.session?.pages ?? 5000, 5000);
  const validPage = singlePage || Number.isInteger(pageNumber) && pageNumber >= 1 && pageNumber <= maxPage;
  const waitingForPdf = kind === 'pdf' && !outline && !pdf.session;
  function clearReview() {
    stagedImages.current?.dispose();
    stagedImages.current = undefined;
    setReview(undefined);
  }
  useEffect(() => () => stagedImages.current?.dispose(), []);
  function chooseFile(next?: File, point?: { x: number; y: number }) {
    setFile(next);
    setAttachOriginal(true);
    setUseSourceSheet(false);
    setDropPoint(point);
    setPage('1');
    setOutline(false);
    const nextKind = drawingFileKind(next);
    setMode(nextKind === 'eps' || nextKind === 'cdr' ? 'editable' : 'auto');
    clearReview();
    work.setMessage('');
  }
  useEffect(() => {
    if (!focusRequest || !section.current || consumedFocus.current === focusRequest.sequence || (focusRequest.file && disabled)) return;
    consumedFocus.current = focusRequest.sequence;
    section.current.open = true;
    section.current.querySelector('summary')?.focus();
    section.current.scrollIntoView?.({ block: 'nearest' });
    if (!focusRequest.file || disabled) return;
    work.cancel();
    chooseFile(focusRequest.file, focusRequest.dropPoint);
    if (input.current) input.current.value = '';
  }, [focusRequest, disabled]);
  const key = JSON.stringify([
    file?.name,
    file?.size,
    file?.lastModified,
    page,
    outline, mode, dpi, group, dropPoint, useSourceSheet,
    settings,
  ]);
  return (
    <details ref={section} className="drawing-cad-section" open data-testid="vector-import">
      <summary>{t("import")}</summary>
      <p className="drawing-help">{t(svg ? "svg-file" : "importHelp")}</p>
      <fieldset
        className="drawing-cad-fields"
        disabled={disabled || !settings || work.busy}
      >
        {!queued && <Field label={t("file")}>
          <input
            ref={input}
            type="file"
            accept={VECTOR_FILE_ACCEPT}
            onChange={(e) => chooseFile(e.target.files?.[0])}
          />
        </Field>}
        {file && focusRequest?.file === file && <p className="drawing-help" role="status">{file.name}</p>}
        <Field label={t("page")}>
          <input
            type="number"
            min="1"
            max={maxPage}
            step="1"
            value={page}
            disabled={singlePage}
            aria-invalid={file && !validPage ? true : undefined}
            onChange={(e) => setPage(e.target.value)}
          />
        </Field>
        {kind === 'pdf' && <CadPdfSourcePage pdf={pdf} page={pageNumber} valid={validPage} maxPage={maxPage} onSelect={value => setPage(String(value))} />}
        {file && !validPage && <p className="drawing-help is-error" role="alert">{t('pageError')}</p>}
        {!svg && <Field label={t('pdfMode')}><select value={mode} onChange={event=>setMode(event.target.value as typeof mode)}><option value="auto">{t('pdfAuto')}</option><option value="editable">{t('pdfEditable')}</option><option value="appearance">{t('pdfAppearance')}</option></select></Field>}
        {!svg&&mode!=='editable'&&<Field label={t('renderDpi')}><select value={dpi} onChange={event=>setDpi(Number(event.target.value))}>{[72,150,300,600].map(value=><option key={value} value={value}>{value} DPI</option>)}</select></Field>}
        {!svg && <label className="drawing-vector-check">
          <input
            type="checkbox"
            checked={automaticOutlines || outline}
            disabled={automaticOutlines}
            onChange={(e) => setOutline(e.target.checked)}
          />
          {t("outline")}
        </label>}
        <label className="drawing-vector-check">
          <input type="checkbox" checked={group} onChange={event=>setGroup(event.target.checked)} />
          {t("groupImport")}
        </label>
        {kind === 'cdr' && <label className="drawing-vector-check">
          <input type="checkbox" checked={useSourceSheet} onChange={event => setUseSourceSheet(event.target.checked)} />
          {t('cdrSourceSheet')}
        </label>}
        {kind === 'cdr' && (canAttachOriginal ? <label className="drawing-vector-check">
          <input type="checkbox" checked={attachOriginal} onChange={event => setAttachOriginal(event.target.checked)} />
          {t('cdrKeepOriginal')}
        </label> : <p className="drawing-help">{t('cdrLocalOnly')}</p>)}
        {dropPoint && !useSourceSheet && <p className="drawing-help">{t('dropPlacement')}</p>}
        <button
          type="button"
          disabled={!file || !validPage || waitingForPdf}
          onClick={() =>
            void work.run(async (signal) => {
              clearReview();
              if (!file || !settings || !validPage || waitingForPdf) return;
              const images = createVectorImportImages(editor);
              stagedImages.current = images;
              let ready = false;
              const before = cadRevision(editor);
              const center = dropPoint ?? editor.getViewportPageBounds().center;
              try {
                const result = await loadVectorDrawing(file, pageNumber, outline, signal, {
                  mode, dpi, name: file.name, store: images.stage,
                  orderDrawing: !!bridge?.orderId && !bridge.toolkitBoardId,
                }, pdf.session).catch(error => {
                  if (vectorError(error) === 'limit') throw new Error('vector-import-geometry');
                  throw error;
                });
                if (signal.aborted) throw new Error("cancelled");
                if (before !== cadRevision(editor)) throw new Error("stale");
                if (!result.document.paths.length) {
                  work.setMessage(result.kind === 'svg' ? 'svg-empty'
                    : result.document.warnings.includes('pdf-text') ? 'pdf-text' : 'empty');
                  return;
                }
                if (result.kind === 'cdr' && !('nativeCdr' in result && result.nativeCdr)) result.document.warnings.push('cdr-review');
                const plan = prepareVectorImport(
                  editor,
                  settings,
                  result.document,
                  result.widthMm,
                  center,
                  result.kind === 'svg' ? file.name : `${file.name} · ${result.sourcePage}`,
                  [],
                  [],
                  { center: true, group, compactForSave: true, useSourceSheet: result.kind === 'cdr' && useSourceSheet },
                );
                images.retain(plan);
                setReview({ plan, key, original: result.preview, images,
                  cdr: result.kind === 'cdr' ? prepareCdrOriginal(editor, file, result.sourcePage) : undefined });
                ready = true;
              } finally {
                if (!ready) {
                  images.dispose();
                  if (stagedImages.current === images) stagedImages.current = undefined;
                }
              }
            })
          }
        >
          {t("preview")}
        </button>
      </fieldset>
      {queued && <button type="button" disabled={work.busy} onClick={() => queued.finish(false)}>{queued.skipLabel}</button>}
      <WorkStatus work={work} />
      {review && <>
        <Preview
          review={review}
          inputKey={key}
          revision={revision}
          disabled={disabled || work.busy || !settings}
          onApply={() => work.run(async signal => {
            if (!review.cdr) return review.images.apply(review.plan, signal);
            if (editor.getInstanceState().isReadonly || cadRevision(editor) !== review.plan.revision) throw new Error('stale');
            const original = await review.cdr(canAttachOriginal && attachOriginal, signal);
            return review.images.apply(review.plan, signal, ids => recordCdrImport(editor, original, ids));
          })}
          onApplied={() => {
            clearReview();
            setCadNodeEditing(editor, false);
            editor.zoomToSelection();
            editor.focus();
            work.setMessage("done");
            queued?.finish(true);
          }}
        />
        <button type="button" disabled={work.busy} onClick={() => { clearReview(); work.setMessage(''); }}>
          {t('discardPreview')}
        </button>
      </>}
    </details>
  );
}
export function VectorExport({ settings, revision, focusSequence, separations = false }: Props & { separations?: boolean }) {
  const editor = useEditor(),
    t = useVectorText(), work=useWork();
  const section = useRef<HTMLDetailsElement>(null);
  const consumedFocus = useRef<number>();
  const hasSheet = useValue("PDF page size", () => !!drawingPageBounds(editor), [editor]);
  const [output, setOutput] = useState<PdfColourOutput>("document");
  const generation = useRef(0);
  const [profileState, setProfileState] = useState<{version: number; profile?: PressProfile; loading?: boolean; error?: boolean}>({version: 0});
  async function selectProfile(file?: File) {
    const version = ++generation.current;
    setProfileState({version, loading: !!file});
    if (!file) return;
    try {
      if (file.size > MAX_PRESS_PROFILE_BYTES) throw new Error('press-profile-invalid');
      const profile = readPressProfile(new Uint8Array(await file.arrayBuffer()), file.name);
      if (generation.current === version) setProfileState({version, profile});
    } catch {
      if (generation.current === version) setProfileState({version, error: true});
    }
  }
  const [format, setFormat] = useState<"pdf" | "eps">("pdf"),
    [scope, setScope] = useState<"selected" | "all" | "page">("selected"),
    [bleed, setBleed] = useState("0"),
    [ack, setAck] = useState(false);
  useEffect(() => {
    if (focusSequence === undefined || focusSequence === consumedFocus.current || !section.current) return;
    consumedFocus.current = focusSequence;
    setFormat("pdf");
    setOutput(separations ? "plates" : "document");
    setScope(drawingPageBounds(editor) ? "page" : "all");
    section.current.open = true;
    section.current.querySelector("summary")?.focus();
    section.current.scrollIntoView?.({ block: "nearest" });
  }, [editor, focusSequence, separations]);
  const [review, setReview] = useState<{
    result: Awaited<ReturnType<typeof prepareVectorExportWithAssets>>;
    key: string;
  }>();
  const bleedMm = bleed.trim() ? Number(bleed) : NaN;
  const validBleed = Number.isFinite(bleedMm) && bleedMm >= 0 && bleedMm <= MAX_PDF_BLEED_MM;
  const pdfOutput = format === "pdf" ? output : "document";
  const pressMode = pdfOutput !== "document";
  const profileBlocked = pressMode && (profileState.loading || profileState.error);
  const key = JSON.stringify([settings, format, pdfOutput, pressMode ? profileState.version : null, scope, scope === "page" ? bleed : null]),
    stale =
      !!review && (review.key !== key || review.result.revision !== revision);
  const canExport = !!review && !work.busy && !stale && !!review.result.text &&
    (!review.result.omitted.length || ack);
  function createFile() {
    if (!review || !canExport || review.result.revision !== cadRevision(editor)) throw new Error('changed');
    return new Blob([review.result.text], { type: format === 'pdf' ? 'application/pdf' : 'application/postscript' });
  }
  return (
    <details className="drawing-cad-section" open ref={section} data-testid="vector-export">
      <summary>{t("export")}</summary>
      <p className="drawing-help">{t("exportHelp")}</p>
      <div className="drawing-cad-fields">
        <Field label={t("format")}>
          <select
            value={format}
            onChange={(e) => {
              const next = e.target.value as typeof format;
              setFormat(next);
              if (next === "eps" && scope === "page") setScope("all");
            }}
          >
            <option value="pdf">PDF</option>
            <option value="eps">EPS</option>
          </select>
        </Field>
        {format === 'pdf' && <Field label={t('pdfColourOutput')}>
          <select value={output} onChange={event => setOutput(event.target.value as PdfColourOutput)}>
            <option value="document">{t('pdfDocumentColours')}</option>
            <option value="press">{t('pdfPressColours')}</option>
            <option value="plates">{t('pdfPlates')}</option>
          </select>
        </Field>}
        {pressMode && <>
          <Field label={t('pressProfile')}>
            <input data-testid="press-profile-file" type="file" accept=".icc,.icm" disabled={work.busy} onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void selectProfile(file);
            }}/>
          </Field>
          {(profileState.profile || profileBlocked) && <div>
            {profileState.profile && <span>{profileState.profile.name} </span>}
            <button type="button" disabled={work.busy} onClick={() => void selectProfile()}>{t('pressProfileClear')}</button>
          </div>}
          {profileState.error && <p role="alert">{t('press-profile-invalid')}</p>}
          <p className="drawing-help">{t(profileState.profile ? 'pressProfileHelp' : 'pdfPressHelp')}</p>
        </>}
        <Field label={t("scope")}>
          <select
            aria-label={t("scope")}
            value={scope}
            onChange={(e) => setScope(e.target.value as typeof scope)}
          >
            <option value="selected">{t("selected")}</option>
            <option value="all">{t("all")}</option>
            {format === "pdf" && <option value="page" disabled={!hasSheet}>{t("pdfActivePage")}</option>}
          </select>
        </Field>
        {scope === "page" && <Field label={t("pdfBleedMm")}>
          <input type="number" value={bleed} min={0} max={MAX_PDF_BLEED_MM} step="any"
            onChange={event => setBleed(event.target.value)} aria-invalid={!validBleed} />
        </Field>}
        {format === "pdf" && !hasSheet && <p className="drawing-help">{t("sheet-size")}</p>}
        {scope === "page" && hasSheet && <p className="drawing-help">{t(validBleed ? "pdfBleedHelp" : "bleed-range")}</p>}
        <button
          type="button"
          disabled={!settings || work.busy || !!profileBlocked || scope === "page" && (!hasSheet || !validBleed)}
          onClick={()=>void work.run(async signal=>{
            setAck(false);setReview(undefined);
            if(!settings)return;
            const result=await prepareVectorExportWithAssets(editor,settings,scope === "page" ? { pageBleedMm: bleedMm } : scope,format,signal,pdfOutput,pressMode ? profileState.profile : undefined);
            setReview({result,key});
          })}

        >
          {t("preview")}
        </button>
      </div>
      {review && (
        <div className="drawing-cad-report">
          <p>
            {t("paths")}: {review.result.paths.length}
          </p>
          {review.result.sheet && <p>{t("pdfTrimSize")} {review.result.sheet.widthMm} × {review.result.sheet.heightMm} mm
            {" · "}{t("pdfBleedMm")} {review.result.sheet.bleedMm}</p>}
          {!stale && review.result.plates.length > 0 &&
            <PdfPlatePreview text={review.result.text} plates={review.result.plates}/>}
          {!review.result.paths.length && <p role="status">{t("pdfNoArtwork")}</p>}
          {!!review.result.omitted.length && (
            <>
              <ul>
                {review.result.omitted.map((name, i) => (
                  <li key={i}>{name}</li>
                ))}
              </ul>
              <label className="drawing-vector-check">
                <input
                  type="checkbox"
                  checked={ack}
                  onChange={(e) => setAck(e.target.checked)}
                />
                {t("omissions")}
              </label>
            </>
          )}
          {stale && <p role="status">{t("stale")}</p>}
          <button
            type="button"
            disabled={!canExport}
            onClick={() => {
              try {
                const url = URL.createObjectURL(createFile());
                const link = document.createElement('a');
                link.href = url;
                link.download = pdfOutput === 'plates' ? 'OMS-drawing-separations.pdf' : `OMS-drawing.${format}`;
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 30_000);
              } catch { work.setMessage('stale'); }
            }}
          >
            {t("download")}
          </button>
          <ProductionSaveButton extension={format} source={review} disabled={!canExport} createFile={createFile}/>
        </div>
      )}
      <WorkStatus work={work}/>
    </details>
  );
}
export function CornerControls({ settings, revision, disabled, focusSequence, menuFocusSequence }: Props & { menuFocusSequence?: number }) {
  const editor = useEditor(),
    t = useVectorText();
  const section = useRef<HTMLDetailsElement>(null);
  const selectedNodes = useValue('corner node targets', () => getSelectedCadNodes(editor), [editor]);
  const selectedNode = selectedNodes.at(-1);
  const [scope, setScope] = useState<'all' | 'node' | 'selected'>('all');
  const [kind, setKind] = useState<"fillet" | "chamfer">("fillet"),
    [amount, setAmount] = useState(() => String(2 / unitMm(settings?.unit ?? 'mm'))),
    [outgoing, setOutgoing] = useState(() => String(2 / unitMm(settings?.unit ?? 'mm'))),
    [equal, setEqual] = useState(true),
    [review, setReview] = useState<Review>(),
    [message, setMessage] = useState("");
  const previousUnit = useRef(settings?.unit ?? 'mm');
  useEffect(() => {
    const unit = settings?.unit ?? 'mm', factor = unitMm(previousUnit.current) / unitMm(unit);
    previousUnit.current = unit;
    if (factor !== 1) {
      const convert = (value: string) => value.trim() && Number.isFinite(Number(value)) ? String(Number((Number(value) * factor).toPrecision(14))) : value;
      setAmount(convert);
      setOutgoing(convert);
    }
  }, [settings?.unit]);
  useEffect(() => {
    if (focusSequence === undefined || !section.current) return;
    setScope('node'); setCadNodeEditing(editor, true);
    section.current.open = true;
    section.current.querySelector<HTMLElement>('summary')?.focus();
    section.current.scrollIntoView({ block: 'nearest' });
  }, [editor, focusSequence]);
  useEffect(() => {
    if (menuFocusSequence === undefined || !section.current) return;
    // Resolve the scope only when opening the tool. A later selection change
    // must invalidate the review without silently switching to all corners.
    setScope(isCadNodeEditing(editor) && editor.getOnlySelectedShape()?.type === 'cad-bezier'
      ? getSelectedCadNodes(editor).length > 1 ? 'selected' : 'node'
      : 'all');
    setMessage('');
    section.current.open = true;
    section.current.querySelector('summary')?.focus();
    section.current.scrollIntoView?.({ block: 'nearest' });
  }, [editor, menuFocusSequence]);
  const asymmetric = kind === 'chamfer' && !equal;
  const outgoingValue = asymmetric ? outgoing : amount;
  const targets = scope === 'selected' ? selectedNodes : scope === 'node' ? selectedNode : null;
  const key = JSON.stringify([settings, kind, amount, outgoingValue, scope, targets]);
  useEffect(() => { setMessage(''); }, [settings?.unit, kind, amount, outgoingValue, scope]);
  const positive = (value: string) => value.trim() !== '' && Number.isFinite(Number(value)) && Number(value) > 0;
  const valid = positive(amount) && positive(outgoingValue);
  return (
    <details ref={section} className="drawing-cad-section" data-testid="vector-corners">
      <summary>{t("corners")}</summary>
      <p className="drawing-help">{t(scope === 'selected' ? 'selectedCornersHelp' : scope === 'node' ? 'nodeCornerHelp' : 'cornerHelp')}</p>
      <fieldset className="drawing-cad-fields" disabled={disabled || !settings}>
        <Field label={t('cornerScope')}>
          <select aria-label={t('cornerScope')} data-testid="corner-scope" value={scope} onChange={event => {
            const next = event.target.value as typeof scope;
            setScope(next);
            if (next !== 'all') setCadNodeEditing(editor, true);
          }}>
            <option value="all">{t('allCorners')}</option>
            <option value="node">{t('selectedCorner')}</option>
            <option value="selected">{t('selectedCorners')}</option>
          </select>
        </Field>
        {scope === 'node' && <p className="drawing-help" role="status">{selectedNode ? `${t('cornerTarget')}: ${selectedNode.contourIndex + 1}:${selectedNode.nodeIndex + 1}` : t('cornerNodeRequired')}</p>}
        {scope === 'selected' && <p className="drawing-help" role="status" data-testid="corner-targets">
          {selectedNodes.length ? `${t('selectedCorners')} · ${selectedNodes.length}` : t('cornerNodeRequired')}
        </p>}
        <Field label={t("cornerMode")}>
          <select aria-label={t('cornerMode')} value={kind} onChange={(e) => setKind(e.target.value as any)}>
            <option value="fillet">{t("fillet")}</option>
            <option value="chamfer">{t("chamfer")}</option>
          </select>
        </Field>
        {kind === 'chamfer' && <label className="drawing-vector-check"><input type="checkbox" checked={equal}
          onChange={event => { setEqual(event.target.checked); if (!event.target.checked) setOutgoing(amount); }} />{t('cornerEqualSetbacks')}</label>}
        <Field label={`${t(kind === 'fillet' ? 'cornerRadius' : asymmetric ? 'cornerIncoming' : 'cornerSetback')} (${settings?.unit ?? 'mm'})`}>
          <input
            type="number"
            step="any"
            value={amount}
            aria-invalid={!positive(amount)}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        {asymmetric && <Field label={`${t('cornerOutgoing')} (${settings?.unit ?? 'mm'})`}>
          <input type="number" step="any" value={outgoing} aria-invalid={!positive(outgoing)} onChange={event => setOutgoing(event.target.value)} />
        </Field>}
        <button
          type="button"
          data-testid="corner-preview" disabled={!valid || scope !== 'all' && !selectedNode}
          onClick={() => {
            try {
              setMessage("");
              if (!settings || disabled || !valid) return;
              const amountMm = Number(amount) * unitMm(settings.unit);
              const outgoingMm = Number(outgoingValue) * unitMm(settings.unit);
              if (scope !== 'all') {
                const prepare = scope === 'selected' ? prepareSelectedNodeCorners : prepareNodeCorner;
                const plan = prepare(editor, settings, amountMm, kind, outgoingMm);
                const corners = plan.cornerBounds?.map((bounds, index) => {
                  const { contourIndex, nodeIndex } = plan.nodeEdit.selectedNodes?.[index] ?? plan.nodeEdit;
                  return { contourIndex, nodeIndex, bounds };
                });
                setReview({ plan, key, originalContours: plan.originalContours, previewBounds: plan.previewBounds, corners });
              } else setReview({ plan: prepareCorners(editor, settings, amountMm, kind, outgoingMm), key });
            } catch (e) {
              setReview(undefined);
              setMessage(vectorError(e));
            }
          }}
        >
          {t("preview")}
        </button>
      </fieldset>
      {message && <p role={message === 'done' ? 'status' : 'alert'}>{t(message)}</p>}
      {review && (
        <Preview
          review={review}
          inputKey={key}
          revision={revision}
          disabled={disabled || !settings}
          onApply={scope !== 'all' ? () => applyNodeCorner(editor, review.plan as CadNodeCornerPlan) : undefined}
          onApplied={() => {
            setReview(undefined);
            setMessage("done");
          }}
        />
      )}
    </details>
  );
}
export function VectorPaintControls({ settings, revision, disabled, focusSequence, gradientFocusSequence }: Props & { gradientFocusSequence?: number }) {
  const editor = useEditor(), { t } = useSolidFillText();
  const section = useRef<HTMLDetailsElement>(null);
  const source = useValue('solid CAD fill', () => drawingSolidFillSource(editor), [editor]);
  const signature = source?.signature ?? '';
  const [fill, setFill] = useState('#000000'), [none, setNone] = useState(false), [dirty, setDirty] = useState(false);
  const [loadedSignature, setLoadedSignature] = useState('');
  const [result, setResult] = useState<{signature:string;success:boolean} | null>(null);
  useEffect(() => {
    setFill(source?.paint.fill === 'none' ? '#000000' : source?.paint.fill ?? '#000000');
    setNone(!!source && source.paint.fill === 'none' && !source.paint.gradient && !source.paint.raster);
    setDirty(false);
    setLoadedSignature(signature);
  }, [signature]);
  useEffect(() => {
    if (focusSequence === undefined || !section.current) return;
    section.current.open = true;
    section.current.scrollIntoView({block:'nearest'});
    section.current.querySelector('summary')?.focus();
  }, [focusSequence]);
  function chooseFill(hex:string) {
    setFill(hex);setNone(false);setDirty(true);setResult(null);
  }
  return <details className="drawing-cad-section" open data-testid="vector-paint" ref={section}>
    <summary>{t('title')}</summary>
    <p className="drawing-help">{t('help')}</p>
    <fieldset className="drawing-cad-fields" disabled={disabled || !source || loadedSignature !== signature}>
      <div className="drawing-cad-field"><span>{t('colour')}</span><div className="drawing-vector-paint-row">
        <input type="color" aria-label={t('colour')} value={fill} onChange={event=>chooseFill(event.target.value)}/>
        <label><input type="checkbox" checked={none} onChange={event=>{setNone(event.target.checked);setDirty(true);setResult(null);}}/>{t('none')}</label>
      </div></div>
      <DrawingPaintCatalog onChoose={chooseFill} />
      <button type="button" disabled={!dirty} onClick={()=>{
        if (!source || loadedSignature !== signature || disabled) return;
        const success=applyDrawingSolidFill(editor,source.shape.id,signature,none?'none':fill);
        setResult({signature:drawingSolidFillSource(editor)?.signature??'',success});
        if(success)setDirty(false);
      }}>{t('apply')}</button>
    </fieldset>
    {result && result.signature === signature && <p role={result.success?'status':'alert'} className="drawing-help">{t(result.success?'applied':'failed')}</p>}
    <GradientFillPanel settings={settings} revision={revision} disabled={disabled || !settings} focusSequence={gradientFocusSequence} />
    <MaterialTexturePanel settings={settings} revision={revision} disabled={disabled || !settings}/>
  </details>;
}

export function EllipseSegmentControls({ settings, revision, disabled, focusSequence }: Props) {
  const editor = useEditor(), t = useVectorText();
  const section = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (focusSequence === undefined || !section.current) return;
    section.current.open = true;
    section.current.scrollIntoView({ block: 'nearest' });
    section.current.querySelector<HTMLSelectElement>('select')?.focus();
  }, [focusSequence]);
  const [kind, setKind] = useState<EllipseSegmentKind>('pie');
  const [values, setValues] = useState(() => ({
    width: String(100 / unitMm(settings?.unit ?? 'mm')),
    height: String(75 / unitMm(settings?.unit ?? 'mm')), centerX: '0', centerY: '0',
  }));
  const previousUnit = useRef(settings?.unit ?? 'mm');
  useEffect(() => {
    const unit = settings?.unit ?? 'mm', factor = unitMm(previousUnit.current) / unitMm(unit);
    previousUnit.current = unit;
    if (factor !== 1) setValues(current => Object.fromEntries(Object.entries(current).map(([key, value]) =>
      [key, value.trim() && Number.isFinite(Number(value)) ? String(Number((Number(value) * factor).toPrecision(14))) : value])) as typeof current);
  }, [settings?.unit]);
  const [start, setStart] = useState('0'), [end, setEnd] = useState('90'), [rotation, setRotation] = useState('0');
  const [clockwise, setClockwise] = useState(false), [circle, setCircle] = useState(false);
  const [review, setReview] = useState<Review>(), [message, setMessage] = useState('');
  const key = JSON.stringify([settings, values, kind, start, end, rotation, clockwise, circle]);
  const parse = (value: string) => value.trim() ? Number(value) : NaN;
  const lengthsValid = ['width', ...(circle ? [] : ['height'])].every(key =>
    Number.isFinite(parse(values[key as 'width' | 'height'])) && parse(values[key as 'width' | 'height']) > 0);
  const valid = lengthsValid && [values.centerX, values.centerY].every(value => Number.isFinite(parse(value))) &&
    [start, end, rotation].every(value => Number.isFinite(parse(value)) && Math.abs(parse(value)) <= 360);
  return <details ref={section} className="drawing-cad-section" data-testid="vector-ellipse-segment">
    <summary>{t('ellipseSegments')}</summary>
    <p className="drawing-help">{t('ellipseSegmentHelp')}</p>
    <form onSubmit={event => {
      event.preventDefault();
      if (!settings || disabled || !valid) return;
      setMessage(''); setReview(undefined);
      try {
        setReview({ key, plan: prepareEllipseSegment(editor, settings, {
          kind, width: parse(values.width), height: parse(circle ? values.width : values.height),
          centerX: parse(values.centerX), centerY: parse(values.centerY),
          startAngle: parse(start), endAngle: parse(end), rotation: parse(rotation), clockwise,
        }) });
      } catch (error) { setMessage(vectorError(error)); }
    }}>
      <fieldset className="drawing-cad-fields" disabled={disabled || !settings}>
        <Field label={t('ellipseKind')}><select value={kind} onChange={event => setKind(event.target.value as EllipseSegmentKind)}>
          {(['arc', 'pie', 'chord'] as const).map(value => <option key={value} value={value}>{t('ellipse' + value)}</option>)}
        </select></Field>
        {(['width', 'height', 'centerX', 'centerY'] as const).map(field =>
          <Field key={field} label={t('ellipse' + field) + ' (' + (settings?.unit ?? 'mm') + ')'}>
            <input type="number" required step="any" min={field === 'width' || field === 'height' ? '0.000001' : undefined}
              value={field === 'height' && circle ? values.width : values[field]}
              disabled={field === 'height' && circle}
              onChange={event => setValues(current => ({ ...current, [field]: event.target.value }))} />
          </Field>)}
        <label className="drawing-cad-check"><input type="checkbox" checked={circle} onChange={event => setCircle(event.target.checked)} /><span>{t('ellipseCircle')}</span></label>
        <button type="button" onClick={() => {
          if (!settings) return;
          const center = canvasPointToCad(editor.getViewportPageBounds().center, settings);
          setValues(current => ({ ...current, centerX: String(Number(center.x.toPrecision(14))), centerY: String(Number(center.y.toPrecision(14))) }));
        }}>{t('ellipseCenterView')}</button>
        <Field label={t('ellipseStart')}><input type="number" required min="-360" max="360" step="any" value={start} onChange={event => setStart(event.target.value)} /></Field>
        <Field label={t('ellipseEnd')}><input type="number" required min="-360" max="360" step="any" value={end} onChange={event => setEnd(event.target.value)} /></Field>
        <Field label={t('rotation')}><input type="number" required min="-360" max="360" step="any" value={rotation} onChange={event => setRotation(event.target.value)} /></Field>
        <label className="drawing-cad-check"><input type="checkbox" checked={clockwise} onChange={event => setClockwise(event.target.checked)} /><span>{t('ellipseClockwise')}</span></label>
        <button type="submit" disabled={!valid}>{t('preview')}</button>
      </fieldset>
    </form>
    {message && <p className="drawing-help" role={message === 'done' ? 'status' : 'alert'}>{t(message)}</p>}
    {review && <Preview review={review} inputKey={key} revision={revision} disabled={disabled || !settings}
      onApplied={() => { setReview(undefined); setMessage('done'); }} />}
  </details>;
}
