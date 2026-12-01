import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import {
  ArrowLeft,
  ExternalLink,
  Globe,
  Loader2,
  Phone,
  RefreshCw,
  Rocket,
  Server,
  Webhook,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type NetworkingTargetKind = "server" | "service";
type NetworkingBackendId = "cloudflared" | "ngrok";
type NetworkingStatus = "stopped" | "starting" | "running" | "failed";
type NetworkingIngressStatus = "stopped" | "pending" | "ready" | "failed";
type NetworkingPublicBaseUrlSource = "environment" | "tunnel" | "replit" | "request" | null;

interface NetworkingTargetSummary {
  kind: NetworkingTargetKind;
  id: string;
  label: string;
  description: string;
  port: number;
  localUrl: string;
  serviceStatus?: "stopped" | "starting" | "running" | "failed";
  serviceId?: string | null;
}

interface NetworkingBackendAvailability {
  id: NetworkingBackendId;
  label: string;
  description: string;
  binary: string;
  available: boolean;
  ephemeralByDefault: boolean;
  previewOnly: boolean;
  authConfigured: boolean;
  warning: string | null;
}

interface NetworkingWebhookUrls {
  twilioVoice: string;
  twilioSms: string;
  twilioStatus: string;
  twilioRecording: string;
  orchestrationTemplate: string;
}

interface NetworkingLogEntry {
  timestamp: string;
  stream: "stdout" | "stderr" | "system";
  text: string;
}

interface NetworkingSessionSnapshot {
  id: string;
  name: string;
  backendId: NetworkingBackendId;
  targetKind: NetworkingTargetKind;
  targetId: string | null;
  port: number;
  status: NetworkingStatus;
  ingressStatus: NetworkingIngressStatus;
  pid: number | null;
  publicUrl: string | null;
  localUrl: string;
  targetLabel: string;
  targetDescription: string;
  backendLabel: string;
  warnings: string[];
  lastError: string | null;
  startedAt?: string;
  stoppedAt?: string;
  recentOutput: NetworkingLogEntry[];
  webhookUrls: NetworkingWebhookUrls | null;
}

interface NetworkingOverview {
  cwd: string;
  targets: NetworkingTargetSummary[];
  backends: NetworkingBackendAvailability[];
  sessions: NetworkingSessionSnapshot[];
  publicBaseUrl: string | null;
  publicBaseUrlSource: NetworkingPublicBaseUrlSource;
  webhookUrls: NetworkingWebhookUrls | null;
}

function formatTimestamp(value?: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString();
}

function statusVariant(status: NetworkingStatus | NetworkingIngressStatus): "default" | "secondary" | "destructive" | "outline" {
  if (status === "running" || status === "ready") {
    return "default";
  }
  if (status === "starting" || status === "pending") {
    return "secondary";
  }
  if (status === "failed") {
    return "destructive";
  }
  return "outline";
}

function sourceLabel(source: NetworkingPublicBaseUrlSource): string {
  switch (source) {
    case "environment":
      return "env";
    case "tunnel":
      return "tunnel";
    case "replit":
      return "replit";
    case "request":
      return "request";
    default:
      return "none";
  }
}

export default function NetworkingPage() {
  const [overview, setOverview] = useState<NetworkingOverview | null>(null);
  const [selectedTargetKey, setSelectedTargetKey] = useState<string>("");
  const [selectedBackendId, setSelectedBackendId] = useState<NetworkingBackendId | "">("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    if (!overview) {
      setLoading(true);
    }

    try {
      const response = await fetch("/api/networking/overview");
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Failed to load networking overview");
      }

      setOverview(data as NetworkingOverview);
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to load networking overview");
    } finally {
      setLoading(false);
    }
  }, [overview]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      void loadOverview();
    }, 5000);
    return () => window.clearInterval(interval);
  }, [loadOverview]);

  const availableBackends = useMemo(
    () => overview?.backends.filter((backend) => backend.available) ?? [],
    [overview]
  );

  useEffect(() => {
    if (!overview) {
      return;
    }

    if (!selectedTargetKey) {
      const defaultTarget = overview.targets.find((target) => target.kind === "server") ?? overview.targets[0];
      if (defaultTarget) {
        setSelectedTargetKey(`${defaultTarget.kind}:${defaultTarget.id}`);
      }
    }

    if (!selectedBackendId) {
      const defaultBackend = availableBackends[0];
      if (defaultBackend) {
        setSelectedBackendId(defaultBackend.id);
      }
    }
  }, [overview, availableBackends, selectedBackendId, selectedTargetKey]);

  const selectedTarget = useMemo(
    () => overview?.targets.find((target) => `${target.kind}:${target.id}` === selectedTargetKey) ?? null,
    [overview, selectedTargetKey]
  );

  const startSession = async () => {
    if (!selectedTarget || !selectedBackendId) {
      return;
    }

    setPendingAction("start");
    setError(null);
    setSuccessMessage(null);

    try {
      const response = await fetch("/api/networking/sessions/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          backendId: selectedBackendId,
          targetKind: selectedTarget.kind,
          targetId: selectedTarget.kind === "service" ? selectedTarget.id : undefined,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to start networking session");
      }

      await loadOverview();
      setSuccessMessage("Networking session started.");
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Failed to start networking session");
    } finally {
      setPendingAction(null);
    }
  };

  const mutateSession = async (sessionId: string, action: "stop" | "restart", success: string) => {
    setPendingAction(`${action}:${sessionId}`);
    setError(null);
    setSuccessMessage(null);

    try {
      const response = await fetch(`/api/networking/sessions/${encodeURIComponent(sessionId)}/${action}`, {
        method: "POST",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Networking action failed");
      }

      await loadOverview();
      setSuccessMessage(success);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Networking action failed");
    } finally {
      setPendingAction(null);
    }
  };

  return (
    <div className="min-h-screen bg-background flex flex-col" data-testid="page-networking">
      <header className="border-b bg-card px-4 py-3 flex-shrink-0">
        <div className="flex items-center gap-4">
          <Link href="/">
            <Button variant="ghost" size="icon">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div className="flex-1">
            <h1 className="text-xl font-semibold flex items-center gap-2">
              <Globe className="h-5 w-5 text-primary" />
              Networking & Tunnels
            </h1>
            <p className="text-sm text-muted-foreground">
              Expose local previews and webhook endpoints safely so publishing, callbacks, and integrations can reach this machine.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/publishing">
              <Button variant="outline">Publishing</Button>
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
              Loading networking overview…
            </div>
          ) : null}

          {overview ? (
            <>
              <div className="grid gap-6 xl:grid-cols-[1.05fr,0.95fr]">
                <Card>
                  <CardHeader>
                    <CardTitle>Start a tunnel</CardTitle>
                    <CardDescription>
                      Pick the Meowstik server for webhooks or a managed runtime service for public preview links.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="space-y-2">
                        <div className="text-sm font-medium">Target</div>
                        <Select value={selectedTargetKey || undefined} onValueChange={setSelectedTargetKey}>
                          <SelectTrigger>
                            <SelectValue placeholder="Choose a target" />
                          </SelectTrigger>
                          <SelectContent>
                            {overview.targets.map((target) => (
                              <SelectItem key={`${target.kind}:${target.id}`} value={`${target.kind}:${target.id}`}>
                                {target.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <div className="text-sm font-medium">Backend</div>
                        <Select value={selectedBackendId || undefined} onValueChange={(value) => setSelectedBackendId(value as NetworkingBackendId)}>
                          <SelectTrigger>
                            <SelectValue placeholder="Choose a tunnel backend" />
                          </SelectTrigger>
                          <SelectContent>
                            {overview.backends.map((backend) => (
                              <SelectItem key={backend.id} value={backend.id} disabled={!backend.available}>
                                {backend.label}{backend.available ? "" : " (not installed)"}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {selectedTarget ? (
                      <div className="rounded-lg border bg-muted/10 p-4 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="font-medium">{selectedTarget.label}</div>
                          <Badge variant="outline">port {selectedTarget.port}</Badge>
                          {selectedTarget.serviceStatus ? <Badge variant={statusVariant(selectedTarget.serviceStatus)}>{selectedTarget.serviceStatus}</Badge> : null}
                        </div>
                        <p className="text-sm text-muted-foreground">{selectedTarget.description}</p>
                        <a href={selectedTarget.localUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
                          <ExternalLink className="h-3 w-3" />
                          {selectedTarget.localUrl}
                        </a>
                      </div>
                    ) : null}

                    <div className="flex flex-wrap gap-2">
                      <Button disabled={!selectedTarget || !selectedBackendId || pendingAction !== null} onClick={() => void startSession()}>
                        {pendingAction === "start" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe className="h-4 w-4" />}
                        <span className="ml-2">Start tunnel</span>
                      </Button>
                      <Link href="/runtime">
                        <Button variant="outline">
                          <Server className="h-4 w-4" />
                          <span className="ml-2">Runtime</span>
                        </Button>
                      </Link>
                      <Link href="/communications">
                        <Button variant="outline">
                          <Phone className="h-4 w-4" />
                          <span className="ml-2">Communications</span>
                        </Button>
                      </Link>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Backend availability</CardTitle>
                    <CardDescription>Auto-detected local tunnel tools available on this machine right now.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {overview.backends.map((backend) => (
                      <div key={backend.id} className="rounded-lg border bg-muted/10 p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="font-medium">{backend.label}</div>
                          <Badge variant={backend.available ? "default" : "destructive"}>
                            {backend.available ? "available" : "missing"}
                          </Badge>
                          {backend.ephemeralByDefault ? <Badge variant="outline">ephemeral</Badge> : null}
                        </div>
                        <p className="mt-2 text-sm text-muted-foreground">{backend.description}</p>
                        {backend.warning ? <p className="mt-2 text-sm text-muted-foreground">{backend.warning}</p> : null}
                      </div>
                    ))}
                  </CardContent>
                </Card>
              </div>

              <div className="grid gap-6 xl:grid-cols-[0.95fr,1.05fr]">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <Webhook className="h-5 w-5 text-primary" />
                      Public webhook base
                    </CardTitle>
                    <CardDescription>
                      Twilio callbacks and orchestration webhooks should point at the active public base URL below.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={overview.publicBaseUrl ? "default" : "secondary"}>
                        {overview.publicBaseUrl ? "active" : "waiting"}
                      </Badge>
                      <Badge variant="outline">{sourceLabel(overview.publicBaseUrlSource)}</Badge>
                    </div>

                    {overview.publicBaseUrl ? (
                      <div className="rounded-lg border bg-muted/10 p-4 space-y-3">
                        <a href={overview.publicBaseUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-primary hover:underline break-all">
                          <ExternalLink className="h-3 w-3" />
                          {overview.publicBaseUrl}
                        </a>
                        <div className="space-y-2 text-sm">
                          <div className="font-medium">Webhook URLs</div>
                          <div className="space-y-1 text-muted-foreground">
                            <div className="break-all">{overview.webhookUrls?.twilioVoice}</div>
                            <div className="break-all">{overview.webhookUrls?.twilioSms}</div>
                            <div className="break-all">{overview.webhookUrls?.twilioStatus}</div>
                            <div className="break-all">{overview.webhookUrls?.orchestrationTemplate}</div>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-lg border bg-muted/10 p-4 text-sm text-muted-foreground">
                        Start a tunnel that targets the <strong>Meowstik server</strong> to generate webhook-ready public URLs.
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Current sessions</CardTitle>
                    <CardDescription>
                      {overview.sessions.length} saved networking session{overview.sessions.length === 1 ? "" : "s"}.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {overview.sessions.length === 0 ? (
                      <div className="rounded-lg border bg-muted/10 p-4 text-sm text-muted-foreground">
                        No tunnel sessions yet. Start one above to expose a preview or webhook target.
                      </div>
                    ) : (
                      <ScrollArea className="max-h-[34rem] pr-4">
                        <div className="space-y-4">
                          {overview.sessions.map((session) => {
                            const actionKey = `restart:${session.id}`;
                            const stopKey = `stop:${session.id}`;
                            const startLabel = session.status === "running" || session.status === "starting" ? "Restart" : "Start";
                            return (
                              <div key={session.id} className="rounded-lg border bg-muted/10 p-4 space-y-3">
                                <div className="flex flex-wrap items-center gap-2">
                                  <div className="font-medium">{session.name}</div>
                                  <Badge variant={statusVariant(session.status)}>{session.status}</Badge>
                                  <Badge variant={statusVariant(session.ingressStatus)}>{session.ingressStatus}</Badge>
                                  <Badge variant="outline">{session.backendLabel}</Badge>
                                </div>
                                <div className="grid gap-3 lg:grid-cols-[1fr,1fr]">
                                  <div>
                                    <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Local target</div>
                                    <div className="mt-1 text-sm">{session.targetLabel}</div>
                                    <a href={session.localUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline">
                                      <ExternalLink className="h-3 w-3" />
                                      {session.localUrl}
                                    </a>
                                  </div>
                                  <div>
                                    <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Public URL</div>
                                    {session.publicUrl ? (
                                      <a href={session.publicUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-sm text-primary hover:underline break-all">
                                        <ExternalLink className="h-3 w-3" />
                                        {session.publicUrl}
                                      </a>
                                    ) : (
                                      <div className="mt-1 text-sm text-muted-foreground">Waiting for tunnel URL</div>
                                    )}
                                  </div>
                                </div>

                                {session.lastError ? (
                                  <div className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                                    {session.lastError}
                                  </div>
                                ) : null}

                                {session.warnings.length > 0 ? (
                                  <div className="space-y-2">
                                    {session.warnings.map((warning) => (
                                      <div key={warning} className="rounded-md border border-border/60 bg-background/70 px-3 py-2 text-sm text-muted-foreground">
                                        {warning}
                                      </div>
                                    ))}
                                  </div>
                                ) : null}

                                <div className="flex flex-wrap gap-2">
                                  <Button
                                    size="sm"
                                    disabled={pendingAction !== null}
                                    onClick={() => void mutateSession(session.id, "restart", `${session.name} ${startLabel.toLowerCase()}ed.`)}
                                  >
                                    {pendingAction === actionKey ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe className="h-4 w-4" />}
                                    <span className="ml-2">{startLabel}</span>
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={pendingAction !== null || (session.status !== "running" && session.status !== "starting")}
                                    onClick={() => void mutateSession(session.id, "stop", `${session.name} stopped.`)}
                                  >
                                    {pendingAction === stopKey ? <Loader2 className="h-4 w-4 animate-spin" /> : <Server className="h-4 w-4" />}
                                    <span className="ml-2">Stop</span>
                                  </Button>
                                  {session.targetKind === "service" ? (
                                    <Link href="/publishing">
                                      <Button variant="outline" size="sm">
                                        <Rocket className="h-4 w-4" />
                                        <span className="ml-2">Publishing</span>
                                      </Button>
                                    </Link>
                                  ) : null}
                                </div>

                                <div className="text-xs text-muted-foreground">
                                  Started {formatTimestamp(session.startedAt)} • Stopped {formatTimestamp(session.stoppedAt)}
                                </div>

                                {session.recentOutput.length > 0 ? (
                                  <div className="rounded-lg border bg-background/80 p-3">
                                    <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Recent output</div>
                                    <div className="mt-2 space-y-1 font-mono text-xs">
                                      {session.recentOutput.slice(-6).map((entry, index) => (
                                        <div key={`${entry.timestamp}-${index}`} className="break-all">
                                          <span className="text-muted-foreground">[{entry.stream}]</span> {entry.text}
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                ) : null}
                              </div>
                            );
                          })}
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
    </div>
  );
}
