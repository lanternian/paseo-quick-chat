import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtemp, rm, mkdir, writeFile, readFile, readdir, link } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { Store } from "./state";
import { Chats, type PaseoApi, type Agent } from "./chats";
import { prepare, clean, safeName, browse } from "./files";
import { status, snapshot } from "./catalog";
import type { Request } from "../shared/rpc";
import { readTimeline } from "./history";

let base: string, dir: string, project: string, store: Store, chats: Chats, p: PaseoApi, r: Request;
beforeEach(async () => {
  base = await mkdtemp(path.join(tmpdir(), "qc-fixture-"));
  store = new Store(path.join(base, "state.json"));
  project = path.join(base, "target");
  await mkdir(project);
  let n = 0;
  const agents = () => [
    { id: "a", cwd: dir, title: "test", workspaceId: "w1", provider: "codex", status: "idle", archivedAt: null },
  ];
  p = {
    workspaces: { create: async () => ({ id: "w" + ++n }), list: async () => ({ entries: [], pageInfo: {} }) },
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
  await store.create(p, base, "shared");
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
  await store.create(p, "", "shared");
  expect(path.dirname(path.dirname(store.data.sessions.w2!))).toBe(path.join(base, "quick-chat"));
  await store.create(p, project, "shared");
  expect(path.dirname(path.dirname(store.data.sessions.w3!))).toBe(project);
  expect(store.data.sessions.w1).toBe(dir);
});
it("opens each chat in its own untitled native background workspace", async () => {
  const create = vi.spyOn(p.workspaces, "create");
  const sessions = await Promise.all([store.create(p, base, "shared"), store.create(p, base, "shared")]);
  expect(new Set(sessions.map((s) => s.workspaceId)).size).toBe(2);
  expect(create).toHaveBeenCalledTimes(2);
  for (const { workspaceId } of sessions) {
    expect(create).toHaveBeenCalledWith({
      source: { kind: "directory", path: store.data.sessions[workspaceId], projectId: "shared" },
      background: true,
    });
  }
  expect(store.data.sessions.w1).toBe(dir);
});
it("isolates concurrent conversations and persists pins", async () => {
  await Promise.all([
    store.create(p, base, "shared"),
    store.create(p, base, "shared"),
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
