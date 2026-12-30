export interface ClientError {
  message: string;
  source?: string;
  stack?: string;
  timestamp: string;
  url: string;
}

const MAX_ERRORS = 20;
const MAX_MESSAGE_LENGTH = 1000;
const recentErrors: ClientError[] = [];

function normalizeError(error: unknown, source: string): ClientError {
  const value = error instanceof Error ? error : new Error(String(error));
  return {
    message: value.message.slice(0, MAX_MESSAGE_LENGTH),
    source,
    stack: value.stack?.slice(0, MAX_MESSAGE_LENGTH),
    timestamp: new Date().toISOString(),
    url: window.location.href,
  };
}

export function reportClientError(error: unknown, source = "client"): void {
  const entry = normalizeError(error, source);
  const previous = recentErrors[0];
  if (previous?.message === entry.message && previous.source === entry.source) {
    return;
  }

  recentErrors.unshift(entry);
  recentErrors.splice(MAX_ERRORS);

  void fetch("/api/debug/client-errors", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ errors: [entry] }),
  }).catch(() => {
    // Reporting must never create a second failure loop.
  });
}

export function getRecentClientErrors(): ClientError[] {
  return recentErrors.slice(0, 10);
}

export function installClientErrorReporting(): () => void {
  const handleError = (event: ErrorEvent) => {
    reportClientError(event.error || event.message, "window.error");
  };
  const handleRejection = (event: PromiseRejectionEvent) => {
    reportClientError(event.reason, "unhandledrejection");
  };

  window.addEventListener("error", handleError);
  window.addEventListener("unhandledrejection", handleRejection);
  return () => {
    window.removeEventListener("error", handleError);
    window.removeEventListener("unhandledrejection", handleRejection);
  };
}
