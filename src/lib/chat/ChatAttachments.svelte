<script lang="ts">
  import { locale } from 'svelte-i18n';
  import { modalDialog } from '$lib/ui/modal-dialog';
  import FilePreview from '$lib/files/FilePreview.svelte';
  import AttachmentNavigation from '$lib/files/AttachmentNavigation.svelte';
  import type { AttachmentDirection } from '$lib/files/attachment-navigation';
  import { filePreviewKind } from '$lib/files/file-preview';
  import { conversationCopy } from './conversation-copy';
  import Icon from '$lib/ui/Icon.svelte';
  import type { Attachment } from './types';
  import VoicePlayer from './VoicePlayer.svelte';
  let { attachments = [], contextKey = '', onattach }: {
    attachments?: Array<Attachment | string>; contextKey?: string;
    onattach?: (file: File, onRejected: (reason: 'size' | 'audio') => void) => Promise<Attachment | null>;
  } = $props();
  let picker = $state<HTMLInputElement>();
  let upload = $state<{ context: string; state: 'busy' | 'sent' | 'failed' | 'invalid' | 'audio' | 'size'; name: string } | null>(null);
  let opened = $state<{ key: string; context: string } | null>(null);
  let copy = $derived(conversationCopy($locale));
  let items = $derived(attachments.flatMap((item, index) => {
    if (typeof item !== 'string') return item && typeof item === 'object' ? [{ key: `${item.id ?? 'file'}:${index}`, attachment: item }] : [];
    if (!fileURL(item)) return [];
    const parsed = new URL(item, 'https://local.invalid');
    let fileName = parsed.pathname.split('/').filter(Boolean).pop() || parsed.hostname;
    try { fileName = decodeURIComponent(fileName); } catch { /* Keep a readable literal filename. */ }
    const attachment: Attachment = { id: `legacy:${index}`, kind: 'file', fileName, fileType: '', fileSize: 0, url: item };
    return [{ key: `legacy:${index}:${item}`, attachment }];
  }));
  const previews = $derived(opened?.context === contextKey ? items.filter(({ attachment }) =>
    attachment.kind !== 'voice' && fileURL(attachment.url) && filePreviewKind(attachment.fileName, attachment.fileType) !== 'other'
  ) : []);
  const previewIndex = $derived(previews.findIndex(item => item.key === opened?.key));
  const selected = $derived(previews[previewIndex]?.attachment);
  let previewURL = $derived(fileURL(selected?.url ?? null));
  function movePreview(direction: AttachmentDirection) {
    const sibling = previews[previewIndex + direction];
    if (sibling && previewIndex >= 0) opened = { key: sibling.key, context: contextKey };
  }
  function fileURL(value: string | null): string | null {
    if (!value) return null;
    try { return ['http:', 'https:'].includes(new URL(value, 'https://local.invalid').protocol) ? value : null; }
    catch { return null; }
  }
  async function attach(event: Event) {
    const input = event.currentTarget as HTMLInputElement, file = input.files?.[0], target = onattach, context = contextKey;
    input.value = '';
    if (!file || !target || (upload?.context === context && upload.state === 'busy')) return;
    if (!file.size || file.size > 50 * 1024 * 1024) { upload = { context, state: 'invalid', name: file.name }; return; }
    if (file.type.startsWith('audio/') || /\.(?:mp3|wav|wave|m4a|aac|ogg|oga|opus|flac|aif|aiff)$/i.test(file.name)) {
      upload = { context, state: 'audio', name: file.name }; return;
    }
    upload = { context, state: 'busy', name: file.name };
    let outcome: 'sent' | 'failed' | 'size' | 'audio' = 'failed';
    try { if (await target(file, reason => { outcome = reason; })) outcome = 'sent'; }
    catch { outcome = 'failed'; }
    if (contextKey === context) upload = { context, state: outcome, name: file.name };
  }
</script>

