import { describe, expect, it } from "vitest";
import { formatWorkerLogLine, sanitizeTerminalText } from "../client/src/lib/worker-logs";

describe("worker terminal log formatting", () => {
  it("escapes control characters before writing log content to xterm", () => {
    expect(sanitizeTerminalText("line one\n\u001b[31mline two\u0000"))
      .toBe("line one\\x0A\\x1B[31mline two\\x00");
  });

  it("includes worker identity and level in a safe single-line entry", () => {
    expect(formatWorkerLogLine({
      id: "log-1",
      timestamp: "2026-12-15T00:00:00.000Z",
      level: "info",
      agentId: "worker-1",
      taskId: "job-1",
      message: "Worker started job\n",
    })).toBe("[2026-12-15T00:00:00.000Z] [INFO] worker:worker-1 job:job-1 Worker started job\\x0A");
  });
});
