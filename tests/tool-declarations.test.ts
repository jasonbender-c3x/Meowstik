import { describe, expect, it } from "vitest";
import { geminiFunctionDeclarations } from "../server/gemini-tools";
import { guestToolDeclarations } from "../server/gemini-tools-guest";

describe("implicit turn termination tool declarations", () => {
  for (const [label, decls] of [
    ["gemini-tools", geminiFunctionDeclarations],
    ["gemini-tools-guest", guestToolDeclarations],
  ] as const) {
    it(`${label} does not declare end_turn, say, or write`, () => {
      const names = decls.map((d) => d.name);
      expect(names).not.toContain("end_turn");
      expect(names).not.toContain("say");
      expect(names).not.toContain("write");
    });

    it(`${label} descriptions do not mention end_turn`, () => {
      for (const d of decls) {
        expect(d.description ?? "").not.toMatch(/end_turn/);
      }
    });
  }
});
