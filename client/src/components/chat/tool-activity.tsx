import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  Wrench,
  XCircle,
} from "lucide-react";

export interface ToolActivity {
  id: string;
  type: string;
  status: "running" | "completed" | "failed" | "interrupted";
  parameters?: Record<string, unknown>;
  result?: unknown;
  error?: string;
  durationMs?: number;
}

export interface ToolActivityEvent {
  id: string;
  type: string;
  success?: boolean;
  parameters?: Record<string, unknown>;
  result?: unknown;
  error?: string;
  durationMs?: number;
}

export function updateToolActivity(
  activities: ToolActivity[],
  event: ToolActivityEvent,
): ToolActivity[] {
  const status: ToolActivity["status"] =
    event.success === undefined ? "running" : event.success ? "completed" : "failed";

  const extras: Partial<ToolActivity> = {};
  if (event.parameters !== undefined) extras.parameters = event.parameters;
  if (event.result !== undefined) extras.result = event.result;
  if (event.error !== undefined) extras.error = event.error;
  if (event.durationMs !== undefined) extras.durationMs = event.durationMs;

  const index = activities.findIndex((activity) => activity.id === event.id);
  if (index === -1) {
    return [...activities, { id: event.id, type: event.type, status, ...extras }];
  }
  return activities.map((activity, i) =>
    i === index ? { ...activity, status, ...extras } : activity,
  );
}

/**
 * Converts persisted `message.metadata.toolResults` entries into normalized
 * ToolActivity items so historical turns render identical collapsible cards.
 */
export function toolResultsToActivities(toolResults: unknown): ToolActivity[] {
  if (!Array.isArray(toolResults)) return [];
  const activities: ToolActivity[] = [];
  for (let i = 0; i < toolResults.length; i++) {
    const raw = toolResults[i];
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const type = typeof item.type === "string" && item.type.trim() ? item.type : "tool";
    const id =
      typeof item.toolId === "string" && item.toolId.trim()
        ? item.toolId
        : typeof item.id === "string" && item.id.trim()
          ? item.id
          : `tool-${i}-${type}`;
    const status: ToolActivity["status"] =
      item.success === false ? "failed" : "completed";
    const entry: ToolActivity = { id, type, status };
    if (item.parameters && typeof item.parameters === "object" && !Array.isArray(item.parameters)) {
      entry.parameters = item.parameters as Record<string, unknown>;
    }
    if (item.result !== undefined) entry.result = item.result;
    if (typeof item.error === "string" && item.error) entry.error = item.error;
    if (typeof item.durationMs === "number" && Number.isFinite(item.durationMs)) {
      entry.durationMs = item.durationMs;
    }
    activities.push(entry);
  }
  return activities;
}

const PREVIEW_KEYS = [
  "query",
  "path",
  "filePath",
  "command",
  "url",
  "title",
  "prompt",
  "summary",
  "action",
  "message",
  "text",
  "name",
];

function summarizeParameters(parameters?: Record<string, unknown>): string {
  if (!parameters) return "";
  for (const key of PREVIEW_KEYS) {
    const val = parameters[key];
    if (typeof val === "string" && val.trim()) {
      const compact = val.replace(/\s+/g, " ").trim();
      return compact.length > 72 ? `${compact.slice(0, 69)}…` : compact;
    }
  }
  const entries = Object.entries(parameters).filter(([, v]) => v !== undefined && v !== null);
  if (entries.length === 0) return "";
  const [firstKey, firstVal] = entries[0];
  const text =
    typeof firstVal === "string" ? firstVal : JSON.stringify(firstVal) ?? "";
  const compact = `${firstKey}: ${text.replace(/\s+/g, " ").trim()}`;
  return compact.length > 72 ? `${compact.slice(0, 69)}…` : compact;
}

function formatPayload(value: unknown, maxChars = 4000): string {
  if (value === undefined) return "";
  let text: string;
  if (typeof value === "string") {
    text = value;
  } else {
    try {
      text = JSON.stringify(value, null, 2);
    } catch {
      text = String(value);
    }
  }
  if (text.length > maxChars) {
    return `${text.slice(0, maxChars)}\n… (${text.length - maxChars} more chars truncated)`;
  }
  return text;
}

