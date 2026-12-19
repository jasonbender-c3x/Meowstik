import { execFile, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import { promises as fsp } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { nanoid } from "nanoid";
import { buildChildEnv, runtimeManager, type RuntimeServiceSnapshot } from "./runtime-manager";

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const NETWORKING_STATE_PATH = path.resolve(__dirname, "../../data/networking-sessions.json");
export const MEOWSTIK_SERVER_TARGET_ID = "meowstik-server";

const STOP_TIMEOUT_MS = 5000;
const KILL_TIMEOUT_MS = 2000;
const MAX_LOG_LINES = 200;
const MAX_LOG_LINE_LENGTH = 400;

const NETWORKING_BACKENDS = [
  {
    id: "cloudflared",
    label: "Cloudflare Quick Tunnel",
    description: "Expose a local port through a trycloudflare.com URL.",
    binary: "cloudflared",
    docsHint: "Install cloudflared to expose previews and webhook callbacks quickly.",
    ephemeralByDefault: true,
    previewOnly: false,
  },
  {
    id: "ngrok",
    label: "ngrok HTTP tunnel",
    description: "Expose a local port through an ngrok HTTPS URL.",
    binary: "ngrok",
    docsHint: "Install and authenticate ngrok to expose previews and callbacks.",
    ephemeralByDefault: true,
    previewOnly: false,
  },
] as const;

export type NetworkingBackendId = (typeof NETWORKING_BACKENDS)[number]["id"];
export type NetworkingTargetKind = "server" | "service";
export type NetworkingStatus = "stopped" | "starting" | "running" | "failed";
export type NetworkingIngressStatus = "stopped" | "pending" | "ready" | "failed";
export type NetworkingPublicBaseUrlSource = "environment" | "tunnel" | "replit" | "request" | null;

export interface NetworkingLogEntry {
  timestamp: string;
  stream: "stdout" | "stderr" | "system";
  text: string;
}

export interface NetworkingSessionDefinition {
  id: string;
  name: string;
  backendId: NetworkingBackendId;
  targetKind: NetworkingTargetKind;
  targetId: string | null;
  port: number;
  createdAt: string;
  updatedAt: string;
}

export interface NetworkingTargetSummary {
  kind: NetworkingTargetKind;
  id: string;
  label: string;
  description: string;
  port: number;
  localUrl: string;
  serviceStatus?: RuntimeServiceSnapshot["status"];
  serviceId?: string | null;
}

export interface NetworkingBackendAvailability {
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

export interface NetworkingWebhookUrls {
  twilioVoice: string;
  twilioSms: string;
  twilioStatus: string;
  twilioRecording: string;
  orchestrationTemplate: string;
}

export interface NetworkingSessionSnapshot extends NetworkingSessionDefinition {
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
  lastExitCode?: number | null;
  lastExitSignal?: string | null;
  recentOutput: NetworkingLogEntry[];
  webhookUrls: NetworkingWebhookUrls | null;
}

export interface NetworkingOverview {
  cwd: string;
  targets: NetworkingTargetSummary[];
  backends: NetworkingBackendAvailability[];
  sessions: NetworkingSessionSnapshot[];
  publicBaseUrl: string | null;
  publicBaseUrlSource: NetworkingPublicBaseUrlSource;
  webhookUrls: NetworkingWebhookUrls | null;
}

interface NetworkingProcessState {
  child: ChildProcess;
  pid: number;
  status: NetworkingStatus;
  stopRequested: boolean;
  publicUrl: string | null;
  lastError: string | null;
  startedAt: string;
  stoppedAt?: string;
  lastExitCode?: number | null;
  lastExitSignal?: string | null;
  recentOutput: NetworkingLogEntry[];
  exitPromise: Promise<void>;
  resolveExit: () => void;
}

function getDefaultServerPort(): number {
  const parsed = Number.parseInt(process.env.PORT || "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 5000;
}

function buildLocalUrl(port: number): string {
  return `http://127.0.0.1:${port}`;
}

function trimLogText(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter(Boolean)
    .map((line) => (line.length > MAX_LOG_LINE_LENGTH ? `${line.slice(0, MAX_LOG_LINE_LENGTH)}...` : line));
}

function normalizeSessionDefinition(input: unknown): NetworkingSessionDefinition | null {
  if (!input || typeof input !== "object") {
    return null;
  }

  const candidate = input as Partial<NetworkingSessionDefinition>;
  const backend = NETWORKING_BACKENDS.find((item) => item.id === candidate.backendId);
  if (!candidate.id || !backend || !candidate.name || !candidate.port) {
    return null;
  }

  const targetKind = candidate.targetKind === "service" ? "service" : "server";
  return {
    id: candidate.id,
    name: candidate.name,
    backendId: backend.id,
    targetKind,
    targetId: typeof candidate.targetId === "string" ? candidate.targetId : targetKind === "server" ? MEOWSTIK_SERVER_TARGET_ID : null,
    port: candidate.port,
    createdAt: typeof candidate.createdAt === "string" ? candidate.createdAt : new Date().toISOString(),
    updatedAt: typeof candidate.updatedAt === "string" ? candidate.updatedAt : new Date().toISOString(),
  };
}

function findUrlInText(text: string): string | null {
  const match = text.match(/https:\/\/[^\s"'<>]+/);
  return match ? normalizePublicBaseUrl(match[0]) : null;
}

export function normalizePublicBaseUrl(value?: string | null): string | null {
  if (!value) {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  try {
    const url = new URL(candidate);
    url.hash = "";
    url.search = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

export function resolvePreferredPublicBaseUrl(input: {
  configuredBaseUrl?: string | null;
  tunnelBaseUrl?: string | null;
  replitDomain?: string | null;
  requestHost?: string | null;
}): { baseUrl: string | null; source: NetworkingPublicBaseUrlSource } {
  const configured = normalizePublicBaseUrl(input.configuredBaseUrl);
  if (configured) {
    return { baseUrl: configured, source: "environment" };
  }

  const tunnel = normalizePublicBaseUrl(input.tunnelBaseUrl);
  if (tunnel) {
    return { baseUrl: tunnel, source: "tunnel" };
  }

  const replit = normalizePublicBaseUrl(input.replitDomain ? `https://${input.replitDomain}` : null);
  if (replit) {
    return { baseUrl: replit, source: "replit" };
  }

  const request = normalizePublicBaseUrl(input.requestHost ? `https://${input.requestHost}` : null);
  if (request) {
    return { baseUrl: request, source: "request" };
  }

  return { baseUrl: null, source: null };
}

export function buildNetworkingWebhookUrls(baseUrl: string): NetworkingWebhookUrls {
  const normalized = normalizePublicBaseUrl(baseUrl);
  if (!normalized) {
    throw new Error("A valid public base URL is required");
  }

  return {
    twilioVoice: `${normalized}/api/twilio/voice`,
    twilioSms: `${normalized}/api/twilio/sms`,
    twilioStatus: `${normalized}/api/twilio/status`,
    twilioRecording: `${normalized}/api/twilio/recording`,
    orchestrationTemplate: `${normalized}/api/orchestration/webhook/:triggerId`,
  };
}

export function extractTunnelPublicUrl(backendId: NetworkingBackendId, text: string): string | null {
  if (backendId === "ngrok") {
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) {
        continue;
      }

      try {
        const parsed = JSON.parse(trimmed) as Record<string, unknown>;
        for (const key of ["url", "addr", "msg"] as const) {
          const value = parsed[key];
          if (typeof value === "string") {
            const url = findUrlInText(value);
            if (url) {
              return url;
            }
          }
        }
      } catch {
        const url = findUrlInText(trimmed);
        if (url) {
          return url;
        }
      }
    }
    return null;
  }

  return findUrlInText(text);
}

function buildTunnelCommand(backendId: NetworkingBackendId, port: number): { command: string; args: string[] } {
  const targetUrl = buildLocalUrl(port);

  if (backendId === "cloudflared") {
    return {
      command: "cloudflared",
      args: ["tunnel", "--url", targetUrl, "--no-autoupdate"],
    };
  }

  return {
    command: "ngrok",
    args: ["http", targetUrl, "--log", "stdout", "--log-format", "json"],
  };
}

async function commandExists(command: string): Promise<boolean> {
  try {
    await execFileAsync("which", [command], {
      timeout: 3000,
      maxBuffer: 64 * 1024,
    });
    return true;
  } catch {
    return false;
  }
}

async function detectNgrokAuthConfigured(): Promise<boolean> {
  try {
    await execFileAsync("ngrok", ["config", "check"], {
      timeout: 3000,
      maxBuffer: 128 * 1024,
    });
    return true;
  } catch {
    return false;
  }
}

function describeTargetFromService(service: RuntimeServiceSnapshot): NetworkingTargetSummary | null {
  if (!service.port) {
    return null;
  }

  return {
    kind: "service",
    id: service.id,
    label: service.name,
    description: `${service.command} • ${service.status}`,
    port: service.port,
    localUrl: buildLocalUrl(service.port),
    serviceStatus: service.status,
    serviceId: service.id,
  };
}

class NetworkingManager {
  private definitions: NetworkingSessionDefinition[] = [];
  private processStates = new Map<string, NetworkingProcessState>();
  private initialized = false;
  private persistChain: Promise<void> = Promise.resolve();

  private async ensureLoaded(): Promise<void> {
    if (this.initialized) {
      return;
    }

    await fsp.mkdir(path.dirname(NETWORKING_STATE_PATH), { recursive: true });
    if (!fs.existsSync(NETWORKING_STATE_PATH)) {
      await fsp.writeFile(NETWORKING_STATE_PATH, "[]\n", "utf8");
    }

    const raw = await fsp.readFile(NETWORKING_STATE_PATH, "utf8");
    const parsed = JSON.parse(raw) as unknown[];
    this.definitions = Array.isArray(parsed)
      ? parsed.map((item) => normalizeSessionDefinition(item)).filter((item): item is NetworkingSessionDefinition => !!item)
      : [];
    this.initialized = true;
  }

  private async persistDefinitions(): Promise<void> {
    const payload = JSON.stringify(this.definitions, null, 2);
    this.persistChain = this.persistChain.then(async () => {
      const tempPath = `${NETWORKING_STATE_PATH}.tmp`;
      await fsp.writeFile(tempPath, `${payload}\n`, "utf8");
      await fsp.rename(tempPath, NETWORKING_STATE_PATH);
    });

    await this.persistChain;
  }

  private getDefinition(id: string): NetworkingSessionDefinition {
    const definition = this.definitions.find((item) => item.id === id);
    if (!definition) {
      throw new Error("Networking session not found");
    }
    return definition;
  }

  private appendLog(state: NetworkingProcessState, stream: NetworkingLogEntry["stream"], text: string): void {
    for (const line of trimLogText(text)) {
      state.recentOutput.push({
        timestamp: new Date().toISOString(),
        stream,
        text: line,
      });
    }

    if (state.recentOutput.length > MAX_LOG_LINES) {
      state.recentOutput.splice(0, state.recentOutput.length - MAX_LOG_LINES);
    }
  }

  private async detectBackends(): Promise<NetworkingBackendAvailability[]> {
    return Promise.all(
      NETWORKING_BACKENDS.map(async (backend) => {
        const available = await commandExists(backend.binary);
        const authConfigured = backend.id === "ngrok" && available ? await detectNgrokAuthConfigured() : available;
        let warning: string | null = null;

        if (!available) {
          warning = backend.docsHint;
        } else if (backend.ephemeralByDefault) {
          warning = "Public URLs are ephemeral by default and may need to be reconfigured after restart.";
        }

        if (backend.id === "ngrok" && available && !authConfigured) {
          warning = "ngrok is installed but not authenticated. Public URLs will be ephemeral until auth is configured.";
        }

        return {
          id: backend.id,
          label: backend.label,
          description: backend.description,
          binary: backend.binary,
          available,
          ephemeralByDefault: backend.ephemeralByDefault,
          previewOnly: backend.previewOnly,
          authConfigured,
          warning,
        };
      })
    );
  }

  private buildTargets(services: RuntimeServiceSnapshot[]): NetworkingTargetSummary[] {
    const serverPort = getDefaultServerPort();
    const targets: NetworkingTargetSummary[] = [
      {
        kind: "server",
        id: MEOWSTIK_SERVER_TARGET_ID,
        label: "Meowstik server",
        description: "Expose the app itself for Twilio callbacks, orchestration webhooks, and local control-plane previews.",
        port: serverPort,
        localUrl: buildLocalUrl(serverPort),
      },
    ];

    for (const service of services) {
      const target = describeTargetFromService(service);
      if (target) {
        targets.push(target);
      }
    }

    return targets;
  }

  private resolveTargetFromDefinition(
    definition: NetworkingSessionDefinition,
    targets: NetworkingTargetSummary[],
  ): NetworkingTargetSummary {
    const target =
      targets.find((item) => item.kind === definition.targetKind && item.id === (definition.targetId ?? MEOWSTIK_SERVER_TARGET_ID)) ??
      null;

    if (target) {
      return target;
    }

    if (definition.targetKind === "service") {
      return {
        kind: "service",
        id: definition.targetId || definition.id,
        label: "Missing runtime service",
        description: "The runtime service that was previously exposed is no longer available.",
        port: definition.port,
        localUrl: buildLocalUrl(definition.port),
        serviceStatus: "stopped",
        serviceId: definition.targetId,
      };
    }

    return {
      kind: "server",
      id: MEOWSTIK_SERVER_TARGET_ID,
      label: "Meowstik server",
      description: "Expose the app itself for Twilio callbacks, orchestration webhooks, and local control-plane previews.",
      port: definition.port,
      localUrl: buildLocalUrl(definition.port),
    };
  }

  private buildSessionWarnings(
    definition: NetworkingSessionDefinition,
    backend: NetworkingBackendAvailability | undefined,
    state: NetworkingProcessState | undefined,
  ): string[] {
    const warnings: string[] = [];

    if (backend?.warning) {
      warnings.push(backend.warning);
    }

    if (definition.targetKind !== "server") {
      warnings.push("Twilio and orchestration webhooks require a tunnel that targets the Meowstik server.");
    }

    if (state?.status === "running" && !state.publicUrl) {
      warnings.push("Tunnel process is running but the public URL has not been detected yet.");
    }

    return warnings;
  }

  private async buildSessionSnapshot(
    definition: NetworkingSessionDefinition,
    targets: NetworkingTargetSummary[],
    backends: NetworkingBackendAvailability[],
  ): Promise<NetworkingSessionSnapshot> {
    const state = this.processStates.get(definition.id);
    const backend = backends.find((item) => item.id === definition.backendId);
    const target = this.resolveTargetFromDefinition(definition, targets);
    const ingressStatus: NetworkingIngressStatus =
      state?.status === "failed"
        ? "failed"
        : state?.status === "running"
          ? state.publicUrl
            ? "ready"
            : "pending"
          : state?.status === "starting"
            ? "pending"
            : "stopped";

    return {
      ...definition,
      status: state?.status ?? "stopped",
      ingressStatus,
      pid: state?.status === "starting" || state?.status === "running" ? state.pid : null,
      publicUrl: state?.publicUrl ?? null,
      localUrl: target.localUrl,
      targetLabel: target.label,
      targetDescription: target.description,
      backendLabel: backend?.label ?? definition.backendId,
      warnings: this.buildSessionWarnings(definition, backend, state),
      lastError: state?.lastError ?? null,
      startedAt: state?.startedAt,
      stoppedAt: state?.stoppedAt,
      lastExitCode: state?.lastExitCode,
      lastExitSignal: state?.lastExitSignal,
      recentOutput: state?.recentOutput ?? [],
      webhookUrls: target.kind === "server" && state?.publicUrl ? buildNetworkingWebhookUrls(state.publicUrl) : null,
    };
  }

  private getActiveTunnelBaseUrl(): string | null {
    const candidates = this.definitions
      .filter((definition) => definition.targetKind === "server")
      .map((definition) => ({ definition, state: this.processStates.get(definition.id) }))
      .filter(
        (item): item is { definition: NetworkingSessionDefinition; state: NetworkingProcessState } =>
          !!item.state && item.state.status === "running" && !!item.state.publicUrl
      )
      .sort((left, right) => Date.parse(left.state.startedAt) - Date.parse(right.state.startedAt));

    return candidates.at(-1)?.state.publicUrl ?? null;
  }

  async getPreferredPublicBaseUrlDetails(requestHost?: string | null): Promise<{ baseUrl: string | null; source: NetworkingPublicBaseUrlSource }> {
    await this.ensureLoaded();
    return resolvePreferredPublicBaseUrl({
      configuredBaseUrl: process.env.BASE_URL ?? null,
      tunnelBaseUrl: this.getActiveTunnelBaseUrl(),
      replitDomain: process.env.REPLIT_DEV_DOMAIN ?? null,
      requestHost: requestHost ?? null,
    });
  }

  async getPreferredPublicBaseUrl(requestHost?: string | null): Promise<string | null> {
    const details = await this.getPreferredPublicBaseUrlDetails(requestHost);
    return details.baseUrl;
  }

  async getOverview(): Promise<NetworkingOverview> {
    await this.ensureLoaded();

    const [services, backends, baseUrlDetails] = await Promise.all([
      runtimeManager.listServices(),
      this.detectBackends(),
      this.getPreferredPublicBaseUrlDetails(),
    ]);
    const targets = this.buildTargets(services);
    const sessions = await Promise.all(this.definitions.map((definition) => this.buildSessionSnapshot(definition, targets, backends)));

    return {
      cwd: process.cwd(),
      targets,
      backends,
      sessions,
      publicBaseUrl: baseUrlDetails.baseUrl,
      publicBaseUrlSource: baseUrlDetails.source,
      webhookUrls: baseUrlDetails.baseUrl ? buildNetworkingWebhookUrls(baseUrlDetails.baseUrl) : null,
    };
  }

  private async resolveStartTarget(input: {
    targetKind: NetworkingTargetKind;
    targetId?: string | null;
  }): Promise<NetworkingTargetSummary> {
    const targets = this.buildTargets(await runtimeManager.listServices());
    if (input.targetKind === "server") {
      return targets.find((item) => item.kind === "server")!;
    }

    const target = targets.find((item) => item.kind === "service" && item.id === input.targetId);
    if (!target) {
      throw new Error("Select a runtime service with an exposed port before starting a tunnel.");
    }
    return target;
  }

  private buildDefinitionName(target: NetworkingTargetSummary, backendId: NetworkingBackendId): string {
    const backend = NETWORKING_BACKENDS.find((item) => item.id === backendId)!;
    return `${target.label} via ${backend.label}`;
  }

  private async upsertDefinition(input: {
    backendId: NetworkingBackendId;
    target: NetworkingTargetSummary;
  }): Promise<NetworkingSessionDefinition> {
    const existing =
      this.definitions.find(
        (definition) =>
          definition.backendId === input.backendId &&
          definition.targetKind === input.target.kind &&
          (definition.targetId ?? MEOWSTIK_SERVER_TARGET_ID) === input.target.id
      ) ?? null;

    if (existing) {
      existing.name = this.buildDefinitionName(input.target, input.backendId);
      existing.port = input.target.port;
      existing.updatedAt = new Date().toISOString();
      await this.persistDefinitions();
      return existing;
    }

    const now = new Date().toISOString();
    const definition: NetworkingSessionDefinition = {
      id: nanoid(),
      name: this.buildDefinitionName(input.target, input.backendId),
      backendId: input.backendId,
      targetKind: input.target.kind,
      targetId: input.target.id,
      port: input.target.port,
      createdAt: now,
      updatedAt: now,
    };

    this.definitions.push(definition);
    await this.persistDefinitions();
    return definition;
  }

  async startSession(input: {
    backendId: NetworkingBackendId;
    targetKind: NetworkingTargetKind;
    targetId?: string | null;
  }): Promise<NetworkingSessionSnapshot> {
    await this.ensureLoaded();
    const backends = await this.detectBackends();
    const backend = backends.find((item) => item.id === input.backendId);
    if (!backend?.available) {
      throw new Error(`Tunnel backend is not available: ${input.backendId}`);
    }

    const target = await this.resolveStartTarget(input);
    const definition = await this.upsertDefinition({
      backendId: input.backendId,
      target,
    });
    const existing = this.processStates.get(definition.id);
    if (existing && (existing.status === "starting" || existing.status === "running")) {
      throw new Error("Networking session is already running");
    }

    const { command, args } = buildTunnelCommand(definition.backendId, target.port);
    const child = spawn(command, args, {
      cwd: process.cwd(),
      env: buildChildEnv(process.env),
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    if (!child.pid) {
      throw new Error("Failed to start networking session");
    }

    let resolveExit = () => {};
    const exitPromise = new Promise<void>((resolve) => {
      resolveExit = resolve;
    });

    const state: NetworkingProcessState = {
      child,
      pid: child.pid,
      status: "starting",
      stopRequested: false,
      publicUrl: null,
      lastError: null,
      startedAt: new Date().toISOString(),
      recentOutput: [],
      exitPromise,
      resolveExit,
    };

    this.processStates.set(definition.id, state);
    this.appendLog(state, "system", `Opening ${backend.label} for ${target.localUrl}`);

    const consumeOutput = (stream: NetworkingLogEntry["stream"], chunk: Buffer | string) => {
      const text = chunk.toString();
      this.appendLog(state, stream, text);
      const publicUrl = extractTunnelPublicUrl(definition.backendId, text);
      if (publicUrl && state.publicUrl !== publicUrl) {
        state.publicUrl = publicUrl;
        state.lastError = null;
        this.appendLog(state, "system", `Public URL detected: ${publicUrl}`);
      }
    };

    child.stdout?.on("data", (chunk) => consumeOutput("stdout", chunk));
    child.stderr?.on("data", (chunk) => consumeOutput("stderr", chunk));

    child.once("spawn", () => {
      state.status = "running";
      this.appendLog(state, "system", `Tunnel started with PID ${state.pid}`);
    });

    child.once("error", (error) => {
      state.status = "failed";
      state.lastError = error.message;
      state.stoppedAt = new Date().toISOString();
      state.lastExitCode = null;
      state.lastExitSignal = null;
      this.appendLog(state, "system", `Failed to start tunnel: ${error.message}`);
      state.resolveExit();
    });

    child.once("exit", (code, signal) => {
      state.status = state.stopRequested || code === 0 ? "stopped" : "failed";
      state.lastError = state.stopRequested ? null : state.lastError || `Tunnel exited unexpectedly (${signal ?? code ?? "unknown"})`;
      state.stoppedAt = new Date().toISOString();
      state.lastExitCode = code;
      state.lastExitSignal = signal ?? null;
      this.appendLog(
        state,
        "system",
        state.stopRequested
          ? `Tunnel stopped (${signal ?? code ?? "unknown"})`
          : `Tunnel exited unexpectedly (${signal ?? code ?? "unknown"})`
      );
      state.resolveExit();
    });

    await new Promise<void>((resolve, reject) => {
      child.once("spawn", () => resolve());
      child.once("error", (error) => reject(error));
    });

    definition.updatedAt = new Date().toISOString();
    await this.persistDefinitions();

    const targets = this.buildTargets(await runtimeManager.listServices());
    return this.buildSessionSnapshot(definition, targets, backends);
  }

  async stopSession(id: string): Promise<NetworkingSessionSnapshot> {
    await this.ensureLoaded();
    const definition = this.getDefinition(id);
    const state = this.processStates.get(id);
    const services = await runtimeManager.listServices();
    const targets = this.buildTargets(services);
    const backends = await this.detectBackends();

    if (!state || (state.status !== "starting" && state.status !== "running")) {
      return this.buildSessionSnapshot(definition, targets, backends);
    }

    state.stopRequested = true;
    this.appendLog(state, "system", "Stopping tunnel");

    const killGroup = (signal: NodeJS.Signals) => {
      if (process.platform === "win32") {
        state.child.kill(signal);
      } else {
        process.kill(-state.pid, signal);
      }
    };

    try {
      killGroup("SIGTERM");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") {
        throw error;
      }
    }

    await Promise.race([
      state.exitPromise,
      new Promise<void>((resolve) => setTimeout(resolve, STOP_TIMEOUT_MS)),
    ]);

    if (!state.stoppedAt) {
      this.appendLog(state, "system", "Tunnel did not exit after SIGTERM; sending SIGKILL");
      try {
        killGroup("SIGKILL");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") {
          throw error;
        }
      }

      await Promise.race([
        state.exitPromise,
        new Promise<void>((resolve) => setTimeout(resolve, KILL_TIMEOUT_MS)),
      ]);
    }

    if (!state.stoppedAt) {
      throw new Error("Networking session did not stop cleanly");
    }

    definition.updatedAt = new Date().toISOString();
    await this.persistDefinitions();
    return this.buildSessionSnapshot(definition, targets, backends);
  }

  async restartSession(id: string): Promise<NetworkingSessionSnapshot> {
    await this.ensureLoaded();
    const definition = this.getDefinition(id);
    await this.stopSession(id);
    return this.startSession({
      backendId: definition.backendId,
      targetKind: definition.targetKind,
      targetId: definition.targetId,
    });
  }

  async stopAllSessions(): Promise<void> {
    await this.ensureLoaded();

    for (const definition of [...this.definitions]) {
      const status = this.processStates.get(definition.id)?.status;
      if (status === "starting" || status === "running") {
        await this.stopSession(definition.id);
      }
    }
  }

  async replaceDefinitions(input: unknown): Promise<void> {
    await this.ensureLoaded();
    await this.stopAllSessions();
    this.processStates.clear();
    const parsed = Array.isArray(input) ? input : [];
    this.definitions = parsed
      .map((item) => normalizeSessionDefinition(item))
      .filter((item): item is NetworkingSessionDefinition => !!item);
    await this.persistDefinitions();
  }
}

export const networkingManager = new NetworkingManager();
