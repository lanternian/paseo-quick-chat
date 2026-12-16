import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectChoiceSchema } from "../shared/rpc";
import { CONNECTED_FROM_LABEL, Chats, type PaseoApi } from "./chats";

interface FakeAgent {
  id: string;
  provider: string;
  cwd: string;
  workspaceId?: string;
  model: string | null;
  status: string;
  activeTurn?: unknown;
  pendingPermissions: unknown[];
  title: string | null;
  labels: Record<string, string>;
  archivedAt?: string | null;
  updatedAt: string;
  thinkingOptionId?: string | null;
  runtimeInfo?: { model?: string };
}

interface FakeWorkspace {
  id: string;
  projectId: string;
  projectDisplayName: string;
  projectCustomName?: string | null;
  projectRootPath: string;
  workspaceDirectory?: string;
  workspaceKind: string;
  name: string;
  title?: string | null;
  archivingAt?: string | null;
  background?: boolean;
}

type FakeProject = Pick<FakeWorkspace, "projectId" | "projectDisplayName" | "projectCustomName" | "projectRootPath">;

function fakePaseo(options: { providers?: string[]; workspaces?: FakeWorkspace[]; projects?: FakeProject[] } = {}) {
  const agents: FakeAgent[] = [];
  const workspaces: FakeWorkspace[] = [...(options.workspaces ?? [])];
  const created: Array<{ workspaceId: string; request: Record<string, unknown> }> = [];
  const workspaceCreates: Array<{ id: string; request: Record<string, unknown> }> = [];
  const opened: string[] = [];
  const keys = new Map<string, string>();
  const workspaceKeys = new Map<string, string>();
  let next = 0;

  const agentHandle = (id: string) => ({
    refresh: async () => {
      const agent = agents.find((entry) => entry.id === id);
      return agent ? { agent, project: null } : null;
    },
    archive: async () => {
      const agent = agents.find((entry) => entry.id === id)!;
      agent.archivedAt = new Date().toISOString();
      return { archivedAt: agent.archivedAt };
    },
    timeline: {
      refetch: async () => ({
        entries: [
          { item: { type: "user_message", text: "What is a monad?" } },
          { item: { type: "assistant_message", text: "A monoid in the category of endofunctors." } },
        ],
      }),
    },
  });

  const paseo = {
    projects: { list: async () => ({ projects: options.projects ?? workspaces.filter((w) => !w.archivingAt) }) },
    providers: {
      listAvailable: async () => ({
        providers: (options.providers ?? ["codex", "claude"]).map((provider) => ({ provider, available: true })),
      }),
      listModels: async (provider: string) => ({ models: [{ id: `${provider}-default`, isDefault: true }] }),
    },
    agents: {
      list: async (request?: { filter?: { labels?: Record<string, string>; includeArchived?: boolean } }) => {
        const labels = request?.filter?.labels ?? {};
        const entries = agents
          .filter((agent) => request?.filter?.includeArchived || !agent.archivedAt)
          .filter((agent) => Object.entries(labels).every(([key, value]) => agent.labels[key] === value))
          .map((agent) => ({ agent }));
        return { entries, pageInfo: { hasMore: false, nextCursor: null } };
      },
      ref: (agent: string) => agentHandle(agent),
    },
    workspaces: {
      open: async ({ cwd }: { cwd: string }) => {
        opened.push(cwd);
        const id = "folder-" + ++next;
        workspaces.push(project(id, cwd));
        return { id };
      },
      // Like Paseo: background workspaces are only listed when asked for.
      list: async (request?: { filter?: { includeBackground?: boolean } }) => ({
        entries: workspaces.filter((entry) => !entry.archivingAt && (!entry.background || request?.filter?.includeBackground)),
        pageInfo: { hasMore: false, nextCursor: null },
      }),
      create: async (request: {
        source: { kind: string; path?: string; projectId?: string };
        title?: string;
        background?: boolean;
        idempotencyKey?: string;
      }) => {
        const key = request.idempotencyKey;
        if (key && workspaceKeys.has(key)) return { id: workspaceKeys.get(key)! };
        if (request.source.kind !== "directory" || !request.source.path) throw new Error("Unsupported workspace source");
        const cwd = request.source.path;
        opened.push(cwd);
        const projects = options.projects ?? workspaces;
        const owner = request.source.projectId
          ? projects.find((entry) => entry.projectId === request.source.projectId)
          : projects.find((entry) => samePath(entry.projectRootPath, cwd));
        const workspace: FakeWorkspace = {
          background: Boolean(request.background),
          title: request.title ?? null,
          id: `ws-${++next}`,
          projectId: owner?.projectId ?? `p-${next}`,
          projectDisplayName: owner?.projectDisplayName ?? path.basename(cwd),
          ...(owner?.projectCustomName !== undefined ? { projectCustomName: owner.projectCustomName } : {}),
          projectRootPath: owner?.projectRootPath ?? cwd,
          workspaceKind: "directory",
          name: request.title ?? path.basename(cwd),
        };
        workspaces.push(workspace);
        workspaceCreates.push({ id: workspace.id, request });
        if (key) workspaceKeys.set(key, workspace.id);
        return { id: workspace.id };
      },
      ref: (workspaceId: string) => ({
        refresh: async () => workspaces.find((entry) => entry.id === workspaceId) ?? null,
        setTitle: async (title: string) => {
          workspaces.find((entry) => entry.id === workspaceId)!.title = title;
          return { title };
        },
        agents: {
          create: async (request: Record<string, unknown>) => {
            const key = request.idempotencyKey as string | undefined;
            if (key && keys.has(key)) return { id: keys.get(key)! };
            const workspace = workspaces.find((entry) => entry.id === workspaceId)!;
            const config = request.config as { provider: string };
            const agent: FakeAgent = {
              id: `agent-${++next}`,
              provider: config.provider.split("/")[0]!,
              model: config.provider.split("/")[1] ?? null,
              cwd: workspace.workspaceDirectory ?? workspace.projectRootPath,
              workspaceId,
              status: "idle",
              pendingPermissions: [],
              title: (request.title as string) ?? null,
              labels: (request.labels as Record<string, string>) ?? {},
              updatedAt: new Date(Date.now() + next).toISOString(),
            };
            agents.push(agent);
            created.push({ workspaceId, request });
            if (key) keys.set(key, agent.id);
            return { id: agent.id };
          },
        },
      }),
    },
  };
  return { paseo: paseo as unknown as PaseoApi, agents, workspaces, created, workspaceCreates, opened };
}

