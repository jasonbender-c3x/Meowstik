import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

describe("scratch file ignore rules", () => {
  it("ignores backups and test captures without ignoring ordinary source files", () => {
    const paths = [
      "editor.ts~",
      "server/editor.ts~",
      "server/routes/editor.ts.bak",
      "test_capture.jpg",
      "scripts/test_capture.jpg",
      "webcam_test.jpg",
      "scripts/webcam_test.jpg",
      "server/editor.ts",
      "test_capture.png"
    ];
    const ignored = execFileSync("git", ["check-ignore", "--no-index", "--stdin"], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      input: `${paths.join("\n")}\n`,
      encoding: "utf8"
    }).trim().split("\n");

    expect(ignored).toEqual(paths.slice(0, 7));
  });
});
