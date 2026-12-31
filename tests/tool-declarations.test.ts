import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { geminiFunctionDeclarations } from "../server/gemini-tools";
import { guestToolDeclarations } from "../server/gemini-tools-guest";
import { jitToolProtocol } from "../server/services/jit-tool-protocol";

describe("implicit turn termination tool declarations", () => {
  it("does not force Gemini into function-calling mode", () => {
    const routes = readFileSync(resolve(process.cwd(), "server/routes/chats.ts"), "utf8");
    expect(routes).not.toContain("FunctionCallingConfigMode.ANY");
    expect(routes.match(/FunctionCallingConfigMode\.AUTO/g)).toHaveLength(2);
  });

  for (const [label, decls] of [
    ["gemini-tools", geminiFunctionDeclarations],
    ["gemini-tools-guest", guestToolDeclarations],
  ] as const) {
    it(`${label} does not declare end_turn or write`, () => {
      const names = decls.map((d) => d.name);
      expect(names).not.toContain("end_turn");
      expect(names).not.toContain("write");
    });

    it(`${label} descriptions do not mention end_turn`, () => {
      for (const d of decls) {
        expect(d.description ?? "").not.toMatch(/end_turn/);
      }
    });
  }

  it("makes say available to authenticated JIT requests but not guests", async () => {
    const result = await jitToolProtocol.selectToolDeclarations("Hello", geminiFunctionDeclarations);
    expect(result.declarations.map((d) => d.name)).toContain("say");
    expect(guestToolDeclarations.map((d) => d.name)).not.toContain("say");
  });

  it("exposes NotebookLM MCP tools to authenticated chats", () => {
    const names = geminiFunctionDeclarations.map((d) => d.name);
    expect(names).toEqual(expect.arrayContaining([
      "notebooklm_initialize",
      "notebooklm_auth_status",
      "notebooklm_manual_login",
      "notebooklm_open_notebook",
      "notebooklm_ask",
      "notebooklm_add_file_source",
      "notebooklm_close",
    ]));
  });

  it("retains Google Workspace tools as fallback adapters", () => {
    const names = geminiFunctionDeclarations.map((declaration) => declaration.name);
    expect(names).toEqual(expect.arrayContaining([
      "gmail_list",
      "gmail_read",
      "gmail_search",
      "gmail_send",
      "drive_list",
      "drive_read",
      "drive_search",
      "drive_create",
      "drive_update",
      "drive_delete",
      "calendar_list",
      "calendar_events",
      "calendar_create",
      "calendar_update",
      "calendar_delete",
      "docs_read",
      "docs_create",
      "docs_append",
      "docs_replace",
      "sheets_read",
      "sheets_write",
      "sheets_append",
      "sheets_create",
      "sheets_clear",
      "tasks_list",
      "tasks_get",
      "tasks_create",
      "tasks_update",
      "tasks_complete",
      "tasks_delete",
      "contacts_list",
      "contacts_search",
      "contacts_create",
      "contacts_update",
      "contacts_get",
      "contacts_delete",
    ]));
  });

  it("selects only relevant native declarations for an authenticated request", async () => {
    const result = await jitToolProtocol.selectToolDeclarations(
      "Open my NotebookLM notebook and ask it a question",
      geminiFunctionDeclarations,
    );
    const names = result.declarations.map((d) => d.name);

    expect(result.prediction.categories).toContain("notebooklm");
    expect(names).toContain("notebooklm_open_notebook");
    expect(names).toContain("notebooklm_ask");
    expect(names).toContain("web_search");
    expect(names).not.toContain("gmail_send");
    expect(names.length).toBeLessThan(geminiFunctionDeclarations.length);
  });

  it("selects the read-only domain search tool for domain lookup requests", async () => {
    const result = await jitToolProtocol.selectToolDeclarations(
      "Check example.com WHOIS expiration and suggest available domains",
      geminiFunctionDeclarations,
    );
    const names = result.declarations.map((declaration) => declaration.name);

    expect(result.prediction.categories).toContain("domains");
    expect(names).toContain("domain_search");
    expect(names).not.toContain("ionos_dns_delete_record");
  });
});
