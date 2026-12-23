<script lang="ts">
  import { locale } from 'svelte-i18n';
  import { filePreviewLabels } from './file-preview';
  import { openOfficePreview, type SheetPreview } from './office-preview';

  let { source, kind, name, download }: { source: File | string; kind: 'xlsx' | 'docx'; name: string; download: string } = $props();
  let doc = $state.raw<Awaited<ReturnType<typeof openOfficePreview>> | null>(null);
  let sheet = $state.raw<SheetPreview | null>(null);
  let selected = $state(0), failure = $state(''), sheetFailure = $state('');
  let rawNumbers = $state(false);
  const messages = {
    en: { sheet: 'Worksheet', values: 'Saved formula results', raw: 'Show stored numbers', word: 'Document text and tables', partial: 'Showing part of this file.', uncached: 'Some formulas have no saved value.', empty: 'No visible content.', limit: 'This content exceeds the preview size limit.', download: 'Download original' },
    ru: { sheet: 'Лист', values: 'Сохранённые результаты формул', raw: 'Показать исходные числа', word: 'Текст и таблицы документа', partial: 'Показана часть файла.', uncached: 'Для некоторых формул нет сохранённого результата.', empty: 'Нет видимого содержимого.', limit: 'Размер содержимого превышает лимит предпросмотра.', download: 'Скачать оригинал' },
    lv: { sheet: 'Darblapa', values: 'Saglabātie formulu rezultāti', raw: 'Rādīt sākotnējos skaitļus', word: 'Dokumenta teksts un tabulas', partial: 'Parādīta daļa faila.', uncached: 'Dažām formulām nav saglabātas vērtības.', empty: 'Nav redzama satura.', limit: 'Saturs pārsniedz priekšskatījuma izmēra ierobežojumu.', download: 'Lejupielādēt oriģinālu' }
  };
  const lang = $derived($locale?.split('-')[0].toLowerCase());
  const msg = $derived(messages[lang === 'ru' || lang === 'lv' ? lang : 'en']);
  const labels = $derived(filePreviewLabels($locale));
  $effect(() => {
    const controller = new AbortController();
    doc = null; failure = ''; selected = 0; rawNumbers = false;
    openOfficePreview(source, kind, controller.signal).then(result => {
      if (!controller.signal.aborted) doc = result;
    }).catch(error => { if (!controller.signal.aborted) failure = error?.message || 'format'; });
    return () => controller.abort();
  });
  $effect(() => {
    const active = doc, index = selected, controller = new AbortController();
    sheet = null; sheetFailure = '';
    if (active?.kind === 'xlsx') active.sheet(index, controller.signal, lang || 'en').then(result => {
      if (!controller.signal.aborted) sheet = result;
    }).catch(error => { if (!controller.signal.aborted) sheetFailure = error?.message || 'format'; });
    return () => controller.abort();
  });
</script>

<div class="office">
  <div class="bar">
    {#if doc?.kind === 'xlsx'}
      <label>{msg.sheet}
        <select bind:value={selected}>{#each doc.names as title, index}<option value={index}>{title}</option>{/each}</select>
      </label>
      <span>{msg.values}</span>
      {#if sheet?.rows.some(row => row.originals)}
        <label><input type="checkbox" bind:checked={rawNumbers} />{msg.raw}</label>
      {/if}
    {:else if doc?.kind === 'docx'}<span>{msg.word}</span>{/if}
    {#if download}<a href={download} download={name} target="_blank" rel="noopener noreferrer">{msg.download}</a>{/if}
  </div>
  {#if failure || sheetFailure}
    <p role="alert">{(failure || sheetFailure) === 'limit' ? msg.limit : labels.failed}</p>
  {:else if !doc || doc.kind === 'xlsx' && !sheet}
    <p role="status">{labels.loading}</p>
  {:else if doc.kind === 'xlsx' && sheet}
    {#if sheet.rows.length}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need focus here to scroll the preview.) -->
      <div class="scroll" role="region" aria-label={doc.names[selected]} tabindex="0">
        <table class="grid"><thead><tr><td></td>{#each sheet.columns as col}<th scope="col">{col}</th>{/each}</tr></thead>
          <tbody>{#each sheet.rows as row}<tr><th scope="row">{row.number}</th>{#each row.values as value, index}<td>{rawNumbers ? row.originals?.[index] ?? value : value}</td>{/each}</tr>{/each}</tbody>
        </table>
      </div>
    {:else}<p>{msg.empty}</p>{/if}
    {#if sheet.missingValues}<p role="status">{msg.uncached}</p>{/if}
    {#if sheet.partial}<p role="status">{msg.partial}</p>{/if}
  {:else if doc.kind === 'docx'}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need focus here to scroll the preview.) -->
    <div class="scroll" role="region" aria-label={name} tabindex="0">
      <article>
        {#each doc.blocks as block}
          {#if 'text' in block}<p>{block.text}</p>
          {:else}<table><tbody>{#each block.rows as row}<tr>{#each row as value}<td>{value}</td>{/each}</tr>{/each}</tbody></table>{/if}
        {:else}<p>{msg.empty}</p>{/each}
      </article>
    </div>
    {#if doc.partial}<p role="status">{msg.partial}</p>{/if}
  {/if}
</div>

<style>
  .office{min-width:0;text-align:start}
  .bar{display:flex;align-items:center;gap:.5rem 1rem;flex-wrap:wrap;padding:.5rem 0;color:var(--muted);font-size:.85rem}
  .bar label{display:flex;align-items:center;gap:.4rem;min-width:0}
  .bar select{max-width:16rem;color:var(--fg);background:var(--panel);border:1px solid var(--border);border-radius:.25rem;padding:.2rem .4rem}
  .bar a{margin-inline-start:auto;color:var(--accent)}
  .scroll{max-height:62dvh;overflow:auto;border:1px solid var(--border)}
  table{border-collapse:separate;border-spacing:0;font-size:.9rem}
  td,th{padding:.28rem .55rem;border-inline-end:1px solid var(--border);border-bottom:1px solid var(--border);vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere;max-width:36rem}
  .grid td{min-width:4rem}
  .grid th,.grid thead td{background:var(--panel);color:var(--fg);text-align:center}
  .grid th[scope=row]{position:sticky;inset-inline-start:0;font-weight:normal}
  .grid thead th,.grid thead td{position:sticky;top:0;z-index:1}
  article{max-width:55rem;margin:auto;padding:1rem;line-height:1.5}
  article p{white-space:pre-wrap;overflow-wrap:anywhere;margin:0 0 .6em}
  article table{border:1px solid var(--border);margin:.6em 0}
</style>
