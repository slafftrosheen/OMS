<script lang="ts">
  import { t } from 'svelte-i18n';
  import Modal from '$lib/ui/Modal.svelte';
  import FilePreview from './FilePreview.svelte';
  import { filePreviewUrl } from './file-preview';

  let { src, name, mime, file, downloadUrl, onClose }: {
    src: string; name: string; mime?: string | null; file?: File; downloadUrl?: string; onClose: () => void;
  } = $props();
  const original = $derived(filePreviewUrl(downloadUrl || src, !!file));
</script>

<Modal open title={name} size="xl" {onClose}>
  <FilePreview {src} {name} {mime} {file} {downloadUrl} />
  {#snippet footer()}
    {#if original}<a href={original} download={name}>{$t('orderFiles.download')}</a>{/if}
  {/snippet}
</Modal>
