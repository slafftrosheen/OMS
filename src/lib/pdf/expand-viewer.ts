import { modalDialog } from '$lib/ui/modal-dialog';

/** Move the live page into the top layer. Remounting the page would lose
 * annotation drafts in browsers where local storage is unavailable. */
export function expandPdfViewer(host: HTMLElement, onClose: () => void) {
  const dialog = host.ownerDocument.createElement('dialog');
  const trigger = host.querySelector<HTMLElement>('[data-pdf-expand]');
  dialog.className = 'pdf-expanded-dialog';
  dialog.setAttribute('aria-label', 'PDF');
  host.before(dialog);
  dialog.append(host);
  const modal = modalDialog(dialog, { onClose, initialFocus: '[data-pdf-expand]' });
  return (restore = true) => {
    modal.destroy();
    if (restore) dialog.before(host);
    dialog.remove();
    if (restore && trigger?.isConnected) trigger.focus({ preventScroll: true });
  };
}
