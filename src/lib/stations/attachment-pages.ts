export interface StationAttachment {
  id: string;
  url: string;
  file_name: string;
  file_type: string;
  station: string;
  uploaded_at: string;
  thumbnailUrl?: string | null;
  caption?: string | null;
  notes?: string | null;
  uploaded_by_user?: { display_name?: string | null; username?: string | null } | null;
}

interface AttachmentPage { attachments: StationAttachment[]; pages: number }
export interface GalleryView extends AttachmentPage {
  page: number;
  selectedId: string | null;
  loading: boolean;
  error: boolean;
}
type Direction = -1 | 1;
interface PageRequest { page: number; edge?: Direction }

export function emptyGallery(): GalleryView {
  return { attachments: [], pages: 1, page: 1, selectedId: null, loading: true, error: false };
}

/** Keep the displayed page and its preview together until the next page is ready. */
export class StationAttachmentPages {
  private view = emptyGallery();
  private controller?: AbortController;
  private pending?: PageRequest;
  private failed?: PageRequest;
  private disposed = false;

  constructor(
    private read: (page: number, signal: AbortSignal) => Promise<AttachmentPage>,
    private publish: (view: GalleryView) => void
  ) {}

  private set(changes: Partial<GalleryView>) {
    this.view = { ...this.view, ...changes };
    this.publish(this.view);
  }

  private stop() {
    this.controller?.abort();
    this.controller = undefined;
    this.pending = undefined;
  }

  dispose() { this.disposed = true; this.stop(); }

  private async load(request: PageRequest) {
    if (this.disposed) return;
    this.stop();
    const controller = this.controller = new AbortController();
    this.pending = request;
    this.failed = undefined;
    this.set({ loading: true, error: false });
    try {
      let page = request.page;
      let result = await this.read(page, controller.signal);
      // A concurrent deletion can remove the final page.
      while (!controller.signal.aborted && page > result.pages) {
        page = result.pages;
        result = await this.read(page, controller.signal);
      }
      if (controller.signal.aborted) return;
      const rows = result.attachments;
      let selectedId = this.view.selectedId;
      if (selectedId !== null) {
        const match = rows.findIndex(row => row.id === selectedId);
        if (request.edge) {
          // With an offset-based list, a concurrent insert can push the old
          // selection onto the adjacent page. Step past it if possible.
          const at = match >= 0 ? match + request.edge : request.edge > 0 ? 0 : rows.length - 1;
          selectedId = rows[Math.max(0, Math.min(rows.length - 1, at))]?.id ?? null;
        } else if (match < 0) {
          const previous = this.view.attachments.findIndex(row => row.id === selectedId);
          selectedId = rows[Math.max(0, Math.min(rows.length - 1, previous))]?.id ?? null;
        }
      }
      this.set({ ...result, page, selectedId, loading: false });
    } catch {
      if (!controller.signal.aborted) {
        this.failed = request;
        this.set({ loading: false, error: true });
      }
    } finally {
      if (this.controller === controller) { this.controller = undefined; this.pending = undefined; }
    }
  }

  refresh() { return this.load({ page: this.view.page }); }
  retry() { if (this.failed && !this.pending) return this.load(this.failed); }

  open(id: string) {
    if (!this.view.attachments.some(row => row.id === id && row.url)) return;
    this.stop();
    this.failed = undefined;
    this.set({ selectedId: id, loading: false, error: false });
  }

  close() {
    if (this.pending?.edge) { this.stop(); this.set({ loading: false }); }
    if (this.failed?.edge) { this.failed = undefined; this.set({ error: false }); }
    this.set({ selectedId: null });
  }

  move(direction: Direction) {
    if (this.pending || this.disposed) return;
    if (this.view.selectedId !== null) {
      const current = this.view.attachments.findIndex(row => row.id === this.view.selectedId);
      const adjacent = this.view.attachments[current + direction];
      if (current >= 0 && adjacent) {
        this.failed = undefined;
        this.set({ selectedId: adjacent.id, error: false });
        return;
      }
    }
    const page = this.view.page + direction;
    if (page < 1 || page > this.view.pages) return;
    return this.load(this.view.selectedId === null ? { page } : { page, edge: direction });
  }

  removed(id: string) {
    const request = this.pending ?? { page: this.view.page };
    const index = this.view.attachments.findIndex(row => row.id === id);
    if (index >= 0) {
      const attachments = this.view.attachments.filter(row => row.id !== id);
      const selectedId = this.view.selectedId === id
        ? attachments[Math.min(index, attachments.length - 1)]?.id ?? null : this.view.selectedId;
      this.set({ attachments, selectedId });
    }
    return this.load(request);
  }
}
