import { execFile } from "node:child_process";
import fs from "node:fs";
import { promises as fsp } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { nanoid } from "nanoid";
import { closeDb, rawDb, SQLITE_DB_PATH } from "../db";
import {
  ENVIRONMENT_OVERRIDES_PATH,
  ENVIRONMENT_STATE_PATH,
  environmentManager,
} from "./environment-manager";
import { GIT_REPOSITORIES_PATH, gitManager, type ManagedGitRepositoryDefinition } from "./git-manager";
import { NETWORKING_STATE_PATH, networkingManager } from "./networking-manager";
import { PUBLISHING_STATE_PATH, publishingManager } from "./publishing-manager";
import { RUNTIME_DATA_PATH, runtimeManager, type RuntimeServiceDefinition } from "./runtime-manager";

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const SNAPSHOT_ROOT_PATH = path.resolve(__dirname, "../../data/snapshots");
export const SNAPSHOT_INDEX_PATH = path.join(SNAPSHOT_ROOT_PATH, "index.json");

const SNAPSHOT_COMPONENTS = [
  "database",
  "environment",
  "runtime",
  "publishing",
  "networking",
  "trackedRepositories",
  "code",
] as const;

const SNAPSHOT_COMPONENT_LABELS: Record<SnapshotComponent, string> = {
  database: "Database",
  environment: "Secrets & config",
  runtime: "Runtime services",
  publishing: "Publishing & deployments",
  networking: "Networking & tunnels",
  trackedRepositories: "Tracked repositories",
  code: "Repository revisions",
};

export type SnapshotComponent = (typeof SNAPSHOT_COMPONENTS)[number];

export interface SnapshotComponentDescriptor {
  id: SnapshotComponent;
  label: string;
  description: string;
}

export interface SnapshotCodeRepository {
  id: string;
  name: string;
  path: string;
  source: "workspace" | "tracked";
  hash: string;
  shortHash: string;
  branchName: string | null;
  detachedHead: boolean;
  untrackedCount: number;
}

