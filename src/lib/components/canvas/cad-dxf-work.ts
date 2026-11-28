/** Sync planning tools and interactive readers consume the same DXF steps. */
export function finishDxfWork<T>(work: Generator<void, T>): T {
  let result = work.next();
  while (!result.done) result = work.next();
  return result.value;
}

/** Yield a browser task so queued input, painting and abort events can run. */
export async function finishDxfWorkAsync<T>(work: Generator<void, T>, signal: AbortSignal): Promise<T> {
  let deadline = performance.now() + 8;
  for (;;) {
    signal.throwIfAborted();
    const result = work.next();
    if (result.done) return result.value;
    if (performance.now() >= deadline) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      deadline = performance.now() + 8;
    }
  }
}
