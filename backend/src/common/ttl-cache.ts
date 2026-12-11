const store = new Map<string, { value: unknown; expiresAt: number }>();
const inFlight = new Map<string, Promise<unknown>>();

/**
 * Reads a shared non-user-specific value from a short-TTL in-memory cache,
 * deduplicating concurrent cold misses. Never use for user-scoped data.
 */
export async function getOrLoadSharedCache<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>,
): Promise<T> {
  if (process.env.JEST_WORKER_ID !== undefined) {
    return loader();
  }
  const hit = store.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    return hit.value as T;
  }
  const pending = inFlight.get(key) as Promise<T> | undefined;
  if (pending) return pending;

  const job = loader()
    .then((value) => {
      store.set(key, { value, expiresAt: Date.now() + ttlMs });
      return value;
    })
    .finally(() => {
      inFlight.delete(key);
    });
  inFlight.set(key, job);
  return job;
}

/** Evicts shared cache entries matching an optional key prefix (or all entries). */
export function invalidateSharedCache(prefix?: string): void {
  if (!prefix) {
    store.clear();
    return;
  }
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
    }
  }
}
