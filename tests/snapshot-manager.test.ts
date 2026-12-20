import { describe, expect, it } from "vitest";
import { buildSnapshotSelectionWarnings, expandSnapshotComponents } from "../server/services/snapshot-manager";

describe("snapshot-manager helpers", () => {
  it("adds trackedRepositories when code snapshots are selected", () => {
    expect(expandSnapshotComponents(["environment", "code"])).toEqual([
      "environment",
      "trackedRepositories",
      "code",
    ]);
  });

  it("warns about component combinations that need extra care", () => {
    expect(buildSnapshotSelectionWarnings(["publishing", "networking", "database", "code"])).toEqual([
      "Publishing snapshots reference runtime service IDs, so restoring runtime alongside publishing is usually safer.",
      "Networking snapshots may reference runtime service IDs, so restoring runtime alongside networking is usually safer.",
      "Repository revision snapshots only cover committed tracked files. Untracked files stay on disk.",
      "Database restore points require a Meowstik restart when restored.",
    ]);
  });
});
