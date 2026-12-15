import React from "react";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";

export interface ToolActivity {
  id: string;
  type: string;
  status: "running" | "completed" | "failed" | "interrupted";
}

export function updateToolActivity(
  activities: ToolActivity[],
  event: { id: string; type: string; success?: boolean },
): ToolActivity[] {
  const status = event.success === undefined ? "running" : event.success ? "completed" : "failed";
  const index = activities.findIndex((activity) => activity.id === event.id);
  if (index === -1) return [...activities, { id: event.id, type: event.type, status }];
  return activities.map((activity, i) => i === index ? { ...activity, status } : activity);
}

export function ToolActivityIndicator({ activities }: { activities: ToolActivity[] }) {
  if (activities.length === 0) return null;

  return (
    <div className="px-4 py-2 text-sm text-muted-foreground" role="status" aria-live="polite">
      <div className="font-medium">Tool activity</div>
      <ul className="mt-1 space-y-1">
        {activities.map((activity) => (
          <li key={activity.id} className="flex items-center gap-2">
            {activity.status === "running" ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : activity.status === "completed" ? (
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            ) : (
              <XCircle className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{activity.type} — {activity.status}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
