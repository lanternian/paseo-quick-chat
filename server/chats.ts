import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { ChatTarget, ProjectChoice } from "../shared/rpc";
import { buildTranscript, connectPrompt } from "./handoff";
import { shortPath } from "./folders";

export type PaseoApi = PluginHandlerContext["paseo"];
export type Agent = Awaited<ReturnType<PaseoApi["agents"]["list"]>>["entries"][number]["agent"];
type Workspace = Awaited<ReturnType<PaseoApi["workspaces"]["list"]>>["entries"][number];

/** On the agent a chat was carried over into: the chat it came from. */
export const CONNECTED_FROM_LABEL = "quick-chat.connected-from";
/** On the agent a chat was carried over into: the exact connection target it belongs to. */
export const CONNECTED_TARGET_LABEL = "quick-chat.connect-target";

const WORKSPACE_TITLE = "Quick chats";
import { readTimeline } from "./history";

const PROVIDER_NAMES: Record<string, string> = { claude: "Claude", codex: "Codex", opencode: "OpenCode" };

const SYSTEM_PROMPT = [
  "You are in a general chat that isn't attached to any project.",
  "Your working directory is a scratch folder the user doesn't look at, so don't assume there is code to read.",
  "Answer questions directly. If the user wants work done on a codebase, tell them they can connect this chat to a project.",
].join(" ");

export class UserError extends Error {}

export function defaultScratchDir(): string {
  return path.join(process.env.PASEO_HOME || path.join(homedir(), ".paseo"), "quick-chat");
}

