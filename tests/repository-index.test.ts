import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("repository indexes", () => {
  for (const index of ["README.md", "docs/README.md"]) {
    it(`has valid local links in ${index}`, () => {
      const file = resolve(index);
      const contents = readFileSync(file, "utf8");
      const links = [...contents.matchAll(/\]\(([^)]+)\)/g)].map((match) => match[1]);
      const localLinks = links.filter((link) => !/^(?:[a-z]+:|\/\/|#)/i.test(link));

      expect(localLinks.length).toBeGreaterThan(0);
      for (const link of localLinks) {
        expect(existsSync(resolve(dirname(file), decodeURIComponent(link.split("#")[0]))), link).toBe(true);
      }
    });
  }

  it("keeps the startup screen recording helper in place", () => {
    const startup = readFileSync("meow.sh", "utf8");
    expect(startup).toContain("${SCRIPT_DIR}/scripts/screen-record.sh");
    expect(existsSync("scripts/screen-record.sh")).toBe(true);
  });
});
