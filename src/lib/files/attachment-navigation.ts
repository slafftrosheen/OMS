export type AttachmentDirection = -1 | 1;

export function adjacentAttachment<T>(
  rows: readonly T[], index: number, direction: AttachmentDirection, accepts: (row: T) => boolean
): T | undefined {
  if (index < 0) return;
  for (let i = index + direction; i >= 0 && i < rows.length; i += direction) {
    if (accepts(rows[i])) return rows[i];
  }
}

/** Read additional metadata only when the loaded list has no next preview. */
export async function nextPagedAttachment<T>(
  readPage: () => Promise<readonly T[] | undefined>, hasMore: () => boolean,
  accepts: (row: T) => boolean, active: () => boolean
): Promise<T | undefined> {
  while (active() && hasMore()) {
    const added = await readPage();
    if (!active() || !added?.length) return;
    const next = added.find(accepts);
    if (next) return next;
  }
}
