import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtemp, mkdir, readdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { Chats, type PaseoApi } from "./chats";
import { snapshot } from "./catalog";
import { browse, projectDirectory } from "./files";
import { Store } from "./state";
import { buildCensus, clearCensusCaches, readWorkspaces } from "./history/census";
import { buildWorkspaces, EMPTY_FILTERS, filterWorkspaces, NO_PROJECT } from "../shared/history/model";
import { groupProjects } from "../shared/history/projects";

let base: string, cwd: string, chats: Chats, store: Store;
beforeEach(async () => {
  base = await mkdtemp(path.join(tmpdir(), "quick-chat-native-"));
  vi.stubEnv("PASEO_HOME", base);
  cwd = path.join(base, "workspaces", "wks_1");
  await mkdir(cwd, { recursive: true });
  await mkdir(path.join(base, "projects"));
  await writeFile(path.join(base, "projects", "workspaces.json"), "[]");
  await writeFile(path.join(base, "projects", "workspaces.v2.json"), JSON.stringify([
    { workspaceId: "wks_1", projectId: null, cwd, isPaseoOwnedDirectory: true },
    { workspaceId: "gone", projectId: null, cwd: path.join(base, "former"), archivedAt: "2026-12-20" },
    { workspaceId: "project", projectId: "p", cwd },
  ]));
  store = new Store(path.join(base, "state.json"));
  chats = new Chats();
  await chats.native.refresh();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  clearCensusCaches();
  await rm(base, { recursive: true, force: true });
});

it("uses v2 membership for live and archived chats, even when folders overlap", async () => {
  expect(chats.noteFor(cwd, "wks_1")).toContain("general chat");
  expect(chats.noteFor(cwd, "project")).toBeNull();
  expect(chats.noteFor(path.join(base, "former"), "gone")).toContain("general chat");
  expect(chats.isChat(path.join(base, "workspaces", "other"))).toBe(false);
  const agents = (await readWorkspaces()).map(w => ({
    ...w, id: w.workspaceId, provider: "codex", status: "idle",
  }));
  const folder = path.join(base, "agents", "test");
  await mkdir(folder, { recursive: true });
  for (const agent of agents) {
    await writeFile(path.join(folder, agent.id + ".json"), JSON.stringify({
      ...agent, createdAt: "2026-12-01", lastStatus: "idle", requiresAttention: true,
    }));
  }
  const api = {
    agents: { list: async () => ({ entries: [], pageInfo: {} }) },
    workspaces: { list: async () => ({ entries: [{ id: "wks_1", workspaceDirectory: cwd, projectId: null }], pageInfo: {} }) },
    projects: { list: async () => ({ projects: [] }) },
  } as unknown as PaseoApi;
  const result = await snapshot(api, store, chats);
  expect(result.rows.map(a => a.id).sort()).toEqual(["gone", "wks_1"]);
  expect(result.rows.find(a => a.id === "gone")).toMatchObject({ archived: true, workspaceArchived: true });
  expect(result.rows.find(a => a.id === "wks_1")).toMatchObject({ status: "Ready to review", workspaceArchived: false });
  expect(await readdir(base)).not.toContain("quick-chat");
  expect(await chats.projects(api)).toEqual([]);
  await expect(chats.resolveTarget(api, "a", { workspaceId: "wks_1" })).rejects.toThrow();
  await expect(chats.resolveTarget(api, "a", { directory: cwd })).rejects.toThrow();
});

it("lists native files without giving legacy cleanup rights or accepting them as project targets", async () => {
  await mkdir(path.join(cwd, "drafts"));
  await writeFile(path.join(cwd, "drafts", "note.txt"), "test");
  const api = {
    agents: { ref: () => ({
      refresh: async () => null,
      timeline: { refetch: async () => ({ agent: { cwd, workspaceId: "wks_1" } }) },
    }) },
  } as unknown as PaseoApi;
  expect(await browse(api, "a", chats, store)).toMatchObject({
    managed: false, files: [{ name: "drafts/note.txt" }],
  });
  await expect(projectDirectory(path.join(cwd, "drafts"), chats, store)).rejects.toThrow(/outside Quick Chat/);
  expect(chats.native.isPrivateDirectory(path.join(base, "former"), "gone")).toBe(false);
});

it("offers No project as a Sessions filter without including missing workspace records", async () => {
  const census = await buildCensus();
  const rows = buildWorkspaces(census);
  const group = groupProjects(rows, []).find(g => g.title === "No project");
  expect(group).toMatchObject({ count: 2, projectIds: [NO_PROJECT] });
  const filtered = filterWorkspaces(rows, { ...EMPTY_FILTERS, projectIds: new Set([NO_PROJECT]) },
    { nowMs: Date.now(), matches: null });
  expect(filtered.map(row => row.id).sort()).toEqual(["gone", "wks_1"]);
});
