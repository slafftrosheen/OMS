import { useSyncExternalStore } from 'react';
import { locale } from 'svelte-i18n';
import { get } from 'svelte/store';

const en = {
  title: 'Join curves in batch', tolerance: 'Maximum gap (mm)', mode: 'Connection',
  bridge: 'Add straight bridges', merge: 'Merge at midpoint', close: 'Close matching loops',
  help: 'Select paths on one production layer. Each endpoint can have only one match. Closed contours and isolated objects are kept.',
  preview: 'Preview joins', apply: 'Join curves', joints: 'Joins', gap: 'Largest gap (mm)', closed: 'Closed contours',
  open: 'Open contours', unmatched: 'Unmatched paths', replace: 'Sources replaced by one curve',
  retainedClosed: 'Existing closed contours kept',
  arc: 'Arcs become Béziers at 0.005 mm tolerance.', paint: 'The result uses the first matched object’s appearance.',
  mergeHelp: 'Merging moves each endpoint by half the gap. This can change the curve near the join.',
  stale: 'The drawing or settings changed. Preview again.', done: 'Curves joined.',
  toleranceError: 'Enter a gap from 0.001 to 1 mm.', noMatch: 'No matching endpoints within this gap.',
  ambiguous: 'An endpoint has multiple matches. Reduce the gap or narrow the selection.',
  incompatible: 'Use the same production layer and fill rule for all matched paths.',
  limit: 'Select up to 200 objects, 512 paths and 4096 nodes.',
  blocked: 'Select editable open paths, curves or arcs on the same level without bindings, clips or image and gradient fills.',
  degenerate: 'This would collapse a closed contour. Check for duplicate lines.',
  failed: 'Could not join the curves. Check editing permissions and document size.'
};
type Labels = Record<keyof typeof en, string>;
const lv: Labels = {
  title: 'Vairāku līkņu savienošana', tolerance: 'Maksimālā atstarpe (mm)', mode: 'Savienojums',
  bridge: 'Pievienot taisnus posmus', merge: 'Apvienot viduspunktā', close: 'Aizvērt atbilstošās cilpas',
  help: 'Atlasiet ceļus vienā ražošanas slānī. Katram galapunktam drīkst būt tikai viena atbilstība. Slēgtās kontūras un atsevišķie objekti tiek saglabāti.',
  preview: 'Priekšskatīt savienojumus', apply: 'Savienot līknes', joints: 'Savienojumi', gap: 'Lielākā atstarpe (mm)',
  closed: 'Slēgtas kontūras', open: 'Atvērtas kontūras', unmatched: 'Ceļi bez atbilstības', replace: 'Ar vienu līkni aizstātie objekti',
  retainedClosed: 'Saglabātās esošās slēgtās kontūras',
  arc: 'Loki tiek pārveidoti par Bezjē līknēm ar 0,005 mm pielaidi.', paint: 'Rezultātam tiek izmantots pirmā savienotā objekta noformējums.',
  mergeHelp: 'Katrs galapunkts pārvietojas par pusi atstarpes. Līkne savienojuma tuvumā var mainīties.',
  stale: 'Zīmējums vai iestatījumi mainījās. Atkārtojiet priekšskatījumu.', done: 'Līknes savienotas.',
  toleranceError: 'Ievadiet atstarpi no 0,001 līdz 1 mm.', noMatch: 'Šajā attālumā nav atbilstošu galapunktu.',
  ambiguous: 'Galapunktam ir vairākas atbilstības. Samaziniet atstarpi vai atlasiet mazāk ceļu.',
  incompatible: 'Savienojamiem ceļiem jābūt vienā ražošanas slānī ar vienādu aizpildījuma principu.',
  limit: 'Atlasiet līdz 200 objektiem, 512 ceļiem un 4096 mezgliem.',
  blocked: 'Atlasiet rediģējamus atvērtus ceļus, līknes vai lokus vienā līmenī bez piesaistēm, maskām, attēlu vai gradientu aizpildījuma.',
  degenerate: 'Slēgtā kontūra izzustu. Pārbaudiet, vai līnijas nedublējas.',
  failed: 'Līknes neizdevās savienot. Pārbaudiet rediģēšanas tiesības un dokumenta izmēru.'
};
const ru: Labels = {
  title: 'Групповое соединение кривых', tolerance: 'Максимальный зазор (мм)', mode: 'Соединение',
  bridge: 'Добавить прямые отрезки', merge: 'Объединить в средней точке', close: 'Замыкать совпадающие концы',
  help: 'Выберите пути на одном производственном слое. У каждого конца может быть только одна пара. Замкнутые контуры и отдельные объекты сохраняются.',
  preview: 'Проверить соединения', apply: 'Соединить кривые', joints: 'Соединения', gap: 'Наибольший зазор (мм)',
  closed: 'Замкнутые контуры', open: 'Открытые контуры', unmatched: 'Пути без пары', replace: 'Объекты для замены одной кривой',
  retainedClosed: 'Сохранённые замкнутые контуры',
  arc: 'Дуги станут кривыми Безье с допуском 0,005 мм.', paint: 'Результат получит оформление первого соединяемого объекта.',
  mergeHelp: 'Каждый конец сместится на половину зазора. Форма кривой вблизи стыка может измениться.',
  stale: 'Чертёж или настройки изменились. Повторите проверку.', done: 'Кривые соединены.',
  toleranceError: 'Введите зазор от 0,001 до 1 мм.', noMatch: 'В пределах допуска нет пар концов.',
  ambiguous: 'У одного конца несколько возможных пар. Уменьшите зазор или выберите меньше путей.',
  incompatible: 'Пути должны принадлежать одному производственному слою и иметь одинаковое правило заливки.',
  limit: 'Выберите до 200 объектов, 512 путей и 4096 узлов.',
  blocked: 'Выберите доступные для правки открытые пути, кривые или дуги на одном уровне без связей, масок, растровой или градиентной заливки.',
  degenerate: 'Замкнутый контур выродится. Проверьте, нет ли дубликатов линий.',
  failed: 'Не удалось соединить кривые. Проверьте права на редактирование и размер документа.'
};
const subscribe = (notify: () => void) => locale.subscribe(() => notify());
export function useBatchJoinText() {
  const language = useSyncExternalStore(subscribe, () => get(locale), () => get(locale));
  return language?.startsWith('ru') ? ru : language?.startsWith('lv') ? lv : en;
}
