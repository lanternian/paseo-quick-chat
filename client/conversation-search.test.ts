import { expect, it } from "vitest";
import type { AgentMatch } from "../shared/history/contracts";
import {
  archivedSearchHint,
  conversationMatchesSearch,
  conversationSearchEmptyState,
  countConversationSearchMatches,
  elsewhereSearchHint,
  matchedWorkspaceTitle,
} from "./conversation-search";

const metadataMatch = (fields: string[]): AgentMatch => ({
  agentId: "a", snippets: [], hitCount: 0, truncated: false, metadataHit: true, metadataFields: fields, score: 6,
});

it("matches Chats titles, providers and message snippets but ignores inherited metadata noise", () => {
  expect(conversationMatchesSearch({ title: "Quick recipe", provider: "codex" }, "q")).toBe(true);
  expect(conversationMatchesSearch({ title: "Untitled", provider: "codex · active" }, "codex")).toBe(true);
  expect(conversationMatchesSearch({ title: "Untitled", provider: "codex" }, "quick chat")).toBe(false);
  expect(conversationMatchesSearch({
    title: "Untitled", provider: "codex",
    match: { ...metadataMatch([]), snippets: [{ file: "main", lineNumber: 1, role: "user", before: "", match: "Quick", after: " chat" }] },
  }, "quick")).toBe(true);
  for (const field of ["project", "workspace", "path"]) {
    expect(conversationMatchesSearch({
      title: "Untitled", provider: "codex", match: metadataMatch([field]),
    }, "quick"), field).toBe(false);
  }
});

it("keeps single characters, substrings and unordered multi-word terms", () => {
  const item = { title: "Quick Chat plan", provider: "codex" };
  expect(conversationMatchesSearch(item, "q")).toBe(true);
  expect(conversationMatchesSearch(item, "uick")).toBe(true);
  expect(conversationMatchesSearch(item, "chat quick")).toBe(true);
  expect(conversationMatchesSearch(item, "quick missing")).toBe(false);
});

it("explains archived matches while distinguishing searching and true empty results", () => {
  expect(conversationSearchEmptyState("all", "你好", true, { all: 0, archived: 0 })).toEqual({ kind: "searching" });
  expect(conversationSearchEmptyState("all", "你好", false, { all: 0, archived: 2 })).toEqual({
    kind: "elsewhere",
    filter: "all",
    query: "你好",
    destinations: [{ filter: "archived", count: 2 }],
  });
  expect(conversationSearchEmptyState("active", " 你好 ", false, { all: 0, archived: 2 })).toEqual({
    kind: "elsewhere",
    filter: "active",
    query: "你好",
    destinations: [{ filter: "archived", count: 2 }],
  });
  expect(conversationSearchEmptyState("archived", "你好", false, { all: 0, archived: 2 })).toEqual({
    kind: "no-results",
    query: "你好",
  });
  expect(conversationSearchEmptyState("all", "missing", false, { all: 0, archived: 0 })).toEqual({
    kind: "no-results",
    query: "missing",
  });
  expect(conversationSearchEmptyState("all", "   ", false, { all: 0, archived: 2 })).toEqual({ kind: "none" });
  expect(conversationSearchEmptyState("all", "你好", true, { all: 1, archived: 2 })).toEqual({ kind: "searching" });
  expect(archivedSearchHint(2, "你好")).toBe("2 archived conversations match “你好”.");
  expect(archivedSearchHint(1, "你好")).toBe("1 archived conversation matches “你好”.");
});