function formatDuration(ms?: number): string {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return "";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function StatusIcon({ status }: { status: ToolActivity["status"] }) {
  if (status === "running") {
    return <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-cyan-400" aria-hidden="true" />;
  }
  if (status === "completed") {
    return <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />;
  }
  if (status === "interrupted") {
    return <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />;
  }
  return <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" aria-hidden="true" />;
}

function ToolCallCard({ activity }: { activity: ToolActivity }) {
  const [expanded, setExpanded] = useState(activity.status === "failed");
  const hasDetails =
    (activity.parameters && Object.keys(activity.parameters).length > 0) ||
    activity.result !== undefined ||
    Boolean(activity.error);
  const argPreview = useMemo(
    () => summarizeParameters(activity.parameters),
    [activity.parameters],
  );
  const durationLabel = formatDuration(activity.durationMs);

  return (
    <li className="rounded-lg border border-border/70 bg-background/70 transition-colors hover:border-border">
      <button
        type="button"
        disabled={!hasDetails}
        aria-expanded={hasDetails ? expanded : undefined}
        onClick={() => hasDetails && setExpanded((open) => !open)}
        className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs ${
          hasDetails ? "cursor-pointer" : "cursor-default"
        }`}
      >
        <StatusIcon status={activity.status} />
        <span className="font-mono font-medium text-foreground">
          {activity.type}
        </span>
        <span className="sr-only">{`${activity.type} — ${activity.status}`}</span>
        {argPreview && (
          <span className="min-w-0 flex-1 truncate text-muted-foreground">
            {argPreview}
          </span>
        )}
        {!argPreview && <span className="flex-1" />}
        {durationLabel && (
          <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            {durationLabel}
          </span>
        )}
        <span
          className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium capitalize ${
            activity.status === "running"
              ? "bg-cyan-500/15 text-cyan-400"
              : activity.status === "completed"
                ? "bg-emerald-500/15 text-emerald-400"
                : activity.status === "interrupted"
                  ? "bg-amber-500/15 text-amber-400"
                  : "bg-rose-500/15 text-rose-400"
          }`}
        >
          {activity.status}
        </span>
        {hasDetails &&
          (expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          ))}
      </button>

      {hasDetails && expanded && (
        <div className="space-y-2 border-t border-border/60 bg-muted/30 px-3 py-2 text-[11px]">
          {activity.parameters && Object.keys(activity.parameters).length > 0 && (
            <div>
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Input
              </div>
              <pre className="max-h-40 overflow-auto rounded bg-background/90 p-2 font-mono text-[11px] text-foreground whitespace-pre-wrap break-words">
                {formatPayload(activity.parameters, 2000)}
              </pre>
            </div>
          )}

          {activity.error && (
            <div>
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-rose-400">
                Error
              </div>
              <pre className="max-h-40 overflow-auto rounded border border-rose-500/30 bg-rose-950/20 p-2 font-mono text-[11px] text-rose-300 whitespace-pre-wrap break-words">
                {activity.error}
              </pre>
            </div>
          )}

          {activity.result !== undefined && (
            <div>
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Output
              </div>
              <pre className="max-h-56 overflow-auto rounded bg-background/90 p-2 font-mono text-[11px] text-foreground whitespace-pre-wrap break-words">
                {formatPayload(activity.result)}
              </pre>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

export function ToolActivityIndicator({
  activities,
  defaultExpanded,
  variant = "live",
}: {
  activities: ToolActivity[];
  defaultExpanded?: boolean;
  variant?: "live" | "message";
}) {
  const hasRunning = activities.some((a) => a.status === "running");
  const hasFailed = activities.some((a) => a.status === "failed");
  const [groupOpen, setGroupOpen] = useState(
    defaultExpanded ?? (variant === "live" || hasRunning || hasFailed),
  );

  if (activities.length === 0) return null;

  const isExpanded = hasRunning || groupOpen;
  const completedCount = activities.filter((a) => a.status === "completed").length;
  const failedCount = activities.filter((a) => a.status === "failed").length;
  const runningCount = activities.filter((a) => a.status === "running").length;

  const summaryLabel = hasRunning
    ? `Running ${runningCount} of ${activities.length} tool ${activities.length === 1 ? "call" : "calls"}…`
    : failedCount > 0
      ? `Ran ${activities.length} tool ${activities.length === 1 ? "call" : "calls"} · ${completedCount} succeeded, ${failedCount} failed`
      : `Ran ${activities.length} tool ${activities.length === 1 ? "call" : "calls"}`;

  return (
    <div
      className={variant === "message" ? "mb-2.5" : "px-4 py-2"}
      role="status"
      aria-live="polite"
      data-testid="tool-activity-cards"
    >
      <div className="rounded-xl border border-border/80 bg-muted/40 overflow-hidden">
        <button
          type="button"
          onClick={() => setGroupOpen((open) => !open)}
          aria-expanded={isExpanded}
          className="flex w-full items-center gap-2 px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
        >
          {hasRunning ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-cyan-400" aria-hidden="true" />
          ) : (
            <Wrench className="h-3.5 w-3.5 shrink-0 text-primary/80" aria-hidden="true" />
          )}
          <span className="text-foreground/90">{summaryLabel}</span>
          <span className="flex-1" />
          {!isExpanded && (
            <span className="hidden sm:flex items-center gap-1 truncate max-w-[45%]">
              {activities.slice(0, 3).map((a) => (
                <span
                  key={a.id}
                  className="rounded bg-background/80 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground border border-border/50"
                >
                  {a.type}
                </span>
              ))}
              {activities.length > 3 && (
                <span className="text-[10px] text-muted-foreground">
                  +{activities.length - 3}
                </span>
              )}
            </span>
          )}
          {isExpanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
        </button>

        {isExpanded && (
          <ul className="space-y-1.5 border-t border-border/60 p-2">
            {activities.map((activity) => (
              <ToolCallCard key={activity.id} activity={activity} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
