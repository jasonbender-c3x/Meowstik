// Cache TTLs above this limit require prior discussion and approval.
export const MAX_CACHE_TTL_MS = 3 * 60 * 1000;

export function capCacheTtlMs(ttlMs: number): number {
  if (!Number.isFinite(ttlMs)) return MAX_CACHE_TTL_MS;
  return Math.min(Math.max(ttlMs, 1), MAX_CACHE_TTL_MS);
}
