import { useSyncExternalStore } from 'react';
import { locale } from 'svelte-i18n';
import { get } from 'svelte/store';

const en = {
  title: 'Swap positions', axis: 'Exchange', both: 'Both axes', x: 'Horizontal only', y: 'Vertical only',
  selection: 'Select two objects or groups. Each group moves as one object.',
  help: 'Exchange the same reference point on both bounding boxes. Size, rotation and stacking order stay unchanged.',
  preview: 'Preview swap', apply: 'Swap positions', before: 'Before', after: 'After',
  coincident: 'The chosen positions already match. Change the reference point or axis.',
  bounds: 'A new position would exceed the drawing limits.',
  protected: 'Choose editable artwork without locks, clips, frames or bindings.',
  busy: 'Finish the current edit before exchanging positions.',
  stale: 'The drawing or settings changed. Preview the swap again.',
  failed: 'Could not swap positions.', done: 'Positions exchanged.'
};
const lv: typeof en = {
  title: 'Mainīt vietām', axis: 'Mainīt vietām', both: 'Abās asīs', x: 'Tikai horizontāli', y: 'Tikai vertikāli',
  selection: 'Atlasiet divus objektus vai grupas. Katra grupa pārvietojas kā viens objekts.',
  help: 'Mainiet vietām atbilstošos atskaites punktus abos ierobežojošajos taisnstūros. Izmērs, pagrieziens un objektu secība nemainās.',
  preview: 'Priekšskatīt maiņu', apply: 'Mainīt vietām', before: 'Pirms', after: 'Pēc',
  coincident: 'Pozīcijas jau sakrīt. Mainiet atskaites punktu vai asi.',
  bounds: 'Jaunā pozīcija pārsniegtu zīmējuma robežas.',
  protected: 'Izvēlieties rediģējamus objektus bez slēdzenēm, maskām, rāmjiem vai piesaistēm.',
  busy: 'Pirms vietu maiņas pabeidziet pašreizējo darbību.',
  stale: 'Zīmējums vai iestatījumi mainījās. Atkārtojiet priekšskatījumu.',
  failed: 'Neizdevās mainīt vietām.', done: 'Objekti samainīti vietām.'
};
const ru: typeof en = {
  title: 'Поменять местами', axis: 'Обмен', both: 'По обеим осям', x: 'Только по горизонтали', y: 'Только по вертикали',
  selection: 'Выберите два объекта или группы. Каждая группа перемещается целиком.',
  help: 'Поменяйте местами одноимённые опорные точки габаритных рамок. Размер, угол поворота и порядок наложения сохраняются.',
  preview: 'Предпросмотр обмена', apply: 'Поменять местами', before: 'До', after: 'После',
  coincident: 'Координаты уже совпадают. Измените опорную точку или ось.',
  bounds: 'Новая позиция выйдет за пределы чертежа.',
  protected: 'Выберите доступные для правки объекты без блокировок, масок, рамок и привязок.',
  busy: 'Завершите текущее действие перед обменом.',
  stale: 'Чертёж или параметры изменились. Повторите предпросмотр.',
  failed: 'Не удалось поменять объекты местами.', done: 'Объекты поменялись местами.'
};
const subscribe = (notify: () => void) => locale.subscribe(() => notify());
export function useSwapText() {
  const language = useSyncExternalStore(subscribe, () => get(locale), () => get(locale));
  if (typeof language !== 'string') return en;
  return language.startsWith('lv') ? lv : language.startsWith('ru') ? ru : en;
}
