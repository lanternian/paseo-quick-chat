import { mkdir } from "node:fs/promises";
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
  prepare?: (dir: string) => Promise<string>;
};
type Connection = { agentId: string; workspaceId: string };

export class Chats {
  /** Serialises workspace setup, so two chats started at once don't register the folder twice. */
  private workspace: Promise<string> | null = null;
  /** Connects in flight, keyed by chat, so a double click doesn't start two copies. */
  private connecting = new Map<string, { key: string; task: Promise<Connection> }>();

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
    const workspaces = await listWorkspaces(paseo);
    let directory: string;
    let projectId: string | undefined;
    if ("workspaceId" in input) {
      const target = workspaces.find((entry) => entry.id === input.workspaceId);
      if (!target || target.archivingAt || target.internal || target.background)
        throw new UserError("That project isn't open any more.");
      directory = workspaceDir(target);
      projectId = target.projectId;
    } else {
      directory = input.directory;
    }
    if (this.isChat(directory)) throw new UserError("Pick a real project.");

    // A retry after a timeout or a daemon restart finds the copy it already started. Each
    // connection gets its own workspace, so match the linked copy by its project directory.
    const byId = new Map(workspaces.map((entry) => [entry.id, entry]));
    const existing = (await listAgents(paseo, { labels: { [CONNECTED_FROM_LABEL]: chat.id } }))
      .map((agent) => ({ agent, workspace: agent.workspaceId ? byId.get(agent.workspaceId) : undefined }))
      .find(
        ({ workspace }) =>
          !!workspace &&
          samePath(workspaceDir(workspace), directory) &&
          (!projectId || workspace.projectId === projectId)
      );
    if (existing?.workspace) {
      if (existing.agent.archivedAt) throw Error("Already connected. Restore the linked chat first.");
      await this.finish(paseo, chat, existing.agent.id, input.archiveOriginal);
      return { agentId: existing.agent.id, workspaceId: existing.workspace.id };
    }

    const model = chat.model ?? chat.runtimeInfo?.model ?? (await defaultModel(paseo, chat.provider));
    if (!model) throw new UserError(`No ${providerLabel(chat.provider)} model found.`);

    const title = chat.title?.trim() || "Chat";
    // The chat's mode is left behind on purpose: a project gets the provider's default (and so its
    // usual permission prompts), not whatever was fine in a scratch folder.
    const transcript = input.prepare
      ? await input.prepare(directory)
      : buildTranscript(await readTimeline(paseo, chat.id));
    // paseo.workspaces.open would reuse the project's existing workspace. A new workspace keeps
    // the project and lets the sidebar show the chat title instead.
    const workspace = await paseo.workspaces.create({
      source: { kind: "directory", path: directory, ...(projectId ? { projectId } : {}) },
      title,
      idempotencyKey: `quick-chat.connect.workspace.${chat.id}.${projectId ?? "directory"}.${norm(directory)}`,
    });
    const copy = await paseo.workspaces.ref(workspace.id).agents.create({
      config: {
        provider: `${chat.provider}/${model}`,
        ...(chat.thinkingOptionId ? { thinkingOptionId: chat.thinkingOptionId } : {}),
      },
      title,
      prompt: connectPrompt(transcript, directory, !!input.prepare),
      idempotencyKey: `quick-chat.connect.${chat.id}.${workspace.id}`,
      labels: { [CONNECTED_FROM_LABEL]: chat.id },
    });
    await this.finish(paseo, chat, copy.id, input.archiveOriginal);
    return { agentId: copy.id, workspaceId: workspace.id };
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
