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
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, (character) => {
    const code = character.charCodeAt(0);
    return `\\x${code.toString(16).padStart(2, "0").toUpperCase()}`;
  });
}
