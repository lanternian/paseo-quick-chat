import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { AgentRecord } from "./census";
import { loadSqlite } from "./index-db";

export function openCodePath() {
  return process.env.OPENCODE_DB || join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "opencode", "opencode.db");
}

export function openCodeSession(record: AgentRecord) {
  if (record.provider !== "opencode") return undefined;
  return [record.persistence?.sessionId, record.persistence?.nativeHandle].find(id => id?.startsWith("ses_"));
}

const current = `SELECT m.session_id, m.type AS role, m.seq AS line,
  CASE WHEN m.type='user' THEN json_extract(m.data,'$.text')
  ELSE (SELECT group_concat(json_extract(part.value,'$.text'), char(10))
        FROM json_each(m.data,'$.content') part
        WHERE json_extract(part.value,'$.type')='text') END AS text
  FROM session_message m WHERE m.session_id IN (SELECT value FROM json_each(?))
  AND m.type IN ('user','assistant') ORDER BY m.seq DESC`;

const legacy = `SELECT p.session_id, json_extract(m.data,'$.role') AS role, p.time_created AS line,
  json_extract(p.data,'$.text') AS text FROM part p JOIN message m ON m.id=p.message_id
  WHERE p.session_id IN (SELECT value FROM json_each(?))
  AND json_extract(p.data,'$.type')='text' AND coalesce(json_extract(p.data,'$.synthetic'),0)=0
  AND coalesce(json_extract(p.data,'$.ignored'),0)=0 ORDER BY p.time_created DESC`;

export function* openCodeMessages(ids: string[]) {
  const sqlite = loadSqlite();
  const path = openCodePath();
  if (!ids.length || !sqlite || !existsSync(path)) return;
  const db = new sqlite.DatabaseSync(path, { readOnly: true });
  try {
    db.exec("PRAGMA query_only=ON; PRAGMA busy_timeout=200");
    const modern = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='session_message'").get();
    for (const row of db.prepare(modern ? current : legacy).iterate(JSON.stringify(ids))) {
      if (typeof row.text !== "string" || !row.text.trim() || (row.role !== "user" && row.role !== "assistant")) continue;
      yield { id: String(row.session_id), text: row.text, role: row.role as "user" | "assistant", line: Math.max(1, Number(row.line) || 1) };
    }
  } finally {
    db.close();
  }
}
