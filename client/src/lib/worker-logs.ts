export interface WorkerLogEntry {
  id: string;
  timestamp: string;
  level: string;
  agentId?: string;
  taskId?: string;
  message: string;
}

export function formatWorkerLogLine(entry: WorkerLogEntry): string {
  const agent = entry.agentId ? `worker:${entry.agentId}` : "worker";
  const task = entry.taskId ? ` job:${entry.taskId}` : "";
  return sanitizeTerminalText(
    `[${entry.timestamp}] [${entry.level.toUpperCase()}] ${agent}${task} ${entry.message}`,
  );
}

export function sanitizeTerminalText(value: string): string {
  return Array.from(value, (character) => {
    const code = character.charCodeAt(0);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return `\\x${code.toString(16).padStart(2, "0").toUpperCase()}`;
    }
    return character;
  }).join("");
}
