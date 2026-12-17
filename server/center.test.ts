import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtemp, rm, mkdir, writeFile, readFile, readdir, link } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { Store } from "./state";
import { Chats, CONNECTED_FROM_LABEL, type PaseoApi, type Agent } from "./chats";
import { prepare, clean, safeName, browse, projectDirectory } from "./files";
import { status, snapshot, linkedChats } from "./catalog";
import { directInput, type Request } from "../shared/rpc";
import { readTimeline } from "./history";

let base: string, dir: string, project: string, store: Store, chats: Chats, p: PaseoApi, r: Request;
beforeEach(async () => {
  base = await mkdtemp(path.join(tmpdir(), "qc-fixture-"));
  store = new Store(path.join(base, "state.json"));
  project = path.join(base, "target");
  await mkdir(project);

  const agents = () => [
    { id: "a", cwd: dir, title: "test", workspaceId: "w1", provider: "codex", status: "idle", archivedAt: null },
  ];
  p = {
    workspaces: { list: async () => ({ entries: [], pageInfo: {} }) },
    agents: {
      list: async () => ({ entries: agents().map((agent) => ({ agent })), pageInfo: {} }),
      ref: () => ({
        refresh: async () => ({ agent: agents()[0] }),
        timeline: {
          refetch: async ({ cursor }: { cursor?: unknown }) => ({
            entries: Array.from({ length: 300 }, (_, i) => ({
              item: { type: "user_message", text: "item-" + (cursor ? i : i + 300) + " example".repeat(16) },
            })),
            hasOlder: !cursor,
            startCursor: { epoch: "abc", seq: 300 },
          }),
        },
      }),
    },
  } as unknown as PaseoApi;
  await store.registerSession("w1", await store.allocateDirectory(base));
  dir = store.data.sessions.w1!;
  chats = new Chats(
    path.join(base, "old"),
    () => {},
    (x) => store.owns(x)
  );
  r = {
    agentId: "a",
    directory: project,
    options: { messages: true, tools: true, outputs: false, full: true, transcriptName: "chat.txt", files: [] },
  };
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(base, { recursive: true, force: true });
});
it("creates sessions inside the original Quick Chat folder unless overridden", async () => {
  vi.stubEnv("PASEO_HOME", base);
  await store.registerSession("w2", await store.allocateDirectory(""));
  expect(path.dirname(path.dirname(store.data.sessions.w2!))).toBe(path.join(base, "quick-chat"));
  await store.registerSession("w3", await store.allocateDirectory(project));
  expect(path.dirname(path.dirname(store.data.sessions.w3!))).toBe(project);
  expect(store.data.sessions.w1).toBe(dir);
});
it("isolates concurrent conversations and persists pins", async () => {
  await Promise.all([
    store.allocateDirectory(base).then((dir) => store.registerSession("w2", dir)),
    store.allocateDirectory(base).then((dir) => store.registerSession("w3", dir)),
    store.edit((s) => {
      s.pins.push("a");
    }),
  ]);
  const again = new Store(path.join(base, "state.json"));
  await again.ready();
  expect(new Set(Object.values(again.data.sessions)).size).toBe(3);
  expect((await snapshot(p, again, chats)).pins).toEqual(["a"]);
  expect(await readdir(dir)).toEqual(["outputs", "work"]);
});
it("retains the beginning and tail while exporting all selected messages", async () => {
  expect(await readTimeline(p, "a")).toHaveLength(600);
  const v = await prepare(p, chats, store, r);
  expect(v.truncated).toBe(true);
  expect(v.text).toContain("item-0");
  expect(v.text).toContain("item-599");
  await prepare(p, chats, store, r, { version: v.version, dir: project });
  expect(await readFile(path.join(project, "chat.txt"), "utf8")).toContain("item-250 ");
});
it("skips conflicts and refuses stale previews", async () => {
  const file = path.join(dir, "outputs", "x.txt");
  await writeFile(file, "draft");
  r.options.files = [{ name: "outputs/x.txt", as: "test.txt" }];
  const v = await prepare(p, chats, store, r);
  await writeFile(file, "changed");
  await expect(prepare(p, chats, store, r, { version: v.version, dir: project })).rejects.toThrow("Preview");
  await writeFile(path.join(project, "test.txt"), "keep");
  const next = await prepare(p, chats, store, r);
  expect(next.copies[0]?.conflict).toBe(true);
  await prepare(p, chats, store, r, { version: next.version, dir: project });
  expect(await readFile(path.join(project, "test.txt"), "utf8")).toBe("keep");
});
it("rejects unsafe paths and hides sensitive and linked files", async () => {
  for (const name of ["../x", "D:foo", "NUL", ".env", "x.pem", "a/b", "credentials.json"])
    expect(() => safeName(name)).toThrow();
  const key = path.join(dir, ".env");
  await writeFile(key, "example");
  await link(key, path.join(dir, "copy.txt"));
  expect((await browse(p, "a", chats, store)).files).toHaveLength(0);
});
it("limits cleanup to work and refuses nonempty sessions", async () => {
  await writeFile(path.join(dir, "work", "draft"), "1");
  await writeFile(path.join(dir, "outputs", "final"), "2");
  await expect(clean(dir, true)).rejects.toThrow();
  await clean(dir, false);
  expect(await readdir(path.join(dir, "work"))).toEqual([]);
  expect(await readdir(path.join(dir, "outputs"))).toEqual(["final"]);
});
it("keeps attention separate for each agent", () => {
  expect(status({ status: "running", attentionReason: "permission" } as Agent)).toBe("Needs input");
  expect(status({ status: "idle", requiresAttention: true } as Agent)).toBe("Ready to review");
  expect(status({ status: "error" } as Agent)).toBe("Failed");
});

