import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import {
  ArrowLeft,
  CheckCircle2,
  Database,
  GitBranch,
  Globe,
  Loader2,
  RefreshCw,
  Rocket,
  Save,
  Server,
  Shield,
  TriangleAlert,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";

type SnapshotComponent =
  | "database"
  | "environment"
  | "runtime"
  | "publishing"
  | "networking"
  | "trackedRepositories"
  | "code";

interface SnapshotComponentDescriptor {
  id: SnapshotComponent;
  label: string;
  description: string;
}

interface SnapshotSummary {
  id: string;
  name: string;
  description: string | null;
  components: SnapshotComponent[];
  createdAt: string;
  warnings: string[];
  codeRepositoryCount: number;
  lastRestoredAt: string | null;
  lastRestoreStatus: "succeeded" | "failed" | null;
  lastRestoreMessage: string | null;
  restartRequiredOnRestore: boolean;
}

interface SnapshotOverview {
  cwd: string;
  snapshotRootPath: string;
  availableComponents: SnapshotComponentDescriptor[];
  currentState: {
    databaseExists: boolean;
    databasePath: string;
    managedEnvironmentVariables: number;
    runtimeServices: number;
    publishingProjects: number;
    publishingDeployments: number;
    networkingSessions: number;
    trackedRepositories: number;
    restorableCodeRepositories: number;
  };
  snapshots: SnapshotSummary[];
}

interface SnapshotRestoreResult {
  snapshot: SnapshotSummary;
  restoredComponents: SnapshotComponent[];
  restartRequired: boolean;
  message: string;
  warnings: string[];
}

const COMPONENT_ORDER: SnapshotComponent[] = [
  "database",
  "environment",
  "runtime",
  "publishing",
  "networking",
  "trackedRepositories",
  "code",
];

const COMPONENT_ICONS: Record<SnapshotComponent, ReactNode> = {
  database: <Database className="h-4 w-4" />,
  environment: <Shield className="h-4 w-4" />,
  runtime: <Server className="h-4 w-4" />,
  publishing: <Rocket className="h-4 w-4" />,
  networking: <Globe className="h-4 w-4" />,
  trackedRepositories: <GitBranch className="h-4 w-4" />,
  code: <GitBranch className="h-4 w-4" />,
};

function formatTimestamp(value?: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString();
}

function expandComponents(components: SnapshotComponent[]): SnapshotComponent[] {
  const expanded = Array.from(new Set(components));
  if (expanded.includes("code") && !expanded.includes("trackedRepositories")) {
    expanded.push("trackedRepositories");
  }
  return COMPONENT_ORDER.filter((component) => expanded.includes(component));
}

function selectionWarnings(components: SnapshotComponent[]): string[] {
  const expanded = expandComponents(components);
  const warnings: string[] = [];

  if (expanded.includes("publishing") && !expanded.includes("runtime")) {
    warnings.push("Publishing snapshots usually restore more cleanly alongside runtime service definitions.");
  }
  if (expanded.includes("networking") && !expanded.includes("runtime")) {
    warnings.push("Networking snapshots can refer to runtime services, so restoring runtime with them is usually safer.");
  }
  if (expanded.includes("code")) {
    warnings.push("Repository revision restore points only cover committed tracked files. Untracked files stay on disk.");
  }
  if (expanded.includes("database")) {
    warnings.push("Database restores require a Meowstik restart once the restore finishes.");
  }

  return warnings;
}

export default function SnapshotsPage() {
  const [overview, setOverview] = useState<SnapshotOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedComponents, setSelectedComponents] = useState<SnapshotComponent[]>([
    "database",
    "environment",
    "runtime",
    "publishing",
    "networking",
    "code",
  ]);
  const [restoreTarget, setRestoreTarget] = useState<SnapshotSummary | null>(null);
  const [restoreComponents, setRestoreComponents] = useState<SnapshotComponent[]>([]);
  const [confirmRestore, setConfirmRestore] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/snapshots/overview");
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Failed to load snapshots");
      }
      setOverview(data as SnapshotOverview);
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to load snapshots");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const createWarnings = useMemo(() => selectionWarnings(selectedComponents), [selectedComponents]);
  const restoreWarnings = useMemo(() => selectionWarnings(restoreComponents), [restoreComponents]);

  const toggleCreateComponent = (component: SnapshotComponent, checked: boolean) => {
    const next = checked
      ? expandComponents([...selectedComponents, component])
      : expandComponents(selectedComponents.filter((value) => value !== component && !(component === "trackedRepositories" && value === "code")));
    setSelectedComponents(next.filter((value) => checked || value !== component));
  };

  const toggleRestoreComponent = (component: SnapshotComponent, checked: boolean) => {
    const next = checked
      ? expandComponents([...restoreComponents, component])
      : expandComponents(restoreComponents.filter((value) => value !== component && !(component === "trackedRepositories" && value === "code")));
    setRestoreComponents(next.filter((value) => checked || value !== component));
  };

  const createSnapshot = async () => {
    setPendingAction("create");
    setError(null);
    setSuccessMessage(null);

    try {
      const response = await fetch("/api/snapshots/snapshots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name || undefined,
          description: description || undefined,
          components: expandComponents(selectedComponents),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Failed to create snapshot");
      }

      setOverview(data as SnapshotOverview);
      setName("");
      setDescription("");
      setSuccessMessage("Restore point created.");
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Failed to create snapshot");
    } finally {
      setPendingAction(null);
    }
  };

  const beginRestore = (snapshot: SnapshotSummary) => {
    setRestoreTarget(snapshot);
    setRestoreComponents(expandComponents(snapshot.components));
    setConfirmRestore(false);
    setError(null);
    setSuccessMessage(null);
  };

  const applyRestore = async () => {
    if (!restoreTarget) {
      return;
    }

    setPendingAction(`restore:${restoreTarget.id}`);
    setError(null);
    setSuccessMessage(null);

    try {
      const response = await fetch(`/api/snapshots/snapshots/${encodeURIComponent(restoreTarget.id)}/restore`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          components: expandComponents(restoreComponents),
          confirm: confirmRestore,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Failed to restore snapshot");
      }

      const result = data as SnapshotRestoreResult;
      setOverview((current) =>
        current
          ? {
              ...current,
              snapshots: current.snapshots.map((snapshot) =>
                snapshot.id === result.snapshot.id ? result.snapshot : snapshot
              ),
            }
          : current
      );
      setSuccessMessage(result.message);
      setRestoreTarget(null);
      setConfirmRestore(false);

      if (!result.restartRequired) {
        await loadOverview();
      }
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Failed to restore snapshot");
    } finally {
      setPendingAction(null);
    }
  };

  return (
    <div className="min-h-screen bg-background flex flex-col" data-testid="page-snapshots">
      <header className="border-b bg-card px-4 py-3 flex-shrink-0">
        <div className="flex items-center gap-4">
          <Link href="/">
            <Button variant="ghost" size="icon">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div className="flex-1">
            <h1 className="text-xl font-semibold flex items-center gap-2">
              <Save className="h-5 w-5 text-primary" />
              Backups & Snapshots
            </h1>
            <p className="text-sm text-muted-foreground">
              Create restore points for local code, config, secrets, tunnels, and data before risky changes.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/database">
              <Button variant="outline">Database</Button>
            </Link>
            <Link href="/environment">
              <Button variant="outline">Environment</Button>
            </Link>
            <Button onClick={() => void loadOverview()} variant="ghost" size="icon">
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-hidden">
        <div className="max-w-7xl mx-auto p-6 space-y-6">
          {error ? (
            <div className="rounded-lg border border-destructive/50 bg-destructive/5 px-4 py-3 text-sm text-destructive">
              {error}
            </div>
          ) : null}

          {successMessage ? (
            <div className="rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-primary">
              {successMessage}
            </div>
          ) : null}

          {loading && !overview ? (
            <div className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading restore points…
            </div>
          ) : null}

          {overview ? (
            <>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Managed state</CardDescription>
                    <CardTitle className="text-2xl">{overview.currentState.managedEnvironmentVariables}</CardTitle>
                  </CardHeader>
                  <CardContent className="text-sm text-muted-foreground">
                    env vars • {overview.currentState.runtimeServices} runtime services • {overview.currentState.networkingSessions} tunnels
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Repositories</CardDescription>
                    <CardTitle className="text-2xl">{overview.currentState.restorableCodeRepositories}</CardTitle>
                  </CardHeader>
                  <CardContent className="text-sm text-muted-foreground">
                    restorable repos • {overview.currentState.trackedRepositories} tracked definitions
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Publishing state</CardDescription>
                    <CardTitle className="text-2xl">{overview.currentState.publishingProjects}</CardTitle>
                  </CardHeader>
                  <CardContent className="text-sm text-muted-foreground">
                    {overview.currentState.publishingDeployments} deployment records captured locally
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Database</CardDescription>
                    <CardTitle className="text-2xl">{overview.currentState.databaseExists ? "Ready" : "Missing"}</CardTitle>
                  </CardHeader>
                  <CardContent className="text-sm text-muted-foreground break-all">
                    {overview.currentState.databasePath}
                  </CardContent>
                </Card>
              </div>

              <div className="grid gap-6 xl:grid-cols-[1.05fr,0.95fr]">
                <Card>
                  <CardHeader>
                    <CardTitle>Create a restore point</CardTitle>
                    <CardDescription>
                      Component-aware snapshots let you capture only the local state you want to recover later.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="snapshot-name">Name</Label>
                        <Input id="snapshot-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Before rollback work" />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="snapshot-description">Description</Label>
                        <Textarea
                          id="snapshot-description"
                          value={description}
                          onChange={(event) => setDescription(event.target.value)}
                          rows={2}
                          placeholder="Optional notes about what this restore point protects."
                        />
                      </div>
                    </div>

                    <div className="grid gap-3 md:grid-cols-2">
                      {overview.availableComponents.map((component) => {
                        const checked = selectedComponents.includes(component.id);
                        const locked = component.id === "trackedRepositories" && selectedComponents.includes("code");
                        return (
                          <label key={component.id} htmlFor={`restore-component-${component.id}`} className="flex items-start gap-3 rounded-lg border p-3 cursor-pointer">
                            <Checkbox
                              id={`restore-component-${component.id}`}
                              checked={checked}
                              disabled={locked}
                              onCheckedChange={(value) => toggleCreateComponent(component.id, value === true)}
                            />
                            <div className="space-y-1">
                              <div className="flex items-center gap-2 text-sm font-medium">
                                {COMPONENT_ICONS[component.id]}
                                {component.label}
                              </div>
                              <p className="text-sm text-muted-foreground">{component.description}</p>
                            </div>
                          </label>
                        );
                      })}
                    </div>

                    {createWarnings.length > 0 ? (
                      <div className="rounded-lg border bg-muted/10 p-4 space-y-2">
                        <div className="flex items-center gap-2 text-sm font-medium">
                          <TriangleAlert className="h-4 w-4 text-amber-500" />
                          Restore warnings
                        </div>
                        <div className="space-y-1 text-sm text-muted-foreground">
                          {createWarnings.map((warning) => (
                            <div key={warning}>{warning}</div>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    <Button disabled={pendingAction !== null} onClick={() => void createSnapshot()}>
                      {pendingAction === "create" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                      <span className="ml-2">Create restore point</span>
                    </Button>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Existing restore points</CardTitle>
                    <CardDescription>
                      {overview.snapshots.length} restore point{overview.snapshots.length === 1 ? "" : "s"} stored under {overview.snapshotRootPath}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {overview.snapshots.length === 0 ? (
                      <div className="rounded-lg border bg-muted/10 p-4 text-sm text-muted-foreground">
                        No restore points yet. Create one before risky database imports, rollback work, or environment changes.
                      </div>
                    ) : (
                      <ScrollArea className="max-h-[38rem] pr-4">
                        <div className="space-y-4">
                          {overview.snapshots.map((snapshot) => (
                            <div key={snapshot.id} className="rounded-lg border bg-muted/10 p-4 space-y-3">
                              <div className="flex flex-wrap items-center gap-2">
                                <div className="font-medium">{snapshot.name}</div>
                                {snapshot.lastRestoreStatus ? (
                                  <Badge variant={snapshot.lastRestoreStatus === "succeeded" ? "default" : "destructive"}>
                                    {snapshot.lastRestoreStatus}
                                  </Badge>
                                ) : null}
                                {snapshot.restartRequiredOnRestore ? <Badge variant="outline">restart required</Badge> : null}
                              </div>

                              {snapshot.description ? (
                                <p className="text-sm text-muted-foreground">{snapshot.description}</p>
                              ) : null}

                              <div className="flex flex-wrap gap-2">
                                {snapshot.components.map((component) => (
                                  <Badge key={component} variant="secondary" className="flex items-center gap-1">
                                    {COMPONENT_ICONS[component]}
                                    {overview.availableComponents.find((item) => item.id === component)?.label ?? component}
                                  </Badge>
                                ))}
                              </div>

                              <div className="text-xs text-muted-foreground">
                                Created {formatTimestamp(snapshot.createdAt)} • Last restored {formatTimestamp(snapshot.lastRestoredAt)}
                              </div>

                              {snapshot.lastRestoreMessage ? (
                                <div className="rounded-md border bg-background/70 px-3 py-2 text-sm text-muted-foreground">
                                  {snapshot.lastRestoreMessage}
                                </div>
                              ) : null}

                              {snapshot.warnings.length > 0 ? (
                                <div className="space-y-2">
                                  {snapshot.warnings.map((warning) => (
                                    <div key={warning} className="rounded-md border bg-background/70 px-3 py-2 text-sm text-muted-foreground">
                                      {warning}
                                    </div>
                                  ))}
                                </div>
                              ) : null}

                              <div className="flex flex-wrap gap-2">
                                <Button
                                  size="sm"
                                  disabled={pendingAction !== null}
                                  onClick={() => beginRestore(snapshot)}
                                  data-testid={`button-restore-${snapshot.id}`}
                                >
                                  {pendingAction === `restore:${snapshot.id}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                                  <span className="ml-2">Restore</span>
                                </Button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </ScrollArea>
                    )}
                  </CardContent>
                </Card>
              </div>
            </>
          ) : null}
        </div>
      </main>

      <Dialog open={!!restoreTarget} onOpenChange={(open) => (!open ? setRestoreTarget(null) : undefined)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Restore {restoreTarget?.name}</DialogTitle>
            <DialogDescription>
              Choose exactly which components to restore. Meowstik will apply them intentionally and warn when a restart is required.
            </DialogDescription>
          </DialogHeader>

          {restoreTarget ? (
            <div className="space-y-4">
              <div className="grid gap-3 md:grid-cols-2">
                {overview?.availableComponents
                  .filter((component) => restoreTarget.components.includes(component.id))
                  .map((component) => {
                    const checked = restoreComponents.includes(component.id);
                    const locked = component.id === "trackedRepositories" && restoreComponents.includes("code");
                    return (
                      <label key={component.id} htmlFor={`restore-component-${component.id}`} className="flex items-start gap-3 rounded-lg border p-3 cursor-pointer">
                        <Checkbox
                          id={`restore-component-${component.id}`}
                          checked={checked}
                          disabled={locked}
                          onCheckedChange={(value) => toggleRestoreComponent(component.id, value === true)}
                        />
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 text-sm font-medium">
                            {COMPONENT_ICONS[component.id]}
                            {component.label}
                          </div>
                          <p className="text-sm text-muted-foreground">{component.description}</p>
                        </div>
                      </label>
                    );
                  })}
              </div>

              <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4 space-y-2">
                <div className="flex items-center gap-2 text-sm font-medium text-amber-700 dark:text-amber-300">
                  <TriangleAlert className="h-4 w-4" />
                  Intentional restore
                </div>
                <div className="space-y-1 text-sm text-muted-foreground">
                  {[...restoreTarget.warnings, ...restoreWarnings].map((warning) => (
                    <div key={warning}>{warning}</div>
                  ))}
                </div>
              </div>

              <label htmlFor="confirm-restore" className="flex items-start gap-3 rounded-lg border p-3 cursor-pointer">
                <Checkbox id="confirm-restore" checked={confirmRestore} onCheckedChange={(value) => setConfirmRestore(value === true)} />
                <div className="space-y-1 text-sm">
                  <div className="font-medium">I understand this can overwrite current local state.</div>
                  <p className="text-muted-foreground">
                    Database restores require a restart. Code restores switch repositories into detached HEAD at the saved commit.
                  </p>
                </div>
              </label>
            </div>
          ) : null}

          <DialogFooter>
            <Button variant="outline" onClick={() => setRestoreTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={!confirmRestore || pendingAction !== null || restoreComponents.length === 0}
              onClick={() => void applyRestore()}
            >
              {pendingAction?.startsWith("restore:") ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              <span className="ml-2">Apply restore</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
