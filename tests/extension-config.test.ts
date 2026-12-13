import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

describe("browser extension configuration", () => {
  it("checks the unpacked extension JavaScript without emitting files", () => {
    const root = process.cwd();
    const configPath = path.join(root, "tsconfig.extension.json");
    const config = ts.readConfigFile(configPath, ts.sys.readFile);
    expect(config.error).toBeUndefined();

    const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
    expect(parsed.errors).toEqual([]);
    expect(parsed.options.allowJs).toBe(true);
    expect(parsed.options.checkJs).toBe(false);
    expect(parsed.options.noEmit).toBe(true);

    const manifest = JSON.parse(readFileSync(path.join(root, "browser-extension/manifest.json"), "utf8"));
    const entryPoints = [
      manifest.background.service_worker,
      ...manifest.content_scripts.flatMap((script: { js: string[] }) => script.js),
      "side_panel/popup.js",
    ];
    for (const entry of entryPoints) {
      expect(parsed.fileNames).toContain(path.join(root, "browser-extension", entry));
    }

    const program = ts.createProgram(parsed.fileNames, parsed.options);
    expect(ts.getPreEmitDiagnostics(program)).toEqual([]);
  });
});
