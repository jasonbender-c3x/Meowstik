import { spawn } from "node:child_process";
import { access, constants, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const MAX_TEXT_LENGTH = 5_000;
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const SYNTHESIS_TIMEOUT_MS = 60_000;
let synthesisInProgress = false;

export class LocalTtsError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = "LocalTtsError";
  }
}

function getPiperConfig() {
  const modelPath = process.env.PIPER_MODEL_PATH?.trim();
  return {
    executable: process.env.PIPER_EXECUTABLE?.trim() || "piper",
    modelPath: modelPath ? path.resolve(modelPath) : null,
  };
}

export async function isLocalTtsAvailable(): Promise<boolean> {
  const { modelPath } = getPiperConfig();
  if (!modelPath) return false;

  try {
    const model = await stat(modelPath);
    await access(modelPath, constants.R_OK);
    return model.isFile();
  } catch {
    return false;
  }
}

export async function synthesizeLocalSpeech(
  text: string,
  signal?: AbortSignal,
): Promise<Buffer> {
  if (typeof text !== "string" || !text.trim()) {
    throw new LocalTtsError("Text is required", 400);
  }
  if (text.length > MAX_TEXT_LENGTH) {
    throw new LocalTtsError(`Text must be ${MAX_TEXT_LENGTH} characters or fewer`, 400);
  }

  const { executable, modelPath } = getPiperConfig();
  if (!modelPath || !(await isLocalTtsAvailable())) {
    throw new LocalTtsError("Local Piper TTS is not configured", 501);
  }
  if (signal?.aborted) {
    throw new LocalTtsError("Local Piper synthesis was cancelled", 499);
  }
  if (synthesisInProgress) {
    throw new LocalTtsError("Local Piper is already synthesizing speech", 429);
  }
  synthesisInProgress = true;

  let tempDirectory: string | undefined;
  try {
    tempDirectory = await mkdtemp(path.join(os.tmpdir(), "meowstik-piper-"));
    const outputPath = path.join(tempDirectory, "speech.wav");
    return await new Promise<Buffer>((resolve, reject) => {
      let settled = false;
      let timeout: ReturnType<typeof setTimeout> | undefined;
      let child: ReturnType<typeof spawn> | undefined;
      const finish = (error?: Error, audio?: Buffer) => {
        if (settled) return;
        settled = true;
        if (timeout) clearTimeout(timeout);
        signal?.removeEventListener("abort", abort);
        if (error) child?.kill("SIGKILL");
        if (error) reject(error);
        else resolve(audio!);
      };

      const abort = () => finish(new LocalTtsError("Local Piper synthesis was cancelled", 499));
      try {
        child = spawn(executable, ["--model", modelPath, "--output_file", outputPath], {
          shell: false,
          windowsHide: true,
          stdio: ["pipe", "ignore", "ignore"],
        });
      } catch {
        finish(new LocalTtsError("Local Piper could not be started", 502));
        return;
      }

      timeout = setTimeout(
        () => finish(new LocalTtsError("Local Piper synthesis timed out", 502)),
        SYNTHESIS_TIMEOUT_MS,
      );
      signal?.addEventListener("abort", abort, { once: true });
      if (signal?.aborted) {
        abort();
        return;
      }

      child.on("error", (error: NodeJS.ErrnoException) => {
        finish(new LocalTtsError(
          error.code === "ENOENT"
            ? "Piper is not installed or is not available on PATH"
            : "Local Piper synthesis failed",
          error.code === "ENOENT" ? 501 : 502,
        ));
      });

      child.on("close", (code) => {
        if (settled) return;
        if (code !== 0) {
          finish(new LocalTtsError("Local Piper synthesis failed", 502));
          return;
        }
        void (async () => {
          try {
            const outputStats = await stat(outputPath);
            if (!outputStats.isFile() || outputStats.size > MAX_AUDIO_BYTES) {
              finish(new LocalTtsError("Local Piper output exceeded the size limit", 502));
              return;
            }
            const audio = await readFile(outputPath);
            if (
              audio.length < 12 ||
              audio.toString("ascii", 0, 4) !== "RIFF" ||
              audio.toString("ascii", 8, 12) !== "WAVE"
            ) {
              finish(new LocalTtsError("Local Piper returned invalid WAV audio", 502));
              return;
            }
            finish(undefined, audio);
          } catch {
            finish(new LocalTtsError("Local Piper synthesis failed", 502));
          }
        })();
      });

      child.stdin?.on("error", () => {
        finish(new LocalTtsError("Local Piper synthesis failed", 502));
      });
      child.stdin?.end(text.trim());
    });
  } finally {
    synthesisInProgress = false;
    if (tempDirectory) {
      await rm(tempDirectory, { recursive: true, force: true });
    }
  }
}