{#if items.length}
  <div class="chat-attachments">
    {#each items as { key, attachment } (key)}
      {#if attachment.kind === 'voice'}<VoicePlayer {attachment} {contextKey} />
      {:else if fileURL(attachment.url)}
        {#if filePreviewKind(attachment.fileName, attachment.fileType) !== 'other'}
          <button type="button" aria-haspopup="dialog" onclick={() => opened = { key, context: contextKey }}>{attachment.fileName}</button>
        {:else}
          <a href={fileURL(attachment.url) ?? undefined} target="_blank" rel="noopener noreferrer">{attachment.fileName}</a>
        {/if}
      {:else}
        <span class="unavailable">{attachment.fileName} · {copy.fileUnavailable}</span>
      {/if}
    {/each}
  </div>
{/if}

{#if onattach}
  <div class="add-file">
    <input bind:this={picker} type="file" hidden onchange={attach} />
    <button type="button" class="attach-button" aria-label={copy.attachFile} title={copy.attachFile}
      disabled={upload?.context === contextKey && upload.state === 'busy'} onclick={() => picker?.click()}>
      <Icon name="paperclip" size="xs" />
    </button>
    {#if upload?.context === contextKey}
      <small role="status">{upload.name} · {copy[upload.state === 'busy' ? 'uploadingFile' : upload.state === 'sent' ? 'attachedFile' :
        upload.state === 'audio' ? 'audioFile' : upload.state === 'invalid' ? 'fileSize' : upload.state === 'size' ? 'serverLimit' : 'attachFailed']}</small>
    {/if}
  </div>
{/if}

{#if selected && previewURL}
  <dialog class="file-dialog" aria-label={selected.fileName} use:modalDialog={{ onClose: () => opened = null }}>
    <header><strong>{selected.fileName}</strong>
      <a href={previewURL} target="_blank" rel="noopener noreferrer">{copy.openFile}</a>
      <button type="button" onclick={() => opened = null}>{copy.close}</button>
    </header>
    <div class="file-content"><FilePreview src={previewURL} name={selected.fileName} mime={selected.fileType} /></div>
    {#if previews.length > 1}
      <footer><AttachmentNavigation previous={previewIndex > 0} next={previewIndex + 1 < previews.length}
        position={previewIndex + 1} total={previews.length} name={selected.fileName} move={movePreview} /></footer>
    {/if}
  </dialog>
{/if}

<style>
  .chat-attachments { display: grid; gap: var(--space-sm); min-width: 0; max-width: 100%; margin-top: var(--space-sm); }
  .chat-attachments :is(a, button), .unavailable { text-align: start; color: var(--ink-primary); background: var(--bg-1); border: 1px solid var(--border); padding: var(--space-sm); border-radius: var(--radius-sm); font-size: var(--text-sm); overflow-wrap: anywhere; text-decoration: underline; }
  .chat-attachments button, .file-dialog button { cursor: pointer; }
  :is(a, button):focus-visible { outline: 2px solid var(--focus); outline-offset: var(--space-xxs); }
  .file-dialog { width: min(58rem, 95vw); max-height: 92dvh; overflow: auto; padding: var(--space-md); background: var(--bg-1); color: var(--ink-primary); border: 1px solid var(--border); }
  .file-dialog::backdrop { background: rgb(0 0 0 / 55%); }
  .file-dialog header { display: flex; gap: var(--space-sm); align-items: center; margin-bottom: var(--space-sm); }
  .file-dialog strong { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .file-content { min-width: 0; }
  .file-dialog footer { margin-top: var(--space-sm); }
  .add-file { display: flex; align-items: center; gap: var(--space-xs); margin-top: var(--space-xxs); }
  .attach-button { display: inline-grid; place-items: center; min-width: 28px; min-height: 28px; border: 0; background: transparent; color: inherit; cursor: pointer; }
  .add-file small { overflow-wrap: anywhere; }
</style>