function norm(value: string): string {
  const resolved = path.resolve(value).replace(/[\\/]+$/, "");
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function samePath(a: string | null | undefined, b: string): boolean {
  return Boolean(a) && norm(a!) === norm(b);
}

function isUnder(child: string | null | undefined, root: string): boolean {
  if (!child) return false;
  const a = norm(child);
  const b = norm(root);
  return a === b || a.startsWith(b + path.sep);
}

export function workspaceDir(workspace: Workspace): string {
  return workspace.workspaceDirectory ?? workspace.projectRootPath;
}

function providerLabel(id: string): string {
  return PROVIDER_NAMES[id] ?? id.charAt(0).toUpperCase() + id.slice(1);
}

export function isBusy(agent: Agent): boolean {
  return agent.status === "running" || agent.status === "initializing" || Boolean(agent.activeTurn);
}

type ConnectionInput = ChatTarget & {
  agentId: string;
  archiveOriginal: boolean;
  /** The reuse state the preview saw; a reviewed commit refuses if it has changed. */
  expectedReused?: ReusableConnection | null;
  prepare?: (dir: string) => Promise<string>;
};
type Connection = { agentId: string; workspaceId: string; reused: boolean };
export type ReusableConnection = { agentId: string; archived: boolean };
export type ReusableTarget = ReusableConnection & { workspaceId: string };
export interface ConnectionTarget {
  directory: string;
  projectId?: string;
  /** The workspace.create idempotency key for this chat and canonical target. */
  key: string;
  /** Stable identity stored on the created copy so preview and commit find the same target. */
  token: string;
}

function targetIdentity(agentId: string, directory: string, projectId?: string): ConnectionTarget {
  const key = `quick-chat.connect.workspace.${agentId}.${projectId ?? "directory"}.${norm(directory)}`;
  return {
    directory,
    projectId,
    key,
    token: createHash("sha256").update(key).digest("hex"),
  };
}

export class Chats {
  /** Serialises workspace setup, so two chats started at once don't register the folder twice. */
  private workspace: Promise<string> | null = null;
  /** Connects in flight, keyed by chat, so a double click doesn't start two copies. */
  private connecting = new Map<string, { key: string; task: Promise<Connection> }>();
  /** Legacy copies found in their connection workspace, adopted without rewriting their labels. */
  private adopted = new Map<string, string>();
  private adoptedLoaded = false;
  private adoptedWrite: Promise<void> = Promise.resolve();

  constructor(
    private readonly scratchDir = defaultScratchDir(),
    /** Where to report what happened; shown under the plugin's Logs in Paseo. */
    private readonly log: (message: string) => void = (message) => console.log(`[Quick Chat] ${message}`),
    private readonly managed: (cwd: string) => boolean = () => false
  ) {}

  /** Quick chats are the agents in the chats folder, however they were started. */
  isChat(cwd: string | null | undefined): boolean {
    return !!cwd && (isUnder(cwd, this.scratchDir) || this.managed(cwd));
  }

  /** Only a fresh installation needs to bootstrap a project through the shared workspace. */
  async projectId(paseo: PaseoApi): Promise<string> {
    const { projects } = await paseo.projects.list();
    const project = projects.find((p) => samePath(p.projectRootPath, this.scratchDir));
    if (project) return project.projectId;
    const anchor = await this.openWorkspace(paseo);
    const owner = await paseo.workspaces.ref(anchor).refresh();
    if (!owner?.projectId || !samePath(owner.projectRootPath, this.scratchDir))
      throw Error("Quick chats project unavailable");
    return owner.projectId;
  }

  openWorkspace(paseo: PaseoApi): Promise<string> {
    return this.ensureWorkspace(paseo);
  }

  get directory(): string {
    return this.scratchDir;
  }

  /** Adds the "no project" note to an agent started in the chats folder. */
  /** The no-project note for a session opening in the chats folder, or null anywhere else. */
  noteFor(cwd: string): string | null {
    return this.isChat(cwd) ? SYSTEM_PROMPT : null;
  }

  async projects(paseo: PaseoApi): Promise<ProjectChoice[]> {
    const [{ projects }, workspaces] = await Promise.all([paseo.projects.list(), listWorkspaces(paseo)]);
    const choices: ProjectChoice[] = [];
    const listed = new Set<string>();
    for (const workspace of workspaces) {
      const directory = workspaceDir(workspace);
      if (workspace.archivingAt || workspace.internal || workspace.background || this.isChat(directory)) continue;
      // Connected chats create their own workspace at the project checkout; the picker still lists
      // each destination directory once.
      const key = norm(directory);
      if (listed.has(key)) continue;
      listed.add(key);
      choices.push({
        workspaceId: workspace.id,
        label: projectLabel(workspace),
        directory,
        shortDirectory: shortPath(directory),
        worktree: workspace.workspaceKind === "worktree",
      });
    }
    // An open worktree covers its own directory, not the saved project's main checkout.
    for (const project of projects) {
      const directory = project.projectRootPath;
      const key = norm(directory);
      if (listed.has(key) || this.isChat(directory)) continue;
      listed.add(key);
      choices.push({
        workspaceId: null,
        label: project.projectCustomName?.trim() || project.projectDisplayName,
        directory,
        shortDirectory: shortPath(directory),
        worktree: false,
      });
    }
    return choices.sort((a, b) => a.label.localeCompare(b.label));
  }

  /**
   * Resolves a directory or open workspace target to the same canonical identity used by
   * workspace.create's idempotency key. Directory and project entries for one directory share
   * the identity once the project exists.
   */
  async resolveTarget(paseo: PaseoApi, agentId: string, input: ChatTarget): Promise<ConnectionTarget> {
    if ("workspaceId" in input) {
      const workspaces = await listWorkspaces(paseo);
      const workspace = workspaces.find((entry) => entry.id === input.workspaceId);
      if (!workspace || workspace.archivingAt || workspace.internal || workspace.background)
        throw new UserError("That project isn't open any more. Refresh the preview.");
      return targetIdentity(agentId, workspaceDir(workspace), workspace.projectId);
    }
    const workspaces = await listWorkspaces(paseo, true);
    const fromWorkspaces = workspaces.find(
      (workspace) => !workspace.archivingAt && samePath(workspaceDir(workspace), input.directory)
    );
    const projects = typeof paseo.projects?.list === "function" ? (await paseo.projects.list()).projects : [];
    const project = fromWorkspaces ??
      projects.find((entry) => samePath(entry.projectRootPath, input.directory));
    return targetIdentity(agentId, input.directory, project?.projectId);
  }

  private adoptedKey(agentId: string, token: string) {
    return `${agentId}\n${token}`;
  }

  private adoptedFile() {
    return path.join(this.scratchDir, ".quick-chat-legacy-connections.json");
  }

  private async loadAdopted(): Promise<Map<string, string>> {
    if (this.adoptedLoaded) return this.adopted;
    this.adoptedLoaded = true;
    try {
      const parsed = JSON.parse(await readFile(this.adoptedFile(), "utf8")) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        for (const [key, value] of Object.entries(parsed)) {
          if (typeof value === "string") this.adopted.set(key, value);
        }
      }
    } catch {
      // No persisted adoptions yet (or unreadable): start with none.
    }
    return this.adopted;
  }

  private rememberAdopted(agentId: string, token: string, workspaceId: string): Promise<void> {
    const adopted = this.adopted;
    adopted.set(this.adoptedKey(agentId, token), workspaceId);
    this.adoptedWrite = this.adoptedWrite.then(async () => {
      await mkdir(this.scratchDir, { recursive: true });
      const file = this.adoptedFile();
      const temp = `${file}.${randomUUID()}`;
      await writeFile(temp, JSON.stringify(Object.fromEntries(adopted)), { flag: "wx", mode: 0o600 });
      await rename(temp, file);
    }).catch((error) => {
      this.log(`Could not persist legacy connection adoption: ${error instanceof Error ? error.message : String(error)}`);
    });
    return this.adoptedWrite;
  }

  /** The linked copy for this chat and target identity, ignoring copies in shared workspaces. */
  async reusableTarget(
    paseo: PaseoApi,
    input: { agentId: string; directory: string; projectId?: string }
  ): Promise<ReusableTarget | null> {
    const target = targetIdentity(input.agentId, input.directory, input.projectId);
    const [linked, workspaces, adopted] = await Promise.all([
      listAgents(paseo, { labels: { [CONNECTED_FROM_LABEL]: input.agentId } }),
      listWorkspaces(paseo, true),
      this.loadAdopted(),
    ]);
    if (linked.length === 0) return null;
    const active = new Map(workspaces.map((workspace) => [workspace.id, workspace] as const));
    const existing = linked.find((agent) => {
      if (!agent.workspaceId) return false;
      const label = agent.labels?.[CONNECTED_TARGET_LABEL];
      const adoptedWorkspace = adopted.get(this.adoptedKey(agent.id, target.token));
      if (label !== target.token && adoptedWorkspace !== agent.workspaceId) return false;
      const workspace = active.get(agent.workspaceId);
      if (!workspace || workspace.archivingAt) return false;
      return samePath(workspaceDir(workspace), target.directory) &&
        (!target.projectId || workspace.projectId === target.projectId);
    });
    return existing
      ? { agentId: existing.id, archived: !!existing.archivedAt, workspaceId: existing.workspaceId! }
      : null;
  }

  async reusable(
    paseo: PaseoApi,
    input: { agentId: string; directory: string; projectId?: string }
  ): Promise<ReusableConnection | null> {
    const existing = await this.reusableTarget(paseo, input);
    return existing ? { agentId: existing.agentId, archived: existing.archived } : null;
  }

  connect(paseo: PaseoApi, input: ConnectionInput): Promise<Connection> {
    const target = "workspaceId" in input ? "workspace:" + input.workspaceId : "directory:" + norm(input.directory);
    const key = JSON.stringify([target, input.archiveOriginal, !!input.prepare]);
    const running = this.connecting.get(input.agentId);
    if (running) {
      if (running.key !== key || input.prepare) return Promise.reject(Error("Another transfer is in progress"));
      return running.task;
    }
    this.log(`Connecting chat ${input.agentId.slice(0, 8)} to a project`);
    const task = this.connectNow(paseo, input)
      .then(
        (result) => {
          this.log(
            `Connected chat ${input.agentId.slice(0, 8)}: continues as ${result.agentId.slice(0, 8)}${
              input.archiveOriginal ? "; chat archived" : ""
            }`
          );
          return result;
        },
        (error: unknown) => {
          this.log(
            `Couldn't connect chat ${input.agentId.slice(0, 8)}: ${
              error instanceof Error ? error.message : String(error)
            }`
          );
          throw error;
        }
      )
      .finally(() => this.connecting.delete(input.agentId));
    this.connecting.set(input.agentId, { key, task });
    return task;
  }

  private async connectNow(paseo: PaseoApi, input: ConnectionInput): Promise<Connection> {
    const chat = (await paseo.agents.ref(input.agentId).refresh())?.agent;
    if (!chat) throw new UserError("That chat no longer exists.");
    if (!this.isChat(chat.cwd)) throw new UserError("Only quick chats can be connected to a project.");
    if (isBusy(chat)) throw new UserError("Still replying. Try again when it's done.");
    if (chat.pendingPermissions.length > 0) {
      throw new UserError("Waiting for you to allow or deny something. Answer it first.");
    }
    if ("directory" in input && this.isChat(input.directory)) throw new UserError("Pick a real project.");

    const target = await this.resolveTarget(paseo, chat.id, input);
    const { directory } = target;
    if (this.isChat(directory)) throw new UserError("Pick a real project.");

    const reuseInput = {
      agentId: chat.id,
      directory: target.directory,
      ...(target.projectId ? { projectId: target.projectId } : {}),
    };
    const matchesPreview = (current: ReusableTarget | null) => {
      if (input.expectedReused === undefined) return true;
      if (input.expectedReused === null) return current === null;
      return current !== null &&
        current.agentId === input.expectedReused.agentId &&
        current.archived === input.expectedReused.archived;
    };
    const refreshRequired = () => new Error("Connection changed. Refresh the preview.");
    const checkPreview = async () => {
      if (!matchesPreview(await this.reusableTarget(paseo, reuseInput))) throw refreshRequired();
    };
    await checkPreview();

    const existing = await this.reusableTarget(paseo, reuseInput);
    if (existing) {
      if (existing.archived) throw Error("Already connected. Restore the linked chat first.");
      // Re-check inside the serialized connect before archiving the original.
      await checkPreview();
      await this.finish(paseo, chat, existing.agentId, input.archiveOriginal);
      return { agentId: existing.agentId, workspaceId: existing.workspaceId, reused: true };
    }

    const model = chat.model ?? chat.runtimeInfo?.model ?? (await defaultModel(paseo, chat.provider));
    if (!model) throw new UserError(`No ${providerLabel(chat.provider)} model found.`);

    const title = chat.title?.trim() || "Chat";
    // paseo.workspaces.open would reuse the project's existing workspace. A new workspace keeps
    // the project and lets the sidebar show the chat title instead. The idempotency key makes a
    // retry after a timeout or a daemon restart return the same workspace.
    const workspace = await paseo.workspaces.create({
      source: { kind: "directory", path: directory, ...(target.projectId ? { projectId: target.projectId } : {}) },
      title,
      idempotencyKey: target.key,
    });
    const descriptor = await paseo.workspaces.ref(workspace.id).refresh().catch(() => null);
    if (!descriptor || descriptor.archivingAt)
      throw new UserError("That project isn't open any more. Refresh the preview.");
    const actualDirectory = workspaceDir(descriptor);
    if (!samePath(actualDirectory, directory)) throw new Error("Project folder changed. Refresh the preview.");
    if (target.projectId && descriptor.projectId !== target.projectId)
      throw new Error("Project changed. Refresh the preview.");
    const createdTarget = targetIdentity(chat.id, actualDirectory, descriptor.projectId ?? target.projectId);

    // A retry finds the copy started in this connection's workspace. Copies in a project's
    // shared workspace were made by older versions, which reused that workspace instead.
    const inWorkspace = (await listAgents(paseo, { labels: { [CONNECTED_FROM_LABEL]: chat.id } })).find(
      (agent) => agent.workspaceId === workspace.id
    );
    if (inWorkspace) {
      const legacy = !inWorkspace.labels?.[CONNECTED_TARGET_LABEL];
      if (input.expectedReused === null && legacy) {
        // Preview could not reliably identify this pre-label copy without guessing by name.
        // Record it for the next preview and require the user to confirm the reuse instead of
        // silently sending, reusing or archiving.
        await this.rememberAdopted(inWorkspace.id, createdTarget.token, workspace.id);
        throw Error(
          "An older linked project chat was found for this target. Refresh the preview to confirm reusing it."
        );
      }
      if (input.expectedReused === null && !legacy) throw refreshRequired();
      if (inWorkspace.archivedAt) throw Error("Already connected. Restore the linked chat first.");
      await checkPreview();
      if (legacy) await this.rememberAdopted(inWorkspace.id, createdTarget.token, workspace.id);
      await this.finish(paseo, chat, inWorkspace.id, input.archiveOriginal);
      return { agentId: inWorkspace.id, workspaceId: workspace.id, reused: true };
    }

    // Re-check the preview and the target inside the serialized section before preparing files
    // or sending the initial prompt. Any state change requires a fresh preview.
    await checkPreview();
    const live = await paseo.workspaces.ref(workspace.id).refresh().catch(() => null);
    if (!live || live.archivingAt) throw new UserError("That project isn't open any more. Refresh the preview.");

    // The chat's mode is left behind on purpose: a project gets the provider's default (and so its
    // usual permission prompts), not whatever was fine in a scratch folder.
    const transcript = input.prepare
      ? await input.prepare(directory)
      : buildTranscript(await readTimeline(paseo, chat.id));
    await checkPreview();
    const appeared = (await listAgents(paseo, { labels: { [CONNECTED_FROM_LABEL]: chat.id } })).find(
      (agent) => agent.workspaceId === workspace.id
    );
    if (appeared) throw refreshRequired();
    const copy = await paseo.workspaces.ref(workspace.id).agents.create({
      config: {
        provider: `${chat.provider}/${model}`,
        ...(chat.thinkingOptionId ? { thinkingOptionId: chat.thinkingOptionId } : {}),
      },
      title,
      prompt: connectPrompt(transcript, directory, !!input.prepare),
      idempotencyKey: `quick-chat.connect.${chat.id}.${workspace.id}`,
      labels: { [CONNECTED_FROM_LABEL]: chat.id, [CONNECTED_TARGET_LABEL]: createdTarget.token },
    });
    await this.finish(paseo, chat, copy.id, input.archiveOriginal);
    return { agentId: copy.id, workspaceId: workspace.id, reused: false };
  }

  /** Best effort: the copy exists by now, and that's what the user asked for. */
  private async finish(paseo: PaseoApi, chat: Agent, copyId: string, archive: boolean): Promise<void> {
    if (!archive || chat.archivedAt) return;
    try {
      await paseo.agents.ref(chat.id).archive();
    } catch (error) {
      console.error(`[Quick Chat] connected ${chat.id} to ${copyId} but couldn't archive the chat`, error);
    }
  }

  private ensureWorkspace(paseo: PaseoApi): Promise<string> {
    const pending = (this.workspace ??= this.findOrCreateWorkspace(paseo));
    // A failure (or a workspace archived since) shouldn't stick: the next chat tries again.
    return pending.then(
      async (id) => {
        const current = await paseo.workspaces
          .ref(id)
          .refresh()
          .catch(() => null);
        if (current && !current.archivingAt) return id;
        if (this.workspace === pending) this.workspace = null;
        return this.ensureWorkspace(paseo);
      },
      (error: unknown) => {
        if (this.workspace === pending) this.workspace = null;
        throw error;
      }
    );
  }

  private async findOrCreateWorkspace(paseo: PaseoApi): Promise<string> {
    // Recreated every time: someone may have deleted the folder since the last chat.
    await mkdir(this.scratchDir, { recursive: true });
    // Reuse old background roots and visible roots without changing their name or visibility.
    const found = (await listWorkspaces(paseo, true)).find(
      (workspace) => !workspace.archivingAt && samePath(workspaceDir(workspace), this.scratchDir)
    );
    if (found) {
      this.log(`Using the Quick chats workspace ${found.id} (${this.scratchDir})`);
      return found.id;
    }
    const created = await paseo.workspaces.create({
      source: { kind: "directory", path: this.scratchDir },
      title: WORKSPACE_TITLE,
    });
    this.log(`Created the Quick chats workspace ${created.id} (${this.scratchDir})`);
    return created.id;
  }
}