const samePath = (a: string, b: string) =>
  path.resolve(a).replace(/[\\/]+$/, "").toLowerCase() === path.resolve(b).replace(/[\\/]+$/, "").toLowerCase();

const project = (id: string, dir: string, extra: Partial<FakeWorkspace> = {}): FakeWorkspace => ({
  id,
  projectId: `p-${id}`,
  projectDisplayName: path.basename(dir),
  projectRootPath: dir,
  workspaceKind: "directory",
  name: path.basename(dir),
  ...extra,
});

let scratch: string;
beforeEach(async () => {
  scratch = path.join(await mkdtemp(path.join(tmpdir(), "quick-chat-")), "scratch");
});
afterEach(async () => {
  await rm(path.dirname(scratch), { recursive: true, force: true });
});

describe("the chats workspace", () => {
  it("opens drafts by project ID and bootstraps only once on a new host", async () => {
    const fake = fakePaseo();
    const chats = new Chats(scratch, () => undefined);
    const ids = await Promise.all([chats.projectId(fake.paseo), chats.projectId(fake.paseo)]);
    expect(ids).toEqual(["p-1", "p-1"]);
    expect(await chats.projectId(fake.paseo)).toBe("p-1");
    expect(fake.opened).toEqual([scratch]);
  });

  it("uses the registered root without creating a workspace on cancel", async () => {
    const fake = fakePaseo({ workspaces: [project("root", scratch)] });
    expect(await new Chats(scratch).projectId(fake.paseo)).toBe("p-root");
    expect(fake.opened).toEqual([]);
  });

  it("is registered once, even when several callers ask at the same time", async () => {
    const fake = fakePaseo();
    const chats = new Chats(scratch, () => undefined);
    const ids = await Promise.all([chats.openWorkspace(fake.paseo), chats.openWorkspace(fake.paseo), chats.openWorkspace(fake.paseo)]);
    expect(new Set(ids).size).toBe(1);
    expect(fake.opened).toEqual([scratch]);
    expect(fake.workspaces.find((entry) => entry.id === ids[0])).toMatchObject({ background: false, title: "Quick chats" });
    expect((await stat(scratch)).isDirectory()).toBe(true);
  });

  it.each([true, false])("keeps the existing root and its visibility (background %s)", async (background) => {
    const root = project("ws-root", scratch, { background, title: "My chats" });
    const fake = fakePaseo({ workspaces: [root] });
    expect(await new Chats(scratch, () => undefined).openWorkspace(fake.paseo)).toBe("ws-root");
    expect(root).toMatchObject({ background, title: "My chats" });
    expect(fake.opened).toEqual([]);
  });

  it("is set up again when the remembered one was archived", async () => {
    const fake = fakePaseo();
    const chats = new Chats(scratch, () => undefined);
    const first = await chats.openWorkspace(fake.paseo);
    fake.workspaces.find((entry) => entry.id === first)!.archivingAt = new Date().toISOString();
    expect(await chats.openWorkspace(fake.paseo)).not.toBe(first);
  });
});

