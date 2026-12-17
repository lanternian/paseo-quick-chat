import { expect, it } from "vitest";
import { connectChat, listChats, listLinkedChats, preview } from "./rpc";

it("accepts older catalog and linked-chat outputs without workspaceArchived", () => {
  const catalog = listChats.output.parse({
    rows: [{
      id: "a", workspaceId: "w", title: "Chat", provider: "codex", archived: false,
      status: "Done", updated: 1, created: 1, prompt: 1,
    }],
    pins: [], view: { sort: "updated" }, empty: [],
  });
  expect(catalog.rows[0]?.workspaceArchived).toBe(false);
  const linked = listLinkedChats.output.parse([{ id: "b", title: "Linked", archived: true }]);
  expect(linked[0]?.workspaceArchived).toBe(false);
});

it("accepts older preview and connect outputs without reused, while keeping reused targets strict", () => {
  const oldSummary = preview.output.parse({
    directory: "/repo", version: "v", text: "hi", length: 2, count: 1, missing: 0,
    truncated: false, copies: [],
  });
  expect(oldSummary.reused).toBeNull();
  const oldConnection = connectChat.output.parse({ agentId: "a", workspaceId: "w" });
  expect(oldConnection.reused).toBe(false);
  expect(() => preview.output.parse({
    directory: "/repo", version: "v", text: "hi", length: 2, count: 1, missing: 0,
    truncated: false, copies: [], reused: { agentId: "a" },
  })).toThrow();
});
