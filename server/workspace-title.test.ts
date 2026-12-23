import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { snapshot } from "./catalog";
import { Chats, type PaseoApi } from "./chats";
import { clearCensusCaches } from "./history/census";
import { Store } from "./state";

const WORKSPACE_TITLE = "图书馆青竹座位预约本科毕设开题题目";
const AGENT_TITLE = "想做一个有关图书馆座位预约的本科毕设。请用一句话给出两个开题题目";

let home: string;
beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), "qc-title-"));
  vi.stubEnv("PASEO_HOME", home);
  clearCensusCaches();
});
afterEach(async () => {
  clearCensusCaches();
  vi.unstubAllEnvs();
  await rm(home, { recursive: true, force: true });
});

interface Space {
  id: string;
  title: string | null;
  displayName?: string;
  projectId?: string | null;
  cwd?: string;
}

// Only the daemon records exist: no search index and no live SDK entries, as for
// projectless chats on Paseo 0.22.4.
async function host(spaces: Space[], agents: { id: string; space: string; title: string; archived?: boolean }[]) {
  const cwd = (id: string) => spaces.find((space) => space.id === id)?.cwd ?? path.join(home, "workspaces", id);
  await mkdir(path.join(home, "projects"), { recursive: true });
  const register = (next: Space[]) =>
    writeFile(path.join(home, "projects", "workspaces.v2.json"), JSON.stringify(next.map((space) => ({
      workspaceId: space.id,
      projectId: space.projectId ?? null,
      cwd: cwd(space.id),
      displayName: space.displayName ?? "New workspace",
      title: space.title,
    }))));
  await register(spaces);
  await mkdir(path.join(home, "agents", "x"), { recursive: true });
  for (const agent of agents) {
    await writeFile(path.join(home, "agents", "x", agent.id + ".json"), JSON.stringify({
      id: agent.id,
      cwd: cwd(agent.space),
      workspaceId: agent.space,
      provider: "codex",
      title: agent.title,
      createdAt: "2026-12-23T00:00:00Z",
      archivedAt: agent.archived ? "2026-12-23T01:00:00Z" : null,
    }));
  }
  const store = new Store(path.join(home, "state.json"));
  await store.ready();
  // The shared folder of older versions.
  const chats = new Chats(path.join(home, "quick-chat"), () => {});
  const empty = async () => ({ entries: [], pageInfo: {} });
  const paseo = { agents: { list: empty }, workspaces: { list: empty } } as unknown as PaseoApi;
  const list = async () => {
    await chats.native.refresh();
    const { rows } = await snapshot(paseo, store, chats);
    return new Map(rows.map((row) => [row.id, row]));
  };
  return { list, register };
}

it("gives every chat in a titled No project workspace its current title", async () => {
  const space = { id: "wks_seat", title: WORKSPACE_TITLE };
  const { list, register } = await host([space], [
    { id: "first", space: space.id, title: AGENT_TITLE },
    { id: "second", space: space.id, title: "青竹二稿", archived: true },
  ]);
  const rows = await list();
  expect(rows.get("first")).toMatchObject({ title: AGENT_TITLE, workspaceTitle: WORKSPACE_TITLE });
  expect(rows.get("second")).toMatchObject({ title: "青竹二稿", workspaceTitle: WORKSPACE_TITLE, archived: true });

  await register([{ ...space, title: "座位系统选题" }]);
  expect((await list()).get("first")).toMatchObject({ title: AGENT_TITLE, workspaceTitle: "座位系统选题" });
});

it("does not treat placeholders, folder names or project workspaces as titles", async () => {
  const { list } = await host(
    [
      { id: "untitled", title: null },
      { id: "blank", title: "  ", displayName: "wks_folder" },
      { id: "placeholder", title: "New workspace" },
      { id: "shared", title: "Old shared folder", displayName: "quick-chat", projectId: "p", cwd: path.join(home, "quick-chat") },
    ],
    ["untitled", "blank", "placeholder", "shared"].map((id) => ({
      id, space: id, title: "Chat " + id,
      // Project chats only reach this list from the shared folder or the archive.
      archived: id === "shared",
    })),
  );
  const rows = await list();
  expect([...rows.keys()].sort()).toEqual(["blank", "placeholder", "shared", "untitled"]);
  for (const row of rows.values()) expect(row.workspaceTitle, row.id).toBeUndefined();
});

it("ignores the generic name of the old shared folder, and only that", async () => {
  const shared = path.join(home, "quick-chat");
  const spaces = [
    // Two records of the same folder, moved to No project.
    { id: "moved-1", title: "Quick chats", displayName: "quick-chat", cwd: shared },
    { id: "moved-2", title: "Quick chats", displayName: "quick-chat", cwd: shared },
    { id: "renamed", title: "My chats", displayName: "quick-chat", cwd: shared },
    { id: "own", title: "Quick chats" },
    { id: "nested", title: "Quick chats", cwd: path.join(shared, "2026-12-16", "nested") },
  ];
  const { list } = await host(spaces, [
    ...spaces.map((space) => ({ id: space.id, space: space.id, title: "Chat " + space.id, archived: true })),
    { id: "own-2", space: "own", title: "Second chat" },
    { id: "asks", space: "moved-1", title: "How do I pin in Quick chats?", archived: true },
  ]);
  const rows = await list();
  expect(rows.size).toBe(7);
  for (const id of ["moved-1", "moved-2", "asks"]) expect(rows.get(id)!.workspaceTitle, id).toBeUndefined();
  expect(rows.get("asks")!.title).toBe("How do I pin in Quick chats?");
  expect(rows.get("renamed")!.workspaceTitle).toBe("My chats");
  for (const id of ["own", "own-2", "nested"]) expect(rows.get(id)!.workspaceTitle, id).toBe("Quick chats");
});
