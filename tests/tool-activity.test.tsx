import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ToolActivityIndicator, updateToolActivity } from "../client/src/components/chat/tool-activity";
import type { ToolActivity } from "../client/src/components/chat/tool-activity";

describe("tool activity", () => {
  it("tracks overlapping calls independently, including repeated tool types", () => {
    let activities: ToolActivity[] = [];
    activities = updateToolActivity(activities, { id: "1", type: "web_search" });
    activities = updateToolActivity(activities, { id: "2", type: "web_search" });
    activities = updateToolActivity(activities, { id: "2", type: "web_search", success: false });
    expect(activities).toEqual([
      { id: "1", type: "web_search", status: "running" },
      { id: "2", type: "web_search", status: "failed" },
    ]);
    activities = updateToolActivity(activities, { id: "1", type: "web_search", success: true });
    expect(activities[0].status).toBe("completed");
    expect(activities[1].status).toBe("failed");
  });

  it("shows each status accessibly and hides an empty list", () => {
    expect(renderToStaticMarkup(<ToolActivityIndicator activities={[]} />)).toBe("");
    const markup = renderToStaticMarkup(<ToolActivityIndicator activities={[
      { id: "1", type: "terminal", status: "running" },
      { id: "2", type: "file_get", status: "completed" },
      { id: "3", type: "web_search", status: "failed" },
      { id: "4", type: "camera", status: "interrupted" },
    ]} />);
    expect(markup).toContain('role="status"');
    expect(markup).toContain("terminal — running");
    expect(markup).toContain("file_get — completed");
    expect(markup).toContain("web_search — failed");
    expect(markup).toContain("camera — interrupted");
  });

  it("records a result even if the start event was missed", () => {
    expect(updateToolActivity([], { id: "1", type: "terminal", success: false })).toEqual([
      { id: "1", type: "terminal", status: "failed" },
    ]);
  });
});
