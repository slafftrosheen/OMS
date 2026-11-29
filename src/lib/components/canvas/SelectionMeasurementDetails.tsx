import React, { useEffect, useRef, useState } from 'react';
import { useEditor, useValue } from '@tldraw/tldraw';
import { getCadSelectionPageBounds } from './cad-bounds';
import { measureCadSelectionArea } from './cad-selection-area';
import { canvasLengthToUnit, type CadSettings } from './cad-settings';
import { formatMeasurementLength, readSelectionLengthMeasurement } from './drawing-selection-measurement';
import { drawingObjectAlias } from './drawing-operations';
import { useMeasurementReadoutText } from './measurement-readout-copy';
import { useWorkbenchText } from './workbench-copy';
import { useCadText } from './cad-copy';

interface MeasurementRow { id: string; label: string; value: string; hint?: string }

function CopyMeasurementReport({ report }: { report: string }) {
  const t = useMeasurementReadoutText();
  const [feedback, setFeedback] = useState<{ report: string; copied: boolean } | null>(null);
  const fallback = useRef<HTMLTextAreaElement>(null);
  const state = feedback?.report === report ? feedback : null;

  useEffect(() => {
    if (state && !state.copied) {
      fallback.current?.focus();
      fallback.current?.select();
    }
  }, [state]);

  async function copy(button: HTMLButtonElement) {
    const doc = button.ownerDocument;
    try {
      if (doc.defaultView?.navigator.clipboard?.writeText) {
        await doc.defaultView.navigator.clipboard.writeText(report);
        setFeedback({ report, copied: true });
        return;
      }
    } catch { /* Try the selection-based clipboard available on local HTTP installations. */ }
    const field = doc.createElement('textarea');
    field.value = report;
    field.readOnly = true;
    field.style.cssText = 'position:fixed;inset:auto auto 0 0;opacity:0;pointer-events:none';
    let copied = false;
    try {
      button.parentElement?.append(field);
      field.focus({ preventScroll: true });
      field.select();
      copied = doc.execCommand?.('copy') === true;
    } catch { /* Keep a selectable report available when the browser blocks copying. */ }
    finally {
      field.remove();
      button.focus({ preventScroll: true });
    }
    setFeedback({ report, copied });
  }

  return <div className="drawing-workbench-fields">
    <button type="button" data-testid="drawing-measurement-copy" onClick={event => void copy(event.currentTarget)}>{t('copy')}</button>
    {state?.copied && <span className="drawing-help" role="status">{t('copied')}</span>}
    {state && !state.copied && <label><span>{t('copyManually')}</span><textarea ref={fallback} readOnly value={report} rows={5}/></label>}
  </div>;
}

export function SelectionMeasurementDetails({ settings }: { settings: CadSettings | null }) {
  const editor = useEditor(), t = useMeasurementReadoutText(), workbench = useWorkbenchText(), { label: cad } = useCadText();
  const length = useValue('Selected artwork length', () => readSelectionLengthMeasurement(editor), [editor]);
  const area = useValue('Selected artwork area', () => measureCadSelectionArea(editor, settings), [editor, settings]);
  const bounds = useValue('Selected artwork dimensions', () => getCadSelectionPageBounds(editor), [editor]);
  const subject = useValue('Measured object name', () => {
    const shape = editor.getOnlySelectedShape();
    return shape ? drawingObjectAlias(shape) : '';
  }, [editor]);
  const selected = length.measured + length.omitted;
  if (!selected) return null;

  const precision = settings?.precision ?? 2, unit = settings?.unit ?? 'px';
  const factor = settings ? canvasLengthToUnit(1, settings) : 1;
  const distance = (size: number, approximate = false) => formatMeasurementLength(size, settings, approximate);
  const rows: MeasurementRow[] = [];
  const add = (id: string, label: string, value: string, hint?: string) => rows.push({ id, label, value, hint });
  if (length.closed) add('perimeter', t('perimeter'), distance(length.perimeter, length.perimeterApproximate), t('perimeterHelp'));
  if (length.open) add('openLength', t('openLength'), distance(length.openLength, length.openLengthApproximate));
  if (length.open && length.closed) add('totalLength', t('totalLength'), distance(length.length, length.approximate));
  if (area.measured) {
    const value = `${area.approximate ? '≈ ' : ''}${(area.area * factor * factor).toFixed(precision)} ${unit}²`;
    add('area', t(area.measured > 1 ? 'summedArea' : 'area'), value, t('areaHelp'));
  } else if (length.closed && area.omitted) {
    add('area', t('area'), t('measurementUnavailable'));
  }
  if (bounds) {
    add('width', workbench('width'), distance(bounds.w));
    add('height', workbench('height'), distance(bounds.h));
  }
  if (length.closed) add('closed', workbench('closedPaths'), String(length.closed));
  if (length.open) add('open', workbench('openPaths'), String(length.open));
  if (length.radius !== undefined) {
    add('radius', workbench('radius'), distance(length.radius));
    add('diameter', workbench('diameter'), distance(2 * length.radius));
  }
  if (length.sweep !== undefined) add('sweep', workbench('sweep'), `${length.sweep.toFixed(precision)}°`);
  if (length.bearing !== undefined) add('bearing', cad('measurementBearing'), `${length.bearing.toFixed(precision)}°`);
  if (length.cornerAngle !== undefined) add('cornerAngle', cad('measurementCornerAngle'), `${length.cornerAngle.toFixed(precision)}°`);
  add('measured', t('measuredObjects'), String(length.measured));
  if (length.omitted) add('omitted', t('omittedObjects'), String(length.omitted));
  if (area.omitted && area.omitted !== length.omitted) add('areaOmitted', t('areaOmitted'), String(area.omitted));
  const notice = length.omitted && !length.measured && !area.measured ? t('measurementUnavailable')
    : length.omitted || area.omitted ? t('partial') : '';
  const heading = [t('report'), subject, notice].filter(Boolean).join(' · ');
  const report = [heading, ...rows.map(row => `${row.label}\t${row.value}`)].join('\n');

  return <section data-testid="drawing-selection-measurements" aria-label={t('report')}>
    {notice && <p className="drawing-help">{notice}</p>}
    <dl className="drawing-cad-values">{rows.map(row => <React.Fragment key={row.id}>
      <dt title={row.hint}>{row.label}</dt><dd data-testid={`drawing-measurement-${row.id}`}>{row.value}</dd>
    </React.Fragment>)}</dl>
    <CopyMeasurementReport report={report}/>
  </section>;
}
