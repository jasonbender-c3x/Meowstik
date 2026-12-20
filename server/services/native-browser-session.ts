import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { execSync } from "child_process";
import fs from "fs";

export type NativeBrowserControlMode = "user" | "ai";

interface NativeBrowserSession {
  id: string;
  ownerId: string;
  browser: Browser;
  context: BrowserContext;
  page: Page;
  controlMode: NativeBrowserControlMode;
  createdAt: Date;
}

export interface NativeBrowserAction {
  name: "computer_click" | "computer_type" | "computer_key" | "computer_scroll" | "computer_move" | "computer_screenshot" | "computer_wait";
  args: any;
}

function getChromiumExecutablePath(): string | undefined {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  try {
    const path = execSync("which chromium", { encoding: "utf-8" }).trim();
    return path && fs.existsSync(path) ? path : undefined;
  } catch {
    return undefined;
  }
}

export class NativeBrowserSessionService {
  private sessions = new Map<string, NativeBrowserSession>();

  async createSession(id: string, ownerId: string): Promise<{ id: string; controlMode: NativeBrowserControlMode }> {
    const browser = await chromium.launch({
      headless: false,
      executablePath: getChromiumExecutablePath(),
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    const session: NativeBrowserSession = {
      id,
      ownerId,
      browser,
      context,
      page,
      controlMode: "user",
      createdAt: new Date(),
    };
    this.sessions.set(id, session);
    return { id, controlMode: session.controlMode };
  }

  getSession(id: string, ownerId?: string): NativeBrowserSession | undefined {
    const session = this.sessions.get(id);
    return session && (!ownerId || session.ownerId === ownerId) ? session : undefined;
  }

  ownsSession(id: string, ownerId: string): boolean {
    return !!this.getSession(id, ownerId);
  }

  setControlMode(id: string, ownerId: string, mode: NativeBrowserControlMode): boolean {
    const session = this.getSession(id, ownerId);
    if (!session) return false;
    session.controlMode = mode;
    return true;
  }

  async executeAction(
    id: string,
    ownerId: string,
    action: NativeBrowserAction,
  ): Promise<{ success: boolean; error?: string; screenshot?: string }> {
    const session = this.getSession(id, ownerId);
    if (!session) return { success: false, error: "Native browser session not found" };
    if (session.controlMode !== "ai") {
      return { success: false, error: "AI does not have control" };
    }

    try {
      const { name, args } = action;
      switch (name) {
        case "computer_click":
          await session.page.mouse.click(args.x, args.y, { button: args.button || "left" });
          break;
        case "computer_type":
          await session.page.keyboard.type(args.text);
          break;
        case "computer_key":
          await session.page.keyboard.press(
            [...(Array.isArray(args.modifiers) ? args.modifiers : []), args.key].join("+"),
          );
          break;
        case "computer_scroll": {
          const amount = Number(args.amount) || 300;
          const x = args.direction === "left" ? -amount : args.direction === "right" ? amount : 0;
          const y = args.direction === "up" ? -amount : args.direction === "down" ? amount : 0;
          await session.page.mouse.wheel(x, y);
          break;
        }
        case "computer_move":
          await session.page.mouse.move(args.x, args.y);
          break;
        case "computer_wait":
          await new Promise((resolve) => setTimeout(resolve, Math.min(Number(args.delay) || 0, 10000)));
          break;
        case "computer_screenshot":
          break;
      }

      return { success: true, screenshot: await this.captureFrame(id, ownerId) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : "Browser action failed" };
    }
  }

  async captureFrame(id: string, ownerId: string): Promise<string | undefined> {
    const session = this.getSession(id, ownerId);
    if (!session) return undefined;
    const buffer = await session.page.screenshot({ type: "jpeg", quality: 60 });
    return `data:image/jpeg;base64,${buffer.toString("base64")}`;
  }

  async closeSession(id: string, ownerId?: string): Promise<boolean> {
    const session = this.getSession(id, ownerId);
    if (!session) return false;
    this.sessions.delete(id);
    await session.browser.close().catch(() => undefined);
    return true;
  }
}

export const nativeBrowserSessionService = new NativeBrowserSessionService();
