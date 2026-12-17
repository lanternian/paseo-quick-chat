import { expect, it } from "vitest";
import type { AgentMatch, SearchResult, Snippet } from "./contracts";
import { compareResults, matchesTerms, mergeResults, searchTerms } from "./query";

it("requires every term but ignores order, case, duplicates and regex syntax", () => {
  const terms = searchTerms("  CHAT  uick chat   [x] ");
  expect(terms).toEqual(["chat", "uick", "[x]"]);
  expect(matchesTerms("Quick [x] Chat", terms)).toBe(true);
  expect(matchesTerms("Quick x Chat", terms)).toBe(false);
});

it("defaults to activity and resolves relevance ties by activity", () => {
  expect(compareResults(false, 10, 1, 100, 200)).toBeGreaterThan(0);
  expect(compareResults(true, 10, 1, 100, 200)).toBeLessThan(0);
  expect(compareResults(true, 10, 10, 100, 200)).toBeGreaterThan(0);
});

it("keeps indexed snippets and title scores while adding timeline hits", () => {
  const snippet: Snippet = { role: "user", file: "main", lineNumber: 1, before: "", match: "abc", after: "" };
  const base: AgentMatch = { agentId: "a", snippets: [snippet], score: 3, hitCount: 1, truncated: false };
  const first: SearchResult = {
    matches: [base, { ...base, agentId: "b", snippets: [], metadataHit: true, score: 12 }],
    searchedAgents: 1, unsearchableAgents: ["b", "c", "d"], durationMs: 10, outputTruncated: false,
  };
  const second: SearchResult = {
    matches: [{ ...base, agentId: "b" }, { ...base, agentId: "c" }],
    searchedAgents: 2, unsearchableAgents: ["d"], durationMs: 20, outputTruncated: true,
  };
  const merged = mergeResults(first, second);
  expect(merged.matches).toEqual([base, { ...base, agentId: "b", metadataHit: true, score: 12 }, second.matches[1]]);
  expect(merged.searchedAgents).toBe(3);
  expect(merged.unsearchableAgents).toEqual(["d"]);
  expect(merged.outputTruncated).toBe(true);
  expect(first.matches[1]?.snippets).toEqual([]);
});
