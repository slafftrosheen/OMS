const labels = {
  en: {
    heading: 'Attachments', type: 'Attachment type', all: 'All', photo: 'Photos', damage_report: 'Damage reports',
    quality_check: 'Quality checks', progress: 'Progress', rework_doc: 'Rework documents',
    loading: 'Loading attachments…', failed: 'Could not load attachments.', empty: 'No attachments found.',
    retry: 'Retry', view: 'View', remove: 'Delete attachment', confirmDelete: 'Permanently delete this attachment?',
    deleteFailed: 'Could not delete the attachment.', pages: 'Attachment pages', previousPage: 'Previous page',
    nextPage: 'Next page', previous: 'Previous attachment', next: 'Next attachment', close: 'Close', download: 'Download'
  },
  lv: {
    heading: 'Pielikumi', type: 'Pielikuma veids', all: 'Visi', photo: 'Fotoattēli', damage_report: 'Bojājumu ziņojumi',
    quality_check: 'Kvalitātes pārbaudes', progress: 'Darba gaita', rework_doc: 'Pārstrādes dokumenti',
    loading: 'Ielādē pielikumus…', failed: 'Neizdevās ielādēt pielikumus.', empty: 'Pielikumi nav atrasti.',
    retry: 'Mēģināt vēlreiz', view: 'Skatīt', remove: 'Dzēst pielikumu', confirmDelete: 'Neatgriezeniski dzēst šo pielikumu?',
    deleteFailed: 'Neizdevās dzēst pielikumu.', pages: 'Pielikumu lapas', previousPage: 'Iepriekšējā lapa',
    nextPage: 'Nākamā lapa', previous: 'Iepriekšējais pielikums', next: 'Nākamais pielikums', close: 'Aizvērt', download: 'Lejupielādēt'
  },
  ru: {
    heading: 'Вложения', type: 'Тип вложения', all: 'Все', photo: 'Фотографии', damage_report: 'Отчёты о повреждениях',
    quality_check: 'Проверки качества', progress: 'Ход работ', rework_doc: 'Документы по доработке',
    loading: 'Загрузка вложений…', failed: 'Не удалось загрузить вложения.', empty: 'Вложений нет.',
    retry: 'Повторить', view: 'Просмотреть', remove: 'Удалить вложение', confirmDelete: 'Удалить это вложение без возможности восстановления?',
    deleteFailed: 'Не удалось удалить вложение.', pages: 'Страницы вложений', previousPage: 'Предыдущая страница',
    nextPage: 'Следующая страница', previous: 'Предыдущее вложение', next: 'Следующее вложение', close: 'Закрыть', download: 'Скачать'
  }
};

export function stationGalleryCopy(locale?: string | null) {
  const language = locale?.split('-')[0]?.toLowerCase();
  return language === 'lv' || language === 'ru' ? labels[language] : labels.en;
}
