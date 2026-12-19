import { describe, expect, it } from "vitest";
import { capCacheTtlMs, MAX_CACHE_TTL_MS } from "@shared/cache-ttl";
import { queryClient } from "../client/src/lib/queryClient";

describe("cache TTL policy", () => {
  it("caps requested cache lifetimes at three minutes", () => {
    expect(capCacheTtlMs(10 * 60 * 1000)).toBe(MAX_CACHE_TTL_MS);
  });

  it("preserves shorter positive lifetimes", () => {
    expect(capCacheTtlMs(30_000)).toBe(30_000);
  });

  it("uses the maximum for non-finite lifetimes and enforces a positive minimum", () => {
    expect(capCacheTtlMs(Number.POSITIVE_INFINITY)).toBe(MAX_CACHE_TTL_MS);
    expect(capCacheTtlMs(0)).toBe(1);
  });

  it("limits client cache freshness and retention to three minutes", () => {
    const defaults = queryClient.getDefaultOptions().queries;
    expect(defaults?.staleTime).toBe(MAX_CACHE_TTL_MS);
    expect(defaults?.gcTime).toBe(MAX_CACHE_TTL_MS);
  });
});
