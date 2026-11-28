<script lang="ts">
  import { onDestroy } from 'svelte';
  import { locale, t } from 'svelte-i18n';
  import FilePreview from '$lib/files/FilePreview.svelte';
  import { filePreviewKind, filePreviewLabels, filePreviewUrl, previewFilename } from '$lib/files/file-preview';
  import Input from '$lib/ui/Input.svelte';

  type Selection = { src: string; name: string; mime?: string; file?: File };
  let path = $state('');
  let selection = $state.raw<Selection | null>(null);
  let loading = $state(false), problem = $state<'invalid' | 'missing' | ''>('');
  const labels = $derived(filePreviewLabels($locale));
  let request: AbortController | undefined;
  let localUrl: string | undefined;

  function clear() {
    request?.abort(); request = undefined;
    selection = null; loading = false; problem = '';
    if (localUrl) { URL.revokeObjectURL(localUrl); localUrl = undefined; }
  }
  onDestroy(clear);

  function openLocal(event: Event) {
    const input = event.currentTarget as HTMLInputElement, file = input.files?.[0];
    if (!file) return;
    clear();
    path = ''; input.value = '';
    localUrl = URL.createObjectURL(file);
    selection = { src: localUrl, name: file.name, mime: file.type, file };
  }
  async function openPath(event: SubmitEvent) {
    event.preventDefault();
    clear();
    const src = filePreviewUrl(path);
    if (!src) { problem = 'invalid'; return; }
    const candidate: Selection = { src, name: previewFilename(src) };
    // Signed and authenticated download routes often end in an ID or /download.
    // Only request metadata when the path cannot identify a preview format.
    if (filePreviewKind(candidate.name) === 'other') {
      const current = request = new AbortController();
      loading = true;
      try {
        const response = await fetch(src, { method: 'HEAD', signal: current.signal });
        if (current.signal.aborted) return;
        if (response.ok) {
          candidate.name = previewFilename(src, response.headers.get('content-disposition'));
          candidate.mime = response.headers.get('content-type') || undefined;
        } else if ([401, 403, 404, 410].includes(response.status)) {
          problem = 'missing'; return;
        }
      } catch { if (current.signal.aborted) return; } // Some external file hosts disallow HEAD.
      finally { if (!current.signal.aborted) loading = false; }
    }
    selection = candidate;
  }
</script>

<section class="files-page">
  <h2>{$t('files.title')}</h2>
  <div class="sources">
    <label class="tag local-file">
      {labels.choose}
      <input type="file" onchange={openLocal} />
    </label>
    <form onsubmit={openPath}>
      <Input bind:value={path} placeholder={labels.path} ariaLabel={labels.path} />
      <button type="submit" class="tag" disabled={!path.trim()}>{labels.open}</button>
    </form>
  </div>
  {#if problem}<p class="file-error" role="alert">{labels[problem]}</p>{/if}
  {#if loading}<p role="status">{labels.loading}</p>{/if}
  {#if selection}
    {#key selection}
      <section class="card">
        <header><strong>{selection.name}</strong>
          <a class="tag" href={selection.src} download={selection.name} target="_blank" rel="noopener noreferrer">{labels.download}</a>
        </header>
        <FilePreview {...selection} />
      </section>
    {/key}
  {/if}
</section>

<style>
  .files-page{display:grid;gap:12px;min-width:0}
  h2{margin:0}
  .sources,form,header{display:flex;align-items:center;gap:8px}
  .sources{flex-wrap:wrap}
  form{flex:1 1 18rem;max-width:40rem}
  header{justify-content:space-between;margin-bottom:8px}
  header strong{overflow-wrap:anywhere}
  .local-file{position:relative;cursor:pointer}
  .local-file input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
  .local-file:focus-within{outline:2px solid currentColor;outline-offset:2px}
  .file-error{color:var(--danger)}
</style>
