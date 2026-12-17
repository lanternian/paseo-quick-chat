import { expect, it } from "vitest";
import {
  buildWorkspaces,
  conversationNeedsPreview,
  conversationRows,
  EMPTY_FILTERS,
  filterWorkspaces,
  historyFiltersKey,
  passesStaticFilters,
  type HistoryFilters,
} from "./model";

it("keeps Sessions project filtering and project/workspace metadata search", () => {
  const date = "2026-01-01T00:00:00Z";
  const workspaces = buildWorkspaces({
    generatedAt: date,
    projects: [{
      projectId: "quick-project", displayName: "quick-chat", customName: null, rootPath: "/work/quick-chat",
      kind: null, archivedAt: null,
    }],
    workspaces: [{
      workspaceId: "w1", projectId: "quick-project", cwd: "/work/quick-chat/session", kind: null,
      displayName: "quick auto workspace", title: null, branch: null, createdAt: date, updatedAt: date,
      archivedAt: null, pinnedAt: null, autoArchivedChangeRequestUrl: null, labels: [],
    }],
    agents: [{
      id: "a", workspaceId: "w1", provider: "codex", title: "Planning notes", model: null, status: "idle",
      createdAt: date, archivedAt: null, lastActivityAt: date, transcript: { searchable: true, fileCount: 1 },
    }],
  });
  const rows = conversationRows(workspaces);
  const context = { nowMs: Date.parse(date), matches: new Map() };
  expect(filterWorkspaces(rows, { ...EMPTY_FILTERS, query: "quick-chat" }, context)).toHaveLength(1);
  expect(filterWorkspaces(rows, { ...EMPTY_FILTERS, query: "auto workspace" }, context)).toHaveLength(1);
  expect(filterWorkspaces(rows, { ...EMPTY_FILTERS, query: "planning" }, context)).toHaveLength(1);
  expect(passesStaticFilters(rows[0]!, { ...EMPTY_FILTERS, projectIds: new Set(["quick-project"]) }, Date.parse(date))).toBe(true);
  expect(passesStaticFilters(rows[0]!, { ...EMPTY_FILTERS, projectIds: new Set(["other"]) }, Date.parse(date))).toBe(false);
});

it("changes the Sessions scroll key on every real filter change or reset, but stays stable on no-ops and set order", () => {
  const baseKey = historyFiltersKey(EMPTY_FILTERS);

  // Archived mode switches (all -> archived -> active -> reset back to all) all produce distinct keys.
  const archivedFilters: HistoryFilters = { ...EMPTY_FILTERS, archived: "archived" };
  const activeFilters: HistoryFilters = { ...EMPTY_FILTERS, archived: "active" };
  const archivedKey = historyFiltersKey(archivedFilters);
  const activeKey = historyFiltersKey(activeFilters);
  expect(archivedKey).not.toBe(baseKey);
  expect(activeKey).not.toBe(archivedKey);
  expect(activeKey).not.toBe(baseKey);

  // Resetting non-query filters while keeping a query changes the key back to query-only.
  const queryWithFilter: HistoryFilters = { ...EMPTY_FILTERS, query: "demo", archived: "active", period: "7d" };
  const resetKeepQuery: HistoryFilters = { ...EMPTY_FILTERS, query: "demo" };
  expect(historyFiltersKey(resetKeepQuery)).not.toBe(historyFiltersKey(queryWithFilter));

  // Period, provider, project, label, and query changes each change the scroll key.
  expect(historyFiltersKey({ ...EMPTY_FILTERS, period: "24h" })).not.toBe(baseKey);
  expect(historyFiltersKey({ ...EMPTY_FILTERS, providers: new Set(["claude"]) })).not.toBe(baseKey);
  expect(historyFiltersKey({ ...EMPTY_FILTERS, projectIds: new Set(["proj-1"]) })).not.toBe(baseKey);
  expect(historyFiltersKey({ ...EMPTY_FILTERS, labels: new Set(["bug"]) })).not.toBe(baseKey);
  expect(historyFiltersKey({ ...EMPTY_FILTERS, query: "needle" })).not.toBe(baseKey);

  // No-op re-selection and equivalent Sets in different insertion orders keep the exact same key.
  expect(
    historyFiltersKey({
      ...EMPTY_FILTERS,
      providers: new Set(["codex", "claude"]),
      projectIds: new Set(["p2", "p1"]),
      labels: new Set(["urgent", "bug"]),
    }),
  ).toBe(
    historyFiltersKey({
      ...EMPTY_FILTERS,
      providers: new Set(["claude", "codex"]),
      projectIds: new Set(["p1", "p2"]),
      labels: new Set(["bug", "urgent"]),
    }),
  );
  expect(historyFiltersKey({ ...EMPTY_FILTERS, archived: "all", period: "all" })).toBe(baseKey);

  // Mock 160 sessions (80 active + 80 archived): archived/active switches produce 80 each (first page 50).
  const date = "2026-01-01T00:00:00Z";
  const workspaces = buildWorkspaces({
    generatedAt: date,
    projects: [],
    workspaces: Array.from({ length: 160 }, (_, index) => ({
      workspaceId: `w-${index}`,
      projectId: null,
      cwd: `/srv/qa/session-${index}`,
      kind: null,
      displayName: `Session ${index}`,
      title: null,
      branch: null,
      createdAt: date,
      updatedAt: date,
      archivedAt: index >= 80 ? date : null,
      pinnedAt: null,
      autoArchivedChangeRequestUrl: null,
      labels: [],
    })),
    agents: Array.from({ length: 160 }, (_, index) => ({
      id: `a-${index}`,
      workspaceId: `w-${index}`,
      provider: index % 2 === 0 ? "claude" : "codex",
      title: `Session ${index}`,
      model: null,
      status: "idle" as const,
      createdAt: date,
      archivedAt: index >= 80 ? date : null,
      lastActivityAt: date,
      transcript: { searchable: false, fileCount: 0 },
    })),
  });
  const rows = conversationRows(workspaces);
  const context = { nowMs: Date.parse(date), matches: null };
  expect(filterWorkspaces(rows, archivedFilters, context)).toHaveLength(80);
  expect(filterWorkspaces(rows, activeFilters, context)).toHaveLength(80);
});

