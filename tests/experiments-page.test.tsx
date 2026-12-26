import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ExperimentsPage from "../client/src/pages/experiments";

describe("experiments page", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(<ExperimentsPage />));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("alternates configurations and passes the accumulated transcript to each turn", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ csrfToken: "test-token" }) })
      .mockImplementation(async (_url, options) => ({
        ok: true,
        json: async () => ({ text: `response ${JSON.parse(options.body).transcript.length + 1}` }),
      }));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(fetchMock).toHaveBeenCalledTimes(5);
    const bodies = fetchMock.mock.calls.slice(1).map((call) => JSON.parse(call[1].body));
    expect(bodies.map((body) => body.agent.name)).toEqual(["Conservative", "Progressive", "Conservative", "Progressive"]);
    expect(bodies[1].transcript).toEqual([{ name: "Conservative", text: "response 1" }]);
    expect(bodies[3].transcript).toHaveLength(3);
    expect(container.textContent).toContain("Experiment complete.");
    expect(container.textContent).toContain("response 4");
  });

  it("stops a running experiment without issuing another turn", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ csrfToken: "test-token" }) })
      .mockImplementation((_url, options) => new Promise((_resolve, reject) => {
        options.signal.addEventListener("abort", () => reject(new Error("aborted")));
      }));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Stop")!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("Experiment stopped.");
  });
});
