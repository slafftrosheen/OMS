<script lang="ts">
  import { t } from 'svelte-i18n';
  import Modal from '$lib/ui/Modal.svelte';
  import FilePreview from './FilePreview.svelte';
  import { filePreviewUrl } from './file-preview';

  let { src, name, mime, file, downloadUrl, onClose, navigation }: {
    src: string; name: string; mime?: string | null; file?: File; downloadUrl?: string; onClose: () => void;
    navigation?: import('svelte').Snippet;
  } = $props();
  const original = $derived(filePreviewUrl(downloadUrl || src, !!file));
</script>

<Modal open title={name} size="xl" {onClose}>
  <FilePreview autoRender={!!file || src.startsWith('/api/files/') || src.startsWith('/api/toolkit/assets/')} {src} {name} {mime} {file} {downloadUrl} />
  {#snippet footer()}
    {@render navigation?.()}
    {#if original}<a href={original} download={name}>{$t('orderFiles.download')}</a>{/if}
  {/snippet}
</Modal>