function projectLabel(workspace: Workspace): string {
  const project = workspace.projectCustomName?.trim() || workspace.projectDisplayName;
  if (workspace.workspaceKind === "directory" || workspace.workspaceKind === "checkout") return project;
  const name = workspace.title?.trim() || workspace.name;
  return name && name !== project ? `${project} · ${name}` : project;
}

async function defaultModel(paseo: PaseoApi, provider: string): Promise<string | null> {
  try {
    const { models } = await paseo.providers.listModels(provider);
    return (models?.find((entry) => entry.isDefault) ?? models?.[0])?.id ?? null;
  } catch {
    return null;
  }
}

export async function listAgents(
  paseo: PaseoApi,
  filter: { cwd: string } | { workspaceId: string } | { labels: Record<string, string> }
): Promise<Agent[]> {
  const agents: Agent[] = [];
  let cursor: string | undefined;
  for (;;) {
    const result = await paseo.agents.list({
      filter: { includeArchived: true, includeBackground: true, ...filter },
      page: { limit: 200, ...(cursor ? { cursor } : {}) },
    });
    for (const { agent } of result.entries) agents.push(agent);
    if (!result.pageInfo.hasMore || !result.pageInfo.nextCursor) break;
    if (cursor === result.pageInfo.nextCursor) throw Error("Repeated directory cursor");
    cursor = result.pageInfo.nextCursor;
  }
  return agents;
}

export async function listWorkspaces(paseo: PaseoApi, includeBackground = false, cwd?: string): Promise<Workspace[]> {
  const workspaces: Workspace[] = [];
  let cursor: string | undefined;
  for (;;) {
    const result = await paseo.workspaces.list({
      filter: { includeBackground, cwd },
      page: { limit: 200, ...(cursor ? { cursor } : {}) },
    });
    workspaces.push(...result.entries);
    if (!result.pageInfo.hasMore || !result.pageInfo.nextCursor) break;
    if (cursor === result.pageInfo.nextCursor) throw Error("Repeated directory cursor");
    cursor = result.pageInfo.nextCursor;
  }
  return workspaces;
}
