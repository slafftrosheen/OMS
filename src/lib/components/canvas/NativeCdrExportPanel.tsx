import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useEditor } from '@tldraw/tldraw';
import { get } from 'svelte/store';
import { locale } from 'svelte-i18n';
import { prepareNativeCdrExport } from './cad-cdr-export';
import { cadRevision } from './cad-plans';
import type { CadSettings } from './cad-settings';
import { useVectorText } from './cad-vector-copy';
import { ProductionSaveButton } from './ProductionSaveButton';

const en = {
  title: 'Export editable CDR', help: 'Writes CorelDRAW 6 curves with solid fills and outlines. The whole drawing uses its stock size. A selection gets a sheet fitted to its artwork.',
  sheet: 'Sheet (mm)', download: 'Download edited CDR', empty: 'No compatible vector objects in this export.',
  object: 'Unsupported object or geometry. Convert text to curves first.',
  clipped: 'The clip cuts into the artwork.', appearance: 'This appearance requires a different export format.',
  winding: 'The filled region could not be preserved with the CDR fill rule.', spot: 'Use the press PDF to retain this spot ink.',
};
const lv: Record<keyof typeof en, string> = {
  title: 'Eksportēt rediģējamu CDR', help: 'Saglabā CorelDRAW 6 līknes ar vienkrāsainu aizpildījumu un kontūrām. Visam zīmējumam saglabā lapas izmēru. Atlasei lapas izmēru pielāgo objektiem.',
  sheet: 'Lapa (mm)', download: 'Lejupielādēt rediģēto CDR', empty: 'Eksportēšanai nav saderīgu vektoru objektu.',
  object: 'Neatbalstīts objekts vai ģeometrija. Vispirms pārveidojiet tekstu par līknēm.',
  clipped: 'Apgriešana skar zīmējumu.', appearance: 'Šim noformējumam vajadzīgs cits eksporta formāts.',
  winding: 'Aizpildījumu nevarēja saglabāt ar CDR aizpildīšanas kārtulu.', spot: 'Papildkrāsas saglabāšanai izmantojiet drukas PDF.',
};
const ru: Record<keyof typeof en, string> = {
  title: 'Экспорт редактируемого CDR', help: 'Сохраняет кривые CorelDRAW 6 со сплошными заливками и обводками. Для всего чертежа сохраняется размер листа, для выделения лист подбирается по размеру объектов.',
  sheet: 'Лист (мм)', download: 'Скачать изменённый CDR', empty: 'В выбранной области нет совместимых векторных объектов.',
  object: 'Неподдерживаемая геометрия или тип объекта. Сначала преобразуйте текст в кривые.',
  clipped: 'Маска обрезает часть объекта.', appearance: 'Для такого оформления нужен другой формат экспорта.',
  winding: 'Область заливки не удалось сохранить с правилом заполнения CDR.', spot: 'Для сохранения плашечной краски используйте печатный PDF.',
};
const subscribe = (changed: () => void) => locale.subscribe(changed);
type Review = ReturnType<typeof prepareNativeCdrExport>;

export function NativeCdrExportPanel({ settings, revision, focus }: {
  settings: CadSettings | null; revision: string; focus?: number;
}) {
  const editor = useEditor(), t = useVectorText();
  const language = useSyncExternalStore(subscribe, () => get(locale), () => 'en');
  const copy = language?.startsWith('ru') ? ru : language?.startsWith('lv') ? lv : en;
  const [scope, setScope] = useState<'all' | 'selected'>('selected');
  const [review, setReview] = useState<Review>(), [ack, setAck] = useState(false), [failed, setFailed] = useState(false);
  const section = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (focus === undefined || !section.current) return;
    setScope(editor.getSelectedShapeIds().length ? 'selected' : 'all');
    setAck(false); setFailed(false); setReview(undefined);
    section.current.open = true;
    section.current.querySelector('summary')?.focus();
    section.current.scrollIntoView?.({ block: 'nearest' });
  }, [focus, editor]);
  const stale = !!review && review.revision !== revision;
  const ready = !!review?.bytes && !stale && (!review.omitted.length || ack);
  const makeFile = () => {
    if (!ready || !review?.bytes || review.revision !== cadRevision(editor)) throw new Error('changed');
    return new Blob([new Uint8Array(review.bytes)], { type: 'application/vnd.corel-draw' });
  };
  return <details ref={section} className="drawing-cad-section" data-testid="native-cdr-export">
    <summary>{copy.title}</summary>
    <p className="drawing-help">{copy.help}</p>
    <div className="drawing-cad-fields">
      <label className="drawing-cad-field"><span>{t('scope')}</span><select value={scope} onChange={event => {
        setScope(event.target.value as typeof scope); setReview(undefined); setAck(false); setFailed(false);
      }}><option value="selected">{t('selected')}</option><option value="all">{t('all')}</option></select></label>
      <button type="button" disabled={!settings} onClick={() => {
        setAck(false); setFailed(false);
        try { setReview(prepareNativeCdrExport(editor, settings!, scope)); }
        catch { setReview(undefined); setFailed(true); }
      }}>{t('preview')}</button>
    </div>
    {failed && <p role="alert">{t('failed')}</p>}
    {review && <div className="drawing-cad-report">
      <p>{t('paths')} · {review.count}</p>
      {review.count > 0 ? <p>{copy.sheet} · {Number(review.widthMm.toFixed(4))} × {Number(review.heightMm.toFixed(4))}</p>
        : <p role="status">{copy.empty}</p>}
      {!!review.omitted.length && <><ul>{review.omitted.map(({ name, reason }, i) =>
        <li key={i}>{name} — {copy[reason]}</li>)}</ul>
        <label className="drawing-vector-check"><input type="checkbox" checked={ack} onChange={event => setAck(event.target.checked)}/>{t('omissions')}</label></>}
      {stale && <p role="status">{t('stale')}</p>}
      <button type="button" disabled={!ready} onClick={() => {
        try {
          const url = URL.createObjectURL(makeFile()), a = document.createElement('a');
          a.href = url; a.download = 'OMS-drawing.cdr'; a.click();
          setTimeout(() => URL.revokeObjectURL(url), 30000);
        } catch { setFailed(true); }
      }}>{copy.download}</button>
      <ProductionSaveButton extension="cdr" source={review} disabled={!ready} createFile={makeFile}/>
    </div>}
  </details>;
}