it("offers a scoped jump when another filter has matches, keeping the search text", () => {
  const archivedEmpty = conversationSearchEmptyState("archived", " Alpha ", false, { all: 1, archived: 0 });
  expect(archivedEmpty).toEqual({
    kind: "elsewhere",
    filter: "archived",
    query: "Alpha",
    destinations: [{ filter: "all", count: 1 }],
  });
  if (archivedEmpty.kind !== "elsewhere") throw new Error("expected elsewhere state");
  expect(elsewhereSearchHint(archivedEmpty.destinations, archivedEmpty.query)).toBe(
    "1 conversation matches “Alpha” in All.",
  );

  const doneEmpty = conversationSearchEmptyState("done", "Alpha", false, { all: 1, archived: 0 });
  expect(doneEmpty).toEqual({
    kind: "elsewhere",
    filter: "done",
    query: "Alpha",
    destinations: [{ filter: "all", count: 1 }],
  });

  const both = conversationSearchEmptyState("done", "Alpha", false, { all: 2, archived: 1 });
  expect(both).toEqual({
    kind: "elsewhere",
    filter: "done",
    query: "Alpha",
    destinations: [
      { filter: "all", count: 2 },
      { filter: "archived", count: 1 },
    ],
  });
  if (both.kind !== "elsewhere") throw new Error("expected elsewhere state");
  expect(elsewhereSearchHint(both.destinations, both.query)).toBe(
    "2 conversations match “Alpha” in All. 1 archived conversation matches “Alpha”.",
  );
});

it("reports the current scope for the three-filter scenario with Alpha, Beta and Gamma", () => {
  const items = [
    { title: "Alpha", provider: "codex · active", status: "active" as const },
    { title: "Beta", provider: "codex · archived", status: "archived" as const },
    { title: "Gamma", provider: "codex · done", status: "done" as const },
  ];
  expect(countConversationSearchMatches(items, "Beta")).toEqual({ all: 0, archived: 1 });
  expect(
    conversationSearchEmptyState("all", "Beta", false, countConversationSearchMatches(items, "Beta")),
  ).toEqual({
    kind: "elsewhere",
    filter: "all",
    query: "Beta",
    destinations: [{ filter: "archived", count: 1 }],
  });

  expect(countConversationSearchMatches(items, "Alpha")).toEqual({ all: 1, archived: 0 });
  for (const filter of ["archived", "done"] as const) {
    expect(
      conversationSearchEmptyState(filter, "Alpha", false, countConversationSearchMatches(items, "Alpha")),
    ).toEqual({
      kind: "elsewhere",
      filter,
      query: "Alpha",
      destinations: [{ filter: "all", count: 1 }],
    });
  }

  expect(countConversationSearchMatches(items, "missing")).toEqual({ all: 0, archived: 0 });
  expect(
    conversationSearchEmptyState("all", "missing", false, countConversationSearchMatches(items, "missing")),
  ).toEqual({ kind: "no-results", query: "missing" });
});

it("matches the workspace title and says so only when it helped find the chat", () => {
  const name = "图书馆青竹座位预约本科毕设开题题目";
  const chat = { title: "请用一句话给出两个开题题目", workspaceTitle: name, provider: "codex · Done" };
  expect(conversationMatchesSearch(chat, name)).toBe(true);
  expect(matchedWorkspaceTitle(chat, name)).toBe(name);
  // The conversation title still matches and needs no extra label.
  expect(conversationMatchesSearch(chat, "请用一句话")).toBe(true);
  expect(matchedWorkspaceTitle(chat, "请用一句话")).toBeUndefined();
  // Words spread over both titles.
  expect(conversationMatchesSearch(chat, "一句话 毕设开题")).toBe(true);
  expect(matchedWorkspaceTitle(chat, "一句话 毕设开题")).toBe(name);
  expect(matchedWorkspaceTitle(chat, "毕设开题 没有这个词")).toBeUndefined();
  expect(matchedWorkspaceTitle(chat, "")).toBeUndefined();
  expect(matchedWorkspaceTitle({ ...chat, title: name }, name)).toBeUndefined();
  expect(countConversationSearchMatches([
    { ...chat, status: "done" }, { ...chat, status: "archived" },
  ], name)).toEqual({ all: 1, archived: 1 });
});
