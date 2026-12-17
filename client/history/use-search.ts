import { mergeResults } from "../../shared/history/query";
import { useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type AgentMatch,
  DEFAULT_PER_AGENT_LIMIT,
  MAX_SEARCH_AGENTS,
  type SearchResult,
  searchHistory,
} from "../../shared/history/contracts";

/**
 * Runs the message search for the current search text. Typing is debounced so the daemon is
 * not asked on every keystroke; Enter flushes immediately. The agent list is folded into a
 * short signature for the query key, since two thousand ids make a poor cache key.
 */

const DEBOUNCE_MS = 250;
export const MIN_QUERY_LENGTH = 1;

export interface SearchOptions {
  query: string;
  quickChats?: boolean;
  indexVersion?: string | null;
  agentIds: readonly string[];
}

function signature(ids: readonly string[]): string {
  let hash = 0;
  for (const id of ids) {
    for (let index = 0; index < id.length; index++) {
      hash = (Math.imul(hash, 31) + id.charCodeAt(index)) | 0;
    }
    hash = (Math.imul(hash, 31) + 44) | 0;
  }
  return `${ids.length}:${(hash >>> 0).toString(36)}`;
}

function randomKey(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function isSearchable(query: string): boolean {
  return query.trim().length >= MIN_QUERY_LENGTH;
}

export function useHistorySearch(hostId: string, options: SearchOptions) {
  const clientKey = useRef<string>(randomKey()).current;
  const [debouncedQuery, setDebouncedQuery] = useState(options.query);

  useEffect(() => {
    if (options.query === debouncedQuery) return;
    const timer = setTimeout(() => setDebouncedQuery(options.query), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [debouncedQuery, options.query]);

  const flush = useCallback(() => setDebouncedQuery(options.query), [options.query]);

  const agentIds = useMemo(
    () => (options.agentIds.length > MAX_SEARCH_AGENTS ? options.agentIds.slice(0, MAX_SEARCH_AGENTS) : options.agentIds),
    [options.agentIds],
  );
  const capped = options.agentIds.length > MAX_SEARCH_AGENTS;
  const enabled = options.query === debouncedQuery && isSearchable(debouncedQuery) && agentIds.length > 0;

  const indexed = useSearchPhase(hostId, clientKey, options, debouncedQuery, agentIds, enabled, false);
  const missing = indexed.data?.unsearchableAgents ?? [];
  // Publish local hits immediately while providers without an index replay their timelines.
  const fallback = useSearchPhase(hostId, clientKey + "-timeline", options, debouncedQuery, missing,
    enabled && missing.length > 0, true);

  const result = useMemo<SearchResult | null>(() => {
    if (!enabled || !indexed.data) return null;
    if (!missing.length || !fallback.data) return indexed.data;
    return mergeResults(indexed.data, fallback.data);
  }, [enabled, indexed.data, fallback.data, missing.length]);
  const matches = useMemo<ReadonlyMap<string, AgentMatch> | null>(() =>
    result ? new Map(result.matches.map(hit => [hit.agentId, hit])) : null, [result]);
  const waiting = isSearchable(options.query) &&
    (options.query !== debouncedQuery || indexed.isFetching || fallback.isFetching);
  return {
    matches, result, waiting, capped, flush,
    error: enabled ? indexed.error?.message ?? fallback.error?.message ?? result?.error?.message ?? null : null,
  };
}

function useSearchPhase(
  hostId: string, clientKey: string, options: SearchOptions, query: string,
  ids: readonly string[], enabled: boolean, timelineOnly: boolean,
) {
  const search = useRpc(searchHistory);
  return useQuery({
    queryKey: ["quick-chat-history", "search", hostId, query, signature(ids),
      options.indexVersion, !!options.quickChats, timelineOnly],
    queryFn: async (): Promise<SearchResult> => {
      const result = await search({
        query, quickChats: options.quickChats, timelineOnly, agentIds: [...ids],
        perAgentLimit: DEFAULT_PER_AGENT_LIMIT, clientKey,
      });
      if (result.error) throw Object.assign(new Error(result.error.message), { code: result.error.code });
      return result;
    },
    enabled,
    staleTime: 10_000,
    retry: (count, error) => error instanceof Error && "code" in error && error.code === "busy" && count < 2,
    retryDelay: 500,
  });
}
