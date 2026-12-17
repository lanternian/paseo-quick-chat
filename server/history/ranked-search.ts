import type { RpcInput } from "@getpaseo/plugin";
import type { AgentMatch, searchHistory, SearchResult, Snippet } from "../../shared/history/contracts";
import { matchesTerms, searchTerms } from "../../shared/history/query";
import type { AgentRecord } from "./census";
import { matchExpressions } from "./fts-query";
import { META_COLUMNS, type IndexHandle, type MetaColumn } from "./index-db";
import { openCodeMessages, openCodeSession } from "./opencode";

const HIT_LIMIT = 10000;
/** Chats inherit their project, directory and workspace from Quick Chat itself; only these identify a chat. */
const QUICK_CHAT_META_COLUMNS: readonly MetaColumn[] = ["title", "provider"];

function metadataColumns(quickChats: boolean, query: string): readonly MetaColumn[] {
  if (quickChats) return QUICK_CHAT_META_COLUMNS;
  return META_COLUMNS.filter(key => key !== "path" || /[\\/]/.test(query));
}

export function messageHit(text: string, terms: string[], role: "user" | "assistant", line: number): Snippet | null {
  const lower = text.toLowerCase();
  if (!terms.length || !terms.every(term => lower.includes(term))) return null;
  const phrase = terms.join(" ");
  const exact = lower.includes(phrase);
  const needle = exact ? phrase : terms.reduce((a, b) => lower.indexOf(a) <= lower.indexOf(b) ? a : b);
  const start = lower.indexOf(needle);
  const end = start + needle.length;
  return {
    role, file: "main", lineNumber: line,
    before: text.slice(Math.max(0, start - 42), start).replace(/\s+/g, " "),
    match: text.slice(start, end),
    after: text.slice(end, end + 90).replace(/\s+/g, " "),
    score: (exact ? 3 : 1) + (role === "user" ? 1 : 0) + 1 / (1 + start),
  };
}

export function rankedSearch(
  input: RpcInput<typeof searchHistory>, handle: IndexHandle | null, records: AgentRecord[],
): SearchResult {
  const started = Date.now();
  const terms = searchTerms(input.query);
  const ids = JSON.stringify(input.agentIds);
  const pending = new Set(input.agentIds);
  const hits = new Map<string, AgentMatch>();
  const result: SearchResult = {
    matches: [], searchedAgents: 0, unsearchableAgents: [], durationMs: 0, outputTruncated: false,
  };
  if (!terms.length) return result;
  function entry(id: string) {
    let hit = hits.get(id);
    if (!hit) {
      hit = { agentId: id, snippets: [], hitCount: 0, truncated: false, score: 0 };
      hits.set(id, hit);
    }
    return hit;
  }
  function add(id: string, snippet: Snippet) {
    const hit = entry(id);
    hit.hitCount++;
    hit.snippets.push(snippet);
    hit.snippets.sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || b.lineNumber - a.lineNumber);
    if (hit.snippets.length > input.perAgentLimit) {
      hit.snippets.pop();
      hit.truncated = true;
    }
    hit.score = Math.max(hit.score ?? 0, snippet.score ?? 0);
  }

  if (handle) {
    const { db } = handle;
    const scope = "agent_id IN (SELECT value FROM json_each(?))";
    const { long, short } = matchExpressions(terms);
    const conditions = [scope];
    const args = [ids];
    if (long) {
      conditions.push("chunks MATCH ?");
      args.push(long);
    }
    if (short) {
      conditions.push("rowid IN (SELECT rowid FROM short_terms WHERE short_terms MATCH ?)");
      args.push(short);
    }
    const kinds = new Map<number, Snippet["file"]>();
    for (const row of db.prepare("SELECT id,agent_id,kind,indexed_at,error FROM files WHERE " + scope).iterate(ids)) {
      kinds.set(Number(row.id), row.kind === "subagent" ? "subagent" : "main");
      if (row.indexed_at && !row.error) pending.delete(String(row.agent_id));
    }
    const sql = "SELECT agent_id,text,line,role,file_id FROM chunks WHERE " + conditions.join(" AND ") + " LIMIT ?";
    let scanned = 0;
    for (const row of db.prepare(sql).iterate(...args, HIT_LIMIT + 1)) {
      if (++scanned > HIT_LIMIT) { result.outputTruncated = true; break; }
      const snippet = messageHit(String(row.text), terms, row.role === "user" ? "user" : "assistant", Number(row.line));
      if (!snippet) continue;
      snippet.file = kinds.get(Number(row.file_id)) ?? "main";
      add(String(row.agent_id), snippet);
    }
    const fields = metadataColumns(!!input.quickChats, input.query);
    for (const row of db.prepare("SELECT * FROM agent_meta WHERE " + scope).iterate(ids)) {
      if (!matchesTerms(fields.map(key => row[key]).join("\n"), terms)) continue;
      const hit = entry(String(row.agent_id));
      hit.metadataHit = true;
      hit.metadataFields = fields.filter(key => terms.some(term => String(row[key]).toLowerCase().includes(term)));
      hit.score = matchesTerms(String(row.title), terms) ? 12 : 6;
    }
  }

  const sessions = new Map<string, string[]>();
  for (const record of records) {
    const key = openCodeSession(record);
    if (key) sessions.set(key, [...(sessions.get(key) ?? []), record.id]);
  }
  try {
    for (const row of openCodeMessages([...sessions.keys()])) {
      const snippet = messageHit(row.text, terms, row.role, row.line);
      for (const id of sessions.get(row.id) ?? []) {
        pending.delete(id);
        if (snippet) add(id, snippet);
      }
    }
  } catch {
    // Locked or unsupported OpenCode databases leave those sessions for timeline search.
  }
  result.matches = [...hits.values()];
  result.unsearchableAgents = [...pending];
  result.searchedAgents = input.agentIds.length - pending.size;
  result.durationMs = Date.now() - started;
  return result;
}
