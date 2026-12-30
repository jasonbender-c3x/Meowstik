import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

describe("experiment token cache", () => {
  it("does not intercept the CSRF token request in the service worker", () => {
    let fetchHandler: (event: unknown) => void = () => {};
    const self = {
      addEventListener: (type: string, handler: typeof fetchHandler) => {
        if (type === "fetch") fetchHandler = handler;
      },
    };
    runInNewContext(readFileSync("client/public/sw.js", "utf8"), { self, URL });
    const respondWith = vi.fn();
    fetchHandler({
      request: { method: "GET", url: "https://example.test/api/experiments/csrf-token" },
      respondWith,
    });
    expect(respondWith).not.toHaveBeenCalled();
  });
});