export interface SnapshotSummary {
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

interface SnapshotManifest extends SnapshotSummary {
  files: Partial<Record<Exclude<SnapshotComponent, "code">, string>>;
  codeRepositories: SnapshotCodeRepository[];
}

interface SnapshotIndexFile {
  snapshots: SnapshotSummary[];
  updatedAt: string | null;
}

export interface SnapshotOverview {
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

export interface SnapshotCreateInput {
  name?: string | null;
  description?: string | null;
  components: SnapshotComponent[];
}

export interface SnapshotRestoreInput {
  components: SnapshotComponent[];
  confirm: boolean;
}

export interface SnapshotRestoreResult {
  snapshot: SnapshotSummary;
  restoredComponents: SnapshotComponent[];
  restartRequired: boolean;
  message: string;
  warnings: string[];
}

interface GitRestorePreflight {
  hasTrackedChanges: boolean;
  error?: string;
}

const EMPTY_INDEX: SnapshotIndexFile = {
  snapshots: [],
  updatedAt: null,
};

function getSnapshotComponentDescriptors(): SnapshotComponentDescriptor[] {
  return [
    {
      id: "database",
      label: SNAPSHOT_COMPONENT_LABELS.database,
      description: "Capture the local SQLite database so Meowstik data can be restored intentionally.",
    },
    {
      id: "environment",
      label: SNAPSHOT_COMPONENT_LABELS.environment,
      description: "Capture managed environment variables and generated overrides.",
    },
    {
      id: "runtime",
      label: SNAPSHOT_COMPONENT_LABELS.runtime,
      description: "Capture the managed runtime service definitions Meowstik starts locally.",
    },
    {
      id: "publishing",
      label: SNAPSHOT_COMPONENT_LABELS.publishing,
      description: "Capture publishing history, linked services, and deployment state.",
    },
    {
      id: "networking",
      label: SNAPSHOT_COMPONENT_LABELS.networking,
      description: "Capture networking session definitions and public tunnel configuration.",
    },
    {
      id: "trackedRepositories",
      label: SNAPSHOT_COMPONENT_LABELS.trackedRepositories,
      description: "Capture the tracked repository registry Meowstik uses for Git, Publishing, and Deployments.",
    },
    {
      id: "code",
      label: SNAPSHOT_COMPONENT_LABELS.code,
      description: "Capture exact repository revisions for clean tracked repos and restore them in detached HEAD mode.",
    },
  ];
}

function uniqueComponents(components: SnapshotComponent[]): SnapshotComponent[] {
  return Array.from(new Set(components));
}

export function expandSnapshotComponents(components: SnapshotComponent[]): SnapshotComponent[] {
  const expanded = uniqueComponents(components);
  if (expanded.includes("code") && !expanded.includes("trackedRepositories")) {
    expanded.push("trackedRepositories");
  }
  return SNAPSHOT_COMPONENTS.filter((component) => expanded.includes(component));
}

export function buildSnapshotSelectionWarnings(components: SnapshotComponent[]): string[] {
  const warnings: string[] = [];
  const expanded = expandSnapshotComponents(components);

  if (expanded.includes("publishing") && !expanded.includes("runtime")) {
    warnings.push("Publishing snapshots reference runtime service IDs, so restoring runtime alongside publishing is usually safer.");
  }

  if (expanded.includes("networking") && !expanded.includes("runtime")) {
    warnings.push("Networking snapshots may reference runtime service IDs, so restoring runtime alongside networking is usually safer.");
  }

  if (expanded.includes("code")) {
    warnings.push("Repository revision snapshots only cover committed tracked files. Untracked files stay on disk.");
  }

  if (expanded.includes("database")) {
    warnings.push("Database restore points require a Meowstik restart when restored.");
  }

  return warnings;
}

function sanitizeSnapshotName(name?: string | null): string {
  const trimmed = name?.trim();
  if (trimmed) {
    return trimmed.slice(0, 120);
  }

  return `Restore point ${new Date().toLocaleString()}`;
}

function isSnapshotComponent(value: string): value is SnapshotComponent {
  return (SNAPSHOT_COMPONENTS as readonly string[]).includes(value);
}

function createSnapshotDirName(id: string): string {
  return `snapshot-${id}`;
}

function snapshotPath(id: string): string {
  return path.join(SNAPSHOT_ROOT_PATH, createSnapshotDirName(id));
}

function manifestPath(dirPath: string): string {
  return path.join(dirPath, "manifest.json");
}

function normalizeIndex(input: unknown): SnapshotIndexFile {
  if (!input || typeof input !== "object") {
    return { ...EMPTY_INDEX };
  }

  const candidate = input as Partial<SnapshotIndexFile>;
  const snapshots = Array.isArray(candidate.snapshots)
    ? candidate.snapshots.filter((item): item is SnapshotSummary => !!item && typeof item === "object" && typeof (item as SnapshotSummary).id === "string")
    : [];

  return {
    snapshots,
    updatedAt: typeof candidate.updatedAt === "string" ? candidate.updatedAt : null,
  };
}

async function readJsonFile<T>(filePath: string): Promise<T> {
  return JSON.parse(await fsp.readFile(filePath, "utf8")) as T;
}

async function writeJsonFile(filePath: string, value: unknown): Promise<void> {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp`;
  await fsp.writeFile(tempPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await fsp.rename(tempPath, filePath);
}

async function removeDirectoryIfExists(targetPath: string): Promise<void> {
  await fsp.rm(targetPath, { recursive: true, force: true });
}

async function copyFileIfExists(sourcePath: string, destinationPath: string): Promise<boolean> {
  const stat = await fsp.stat(sourcePath).catch(() => null);
  if (!stat?.isFile()) {
    return false;
  }

  await fsp.mkdir(path.dirname(destinationPath), { recursive: true });
  await fsp.copyFile(sourcePath, destinationPath);
  return true;
}

async function readArrayCount(filePath: string, property?: string): Promise<number> {
  const parsed = await readJsonFile<unknown>(filePath).catch(() => null);
  if (!parsed) {
    return 0;
  }

  if (!property) {
    return Array.isArray(parsed) ? parsed.length : 0;
  }

  const value = (parsed as Record<string, unknown>)[property];
  return Array.isArray(value) ? value.length : 0;
}

async function readPublishingCounts(): Promise<{ projects: number; deployments: number }> {
  const parsed = await readJsonFile<unknown>(PUBLISHING_STATE_PATH).catch(() => null);
  if (!parsed || typeof parsed !== "object") {
    return { projects: 0, deployments: 0 };
  }

  const projects = Array.isArray((parsed as Record<string, unknown>).projects)
    ? ((parsed as Record<string, unknown>).projects as Array<Record<string, unknown>>)
    : [];

  return {
    projects: projects.length,
    deployments: projects.reduce((total, project) => total + (Array.isArray(project.deployments) ? project.deployments.length : 0), 0),
  };
}

async function inspectRepositoryRestoreState(repoPath: string, hash: string): Promise<GitRestorePreflight> {
  const stat = await fsp.stat(repoPath).catch(() => null);
  if (!stat?.isDirectory()) {
    return { hasTrackedChanges: false, error: `Repository path is missing on disk: ${repoPath}` };
  }

  const [workingTree, staged, hashCheck] = await Promise.all([
    execFileAsync("git", ["diff", "--quiet"], { cwd: repoPath }).then(() => 0).catch((error: Error & { code?: number }) => error.code ?? -1),
    execFileAsync("git", ["diff", "--cached", "--quiet"], { cwd: repoPath }).then(() => 0).catch((error: Error & { code?: number }) => error.code ?? -1),
    execFileAsync("git", ["cat-file", "-e", `${hash}^{commit}`], { cwd: repoPath }).then(() => 0).catch((error: Error & { code?: number }) => error.code ?? -1),
  ]);

  if (hashCheck !== 0) {
    return { hasTrackedChanges: false, error: `Snapshot commit ${hash.slice(0, 7)} is unavailable in ${repoPath}.` };
  }

  return {
    hasTrackedChanges: workingTree === 1 || staged === 1,
    error: workingTree < 0 || staged < 0 ? `Unable to inspect repository state for ${repoPath}.` : undefined,
  };
}

async function ensureManagersReady(components: SnapshotComponent[]): Promise<void> {
  const expanded = expandSnapshotComponents(components);
  const tasks: Promise<unknown>[] = [];

  if (expanded.includes("environment")) {
    tasks.push(environmentManager.getState());
  }
  if (expanded.includes("runtime")) {
    tasks.push(runtimeManager.listServices());
  }
  if (expanded.includes("publishing")) {
    tasks.push(publishingManager.getOverview());
  }
  if (expanded.includes("networking")) {
    tasks.push(networkingManager.getOverview());
  }
  if (expanded.includes("trackedRepositories") || expanded.includes("code")) {
    tasks.push(gitManager.getOverview());
  }

  await Promise.all(tasks);
}

class SnapshotManager {
  private snapshotChain: Promise<void> = Promise.resolve();

  private async withSnapshotLock<T>(operation: () => Promise<T>): Promise<T> {
    const previous = this.snapshotChain;
    let result: T | undefined;
    const next = previous.catch(() => undefined).then(async () => {
      result = await operation();
    });
    this.snapshotChain = next.then(() => undefined, () => undefined);
    await next;
    return result as T;
  }

  private async ensureSnapshotRoot(): Promise<void> {
    await fsp.mkdir(SNAPSHOT_ROOT_PATH, { recursive: true });
    if (!fs.existsSync(SNAPSHOT_INDEX_PATH)) {
      await writeJsonFile(SNAPSHOT_INDEX_PATH, EMPTY_INDEX);
    }
  }

  private async readIndex(): Promise<SnapshotIndexFile> {
    await this.ensureSnapshotRoot();
    const parsed = await readJsonFile<unknown>(SNAPSHOT_INDEX_PATH).catch(() => EMPTY_INDEX);
    return normalizeIndex(parsed);
  }

  private async persistIndex(index: SnapshotIndexFile): Promise<void> {
    index.updatedAt = new Date().toISOString();
    await writeJsonFile(SNAPSHOT_INDEX_PATH, index);
  }

  private async readManifest(id: string): Promise<SnapshotManifest> {
    const filePath = manifestPath(snapshotPath(id));
    return readJsonFile<SnapshotManifest>(filePath);
  }

  private async buildCodeSnapshot(): Promise<{ repositories: SnapshotCodeRepository[]; warnings: string[] }> {
    const overview = await gitManager.getOverview();
    const repositories = overview.repositories.filter((repository) => repository.availability === "ready");

    if (repositories.length === 0) {
      throw new Error("No ready repositories are available for a code snapshot.");
    }

    const snapshots = await Promise.all(
      repositories.map(async (repository) => {
        const [status, revision] = await Promise.all([
          gitManager.getRepositoryStatus(repository.id),
          gitManager.getRevisionSnapshot(repository.id),
        ]);

        if (status.stagedCount > 0 || status.unstagedCount > 0) {
          throw new Error(`Repository ${repository.name} has tracked changes. Commit or stash them before creating a code snapshot.`);
        }

        if (!revision.hash || !revision.shortHash) {
          throw new Error(`Repository ${repository.name} has no restorable HEAD revision.`);
        }

        return {
          id: repository.id,
          name: repository.name,
          path: repository.path,
          source: repository.source,
          hash: revision.hash,
          shortHash: revision.shortHash,
          branchName: revision.branchName,
          detachedHead: revision.detachedHead,
          untrackedCount: status.untrackedCount,
        } satisfies SnapshotCodeRepository;
      })
    );

    const warnings: string[] = [];
    if (snapshots.some((repository) => repository.untrackedCount > 0)) {
      warnings.push("Untracked repository files are left on disk and are not captured in code restore points.");
    }
    if (snapshots.some((repository) => repository.source === "workspace")) {
      warnings.push("This restore point includes the Meowstik workspace repo. Restoring it rolls the app code back on the next restart.");
    }

    return { repositories: snapshots, warnings };
  }

  private async writeManifest(directoryPath: string, manifest: SnapshotManifest): Promise<void> {
    await writeJsonFile(manifestPath(directoryPath), manifest);
  }

  private async updateSnapshotSummary(
    id: string,
    updater: (summary: SnapshotSummary) => SnapshotSummary
  ): Promise<SnapshotSummary> {
    const index = await this.readIndex();
    const existing = index.snapshots.find((snapshot) => snapshot.id === id);
    if (!existing) {
      throw new Error("Snapshot not found");
    }

    const next = updater(existing);
    index.snapshots = index.snapshots.map((snapshot) => (snapshot.id === id ? next : snapshot));
    await this.persistIndex(index);
    return next;
  }

  async getOverview(): Promise<SnapshotOverview> {
    await this.ensureSnapshotRoot();
    await ensureManagersReady(["environment", "runtime", "publishing", "networking", "trackedRepositories"]);
    const index = await this.readIndex();
    const gitOverview = await gitManager.getOverview();
    const publishingCounts = await readPublishingCounts();
    const [environmentCount, runtimeCount, networkingCount, trackedRepositoryCount] = await Promise.all([
      readArrayCount(ENVIRONMENT_STATE_PATH, "variables"),
      readArrayCount(RUNTIME_DATA_PATH),
      readArrayCount(NETWORKING_STATE_PATH),
      readArrayCount(GIT_REPOSITORIES_PATH),
    ]);

    return {
      cwd: process.cwd(),
      snapshotRootPath: SNAPSHOT_ROOT_PATH,
      availableComponents: getSnapshotComponentDescriptors(),
      currentState: {
        databaseExists: fs.existsSync(SQLITE_DB_PATH),
        databasePath: SQLITE_DB_PATH,
        managedEnvironmentVariables: environmentCount,
        runtimeServices: runtimeCount,
        publishingProjects: publishingCounts.projects,
        publishingDeployments: publishingCounts.deployments,
        networkingSessions: networkingCount,
        trackedRepositories: trackedRepositoryCount,
        restorableCodeRepositories: gitOverview.repositories.filter((repository) => repository.availability === "ready").length,
      },
      snapshots: index.snapshots.slice().sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
    };
  }

  async createSnapshot(input: SnapshotCreateInput): Promise<SnapshotOverview> {
    return this.withSnapshotLock(async () => {
      const components = expandSnapshotComponents(input.components.filter(isSnapshotComponent));
      if (components.length === 0) {
        throw new Error("Choose at least one component to capture.");
      }

      await this.ensureSnapshotRoot();
      await ensureManagersReady(components);

      const id = nanoid();
      const createdAt = new Date().toISOString();
      const tempDir = path.join(SNAPSHOT_ROOT_PATH, `.tmp-${id}`);
      const finalDir = snapshotPath(id);
      const warnings = buildSnapshotSelectionWarnings(components);
      const files: SnapshotManifest["files"] = {};
      let codeRepositories: SnapshotCodeRepository[] = [];

      await removeDirectoryIfExists(tempDir);
      await fsp.mkdir(tempDir, { recursive: true });

      try {
        if (components.includes("database")) {
          const databaseDirectory = path.join(tempDir, "database");
          await fsp.mkdir(databaseDirectory, { recursive: true });
          const snapshotDbPath = path.join(databaseDirectory, "meowstik.db");
          await rawDb.backup(snapshotDbPath);
          files.database = path.relative(tempDir, snapshotDbPath);
        }

        if (components.includes("environment")) {
          const environmentDirectory = path.join(tempDir, "environment");
          await fsp.mkdir(environmentDirectory, { recursive: true });
          const stateCopied = await copyFileIfExists(
            ENVIRONMENT_STATE_PATH,
            path.join(environmentDirectory, path.basename(ENVIRONMENT_STATE_PATH))
          );
          const overridesCopied = await copyFileIfExists(
            ENVIRONMENT_OVERRIDES_PATH,
            path.join(environmentDirectory, path.basename(ENVIRONMENT_OVERRIDES_PATH))
          );
          if (stateCopied) {
            files.environment = path.relative(tempDir, path.join(environmentDirectory, path.basename(ENVIRONMENT_STATE_PATH)));
          }
        }

        if (components.includes("runtime")) {
          const runtimeDirectory = path.join(tempDir, "runtime");
          await fsp.mkdir(runtimeDirectory, { recursive: true });
          await copyFileIfExists(RUNTIME_DATA_PATH, path.join(runtimeDirectory, path.basename(RUNTIME_DATA_PATH)));
          files.runtime = path.relative(tempDir, path.join(runtimeDirectory, path.basename(RUNTIME_DATA_PATH)));
        }

        if (components.includes("publishing")) {
          const publishingDirectory = path.join(tempDir, "publishing");
          await fsp.mkdir(publishingDirectory, { recursive: true });
          await copyFileIfExists(PUBLISHING_STATE_PATH, path.join(publishingDirectory, path.basename(PUBLISHING_STATE_PATH)));
          files.publishing = path.relative(tempDir, path.join(publishingDirectory, path.basename(PUBLISHING_STATE_PATH)));
        }

        if (components.includes("networking")) {
          const networkingDirectory = path.join(tempDir, "networking");
          await fsp.mkdir(networkingDirectory, { recursive: true });
          await copyFileIfExists(NETWORKING_STATE_PATH, path.join(networkingDirectory, path.basename(NETWORKING_STATE_PATH)));
          files.networking = path.relative(tempDir, path.join(networkingDirectory, path.basename(NETWORKING_STATE_PATH)));
        }

        if (components.includes("trackedRepositories")) {
          const gitDirectory = path.join(tempDir, "git");
          await fsp.mkdir(gitDirectory, { recursive: true });
          await copyFileIfExists(GIT_REPOSITORIES_PATH, path.join(gitDirectory, path.basename(GIT_REPOSITORIES_PATH)));
          files.trackedRepositories = path.relative(tempDir, path.join(gitDirectory, path.basename(GIT_REPOSITORIES_PATH)));
        }

        if (components.includes("code")) {
          const codeSnapshot = await this.buildCodeSnapshot();
          codeRepositories = codeSnapshot.repositories;
          warnings.push(...codeSnapshot.warnings);
        }

        const manifest: SnapshotManifest = {
          id,
          name: sanitizeSnapshotName(input.name),
          description: input.description?.trim() || null,
          components,
          createdAt,
          warnings: Array.from(new Set(warnings)),
          codeRepositoryCount: codeRepositories.length,
          lastRestoredAt: null,
          lastRestoreStatus: null,
          lastRestoreMessage: null,
          restartRequiredOnRestore: components.includes("database"),
          files,
          codeRepositories,
        };
        await this.writeManifest(tempDir, manifest);
        await fsp.rename(tempDir, finalDir);

        const index = await this.readIndex();
        index.snapshots.unshift({
          id: manifest.id,
          name: manifest.name,
          description: manifest.description,
          components: manifest.components,
          createdAt: manifest.createdAt,
          warnings: manifest.warnings,
          codeRepositoryCount: manifest.codeRepositoryCount,
          lastRestoredAt: manifest.lastRestoredAt,
          lastRestoreStatus: manifest.lastRestoreStatus,
          lastRestoreMessage: manifest.lastRestoreMessage,
          restartRequiredOnRestore: manifest.restartRequiredOnRestore,
        });
        await this.persistIndex(index);
      } catch (error) {
        await removeDirectoryIfExists(tempDir);
        throw error;
      }

      return this.getOverview();
    });
  }

  async restoreSnapshot(id: string, input: SnapshotRestoreInput): Promise<SnapshotRestoreResult> {
    return this.withSnapshotLock(async () => {
      if (!input.confirm) {
        throw new Error("Restore requires explicit confirmation.");
      }

      const manifest = await this.readManifest(id);
      const components = expandSnapshotComponents(input.components.filter(isSnapshotComponent));
      if (components.length === 0) {
        throw new Error("Choose at least one component to restore.");
      }

      const unsupported = components.filter((component) => !manifest.components.includes(component));
      if (unsupported.length > 0) {
        throw new Error(`Snapshot does not include ${unsupported.map((component) => SNAPSHOT_COMPONENT_LABELS[component]).join(", ")}.`);
      }

      const warnings = Array.from(new Set([...manifest.warnings, ...buildSnapshotSelectionWarnings(components)]));
      const requiresRestart = components.includes("database");

      try {
        if (components.includes("code")) {
          for (const repository of manifest.codeRepositories) {
            const preflight = await inspectRepositoryRestoreState(repository.path, repository.hash);
            if (preflight.error) {
              throw new Error(preflight.error);
            }
            if (preflight.hasTrackedChanges) {
              throw new Error(`Repository ${repository.name} has tracked changes. Commit or stash them before restoring code.`);
            }
          }
        }

        if (components.includes("runtime") || components.includes("database")) {
          await runtimeManager.stopAllServices();
        }
        if (components.includes("networking")) {
          await networkingManager.stopAllSessions();
        }

        const basePath = snapshotPath(id);

        if (components.includes("trackedRepositories")) {
          const filePath = manifest.files.trackedRepositories
            ? path.join(basePath, manifest.files.trackedRepositories)
            : null;
          const repositories = filePath && fs.existsSync(filePath)
            ? await readJsonFile<ManagedGitRepositoryDefinition[]>(filePath)
            : [];
          await gitManager.replaceTrackedRepositories(repositories);
        }

        if (components.includes("code")) {
          for (const repository of manifest.codeRepositories) {
            await gitManager.checkoutDetachedRevision(repository.id, repository.hash);
          }
        }

        if (components.includes("environment")) {
          const environmentFile = manifest.files.environment
            ? path.join(basePath, manifest.files.environment)
            : null;
          if (environmentFile && fs.existsSync(environmentFile)) {
            await environmentManager.replaceState(await readJsonFile<unknown>(environmentFile));
          } else {
            await environmentManager.replaceState({ variables: [], lastChangedAt: null, lastServerChangeAt: null, lastRuntimeChangeAt: null });
          }
        }

        if (components.includes("runtime")) {
          const runtimeFile = manifest.files.runtime
            ? path.join(basePath, manifest.files.runtime)
            : null;
          const definitions = runtimeFile && fs.existsSync(runtimeFile)
            ? await readJsonFile<RuntimeServiceDefinition[]>(runtimeFile)
            : [];
          await runtimeManager.replaceDefinitions(definitions);
        }

        if (components.includes("publishing")) {
          const publishingFile = manifest.files.publishing
            ? path.join(basePath, manifest.files.publishing)
            : null;
          await publishingManager.replaceState(
            publishingFile && fs.existsSync(publishingFile)
              ? await readJsonFile<unknown>(publishingFile)
              : { projects: [], updatedAt: null }
          );
        }

        if (components.includes("networking")) {
          const networkingFile = manifest.files.networking
            ? path.join(basePath, manifest.files.networking)
            : null;
          await networkingManager.replaceDefinitions(
            networkingFile && fs.existsSync(networkingFile)
              ? await readJsonFile<unknown>(networkingFile)
              : []
          );
        }

        if (components.includes("database")) {
          const databaseFile = manifest.files.database
            ? path.join(basePath, manifest.files.database)
            : null;
          if (!databaseFile || !fs.existsSync(databaseFile)) {
            throw new Error("Snapshot database file is missing.");
          }

          await closeDb();
          await fsp.mkdir(path.dirname(SQLITE_DB_PATH), { recursive: true });
          await fsp.copyFile(databaseFile, SQLITE_DB_PATH);
          await Promise.all([
            fsp.rm(`${SQLITE_DB_PATH}-wal`, { force: true }).catch(() => {}),
            fsp.rm(`${SQLITE_DB_PATH}-shm`, { force: true }).catch(() => {}),
          ]);
        }

        const snapshot = await this.updateSnapshotSummary(id, (summary) => ({
          ...summary,
          lastRestoredAt: new Date().toISOString(),
          lastRestoreStatus: "succeeded",
          lastRestoreMessage: `Restored ${components.map((component) => SNAPSHOT_COMPONENT_LABELS[component]).join(", ")}.`,
        }));

        return {
          snapshot,
          restoredComponents: components,
          restartRequired: requiresRestart,
          message: requiresRestart
            ? "Restore applied. Restart Meowstik now to reopen the restored database safely."
            : "Restore applied successfully.",
          warnings,
        };
      } catch (error) {
        await this.updateSnapshotSummary(id, (summary) => ({
          ...summary,
          lastRestoredAt: new Date().toISOString(),
          lastRestoreStatus: "failed",
          lastRestoreMessage: error instanceof Error ? error.message : "Snapshot restore failed",
        })).catch(() => undefined);
        throw error;
      }
    });
  }
}

export const snapshotManager = new SnapshotManager();