it("keeps an active agent in an archived workspace in the active filter but previews it", () => {
  const date = "2026-01-01T00:00:00Z";
  const baseAgent = {
    provider: "codex", model: null, status: "idle" as const, createdAt: date, lastActivityAt: date,
    transcript: { searchable: false, fileCount: 0 },
  };
  const workspaces = buildWorkspaces({
    generatedAt: date,
    projects: [{
      projectId: "p-archived", displayName: "Old project", customName: null, rootPath: "/old",
      kind: null, archivedAt: date,
    }],
    workspaces: [
      {
        workspaceId: "w-active", projectId: null, cwd: "/active", kind: null, displayName: "Active",
        title: null, branch: null, createdAt: date, updatedAt: date, archivedAt: null,
        pinnedAt: null, autoArchivedChangeRequestUrl: null, labels: [],
      },
      {
        workspaceId: "w-archived", projectId: null, cwd: "/archived", kind: null, displayName: "Archived",
        title: null, branch: null, createdAt: date, updatedAt: date, archivedAt: date,
        pinnedAt: null, autoArchivedChangeRequestUrl: null, labels: [],
      },
      {
        workspaceId: "w-project-archived", projectId: "p-archived", cwd: "/old/work", kind: null,
        displayName: "Archived project workspace", title: null, branch: null, createdAt: date,
        updatedAt: date, archivedAt: null, pinnedAt: null, autoArchivedChangeRequestUrl: null, labels: [],
      },
    ],
    agents: [
      { ...baseAgent, id: "normal", workspaceId: "w-active", title: "Normal", archivedAt: null },
      { ...baseAgent, id: "active-in-archived", workspaceId: "w-archived", title: "Archived workspace", archivedAt: null },
      { ...baseAgent, id: "project-archived", workspaceId: "w-project-archived", title: "Archived project", archivedAt: null },
      { ...baseAgent, id: "archived-agent", workspaceId: "w-active", title: "Archived agent", archivedAt: date },
    ],
  });
  const rows = conversationRows(workspaces);
  const context = { nowMs: Date.parse(date), matches: null };
  const byId = new Map(rows.map((row) => [row.id, row]));
  expect(filterWorkspaces(rows, { ...EMPTY_FILTERS, archived: "active" }, context).map((row) => row.id).sort())
    .toEqual(["active-in-archived", "normal", "project-archived"]);
  expect(filterWorkspaces(rows, { ...EMPTY_FILTERS, archived: "archived" }, context).map((row) => row.id))
    .toEqual(["archived-agent"]);

  const preview = (id: string) => conversationNeedsPreview(byId.get(id)!, byId.get(id)!.agents[0]!);
  expect(preview("normal")).toBe(false);
  expect(preview("active-in-archived")).toBe(true);
  expect(preview("project-archived")).toBe(true);
  expect(preview("archived-agent")).toBe(true);

  // A missing workspace record with an agent that names a workspace also resolves into a
  // workspace route Paseo cannot open; an agent without one opens directly.
  const orphans = buildWorkspaces({
    generatedAt: date, projects: [], workspaces: [],
    agents: [
      { ...baseAgent, id: "missing-workspace", workspaceId: "gone", title: "Missing", archivedAt: null },
      { ...baseAgent, id: "no-workspace", workspaceId: null, title: "Loose", archivedAt: null },
    ],
  });
  const orphanRows = conversationRows(orphans);
  const orphanById = new Map(orphanRows.map((row) => [row.id, row]));
  expect(conversationNeedsPreview(orphanById.get("missing-workspace")!, orphanById.get("missing-workspace")!.agents[0]!))
    .toBe(true);
  expect(conversationNeedsPreview(orphanById.get("no-workspace")!, orphanById.get("no-workspace")!.agents[0]!))
    .toBe(false);
});
