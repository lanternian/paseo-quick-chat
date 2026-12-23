import type { Chats, PaseoApi } from "../chats";
import { timelinePages } from "../history";
import { searchTerms } from "../../shared/history/query";
import { messageHit } from "./ranked-search";
import type { SearchResult } from "../../shared/history/contracts";
import { loadAgentRecords, mapWithConcurrency } from "./census";

export interface TimelineSource {
  paseo: PaseoApi;
  chats: Pick<Chats, "isChat">;
}

// Some providers keep their messages in a database. Read missing timelines,
// newest first, and stop at the first hit without restoring an archived session.
export async function searchTimelines(
  { paseo, chats }: TimelineSource, query: string, result: SearchResult, signal: AbortSignal, quickOnly = true,
) {
  const missing = new Set(result.unsearchableAgents);
  const records = (await loadAgentRecords())
    .filter(r => missing.has(r.id) && (!quickOnly || chats.isChat(r.cwd, r.workspaceId)))
    .sort((a, b) => Date.parse(b.lastActivityAt ?? b.createdAt) - Date.parse(a.lastActivityAt ?? a.createdAt));
  const deadline = Date.now() + 8000;
  const terms = searchTerms(query);
  const stopped = () => signal.aborted || Date.now() >= deadline;
  await mapWithConcurrency(records, 3, async ({ id }) => {
    if (stopped()) return;
    let readable = false;
    let lineNumber = 0;
    try {
      for await (const page of timelinePages(paseo, id)) {
        if (stopped()) return;
        for (const item of page.reverse()) {
          lineNumber++;
          if (item.type !== "user_message" && item.type !== "assistant_message") continue;
          readable = true;
          const snippet = messageHit(item.text, terms, item.type === "user_message" ? "user" : "assistant", lineNumber);
          if (!snippet) continue;
          const existing = result.matches.find(m => m.agentId === id);
          if (existing) {
            existing.snippets = [snippet];
            existing.hitCount = 1;
          } else {
            result.matches.push({ agentId: id, score: snippet.score, snippets: [snippet], hitCount: 1, truncated: false });
          }
          missing.delete(id);
          return;
        }
      }
      if (readable) missing.delete(id);
    } catch {
      // An unavailable provider should leave the other search results usable.
    }
  });
  result.searchedAgents += result.unsearchableAgents.length - missing.size;
  result.unsearchableAgents = [...missing];
  if (stopped()) result.outputTruncated = true;
}