describe("the no-project note", () => {
  // A prefix match would also catch a sibling folder such as "quick-chat-other".
  it("is given to sessions in the chats folder and nowhere else", () => {
    const chats = new Chats(scratch, () => undefined);
    expect(chats.noteFor(path.join(scratch, "sub"))).toMatch(/isn't attached to any project/);
    expect(chats.noteFor(`${scratch}-other`)).toBeNull();
  });
});

describe("project picker", () => {
  it("lists saved projects without opening workspaces and excludes Quick Chat roots and sessions", async () => {
    const root = path.join(tmpdir(), "app");
    const custom = path.join(tmpdir(), "custom-session");
    const fake = fakePaseo({
      projects: [
        project("chat", scratch),
        project("child", path.join(scratch, "other")),
        project("custom", custom),
        project("app", root, { projectCustomName: "My app" }),
        project("docs", path.join(tmpdir(), "docs")),
      ],
    });
    const chats = new Chats(scratch, () => {}, (cwd) => cwd === custom);
    const choices = ProjectChoiceSchema.array().parse(await chats.projects(fake.paseo));
    expect(choices).toMatchObject([
      { label: "docs", workspaceId: null, worktree: false },
      { label: "My app", workspaceId: null, directory: root, worktree: false },
    ]);
    expect(fake.opened).toEqual([]);
    expect(fake.workspaces).toEqual([]);
  });

  it("uses an open checkout once and keeps its worktree independently selectable", async () => {
    const root = path.join(tmpdir(), "repo");
    const checkout = project("main", root, { workspaceKind: "checkout" });
    const branch = project("feature", root, {
      projectId: checkout.projectId, workspaceDirectory: root + "-feature", workspaceKind: "worktree", name: "feature",
    });
    const fake = fakePaseo({
      projects: [{ ...checkout, projectRootPath: root + path.sep }],
      workspaces: [branch, checkout],
    });
    const chats = new Chats(scratch);
    expect(await chats.projects(fake.paseo)).toMatchObject([
      { workspaceId: "main", directory: root, worktree: false },
      { workspaceId: "feature", label: "repo · feature", directory: root + "-feature", worktree: true },
    ]);
    fake.workspaces.pop();
    expect(await chats.projects(fake.paseo)).toMatchObject([
      { workspaceId: null, directory: root + path.sep, worktree: false },
      { workspaceId: "feature", worktree: true },
    ]);
    expect(fake.opened).toEqual([]);
  });

  it("lists a directory once when connected chats have their own workspaces there", async () => {
    const root = path.join(tmpdir(), "repo");
    const checkout = project("main", root, { workspaceKind: "checkout" });
    const connection = project("chat-ws", root, {
      projectId: checkout.projectId, workspaceKind: "local_checkout", name: "What is a monad?", title: "What is a monad?",
    });
    const fake = fakePaseo({ projects: [checkout], workspaces: [checkout, connection] });
    expect(await new Chats(scratch).projects(fake.paseo)).toMatchObject([
      { workspaceId: "main", directory: root, worktree: false },
    ]);
  });
});

describe("connecting a chat to a project", () => {
  async function setup() {
    const fake = fakePaseo({ workspaces: [project("ws-app", path.join(tmpdir(), "my-app"))] });
    const chats = new Chats(scratch, () => undefined);
    const workspaceId = await chats.openWorkspace(fake.paseo);
    // Started from Paseo's own new-agent tab in the chats workspace.
    fake.agents.push({ id: "chat-1", provider: "claude", model: "claude-default", cwd: scratch, workspaceId, status: "idle", pendingPermissions: [], title: "What is a monad?", labels: {}, updatedAt: new Date().toISOString() });
    return { fake, chats, chat: { agentId: "chat-1", workspaceId } };
  }

  it("starts a copy in a separate project workspace titled after the chat, then archives the chat", async () => {
    const { fake, chats, chat } = await setup();
    const result = await chats.connect(fake.paseo, { agentId: chat.agentId, workspaceId: "ws-app", archiveOriginal: true });
    expect(result.workspaceId).not.toBe("ws-app");
    const workspace = fake.workspaces.find((w) => w.id === result.workspaceId)!;
    expect(workspace).toMatchObject({
      projectId: "p-ws-app",
      projectRootPath: path.join(tmpdir(), "my-app"),
      title: "What is a monad?",
    });
    expect(fake.workspaceCreates.at(-1)?.request).toMatchObject({
      source: { kind: "directory", path: path.join(tmpdir(), "my-app"), projectId: "p-ws-app" },
      title: "What is a monad?",
    });
    const copy = fake.created.find((entry) => entry.workspaceId === result.workspaceId)!.request;
    expect(copy.prompt).toContain("A monoid in the category of endofunctors.");
    expect(copy.prompt).toContain("my-app");
    expect(copy.title).toBe("What is a monad?");
    expect(fake.workspaces.find((w) => w.id === "ws-app")?.title).toBeUndefined();
    expect(copy.labels).toEqual({ [CONNECTED_FROM_LABEL]: chat.agentId });
    expect((copy.config as { systemPrompt?: string }).systemPrompt).toBeUndefined();
    expect(fake.agents.find((agent) => agent.id === chat.agentId)!.archivedAt).toBeTruthy();
  });

  it("starts only one copy for a double click or a retry, without creating another workspace", async () => {
    const { fake, chats, chat } = await setup();
    const input = { agentId: chat.agentId, workspaceId: "ws-app", archiveOriginal: false };
    const [a, b] = await Promise.all([chats.connect(fake.paseo, input), chats.connect(fake.paseo, input)]);
    const retry = await chats.connect(fake.paseo, input);
    expect(new Set([a.agentId, b.agentId, retry.agentId]).size).toBe(1);
    expect(new Set([a.workspaceId, b.workspaceId, retry.workspaceId]).size).toBe(1);
    expect(fake.created).toHaveLength(1);
    const appDirectory = path.join(tmpdir(), "my-app");
    expect(fake.workspaceCreates.filter((entry) => (entry.request.source as { path: string }).path === appDirectory)).toHaveLength(1);
  });

  it("creates a new workspace instead of reusing a copy from a shared project workspace", async () => {
    const { fake, chats, chat } = await setup();
    const appDirectory = path.join(tmpdir(), "my-app");
    fake.agents.push({
      id: "old-copy", provider: "claude", model: "claude-default", cwd: appDirectory, workspaceId: "ws-app",
      status: "idle", pendingPermissions: [], title: "What is a monad?",
      labels: { [CONNECTED_FROM_LABEL]: chat.agentId }, updatedAt: new Date().toISOString(),
    });
    const result = await chats.connect(fake.paseo, { agentId: chat.agentId, workspaceId: "ws-app", archiveOriginal: false });
    expect(result.agentId).not.toBe("old-copy");
    expect(result.workspaceId).not.toBe("ws-app");
    expect(fake.workspaces.find((w) => w.id === result.workspaceId)).toMatchObject({
      projectId: "p-ws-app", projectRootPath: appDirectory, title: "What is a monad?",
    });
    expect(fake.created).toHaveLength(1);
    expect(fake.created[0]?.workspaceId).toBe(result.workspaceId);
  });

  it("creates a fresh workspace for a directory even when one is already open there", async () => {
    const { fake, chats, chat } = await setup();
    const directory = path.join(tmpdir(), "existing-project");
    fake.workspaces.push(project("ws-existing", directory, { name: "main", workspaceKind: "local_checkout" }));
    const result = await chats.connect(fake.paseo, { agentId: chat.agentId, directory, archiveOriginal: false });
    expect(result.workspaceId).not.toBe("ws-existing");
    const workspace = fake.workspaces.find((w) => w.id === result.workspaceId)!;
    expect(workspace).toMatchObject({ projectId: "p-ws-existing", projectRootPath: directory, title: "What is a monad?" });
    expect(fake.created[0]?.workspaceId).toBe(result.workspaceId);
    expect(fake.created[0]?.request.labels).toEqual({ [CONNECTED_FROM_LABEL]: chat.agentId });
  });

  it("falls back to a generic workspace title when the chat has no title", async () => {
    const { fake, chats, chat } = await setup();
    fake.agents.find((agent) => agent.id === chat.agentId)!.title = null;
    const result = await chats.connect(fake.paseo, { agentId: chat.agentId, workspaceId: "ws-app", archiveOriginal: false });
    expect(fake.workspaces.find((w) => w.id === result.workspaceId)?.title).toBe("Chat");
  });

  it("includes earlier pages and tool summaries without raw results on direct connect", async () => {
    const { fake, chats, chat } = await setup();
    const ref = fake.paseo.agents.ref;
    const refetch = vi.fn()
      .mockResolvedValueOnce({
        entries: [
          { item: { type: "tool_call", name: "read", detail: { type: "read", filePath: "plan.md", output: "raw tool data" } } },
          { item: { type: "assistant_message", text: "Latest answer" } },
        ],
        hasOlder: true,
        startCursor: { seq: 301, epoch: "e" },
      })
      .mockResolvedValueOnce({ entries: [{ item: { type: "user_message", text: "Opening question" } }], hasOlder: false });
    const api = {
      ...fake.paseo,
      agents: { ...fake.paseo.agents, ref: (id: string) => ({ ...ref(id), timeline: { refetch } }) },
    } as unknown as PaseoApi;
    await chats.connect(api, { agentId: chat.agentId, workspaceId: "ws-app", archiveOriginal: false });
    expect(refetch).toHaveBeenCalledTimes(2);
    const prompt = fake.created[0]?.request.prompt;
    expect(prompt).toMatch(/Opening question[\s\S]*\[read plan.md\][\s\S]*Latest answer/);
    expect(prompt).not.toContain("raw tool data");
  });

  it("connects a searched folder once with history and no file transfer", async () => {
    const { fake, chats, chat } = await setup();
    const directory = path.join(tmpdir(), "new-project");
    const input = { agentId: chat.agentId, directory, archiveOriginal: false };
    const [first, second] = await Promise.all([chats.connect(fake.paseo, input), chats.connect(fake.paseo, input)]);
    expect(first).toEqual(second);
    expect(fake.opened.filter((p) => p === directory)).toHaveLength(1);
    expect(fake.created).toHaveLength(1);
    expect(fake.created[0]?.request.prompt).toContain("What is a monad?");
    expect(fake.created[0]?.request.prompt).toContain("No files were copied");
    expect(fake.agents[0]?.archivedAt).toBeFalsy();
  });

  it("does not register a folder for a busy chat or a Quick Chat target", async () => {
    const { fake, chats, chat } = await setup();
    const input = { agentId: chat.agentId, directory: path.join(scratch, "work"), archiveOriginal: true };
    await expect(chats.connect(fake.paseo, input)).rejects.toThrow(/real project/);
    fake.agents[0]!.status = "running";
    await expect(chats.connect(fake.paseo, { ...input, directory: tmpdir() })).rejects.toThrow(/still replying/i);
    expect(fake.opened).toEqual([scratch]);
    expect(fake.created).toHaveLength(0);
  });

  it("keeps a reviewed transfer separate from a concurrent direct connection", async () => {
    const { fake, chats, chat } = await setup();
    const input = { agentId: chat.agentId, workspaceId: "ws-app", archiveOriginal: false };
    const task = chats.connect(fake.paseo, { ...input, prepare: async () => "Reviewed context" });
    await expect(chats.connect(fake.paseo, input)).rejects.toThrow(/in progress/);
    await task;
    expect(fake.created[0]?.request.prompt).toContain("Reviewed context");
    expect(fake.created[0]?.request.prompt).not.toContain("What is a monad?");
  });

  it("waits for a reply or a permission prompt to finish first", async () => {
    const { fake, chats, chat } = await setup();
    const agent = fake.agents.find((entry) => entry.id === chat.agentId)!;
    agent.status = "running";
    await expect(chats.connect(fake.paseo, { agentId: chat.agentId, workspaceId: "ws-app", archiveOriginal: true })).rejects.toThrow(/still replying/i);
    agent.status = "idle";
    agent.pendingPermissions = [{}];
    await expect(chats.connect(fake.paseo, { agentId: chat.agentId, workspaceId: "ws-app", archiveOriginal: true })).rejects.toThrow(/allow or deny/);
  });

  it("rejects agents that aren't chats, missing projects and the scratch folder itself", async () => {
    const { fake, chats, chat } = await setup();
    const scratchWorkspace = chat.workspaceId;
    fake.agents.push({ ...fake.agents[0]!, id: "other", cwd: path.join(tmpdir(), "my-app") });
    const connect = (agentId: string, workspaceId: string) => chats.connect(fake.paseo, { agentId, workspaceId, archiveOriginal: true });
    await expect(connect("other", "ws-app")).rejects.toThrow(/Only quick chats/);
    await expect(connect("missing", "ws-app")).rejects.toThrow(/no longer exists/);
    await expect(connect(chat.agentId, "ws-gone")).rejects.toThrow(/isn't open/);
    // Hidden, so it is never offered; connecting to it by ID is still refused.
    await expect(connect(chat.agentId, scratchWorkspace)).rejects.toThrow(/real project|isn.t open/);
  });

  it("doesn't offer the scratch folder or archived workspaces as projects", async () => {
    const { fake, chats } = await setup();
    fake.workspaces.push(project("ws-old", "/old", { archivingAt: new Date().toISOString() }));
    expect((await chats.projects(fake.paseo)).map((entry) => entry.workspaceId)).toEqual(["ws-app"]);
  });
});
