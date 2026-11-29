import { useSyncExternalStore } from 'react';
import { get } from 'svelte/store';
import { locale } from 'svelte-i18n';

const en = {
  overprint: 'Overprint underlying inks', overprintHelp: 'For a white or varnish plate, place its spot shape above the artwork and overprint it to preserve the colours below.',
  title: 'Print inks', channel: 'Apply ink to', fill: 'Fill', stroke: 'Outline', model: 'Ink model',
  process: 'Process CMYK', spot: 'Spot colour', name: 'Plate name', tint: 'Tint (%)',
  c: 'Cyan (%)', m: 'Magenta (%)', y: 'Yellow (%)', k: 'Black (%)', alternate: 'Spot alternate CMYK',
  stock: 'Document spot inks', custom: 'Custom spot', preview: 'Screen preview', apply: 'Apply ink',
  clear: 'Use RGB colour', applied: 'Print ink updated.', unavailable: 'Select editable CAD artwork. Fills require closed contours.',
  conflict: 'This plate name already has a different alternate colour. Choose the existing spot or give this plate another name.',
  invalidName: 'Enter a name for the spot plate. Process and registration plate names are reserved.',
  mixed: 'Selected objects have different inks.', rgb: 'Current colour uses RGB.',
};
type Copy = typeof en;
const ru: Copy = {
  overprint: 'Печатать поверх нижних красок', overprintHelp: 'Для белил или лака поместите плашечный объект над рисунком и включите наложение, чтобы сохранить краски под ним.',
  title: 'Печатные краски', channel: 'Применить краску к', fill: 'Заливке', stroke: 'Абрису', model: 'Тип краски',
  process: 'Триадная CMYK', spot: 'Плашечная краска', name: 'Название печатной формы', tint: 'Тон (%)',
  c: 'Голубая (%)', m: 'Пурпурная (%)', y: 'Жёлтая (%)', k: 'Чёрная (%)', alternate: 'Эквивалент плашечной краски в CMYK',
  stock: 'Плашечные краски документа', custom: 'Своя краска', preview: 'Экранная проба', apply: 'Применить краску',
  clear: 'Использовать цвет RGB', applied: 'Печатная краска обновлена.', unavailable: 'Выберите редактируемые CAD-объекты. Для заливки нужны замкнутые контуры.',
  conflict: 'Это название уже связано с другим оттенком. Выберите существующую краску или задайте новое название.',
  invalidName: 'Введите название плашечной краски. Названия триадных красок и приводки зарезервированы.',
  mixed: 'У выбранных объектов разные краски.', rgb: 'Текущий цвет задан в RGB.',
};
const lv: Copy = {
  overprint: 'Pārdrukāt apakšējās krāsas', overprintHelp: 'Baltās krāsas vai lakas platei novietojiet speciālkrāsas objektu virs zīmējuma un ieslēdziet pārdruku, lai saglabātu apakšējās krāsas.',
  title: 'Drukas krāsas', channel: 'Lietot krāsu', fill: 'Aizpildījumam', stroke: 'Kontūrai', model: 'Krāsas modelis',
  process: 'Proceskrāsa CMYK', spot: 'Speciālkrāsa', name: 'Plates nosaukums', tint: 'Tonis (%)',
  c: 'Ciāna (%)', m: 'Madženta (%)', y: 'Dzeltena (%)', k: 'Melna (%)', alternate: 'Speciālkrāsas CMYK ekvivalents',
  stock: 'Dokumenta speciālkrāsas', custom: 'Pielāgota krāsa', preview: 'Ekrāna priekšskatījums', apply: 'Lietot drukas krāsu',
  clear: 'Izmantot RGB krāsu', applied: 'Drukas krāsa atjaunināta.', unavailable: 'Atlasiet rediģējamus CAD objektus. Aizpildījumam nepieciešamas slēgtas kontūras.',
  conflict: 'Šīs plates nosaukumam jau ir cits krāsas ekvivalents. Izvēlieties esošo speciālkrāsu vai citu plates nosaukumu.',
  invalidName: 'Ievadiet speciālkrāsas plates nosaukumu. Proceskrāsu un savietojuma nosaukumi ir rezervēti.',
  mixed: 'Atlasītajiem objektiem ir dažādas drukas krāsas.', rgb: 'Pašreizējā krāsa ir norādīta RGB.',
};
const subscribe = (notify: () => void) => locale.subscribe(() => notify());
export function usePrintInkText() {
  const lang = useSyncExternalStore(subscribe, () => get(locale), () => get(locale));
  return lang?.startsWith('ru') ? ru : lang?.startsWith('lv') ? lv : en;
}
