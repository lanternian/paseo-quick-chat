import type { PaseoApi } from "../chats";
import { searchTimelines } from "./timeline-search";
import { expect, it, vi } from "vitest";
import { buildWorkspaces, conversationRows, EMPTY_FILTERS, filterWorkspaces } from "../../shared/history/model";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildCensus, clearCensusCaches } from "./census";
import { getIndexStatus, requestSync, stopIndexer } from "./indexer";
import { runSearch } from "./search";
import { clearTranscriptCaches } from "./transcripts";
import { listHistory, searchHistory } from "../../shared/history/contracts";

it("keeps archived agents searchable after their workspace disappears", () => {
  const date = "2026-01-01T00:00:00Z";
  const rows = buildWorkspaces({
    generatedAt: date, projects: [], workspaces: [],
    agents: [{
      id: "old", workspaceId: "removed", title: "Quick prototype", provider: "codex",
      model: null, status: "closed", createdAt: date, archivedAt: date, lastActivityAt: date,
      transcript: { searchable: false, fileCount: 0 },
    }],
  });
  const context = { nowMs: Date.now(), matches: null };
  const filters = { ...EMPTY_FILTERS, query: "prototype" };
  expect(filterWorkspaces(rows, filters, context)[0]?.agents[0]?.id).toBe("old");
  expect(filterWorkspaces(rows, { ...filters, providers: new Set(["claude"]) }, context)).toEqual([]);
});

it("filters siblings independently by title, archive state and each session's last activity", () => {
  const now = "2026-01-20T00:00:00Z";
  const old = "2026-01-01T00:00:00Z";
  const base = {
    workspaceId: "same", provider: "codex", model: null, status: "idle" as const, createdAt: old,
    transcript: { searchable: true, fileCount: 1 },
  };
  const groups = buildWorkspaces({ generatedAt: now, projects: [], workspaces: [], agents: [
    { ...base, id: "a", title: "Music", lastActivityAt: old, archivedAt: old },
    { ...base, id: "b", title: "Travel", lastActivityAt: now, archivedAt: null },
  ] });
  expect(groups).toHaveLength(1);
  const rows = conversationRows(groups);
  const context = { nowMs: Date.parse(now), matches: null };
  expect(rows.map(row => row.id)).toEqual(["b", "a"]);
  expect(filterWorkspaces(rows, { ...EMPTY_FILTERS, query: "music" }, context)).toEqual([rows[1]]);
  expect(filterWorkspaces(rows, { ...EMPTY_FILTERS, archived: "active" }, context)).toEqual([rows[0]]);
  expect(filterWorkspaces(rows, { ...EMPTY_FILTERS, period: "24h" }, context)).toEqual([rows[0]]);
});

it("finds a message on older Quick Chat timeline pages without searching unrelated projects", async () => {
  const home = await mkdtemp(join(tmpdir(), "qc-timeline-"));
  vi.stubEnv("PASEO_HOME", home);
  try {
    await mkdir(join(home, "agents", "ab"), { recursive: true });
    for (const id of ["quick", "project"]) {
      await writeFile(join(home, "agents", "ab", id + ".json"), JSON.stringify({
        id, cwd: id, provider: "opencode", createdAt: new Date().toISOString(),
      }));
    }
    const refetch = vi.fn()
      .mockResolvedValueOnce({ hasOlder: true, startCursor: "older",
        entries: [{ item: { type: "reasoning", text: "secret needle" } }] })
      .mockResolvedValueOnce({ hasOlder: false,
        entries: [{ item: { type: "user_message", text: "find Needle" } }] });
    const ref = vi.fn(() => ({ timeline: { refetch } }));
    const result = searchHistory.output.parse({
      matches: [], unsearchableAgents: ["quick", "project"], searchedAgents: 0,
      outputTruncated: false, durationMs: 0,
    });
    await searchTimelines({
      paseo: { agents: { ref } } as unknown as PaseoApi, chats: { isChat: cwd => cwd === "quick" },
    }, "needle", result, new AbortController().signal);
    expect(ref.mock.calls).toEqual([["quick"]]);
    expect(result.matches[0]?.snippets[0]).toMatchObject({ role: "user", match: "Needle" });
    expect(result.unsearchableAgents).toEqual(["project"]);
  } finally {
    clearCensusCaches();
    vi.unstubAllEnvs();
    await rm(home, { recursive: true, force: true });
  }
});

it.skipIf(!process.getBuiltinModule?.("node:sqlite"))("finds an archived conversation through the host index", async () => {
  const home = await mkdtemp(join(tmpdir(), "qc-search-"));
  vi.stubEnv("PASEO_HOME", home);
  vi.stubEnv("PASEO_QUICK_CHAT_HISTORY_DB", join(home, "test.sqlite"));
  vi.stubEnv("CLAUDE_CONFIG_DIR", home);
  try {
    const id = "1d198670-92f8-4f74-92d6-fc3bb9e3f37e";
    const date = new Date().toISOString();
    await mkdir(join(home, "agents", "1d"), { recursive: true });
    await mkdir(join(home, "projects", "sample"), { recursive: true });
    await writeFile(join(home, "agents", "1d", id + ".json"), JSON.stringify({
      id, cwd: "/example", provider: "claude", createdAt: date, archivedAt: date,
      persistence: { sessionId: "sample", metadata: { private: "excluded" } },
    }));
    const message = { type: "user", message: { role: "user", content: "find this conversation Quick_Chat \u641c\u7d22\u63d2\u4ef6" } };
    await writeFile(join(home, "projects", "sample", "sample.jsonl"), JSON.stringify(message) + "\n");
    const list = listHistory.output.parse(await buildCensus());
    expect(list.agents[0]?.transcript.searchable).toBe(true);
    expect(JSON.stringify(list)).not.toContain("excluded");
    requestSync("test");
    await vi.waitFor(() => expect(getIndexStatus().chunks).toBe(1), { timeout: 3000 });
    const input = searchHistory.input.parse({ query: "conversation", agentIds: [id] });
    const result = searchHistory.output.parse(await runSearch(input));
    expect(result.matches[0]?.snippets[0]?.match).toBe("conversation");
    expect(result.matches[0]?.agentId).toBe(id);
    for (const query of ["\u641c", "\u7d22\u63d2", "uick_", "CHAT \u641c", "at ick", "Q", "_", "this find"]) {
      const hit = await runSearch({ ...input, query });
      expect(hit.matches[0]?.snippets[0]?.match, query).toBeTruthy();
    }
    for (const query of ["absent find", "this \u4e0d", "xyz", "z", "zz"]) {
      expect((await runSearch({ ...input, query })).matches, query).toEqual([]);
    }
  } finally {
    await stopIndexer();
    clearCensusCaches();
    clearTranscriptCaches();
    vi.unstubAllEnvs();
    await rm(home, { recursive: true, force: true });
  }
});
