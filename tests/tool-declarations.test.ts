import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { geminiFunctionDeclarations } from "../server/gemini-tools";
import { guestToolDeclarations } from "../server/gemini-tools-guest";
import { jitToolProtocol } from "../server/services/jit-tool-protocol";

describe("implicit turn termination tool declarations", () => {
  it("does not force Gemini into function-calling mode", () => {
    const routes = readFileSync(resolve(process.cwd(), "server/routes.ts"), "utf8");
    expect(routes).not.toContain("FunctionCallingConfigMode.ANY");
    expect(routes.match(/FunctionCallingConfigMode\.AUTO/g)).toHaveLength(2);
  });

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

  it("does not expose removed Playwright NotebookLM MCP tools", () => {
    const names = geminiFunctionDeclarations.map((d) => d.name);
    for (const name of [
      "notebooklm_initialize",
      "notebooklm_auth_status",
      "notebooklm_manual_login",
      "notebooklm_open_notebook",
      "notebooklm_ask",
      "notebooklm_add_file_source",
      "notebooklm_close",
    ]) {
      expect(names).not.toContain(name);
    }
  });

  it("selects only relevant native declarations for an authenticated request", async () => {
    const result = await jitToolProtocol.selectToolDeclarations(
      "Search the web for current news",
      geminiFunctionDeclarations,
    );
    const names = result.declarations.map((d) => d.name);

    expect(names).toContain("web_search");
    expect(names).not.toContain("gmail_send");
    expect(names.length).toBeLessThan(geminiFunctionDeclarations.length);
  });
});
