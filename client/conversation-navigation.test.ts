import { expect, it, vi } from "vitest";
import {
  buildWorkspaces,
  conversationNeedsPreview,
  conversationRows,
} from "../shared/history/model";
import { conversationNavigation, openConversationTarget, returnState } from "./conversation-navigation";

it.each(["chats", "sessions"] as const)("opens archived %s results without restoring and remembers the list", scope => {
  const host = "host-" + scope;
  const saved = returnState(host, "chats");
  saved.scope = scope;
  saved.filter = "archived";
  saved.search = "prototype";
  saved.relevance = true;
  saved[scope].y = 528;
  const navigate = vi.fn();
  const restore = vi.fn(async () => true);
  const preview = vi.fn();
  conversationNavigation(host, "chats", saved, navigate, restore, preview).open("archived-agent", true);
  expect(restore).not.toHaveBeenCalled();
  expect(navigate).not.toHaveBeenCalled();
  expect(preview).toHaveBeenCalledExactlyOnceWith("archived-agent");
  expect(returnState(host, "chats")).toEqual(saved);
  expect(returnState(host, "sessions").search).toBe("");
  expect(returnState("another-host", "chats").filter).toBe("all");
});

it("only opens after explicit Restore succeeds", async () => {
  const navigate = vi.fn();
  const restore = vi.fn(async () => true).mockRejectedValueOnce(new Error("offline"));
  const actions = conversationNavigation("host", "chats", returnState("host", "chats"), navigate, restore, vi.fn());
  await expect(actions.restoreAndOpen("old")).rejects.toThrow("offline");
  expect(navigate).not.toHaveBeenCalled();
  await actions.restoreAndOpen("old");
  expect(restore).toHaveBeenLastCalledWith("old");
  expect(navigate).toHaveBeenCalledExactlyOnceWith({ serverId: "host", agentId: "old" });
});

it.each([
  ["Hub chats row", "chats", { id: "active-in-archived", archived: false, workspaceArchived: true }],
  ["Linked chats target", "chats", {
    id: "active-in-archived", title: "Archived workspace", archived: false, workspaceArchived: true,
  }],
] as const)("previews an active agent in an archived workspace from %s and remembers the list", (_, scope, target) => {
  const host = "host-" + target.id + "-" + scope;
  const saved = returnState(host, "chats");
  saved.scope = scope;
  saved.filter = "active";
  saved.search = "prototype";
  saved.relevance = true;
  saved[scope].y = 264;
  const navigate = vi.fn();
  const restore = vi.fn(async () => true);
  const preview = vi.fn();
  const actions = conversationNavigation(host, "chats", saved, navigate, restore, preview);
  openConversationTarget(actions.open, target);
  expect(restore).not.toHaveBeenCalled();
  expect(navigate).not.toHaveBeenCalled();
  expect(preview).toHaveBeenCalledExactlyOnceWith(target.id);
  expect(returnState(host, "chats")).toEqual(saved);
});

it.each([
  ["active agent in an archived workspace", "active-in-archived", true],
  ["active agent in an active workspace", "normal", false],
  ["archived agent", "archived-agent", true],
] as const)("Sessions ConversationRow previews %s only when Paseo's workspace route would not open it", (_, id, previews) => {
  const date = "2026-01-01T00:00:00Z";
  const baseAgent = {
    provider: "codex", model: null, status: "idle" as const, createdAt: date, lastActivityAt: date,
    transcript: { searchable: false, fileCount: 0 },
  };
  const rows = conversationRows(buildWorkspaces({
    generatedAt: date, projects: [],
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
    ],
    agents: [
      { ...baseAgent, id: "active-in-archived", workspaceId: "w-archived", title: "Archived workspace", archivedAt: null },
      { ...baseAgent, id: "normal", workspaceId: "w-active", title: "Normal", archivedAt: null },
      { ...baseAgent, id: "archived-agent", workspaceId: "w-active", title: "Archived agent", archivedAt: date },
    ],
  }));
  const row = rows.find((candidate) => candidate.id === id)!;
  const agent = row.agents[0]!;
  const host = "host-sessions-" + id;
  const saved = returnState(host, "sessions");
  saved.scope = "sessions";
  saved.search = "prototype";
  saved.filter = "all";
  saved.sessions.y = 912;
  const navigate = vi.fn();
  const restore = vi.fn(async () => true);
  const preview = vi.fn();
  const actions = conversationNavigation(host, "sessions", saved, navigate, restore, preview);
  // ConversationRow's press handler passes conversationNeedsPreview(row, agent).
  actions.open(agent.id, conversationNeedsPreview(row, agent));
  expect(restore).not.toHaveBeenCalled();
  if (previews) {
    expect(navigate).not.toHaveBeenCalled();
    expect(preview).toHaveBeenCalledExactlyOnceWith(id);
  } else {
    expect(preview).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledExactlyOnceWith({ serverId: host, agentId: id });
  }
  expect(returnState(host, "sessions")).toEqual(saved);
});

it("navigates normally for an active agent in an active workspace and previews archived agents", () => {
  const open = vi.fn();
  openConversationTarget(open, { id: "normal", archived: false, workspaceArchived: false });
  openConversationTarget(open, { id: "archived-agent", archived: true, workspaceArchived: false });
  expect(open.mock.calls).toEqual([
    ["normal", false],
    ["archived-agent", true],
  ]);
});
