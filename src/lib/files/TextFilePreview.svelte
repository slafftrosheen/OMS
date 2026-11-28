<script lang="ts">
  import { locale } from 'svelte-i18n';
  import { filePreviewLabels } from './file-preview';
  import { loadTextPreview, type TextPreview } from './file-text-preview';

  let { src, name, mime, file }: { src: string; name: string; mime?: string | null; file?: File } = $props();
  const labels = $derived(filePreviewLabels($locale));
  const messages = {
    en: { partial: 'Showing the beginning of this file. Download it to see all content.', empty: 'This file is empty.' },
    lv: { partial: 'Redzama faila sākuma daļa. Lejupielādējiet failu, lai skatītu visu saturu.', empty: 'Šis fails ir tukšs.' },
    ru: { partial: 'Показано начало файла. Скачайте его, чтобы увидеть всё содержимое.', empty: 'Файл пуст.' }
  };
  const language = $derived($locale?.split('-')[0].toLowerCase());
  const copy = $derived(messages[language === 'lv' || language === 'ru' ? language : 'en']);
  let data = $state.raw<TextPreview | null>(null), failed = $state(false);
  $effect(() => {
    const controller = new AbortController();
    failed = false; data = null;
    void loadTextPreview(file ?? src, name, mime ?? '', controller.signal).then(result => {
      if (!controller.signal.aborted) data = result;
    }).catch(() => { if (!controller.signal.aborted) failed = true; });
    return () => controller.abort();
  });
</script>

{#if failed}
  <p role="alert">{labels.failed}</p>
  <a href={src} download={name} target="_blank" rel="noopener noreferrer">{labels.download}</a>
{:else if !data}
  <p role="status">{labels.loading}</p>
{:else}
  <div class="text-preview">
    {#if data.rows}
      <table aria-label={name}><tbody>
        {#each data.rows as row}<tr>{#each row as cell}<td>{cell}</td>{/each}</tr>{/each}
      </tbody></table>
    {:else if data.text}
      <pre>{data.text}</pre>
    {:else}
      <p>{copy.empty}</p>
    {/if}
  </div>
  {#if data.partial}
    <p role="status">{copy.partial} <a href={src} download={name} target="_blank" rel="noopener noreferrer">{labels.download}</a></p>
  {/if}
{/if}

<style>
  .text-preview{max-height:60dvh;overflow:auto;text-align:start;user-select:text}
  pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:.75rem}
  table{border-collapse:collapse;width:max-content;min-width:100%;font-size:.875rem}
  td{vertical-align:top;max-width:32rem;padding:.3rem .55rem;border:1px solid var(--border);white-space:pre-wrap;overflow-wrap:anywhere}
  tr:nth-child(even){background:var(--bg-2)}
  p{margin:.65rem}
</style>

