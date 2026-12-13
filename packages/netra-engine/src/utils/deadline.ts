/** Stop waiting even if an adapter ignores cancellation. Cooperative adapters receive the same deadline. */
export async function runWithDeadline<T>(
  run: (signal: AbortSignal) => T | Promise<T>,
  ms: number,
  label: string,
  parent?: AbortSignal,
): Promise<T> {
  parent?.throwIfAborted();
  const controller = new AbortController();
  const abort = () => controller.abort(parent?.reason);
  parent?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(new Error(`${label} timed out after ${ms}ms`)), ms);
  let rejectOnAbort: () => void;
  const aborted = new Promise<never>((_, reject) => {
    rejectOnAbort = () => reject(controller.signal.reason);
    controller.signal.addEventListener("abort", rejectOnAbort, { once: true });
  });
  try {
    const work = Promise.resolve().then(() => {
      controller.signal.throwIfAborted();
      return run(controller.signal);
    });
    return await Promise.race([aborted, work]);
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener("abort", abort);
    controller.signal.removeEventListener("abort", rejectOnAbort!);
  }
}
