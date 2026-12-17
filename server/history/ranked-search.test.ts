import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { searchHistory } from "../../shared/history/contracts";
import { shortGrams } from "./fts-query";
import { closeIndex, loadSqlite, openIndex } from "./index-db";
import { rankedSearch } from "./ranked-search";

it.skipIf(!loadSqlite())("keeps Chats metadata search to titles, providers and messages while Sessions searches projects", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qc-ranked-"));
  vi.stubEnv("PASEO_QUICK_CHAT_HISTORY_DB", join(dir, "index.sqlite"));
  const opened = openIndex();
  expect(opened.ok).toBe(true);
  if (!opened.ok) return;
  const { db } = opened.handle;
  try {
    const insertMeta = db.prepare(
      "INSERT INTO agent_meta (agent_id, title, workspace, project, branch, labels, path, model, provider) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    const meta = (id: string, values: Partial<Record<string, string>> = {}) => {
      const row = {
        title: "Untitled", workspace: "", project: "", branch: "", labels: "", path: "", model: "", provider: "codex",
        ...values,
      };
      insertMeta.run(id, row.title, row.workspace, row.project, row.branch, row.labels, row.path, row.model, row.provider);
    };
    meta("project-only", {
      workspace: "quick search workspace", project: "quick search project", branch: "quick-branch",
      labels: "quick search", path: "/work/quick-chat/session", model: "quick-model",
    });
    meta("title-hit", { title: "Quick recipe", project: "quick-chat" });
    meta("provider-hit", { provider: "quickly" });
    meta("message-hit", { project: "quick-chat" });

    const file = db.prepare(
      "INSERT INTO files (path, agent_id, provider, kind, size, mtime_ms, head_hash, byte_offset, line_count, chunk_count, indexed_at, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).run("/tmp/message-hit.jsonl", "message-hit", "codex", "main", 10, 1, "", 10, 1, 1, "2026-01-01T00:00:00Z", null);
    const fileId = Number(file.lastInsertRowid);
    const normalized = "let us fix the quick search experience today";
    const chunk = db.prepare(
      "INSERT INTO chunks (normalized, text, agent_id, file_id, line, role, ts) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(normalized, "Let us fix the quick search experience today", "message-hit", fileId, 1, "user", null);
    db.prepare("INSERT INTO short_terms (rowid, grams) VALUES (?, ?)").run(Number(chunk.lastInsertRowid), shortGrams(normalized));

    const ids = ["project-only", "title-hit", "provider-hit", "message-hit"];
    const search = (query: string, quickChats: boolean) =>
      rankedSearch(searchHistory.input.parse({ query, quickChats, agentIds: ids, perAgentLimit: 3 }), opened.handle, []);

    const chats = search("quick", true);
    expect(chats.matches.map(hit => hit.agentId)).toEqual(expect.arrayContaining(["title-hit", "provider-hit", "message-hit"]));
    expect(chats.matches.map(hit => hit.agentId)).not.toContain("project-only");
    const title = chats.matches.find(hit => hit.agentId === "title-hit");
    expect(title?.metadataHit).toBe(true);
    expect(title?.metadataFields).toEqual(["title"]);
    expect(title?.score).toBe(12);
    const provider = chats.matches.find(hit => hit.agentId === "provider-hit");
    expect(provider?.metadataFields).toEqual(["provider"]);
    expect(provider?.score).toBe(6);
    const message = chats.matches.find(hit => hit.agentId === "message-hit");
    expect(message?.metadataHit).toBeUndefined();
    expect(message?.snippets[0]).toMatchObject({ role: "user", match: "quick", before: "Let us fix the ", after: " search experience today" });

    const sessions = search("quick", false);
    const project = sessions.matches.find(hit => hit.agentId === "project-only");
    expect(project?.metadataHit).toBe(true);
    expect(project?.metadataFields).toEqual(expect.arrayContaining(["workspace", "project", "branch", "labels", "model"]));

    const idsFor = (query: string) => search(query, true).matches.map(hit => hit.agentId);
    expect(idsFor("q")).toEqual(expect.arrayContaining(["title-hit", "message-hit"]));
    expect(idsFor("q")).not.toContain("project-only");
    expect(idsFor("uick")).toEqual(expect.arrayContaining(["title-hit", "provider-hit", "message-hit"]));
    expect(idsFor("uick")).not.toContain("project-only");
    expect(idsFor("quick search")).toEqual(["message-hit"]);
    expect(search("quick search", false).matches.map(hit => hit.agentId)).toContain("project-only");
    expect(idsFor("search quick")).toEqual(["message-hit"]);
    expect(idsFor("/work/quick-chat")).toEqual([]);
    expect(search("/work/quick-chat", false).matches.map(hit => hit.agentId)).toContain("project-only");
  } finally {
    closeIndex(opened.handle);
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  }
});
