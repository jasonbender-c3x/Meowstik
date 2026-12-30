import { afterEach, describe, expect, it } from "vitest";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { isLocalTtsAvailable, synthesizeLocalSpeech } from "../server/integrations/local-tts";

const originalModelPath = process.env.PIPER_MODEL_PATH;
const originalExecutable = process.env.PIPER_EXECUTABLE;

afterEach(() => {
  if (originalModelPath === undefined) {
    delete process.env.PIPER_MODEL_PATH;
  } else {
    process.env.PIPER_MODEL_PATH = originalModelPath;
  }
  if (originalExecutable === undefined) {
    delete process.env.PIPER_EXECUTABLE;
  } else {
    process.env.PIPER_EXECUTABLE = originalExecutable;
  }
});

describe("local Piper TTS availability", () => {
  it("reports unavailable when no model is configured", async () => {
    delete process.env.PIPER_MODEL_PATH;

    await expect(isLocalTtsAvailable()).resolves.toBe(false);
  });

  it("reports unavailable when the configured model file is missing", async () => {
    process.env.PIPER_MODEL_PATH = "/missing/local-tts-model.onnx";

    await expect(isLocalTtsAvailable()).resolves.toBe(false);
    await expect(synthesizeLocalSpeech("A paragraph.")).rejects.toMatchObject({
      statusCode: 501,
    });
  });

  it("rejects oversized text before starting Piper", async () => {
    delete process.env.PIPER_MODEL_PATH;

    await expect(synthesizeLocalSpeech("a".repeat(5_001))).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it.skipIf(process.platform === "win32")("pipes text to Piper and returns its WAV output", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "meowstik-piper-"));
    const modelPath = path.join(directory, "voice.onnx");
    const executable = path.join(directory, "piper");
    const wavBytes = [...Buffer.from("RIFF"), 4, 0, 0, 0, ...Buffer.from("WAVE")];

    try {
      await writeFile(modelPath, "test model");
      await writeFile(
        executable,
        `#!/usr/bin/env node
if (process.argv[2] !== "--model" || process.argv[3] !== ${JSON.stringify(modelPath)} || process.argv[4] !== "--output_file" || !process.argv[5]) process.exit(2);
process.stdin.resume();
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => input += chunk);
process.stdin.on("end", () => {
  if (input.trim() === "cancel") return setInterval(() => {}, 1000);
  setTimeout(() => require("node:fs").writeFileSync(process.argv[5], Buffer.from(${JSON.stringify(wavBytes)})), 100);
});
`,
      );
      await chmod(executable, 0o755);
      process.env.PIPER_MODEL_PATH = modelPath;
      process.env.PIPER_EXECUTABLE = executable;

      const synthesis = synthesizeLocalSpeech("  An offline paragraph.  ");
      await expect(synthesizeLocalSpeech("A second paragraph.")).rejects.toMatchObject({
        statusCode: 429,
      });
      const audio = await synthesis;

      expect(audio).toEqual(Buffer.from(wavBytes));

      const controller = new AbortController();
      const cancelledSynthesis = synthesizeLocalSpeech("cancel", controller.signal);
      await new Promise((resolve) => setTimeout(resolve, 50));
      controller.abort();
      await expect(cancelledSynthesis).rejects.toMatchObject({ statusCode: 499 });

      await expect(synthesizeLocalSpeech("Lock was released.")).resolves.toEqual(
        Buffer.from(wavBytes),
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
