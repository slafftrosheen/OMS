import { useSyncExternalStore } from 'react';
import { locale } from 'svelte-i18n';
import { get } from 'svelte/store';

const en = {
  title: 'Replace colour', scope: 'Search in', page: 'Current page', selection: 'Selection',
  source: 'Find colour', target: 'Replace with', hex: 'Replacement RGB hex code', filter: 'Filter by hex code',
  channels: 'Match exact RGB in', fill: 'Solid fills', outline: 'Outlines', stops: 'Gradient stops',
  limits: 'Searches editable CAD objects and group members. Skips print inks, image fills, clipped artwork, frames and forms.',
  noColours: 'No editable RGB colours in this scope.', same: 'Choose a different replacement colour.',
  invalid: 'Enter a colour in #RRGGBB format.', fields: 'Choose at least one property.',
  review: 'Preview matches', objects: 'Objects to change', apply: 'Replace all', empty: 'No matches in the checked properties.',
  stale: 'The drawing or settings changed. Preview again.', done: 'Objects updated',
  failed: 'No changes saved. Check editing permissions and document size, then preview again.'
};
type Text = Record<keyof typeof en, string>;

const lv: Text = {
  title: 'Aizstāt krāsu', scope: 'Meklēšanas apgabals', page: 'Pašreizējā lapa', selection: 'Atlase',
  source: 'Meklēt krāsu', target: 'Aizstāt ar', hex: 'Jaunās RGB krāsas heksadecimālais kods', filter: 'Filtrēt pēc krāsas koda',
  channels: 'Precīza RGB atbilstība', fill: 'Vienkrāsaini aizpildījumi', outline: 'Kontūras', stops: 'Gradienta punkti',
  limits: 'Meklē rediģējamos CAD objektos un grupu elementos. Izlaiž drukas krāsas, attēlu aizpildījumus, apgrieztus objektus, rāmjus un veidlapas.',
  noColours: 'Šajā apgabalā nav rediģējamu RGB krāsu.', same: 'Izvēlieties citu aizstāšanas krāsu.',
  invalid: 'Ievadiet krāsu formātā #RRGGBB.', fields: 'Izvēlieties vismaz vienu īpašību.',
  review: 'Priekšskatīt atbilstības', objects: 'Maināmie objekti', apply: 'Aizstāt visu', empty: 'Izvēlētajām īpašībām nav atbilstību.',
  stale: 'Zīmējums vai iestatījumi mainījās. Atkārtojiet priekšskatījumu.', done: 'Atjauninātie objekti',
  failed: 'Izmaiņas netika saglabātas. Pārbaudiet rediģēšanas tiesības un dokumenta lielumu, pēc tam atkārtojiet priekšskatījumu.'
};

const ru: Text = {
  title: 'Заменить цвет', scope: 'Область поиска', page: 'Текущая страница', selection: 'Выделение',
  source: 'Найти цвет', target: 'Заменить на', hex: 'Шестнадцатеричный код нового цвета RGB', filter: 'Фильтр по коду цвета',
  channels: 'Точное совпадение RGB', fill: 'Однотонные заливки', outline: 'Обводки', stops: 'Точки градиента',
  limits: 'Поиск по редактируемым объектам CAD и элементам групп. Исключены печатные краски, заливки изображением, обрезанные объекты, фреймы и формы.',
  noColours: 'В этой области нет доступных для замены цветов RGB.', same: 'Выберите другой цвет для замены.',
  invalid: 'Введите цвет в формате #RRGGBB.', fields: 'Выберите хотя бы одно свойство.',
  review: 'Проверить совпадения', objects: 'Объекты к изменению', apply: 'Заменить все', empty: 'Нет совпадений по выбранным свойствам.',
  stale: 'Рисунок или настройки изменились. Повторите проверку.', done: 'Изменено объектов',
  failed: 'Изменения не сохранены. Проверьте права на редактирование и размер документа, затем повторите проверку.'
};

const subscribe = (notify: () => void) => locale.subscribe(() => notify());
export function useReplaceColourText() {
  const language = useSyncExternalStore(subscribe, () => get(locale), () => get(locale));
  return language?.startsWith('ru') ? ru : language?.startsWith('lv') ? lv : en;
}
