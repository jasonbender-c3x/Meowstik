import { execFileSync, execSync } from "child_process";
import fs from "fs";

const browserCommands = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"];

export function getBrowserExecutablePath(): string | undefined {
  const configuredPath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (configuredPath) {
    return fs.existsSync(configuredPath) ? configuredPath : undefined;
  }

  for (const command of browserCommands) {
    try {
      const path = execSync(`command -v ${command}`, { encoding: "utf-8" }).trim();
      if (!path || !fs.existsSync(path)) continue;
      execFileSync(path, ["--version"], { stdio: "ignore" });
      return path;
    } catch {
      // Try the next installed browser.
    }
  }

  return undefined;
}
