import { randomUUID } from "node:crypto";
import type { RpcInput } from "@getpaseo/plugin";
import type { searchHistory, SearchResult as SearchOutput } from "../../shared/history/contracts";
import { searchTimelines, type TimelineSource } from "./timeline-search";
import { getIndexHandle, getIndexStatus, requestSync } from "./indexer";
import { rankedSearch } from "./ranked-search";
import { loadAgentRecords } from "./census";

type SearchInput = RpcInput<typeof searchHistory>;
const MAX_ACTIVE = 2;

interface Inflight {
  controller: AbortController;
}

const inflight = new Map<string, Inflight>();
let active = 0;

export function abortAllSearches(): void {
  for (const entry of inflight.values()) entry.controller.abort();
  inflight.clear();
}

function emptyResult(overrides: Partial<SearchOutput> = {}): SearchOutput {
  return {
    matches: [],
    searchedAgents: 0,
    unsearchableAgents: [],
    durationMs: 0,
    outputTruncated: false,
    ...overrides,
  };
}

export async function runSearch(input: SearchInput, source?: TimelineSource): Promise<SearchOutput> {
  const key = input.clientKey ?? randomUUID();
  inflight.get(key)?.controller.abort();
  if (active >= MAX_ACTIVE) {
    return emptyResult({
      error: { code: "busy", message: "Another history search is still running. Try again in a moment." },
    });
  }
  const controller = new AbortController();
  inflight.set(key, { controller });
  active += 1;
  try {
    const result = input.timelineOnly
      ? emptyResult({ unsearchableAgents: input.agentIds })
      : await dispatch(input, controller.signal);
    if (source && input.timelineOnly) {
      await searchTimelines(source, input.query, result, controller.signal, !!input.quickChats);
    }
    result.matches.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    return result;
  } finally {
    active -= 1;
    if (inflight.get(key)?.controller === controller) inflight.delete(key);
  }
}

async function dispatch(input: SearchInput, signal: AbortSignal): Promise<SearchOutput> {
  const handle = getIndexHandle();
  const status = getIndexStatus();
  if (handle && (status.stale || !status.lastRunAt)) requestSync("search");
  const ids = new Set(input.agentIds);
  const records = (await loadAgentRecords()).filter(record => ids.has(record.id));
  if (signal.aborted) return emptyResult({ error: { code: "superseded", message: "Search replaced." } });
  return rankedSearch(input, handle, records);
}
