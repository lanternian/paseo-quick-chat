import type { SearchResult } from "./contracts";

/** All whitespace-separated terms must occur, in any order. No regex syntax. */
export function searchTerms(query: string): string[] {
  return [...new Set(query.toLowerCase().trim().split(/\s+/).filter(Boolean))];
}

export function matchesTerms(text: string, terms: readonly string[]): boolean {
  const lower = text.toLowerCase();
  return terms.every(term => lower.includes(term));
}

export function mergeResults(first: SearchResult, second: SearchResult): SearchResult {
  const hits = new Map(first.matches.map(hit => [hit.agentId, hit]));
  for (const hit of second.matches) {
    const previous = hits.get(hit.agentId);
    if (!previous?.snippets.length) {
      hits.set(hit.agentId, { ...previous, ...hit, score: Math.max(previous?.score ?? 0, hit.score ?? 0) });
    }
  }
  return {
    ...first, matches: [...hits.values()],
    unsearchableAgents: second.unsearchableAgents,
    searchedAgents: first.searchedAgents + second.searchedAgents,
    outputTruncated: first.outputTruncated || second.outputTruncated,
  };
}

export function compareResults(relevance: boolean, scoreA: number, scoreB: number, timeA: number, timeB: number) {
  return (relevance ? scoreB - scoreA : 0) || timeB - timeA;
}
