import type { ConversationFilter, ConversationStatus } from "./design";
import type { AgentMatch } from "../shared/history/contracts";
import { matchesTerms, searchTerms } from "../shared/history/query";

export interface SearchableConversation {
  title: string;
  workspaceTitle?: string;
  provider: string;
  match?: AgentMatch;
  status?: ConversationStatus;
}

/**
 * Chats search conversation and workspace titles, providers and actual message snippets.
 * Metadata-only server hits can describe inherited project or directory fields, which are
 * noise in Quick Chat.
 */
export function conversationMatchesSearch(item: SearchableConversation, query: string): boolean {
  const terms = searchTerms(query);
  if (!terms.length) return true;
  if (item.match?.snippets.length) return true;
  return matchesTerms([item.title, item.workspaceTitle, item.provider].join("\n"), terms);
}

export function conversationTitleMatches(item: SearchableConversation, terms: readonly string[]): boolean {
  return matchesTerms(item.title, terms) || matchesTerms(item.workspaceTitle ?? "", terms);
}

/** The workspace title to show on a result it helped find; nothing if the heading already says it. */
export function matchedWorkspaceTitle(item: SearchableConversation, query: string): string | undefined {
  const terms = searchTerms(query);
  const name = item.workspaceTitle;
  if (!name || !terms.length || name === item.title) return undefined;
  if (matchesTerms(name, terms)) return name;
  // Or the words are only all there when the workspace title supplies some of them.
  const needed = !matchesTerms([item.title, item.provider].join("\n"), terms) &&
    matchesTerms([item.title, name, item.provider].join("\n"), terms);
  return needed ? name : undefined;
}

export interface ConversationSearchMatchCounts {
  /** Matching conversations outside the archived filter (what All shows). */
  all: number;
  /** Matching archived conversations. */
  archived: number;
}

export function countConversationSearchMatches(
  conversations: readonly SearchableConversation[],
  query: string,
): ConversationSearchMatchCounts {
  const counts = { all: 0, archived: 0 };
  for (const item of conversations) {
    if (!conversationMatchesSearch(item, query)) continue;
    if (item.status === "archived") counts.archived += 1;
    else counts.all += 1;
  }
  return counts;
}

export type ConversationSearchDestination = {
  filter: "all" | "archived";
  count: number;
};

export type ConversationSearchEmptyState =
  | { kind: "none" }
  | { kind: "searching" }
  | {
      kind: "elsewhere";
      filter: ConversationFilter;
      query: string;
      destinations: ConversationSearchDestination[];
    }
  | { kind: "no-results"; query: string };

/**
 * Empty state for the current filter while a search is active. If the current filter has no
 * matches but All or Archived does, point at those scopes without clearing the query. Counts for
 * the current filter are implied by the caller rendering this while its list is empty.
 */
export function conversationSearchEmptyState(
  filter: ConversationFilter,
  query: string,
  searching: boolean,
  counts: ConversationSearchMatchCounts | number,
): ConversationSearchEmptyState {
  const trimmed = query.trim();
  if (!trimmed) return { kind: "none" };
  if (searching) return { kind: "searching" };
  const { all, archived } = typeof counts === "number" ? { all: 0, archived: counts } : counts;
  const destinations: ConversationSearchDestination[] = [];
  if (filter !== "all" && all > 0) {
    destinations.push({ filter: "all", count: all });
  }
  if (filter !== "archived" && archived > 0) {
    destinations.push({ filter: "archived", count: archived });
  }
  if (destinations.length > 0) {
    return { kind: "elsewhere", filter, query: trimmed, destinations };
  }
  return { kind: "no-results", query: trimmed };
}

export function archivedSearchHint(count: number, query: string): string {
  return `${count} archived ${count === 1 ? "conversation matches" : "conversations match"} “${query}”.`;
}

export function searchDestinationHint(
  destination: ConversationSearchDestination,
  query: string,
): string {
  if (destination.filter === "archived") {
    return archivedSearchHint(destination.count, query);
  }
  return `${destination.count} ${
    destination.count === 1 ? "conversation matches" : "conversations match"
  } “${query}” in All.`;
}

export function elsewhereSearchHint(
  destinations: readonly ConversationSearchDestination[],
  query: string,
): string {
  return destinations.map((destination) => searchDestinationHint(destination, query)).join(" ");
}

export function searchDestinationLabel(filter: ConversationSearchDestination["filter"]): string {
  return filter === "archived" ? "Archived" : "All";
}