it("limits catalog queries to chat roots and excludes project rows and pins", async () => {
  const legacy = path.join(base, "old");
  const other = path.join(base, "old-backup");
  await store.registerSession("w2", await store.allocateDirectory(base));
  await store.edit((state) => { state.pins = ["project", "archived", "managed"]; });
  const agents = [
    { id: "archived", cwd: legacy, archivedAt: "2026-12-01", workspaceId: "gone" },
    { id: "native", cwd: path.join(legacy, "2026-12-02", "child") },
    { id: "managed", cwd: dir, workspaceId: "w1" },
    { id: "orphan", cwd: dir, workspaceId: "archived-space" },
    { id: "project", cwd: other, workspaceId: "work" },
    { id: "linked", cwd: project, labels: { [CONNECTED_FROM_LABEL]: "managed" } },
  ];
  const list = vi.fn(async ({ filter }: { filter: { cwd: string } }) => ({
    entries: agents.filter((a) => a.cwd === filter.cwd || a.cwd.startsWith(filter.cwd + path.sep))
      .map((agent) => ({ agent })),
    pageInfo: {},
  }));
  const spaces = vi.fn(async () => ({
    entries: [
      { id: "work", workspaceDirectory: other },
      { id: "w1", workspaceDirectory: dir, background: true },
      { id: "w2", workspaceDirectory: store.data.sessions.w2, background: true },
    ], pageInfo: {},
  }));
  const api = { agents: { list }, workspaces: { list: spaces } } as unknown as PaseoApi;
  const result = await snapshot(api, store, chats);
  expect(list.mock.calls.map(([q]) => q.filter)).toEqual(
    [legacy, base].map((cwd) => ({ cwd, includeArchived: true, includeBackground: true }))
  );
  expect(result.rows.map((a) => a.id)).toEqual(["archived", "native", "managed", "orphan"]);
  const byId = new Map(result.rows.map((row) => [row.id, row]));
  expect(byId.get("archived")).toMatchObject({ archived: true, workspaceArchived: true });
  expect(byId.get("native")).toMatchObject({ archived: false, workspaceArchived: false });
  expect(byId.get("managed")).toMatchObject({ archived: false, workspaceArchived: false });
  expect(byId.get("orphan")).toMatchObject({ archived: false, workspaceArchived: true });
  expect(result.pins).toEqual(["archived", "managed"]);
  expect(result.empty).toEqual([{ id: "w2", path: store.data.sessions.w2 }]);
  expect(store.data.pins).toContain("project");
});

it("does not mark a workspace archived when only the cwd-filtered listing omits it", async () => {
  const active = { id: "w1", workspaceDirectory: dir, background: true };
  const list = vi.fn(async () => ({
    entries: [{ agent: { id: "managed", cwd: dir, workspaceId: "w1", provider: "codex", status: "idle" } }],
    pageInfo: {},
  }));
  const spaces = vi.fn(async ({ filter }: { filter?: { cwd?: string } }) => ({
    entries: filter?.cwd ? [] : [active],
    pageInfo: {},
  }));
  const api = { agents: { list }, workspaces: { list: spaces } } as unknown as PaseoApi;
  const result = await snapshot(api, store, chats);
  expect(result.rows[0]).toMatchObject({ id: "managed", workspaceArchived: false });
  expect(spaces).toHaveBeenCalledWith(expect.objectContaining({ filter: expect.not.objectContaining({ cwd: expect.anything() }) }));
});

