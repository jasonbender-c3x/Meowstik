import { describe, expect, it } from "vitest";

import { toolCallSchema } from "../shared/schema";
import { jitToolProtocol } from "../server/services/jit-tool-protocol";

describe("desktop tooling metadata", () => {
  it("accepts computer-use tool calls in the shared tool schema", () => {
    const toolTypes = [
      "computer_screenshot",
      "computer_click",
      "computer_type",
      "computer_key",
      "computer_scroll",
      "computer_move",
      "computer_wait",
    ] as const;

    for (const type of toolTypes) {
      const result = toolCallSchema.safeParse({
        id: `tool-${type}`,
        type,
        operation: "test",
        parameters: {},
      });

      expect(result.success).toBe(true);
    }
  });

  it("advertises desktop tools and client routing in the JIT manifest", () => {
    const manifest = jitToolProtocol.getFullManifest();

    expect(manifest).toContain("computer_screenshot");
    expect(manifest).toContain("computer_click");
    expect(manifest).toContain('{"type": "terminal_execute", "id": "t1", "parameters": {"command": "client:ls -la"}}');
  });

  it("groups computer-use tools under the desktop category", () => {
    const desktopTools = jitToolProtocol.getToolsByCategory("desktop");

    expect(desktopTools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining([
        "computer_screenshot",
        "computer_click",
        "computer_type",
        "computer_key",
        "computer_scroll",
        "computer_move",
        "computer_wait",
      ]),
    );
  });
});
