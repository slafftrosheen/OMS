import { useSyncExternalStore } from 'react';
import { get } from 'svelte/store';
import { locale } from 'svelte-i18n';

const en = {
  perimeter: 'Perimeter', openLength: 'Open path length', totalLength: 'Total path length',
  partial: 'Partial', measurementUnavailable: 'Measurement unavailable', showMeasurements: 'Show selection measurements',
  area: 'Enclosed area', summedArea: 'Sum of enclosed areas', measuredObjects: 'Measured objects', omittedObjects: 'Omitted objects',
  areaOmitted: 'Objects omitted from area', report: 'Selection measurements', copy: 'Copy measurements',
  copied: 'Measurements copied', copyManually: 'Select and copy the measurements',
  perimeterHelp: 'Includes every closed contour, including holes.',
  areaHelp: 'Sums enclosed area per object. Holes follow the fill rule. Overlapping objects count separately.',
};
export type MeasurementReadoutKey = keyof typeof en;
const lv: Record<MeasurementReadoutKey, string> = {
  perimeter: 'Perimetrs', openLength: 'Atvērto līniju garums', totalLength: 'Kopējais līniju garums',
  partial: 'Daļējs', measurementUnavailable: 'Mērījums nav pieejams', showMeasurements: 'Rādīt atlases mērījumus',
  area: 'Ietvertais laukums', summedArea: 'Ietverto laukumu summa', measuredObjects: 'Izmērītie objekti', omittedObjects: 'Izlaistie objekti',
  areaOmitted: 'Laukuma aprēķinā izlaistie objekti', report: 'Atlases mērījumi', copy: 'Kopēt mērījumus',
  copied: 'Mērījumi nokopēti', copyManually: 'Atlasiet un kopējiet mērījumus',
  perimeterHelp: 'Ietver visas slēgtās kontūras, arī caurumus.',
  areaHelp: 'Summē katra objekta ietverto laukumu. Caurumus nosaka aizpildīšanas kārtula. Objekti, kas pārklājas, tiek skaitīti atsevišķi.',
};
const ru: Record<MeasurementReadoutKey, string> = {
  perimeter: 'Периметр', openLength: 'Длина открытых контуров', totalLength: 'Общая длина контуров',
  partial: 'Частично', measurementUnavailable: 'Измерение недоступно', showMeasurements: 'Показать измерения выделения',
  area: 'Площадь контуров', summedArea: 'Сумма площадей контуров', measuredObjects: 'Измерено объектов', omittedObjects: 'Пропущено объектов',
  areaOmitted: 'Пропущено при расчёте площади', report: 'Измерения выделения', copy: 'Копировать измерения',
  copied: 'Измерения скопированы', copyManually: 'Выделите и скопируйте измерения',
  perimeterHelp: 'Учитываются все замкнутые контуры, включая отверстия.',
  areaHelp: 'Площадь суммируется по объектам. Отверстия учитываются по правилу заливки. Перекрывающиеся объекты считаются отдельно.',
};

const subscribe = (notify: () => void) => locale.subscribe(notify);

export function useMeasurementReadoutText(): (key: MeasurementReadoutKey) => string {
  const language = useSyncExternalStore(subscribe, () => get(locale), () => 'en');
  const words = language?.startsWith('lv') ? lv : language?.startsWith('ru') ? ru : en;
  return key => words[key];
}