it("asks the host about a workspace omitted by the listing before marking it archived", async () => {
  const active = { id: "w1", workspaceDirectory: dir, background: true };
  const list = vi.fn(async () => ({
    entries: [{ agent: { id: "managed", cwd: dir, workspaceId: "w1", provider: "codex", status: "idle" } }],
    pageInfo: {},
  }));
  const spaces = vi.fn(async () => ({ entries: [], pageInfo: {} }));
  const refresh = vi.fn(async () => active);
  const api = {
    agents: { list },
    workspaces: { list: spaces, ref: () => ({ refresh }) },
  } as unknown as PaseoApi;
  const result = await snapshot(api, store, chats);
  expect(result.rows[0]).toMatchObject({ id: "managed", workspaceArchived: false });
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("marks a workspace missing from every active listing as archived or unavailable", async () => {
  const list = vi.fn(async () => ({
    entries: [{ agent: { id: "gone", cwd: dir, workspaceId: "archived-ws", provider: "codex", status: "idle" } }],
    pageInfo: {},
  }));
  const spaces = vi.fn(async () => ({ entries: [], pageInfo: {} }));
  const api = { agents: { list }, workspaces: { list: spaces } } as unknown as PaseoApi;
  const result = await snapshot(api, store, chats);
  expect(result.rows[0]).toMatchObject({ id: "gone", workspaceArchived: true });
});

it.each(["all", "prj_old"])("ignores saved scope %s and keeps the sort order and sessions", async (scope) => {
  const file = path.join(base, "legacy.json");
  await writeFile(file, JSON.stringify({ ...store.data, pins: ["a"], view: { scope, group: true, sort: "prompt" } }));
  const saved = new Store(file);
  await saved.ready();
  expect(saved.data.view).toEqual({ sort: "prompt" });
  expect(saved.data.pins).toEqual(["a"]);
  expect(saved.owns(dir)).toBe(true);
  await saved.edit((state) => {
    state.view.sort = "created";
  });
  const written = JSON.parse(await readFile(file, "utf8"));
  expect(written.view).toEqual({ sort: "created", scope: "quick", group: false });
  expect(written.sessions).toEqual(store.data.sessions);
  expect(written.pins).toEqual(["a"]);
});

it("looks up linked destinations by source label, including archived targets on later pages", async () => {
  const list = vi.fn()
    .mockResolvedValueOnce({
      entries: [
        { agent: { id: "target", title: "Project", workspaceId: "active-ws" } },
        { agent: { id: "active-in-archived", title: "Archived workspace", workspaceId: "gone" } },
        { agent: { id: "loose", title: "Loose" } },
      ],
      pageInfo: { hasMore: true, nextCursor: "next" },
    })
    .mockResolvedValueOnce({
      entries: [
        { agent: { id: "old", title: "Older", archivedAt: "2026-12-01", workspaceId: "active-ws" } },
        { agent: { id: "both", title: "Both", archivedAt: "2026-12-01", workspaceId: "gone" } },
      ],
      pageInfo: {},
    });
  const workspaces = vi.fn(async () => ({
    entries: [{ id: "active-ws", workspaceDirectory: project }],
    pageInfo: {},
  }));
  const targets = await linkedChats({ agents: { list }, workspaces: { list: workspaces } } as unknown as PaseoApi, "a");
  expect(targets).toEqual([
    { id: "target", title: "Project", archived: false, workspaceArchived: false },
    { id: "active-in-archived", title: "Archived workspace", archived: false, workspaceArchived: true },
    { id: "loose", title: "Loose", archived: false, workspaceArchived: false },
    { id: "old", title: "Older", archived: true, workspaceArchived: false },
    { id: "both", title: "Both", archived: true, workspaceArchived: true },
  ]);
  expect(list).toHaveBeenCalledTimes(2);
  for (const [query] of list.mock.calls) {
    expect(query.filter).toEqual({ labels: { [CONNECTED_FROM_LABEL]: "a" }, includeArchived: true, includeBackground: true });
  }
  expect(list.mock.calls[1]?.[0].page.cursor).toBe("next");
  expect(workspaces).toHaveBeenCalledWith({ filter: { includeBackground: true }, page: { limit: 200 } });
});

it("requires one direct destination and rejects transfer options on the direct endpoint", () => {
  const input = { agentId: "a", workspaceId: "work" };
  expect(directInput.parse(input)).toEqual(input);
  expect(directInput.safeParse({ agentId: "a" }).success).toBe(false);
  expect(directInput.safeParse({ ...input, directory: project }).success).toBe(false);
  expect(directInput.safeParse({ ...input, options: r.options }).success).toBe(false);
});

it("rejects managed subdirectories as connection destinations", async () => {
  await expect(projectDirectory(path.join(dir, "outputs"), chats, store)).rejects.toThrow(/outside Quick Chat/);
  await expect(projectDirectory(project, chats, store)).resolves.toBe(project);
});

it("does not report a workspace archived when the host refresh fails transiently", async () => {
  const list = vi.fn(async () => ({
    entries: [{ agent: { id: "managed", cwd: dir, workspaceId: "w1", provider: "codex", status: "idle" } }],
    pageInfo: {},
  }));
  const spaces = vi.fn(async () => ({ entries: [], pageInfo: {} }));
  const refresh = vi.fn(async () => { throw new Error("daemon busy"); });
  const api = {
    agents: { list },
    workspaces: { list: spaces, ref: () => ({ refresh }) },
  } as unknown as PaseoApi;
  const result = await snapshot(api, store, chats);
  expect(result.rows[0]).toMatchObject({ id: "managed", workspaceArchived: false });
});
