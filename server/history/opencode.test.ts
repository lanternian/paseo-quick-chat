import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { loadSqlite } from "./index-db";
import { rankedSearch } from "./ranked-search";
import { searchHistory } from "../../shared/history/contracts";

it.skipIf(!loadSqlite()).each(["modern", "legacy"])("reads only user and assistant text from %s OpenCode", async version => {
  const dir = await mkdtemp(join(tmpdir(), "quick-oc-"));
  const path = join(dir, "opencode.db");
  vi.stubEnv("OPENCODE_DB", path);
  try {
    const db = new (loadSqlite()!.DatabaseSync)(path);
    try {
      if (version === "modern") {
        db.exec("CREATE TABLE session_message(session_id,type,seq,data)");
        const insert = db.prepare("INSERT INTO session_message VALUES(?,?,?,?)");
        insert.run("ses_1", "user", 1, JSON.stringify({ text: "Quick \u641c\u7d22" }));
        insert.run("ses_1", "assistant", 2, JSON.stringify({ content: [
          { type: "reasoning", text: "hidden" }, { type: "tool", text: "hidden" }, { type: "text", text: "ANSWER" },
        ] }));
        insert.run("ses_2", "user", 3, JSON.stringify({ text: "hidden" }));
      } else {
        db.exec("CREATE TABLE message(id,data); CREATE TABLE part(message_id,session_id,time_created,data)");
        const msg = db.prepare("INSERT INTO message VALUES(?,?)");
        const part = db.prepare("INSERT INTO part VALUES(?,?,?,?)");
        msg.run("m1", JSON.stringify({ role: "user" }));
        msg.run("m2", JSON.stringify({ role: "assistant" }));
        part.run("m1", "ses_1", 1, JSON.stringify({ type: "text", text: "Quick \u641c\u7d22" }));
        part.run("m2", "ses_1", 2, JSON.stringify({ type: "text", text: "ANSWER" }));
        part.run("m2", "ses_1", 3, JSON.stringify({ type: "tool", text: "hidden" }));
        part.run("m2", "ses_1", 4, JSON.stringify({ type: "text", synthetic: true, text: "hidden" }));
      }
    } finally {
      db.close();
    }
    const search = (query: string) => rankedSearch(searchHistory.input.parse({ agentIds: ["a"], query }), null,
      [{ id: "a", provider: "opencode", persistence: { sessionId: "ses_1" }, cwd: dir, createdAt: "" }]);
    expect(search("\u641c uic").matches[0]?.snippets[0]?.role).toBe("user");
    expect(search("swer").matches[0]?.snippets[0]?.match).toBe("SWER");
    expect(search("hidden").matches).toEqual([]);
    expect(search("answer quick").matches).toEqual([]);
  } finally {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  }
});
