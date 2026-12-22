import { useSyncExternalStore } from 'react';
import { locale } from 'svelte-i18n';
import { get } from 'svelte/store';
const en = {
  openMatches: '{count} selected · At least one open contour per object', closedMatches: '{count} selected · All contours closed',
  title: 'Select Same', criteria: 'Match every checked property', type: 'Object type',
  fill: 'Fill', outline: 'Outline', opacity: 'Object opacity',
  fillColor: 'Fill colour', outlineColor: 'Outline colour', outlineWidth: 'Outline width', layer: 'Production layer', includeReference: 'Include reference in matches', subtract: 'Remove matches', intersect: 'Keep only matches',
  hint: 'Select one reference object with the Pick tool, choose properties and preview matches on this page.',
  preview: 'Preview matches', matches: '{count} matches among {total} objects inspected.',
  reviewHint: 'The reference stays fixed. You can now select other objects. Each button shows the resulting selection size.',
  replace: 'Select matches', add: 'Add to selection', selected: '{count} objects selected.',
  sourceRequired: 'Select one drawing object, CAD curve or image as the reference.',
  fieldsRequired: 'Choose at least one property.', unsupported: 'Choose properties available on the reference. Fill colour requires a visible, single colour. Outline colour and width require a visible outline.',
  pickRequired: 'Finish the drawing gesture and switch to the Pick tool first.',
  changed: 'The drawing or matching criteria changed. Preview again.', noMatches: 'No eligible objects match.',
  failed: 'Selection could not be changed.',
  limits: 'Searches artwork and group members on this page. Skips forms, file cards and frames. Native and CAD colours stay separate. Print ink values and hairlines are exact. Layer and opacity belong to each object. Locked matches can be selected. Artwork stays unchanged.'
};
type Key = keyof typeof en;
const ru: Record<Key, string> = {
  openMatches: 'Выбрано объектов: {count} · В каждом есть незамкнутый контур', closedMatches: 'Выбрано объектов: {count} · Все контуры замкнуты',
  title: 'Выбрать подобные', criteria: 'Совпадение всех отмеченных свойств', type: 'Тип объекта',
  fill: 'Заливка', outline: 'Контур', opacity: 'Непрозрачность объекта',
  fillColor: 'Цвет заливки', outlineColor: 'Цвет контура', outlineWidth: 'Толщина контура', layer: 'Производственный слой', includeReference: 'Включить образец в совпадения', subtract: 'Исключить совпадения', intersect: 'Оставить только совпадения',
  hint: 'Выберите один образец инструментом выбора, отметьте свойства и просмотрите совпадения на этой странице.',
  preview: 'Найти совпадения', matches: 'Совпадений {count} из {total} проверенных объектов.',
  reviewHint: 'Образец запомнен. Можно выделить другие объекты. Число на кнопке показывает, сколько объектов останется в выделении.',
  replace: 'Выбрать совпадения', add: 'Добавить к выделению', selected: 'Выбрано объектов: {count}.',
  sourceRequired: 'Выберите один объект рисунка, кривую CAD или изображение как образец.',
  fieldsRequired: 'Выберите хотя бы одно свойство.', unsupported: 'Выберите доступные свойства образца. Для цвета заливки нужна видимая одноцветная заливка. Для цвета и толщины контура нужен видимый контур.',
  pickRequired: 'Завершите рисование и включите инструмент выбора.',
  changed: 'Рисунок или условия изменились. Повторите поиск.', noMatches: 'Подходящих объектов нет.',
  failed: 'Не удалось изменить выделение.',
  limits: 'Поиск на текущей странице включает элементы групп, кроме форм, карточек файлов и рамок. Обычные цвета и цвета CAD сравниваются отдельно. Учитываются точные значения красок и сверхтонкий контур. Слой и непрозрачность берутся у самого объекта. Заблокированные объекты можно выделить. Рисунок не изменяется.'
};
const lv: Record<Key, string> = {
  openMatches: 'Atlasīti {count} · Katrā objektā ir atvērta kontūra', closedMatches: 'Atlasīti {count} · Visas kontūras slēgtas',
  title: 'Atlasīt līdzīgos', criteria: 'Jāsakrīt visām atzīmētajām īpašībām', type: 'Objekta tips',
  fill: 'Aizpildījums', outline: 'Kontūra', opacity: 'Objekta necaurspīdīgums',
  fillColor: 'Aizpildījuma krāsa', outlineColor: 'Kontūras krāsa', outlineWidth: 'Kontūras biezums', layer: 'Ražošanas slānis', includeReference: 'Iekļaut paraugu sakritībās', subtract: 'Noņemt sakritības', intersect: 'Atstāt tikai sakritības',
  hint: 'Ar atlases rīku atlasiet vienu parauga objektu, izvēlieties īpašības un priekšskatiet sakritības šajā lapā.',
  preview: 'Priekšskatīt sakritības', matches: 'Sakritību skaits {count} no {total} pārbaudītajiem objektiem.',
  reviewHint: 'Paraugs ir saglabāts. Tagad var atlasīt citus objektus. Skaitlis uz pogas rāda, cik objektu būs atlasīti pēc darbības.',
  replace: 'Atlasīt sakritības', add: 'Pievienot atlasei', selected: 'Atlasīti {count} objekti.',
  sourceRequired: 'Atlasiet vienu zīmējuma objektu, CAD līkni vai attēlu kā paraugu.',
  fieldsRequired: 'Izvēlieties vismaz vienu īpašību.', unsupported: 'Izvēlieties paraugam pieejamās īpašības. Aizpildījuma krāsai vajadzīgs redzams vienkrāsains aizpildījums. Kontūras krāsai un biezumam vajadzīga redzama kontūra.',
  pickRequired: 'Pabeidziet zīmēšanu un pārslēdzieties uz atlases rīku.',
  changed: 'Zīmējums vai nosacījumi ir mainīti. Atkārtojiet priekšskatījumu.', noMatches: 'Nav atbilstošu objektu.',
  failed: 'Atlasi neizdevās mainīt.',
  limits: 'Meklē šīs lapas objektos un grupu elementos, izlaižot veidlapas, failu kartītes un rāmjus. Parastās un CAD krāsas salīdzina atsevišķi. Precīzi salīdzina drukas krāsas un matlīnijas. Slāni un necaurspīdīgumu nosaka katram objektam. Bloķētus objektus var atlasīt. Zīmējums netiek mainīts.'
};
const subscribe = (notify: () => void) => locale.subscribe(() => notify());
export function useSelectSameText() {
  const language = useSyncExternalStore(subscribe, () => get(locale), () => get(locale));
  const copy = language?.startsWith('ru') ? ru : language?.startsWith('lv') ? lv : en;
  return (key: Key) => copy[key];
}
