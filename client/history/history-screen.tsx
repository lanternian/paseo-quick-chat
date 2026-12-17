import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  type StyleProp,
  Text,
  View,
  type ViewStyle,
} from "react-native";
import { RememberedScroll } from "../remembered-scroll";
import { ContentFrame, useMeasuredContentFrame } from "../content-frame";
import { TABS_ROW_HEIGHT, type ContentFrameMetrics } from "../content-layout";
import {
  GROUP_HEADER_GAP,
  GROUP_HEADER_HEIGHT,
  LIST_TOP_PADDING,
} from "../content-layout";
import type { ListPosition } from "../conversation-navigation";
import { themeScheme } from "../../shared/history/colors";
import {
  EMPTY_FILTERS,
  type HistoryFilters,
  type HistoryWorkspace,
  buildWorkspaces,
  conversationRows,
  countByLabel,
  countByProvider,
  filterWorkspaces,
  historyFiltersKey,
  passesStaticFilters,
  pluralize,
  providerLabel,
  rankWorkspaces,
  visibleAgents,
} from "../../shared/history/model";
import { groupProjects } from "../../shared/history/projects";
import type { DropdownOption } from "./dropdown";
import { FilterBar } from "./filter-bar";
import { useHistory } from "./use-history";
import { useIndexStatus } from "./use-index-status";
import { isSearchable, useHistorySearch } from "./use-search";
import { ConversationRow } from "./conversation-row";

/** How often the relative timestamps are recomputed. */
const CLOCK_INTERVAL_MS = 30_000;

type Group = "active" | "archived";
const GROUP_LABELS: Record<Group, string> = { active: "Active", archived: "Archived" };
const GROUP_ICONS: Record<Group, string> = { active: "FolderOpen", archived: "Archive" };

/**
 * Conversations rendered per group (or in the ungrouped list) before a "Show more" button; each press
 * adds another page. Rendering every row of a long history at once stalls the screen.
 */
const PAGE_SIZE = 50;
/** `all` is the ungrouped list shown while ranking or filtering by archived state. */
type ListKey = Group | "all";
const INITIAL_LIMITS: Record<ListKey, number> = { active: PAGE_SIZE, archived: PAGE_SIZE, all: PAGE_SIZE };

/**
 * The search text, filter choices, folded groups, and pages shown
 * survive navigating away and back (the screen unmounts each time), so opening a found workspace
 * or agent and returning shows the same results.
 */
type HistoryState = {
  filters: HistoryFilters;
  filtersOpen: boolean;
  collapsed: Set<Group>;
  limits: Record<ListKey, number>;
};
const byHost = new Map<string, HistoryState>();

function historyState(hostId: string): HistoryState {
  const saved = byHost.get(hostId);
  if (saved) return saved;
  const state: HistoryState = {
    filters: EMPTY_FILTERS,
    filtersOpen: false,
    collapsed: new Set(),
    limits: INITIAL_LIMITS,
  };
  byHost.set(hostId, state);
  return state;
}

function errorMessage(cause: unknown): string {
  if (cause instanceof Error && cause.message) return cause.message;
  const text = String(cause);
  return text && text !== "undefined" ? text : "Could not load the history.";
}

export function HistoryScreen({ theme, host, layout, frame: sharedFrame, onOpen, position, tabs, relevance, searchOrder }: PluginScreenProps & {
  frame?: ContentFrameMetrics;
  onOpen?: (agentId: string, preview: boolean) => void;
  position: ListPosition;
  tabs: ReactNode;
  relevance: boolean;
  searchOrder: ReactNode;
}) {
  const persisted = historyState(host.id);
  const measured = useMeasuredContentFrame(layout.compact);
  const frame = sharedFrame ?? measured.frame;
  const compact = frame.compact;
  const scheme = useMemo(() => themeScheme(theme), [theme]);
  const styles = useMemo(() => createStyles(theme, frame), [theme, frame]);

  const [filtersOpen, setFiltersOpen] = useState<boolean>(() => persisted.filtersOpen);
  const toggleFiltersOpen = useCallback(() => {
    setFiltersOpen((current) => {
      const next = !current;
      persisted.filtersOpen = next;
      return next;
    });
  }, []);

  const [filters, setFilters] = useState<HistoryFilters>(() => persisted.filters);
  const scrollKey = useMemo(() => historyFiltersKey(filters), [filters]);
  const [limits, setLimits] = useState<Record<ListKey, number>>(() => persisted.limits);
  const changeFilters = useCallback(
    (next: HistoryFilters) => {
      if (historyFiltersKey(next) === historyFiltersKey(persisted.filters)) return;
      position.y = 0;
      persisted.filters = next;
      setFilters(next);
      // A new selection starts again from the first page.
      persisted.limits = INITIAL_LIMITS;
      setLimits(INITIAL_LIMITS);
    },
    [persisted, position],
  );
  const resetFilters = useCallback(() => {
    changeFilters({ ...EMPTY_FILTERS, query: persisted.filters.query });
  }, [changeFilters]);
  const showMore = useCallback((key: ListKey) => {
    setLimits((current) => {
      const next = { ...current, [key]: current[key] + PAGE_SIZE };
      persisted.limits = next;
      return next;
    });
  }, []);

  const [collapsedVersion, setCollapsedVersion] = useState(0);
  const toggleGroup = useCallback((group: Group) => {
    if (persisted.collapsed.has(group)) persisted.collapsed.delete(group);
    else persisted.collapsed.add(group);
    setCollapsedVersion((value) => value + 1);
  }, []);

  const history = useHistory(host.id);

  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), CLOCK_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (history.data) setNowMs(Date.now());
  }, [history.data]);

  const workspaces = useMemo(() => history.data ? buildWorkspaces(history.data) : [], [history.data]);
  const rows = useMemo(() => conversationRows(workspaces), [workspaces]);
  const providerCounts = useMemo(() => countByProvider(rows), [rows]);

  const allProjectGroups = useMemo(
    () => groupProjects(rows, history.data?.projects ?? []),
    [history.data?.projects, rows],
  );
  const projectGroupByKey = useMemo(
    () => new Map(allProjectGroups.map((group) => [group.key, group])),
    [allProjectGroups],
  );

  const labelOptions = useMemo<DropdownOption[]>(
    () =>
      [...countByLabel(rows).entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([id, count]) => ({ id, label: id, icon: "Tag", count })),
    [rows],
  );
  const providerOptions = useMemo<DropdownOption[]>(
    () =>
      [...providerCounts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([id, count]) => ({ id, label: providerLabel(id), icon: "Bot", count })),
    [providerCounts],
  );
  const projectOptions = useMemo<DropdownOption[]>(
    () =>
      allProjectGroups
        .filter((group) => group.status !== "Unassigned")
        .map((group) => ({
          id: group.key,
          label: group.status === "Removed" ? `${group.title} (removed)` : group.title,
          icon: group.status === "Removed" ? "Archive" : "FolderGit2",
          iconColor:
            group.status === "Removed" ? theme.colors.statusWarning : theme.colors.statusSuccess,
          count: group.count,
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [allProjectGroups, theme.colors.statusSuccess, theme.colors.statusWarning],
  );

  const selectedProjectKeys = useMemo(() => {
    const keys = new Set<string>();
    if (filters.projectIds.size === 0) return keys;
    for (const group of allProjectGroups) {
      if (group.projectIds.some((id) => filters.projectIds.has(id))) {
        keys.add(group.key);
      }
    }
    return keys;
  }, [allProjectGroups, filters.projectIds]);

  const toggleProjectFilter = useCallback(
    (key: string) => {
      const group = projectGroupByKey.get(key);
      if (!group) return;
      const next = new Set(filters.projectIds);
      const anySelected = group.projectIds.some((id) => next.has(id));
      for (const id of group.projectIds) {
        if (anySelected) next.delete(id);
        else next.add(id);
      }
      changeFilters({ ...filters, projectIds: next });
    },
    [changeFilters, filters, projectGroupByKey],
  );

  const clearProjectFilter = useCallback(() => {
    changeFilters({ ...filters, projectIds: new Set() });
  }, [changeFilters, filters]);

  // Include database-backed providers and sessions without a transcript file.
  const staticRows = useMemo(
    () => rows.filter((row) => passesStaticFilters(row, filters, nowMs)),
    [filters, nowMs, rows],
  );
  const searchAgentIds = useMemo(() => {
    const ids: string[] = [];
    for (const row of staticRows) {
      for (const agent of visibleAgents(row, filters)) {
        ids.push(agent.id);
      }
    }
    return ids;
  }, [filters, staticRows]);

  const index = useIndexStatus(host.id, true);
  const search = useHistorySearch(host.id, {
    indexVersion: index.data?.lastRunAt,
    query: filters.query,
    agentIds: searchAgentIds,
  });

  const searchActive = isSearchable(filters.query);
  // Ranked results in hand: order by score and drop the grouping so the best hit is on top.
  const rankedActive = searchActive && search.matches !== null && relevance;
  const visible = useMemo(() => {
    const filtered = filterWorkspaces(rows, filters, { nowMs, matches: search.matches });
    return rankedActive && search.matches ? rankWorkspaces(filtered, filters, search.matches) : filtered;
  }, [filters, nowMs, rankedActive, rows, search.matches]);

  const total = rows.length;
  const loading = history.isPending;
  const failed = history.isError && !history.data;
  const refresh = useCallback(() => {
    void history.refetch();
  }, [history]);

  const summary = visible.length === total
    ? pluralize(total, "conversation")
    : `${visible.length} of ${pluralize(total, "conversation")}`;

  const searchNote = useMemo(() => {
    if (!searchActive) return null;
    if (searchAgentIds.length === 0) return "No conversations in this selection.";
    const result = search.result;
    if (!result) return null;
    const parts: string[] = [];
    if (search.waiting) parts.push("Searching remaining conversations…");
    else if (result.unsearchableAgents.length) parts.push(`${result.unsearchableAgents.length} without readable messages`);
    if (result.outputTruncated) parts.push("Partial results");
    if (search.capped) parts.push("only the first 2000 agents searched");
    return parts.join(" · ");
  }, [search.waiting, search.capped, search.result, searchActive, searchAgentIds.length]);

  const indexNote = useMemo(() => {
    const status = index.data;
    if (!status) return null;
    if (!status.available) {
      return `Search index unavailable on ${host.label}. Checking readable timelines.`;
    }
    if (status.state === "planning" || status.state === "indexing" || status.state === "housekeeping") {
      return `indexing conversations… ${status.indexedFiles} of ${pluralize(status.totalFiles, "file")}`;
    }
    if (status.lastError) return `index sync failed: ${status.lastError}`;
    if (status.totalFiles === 0) return null;
    return `${pluralize(status.indexedFiles, "conversation file")} indexed${status.stale ? ", refreshing" : ""}`;
  }, [host.label, index.data]);

  const grouped = useMemo(() => {
    if (filters.archived !== "all" || filters.query.trim()) return null;
    const active = visible.filter((row) => !row.archived);
    const archived = visible.filter((row) => row.archived);
    return { active, archived };
  }, [filters.archived, filters.query, visible]);

  const renderConversation = (row: HistoryWorkspace) => (
    <ConversationRow key={row.id} row={row} theme={theme} scheme={scheme} nowMs={nowMs}
      onOpen={onOpen} matches={search.matches} />
  );

  return (
    <View onLayout={sharedFrame ? undefined : measured.onLayout} style={styles.screen}>
      <ContentFrame
        frame={frame}
        style={{ paddingTop: frame.headerPaddingTop, paddingBottom: frame.headerGap }}
        innerStyle={[styles.header, { minHeight: frame.tabsRowHeight }]}
      >
        {tabs}
        {searchActive ? searchOrder : null}
        {!compact || !searchActive ? (
          <Text style={styles.total} numberOfLines={1}>
            {summary}
          </Text>
        ) : null}
        {history.isError && history.data ? (
          <Text style={styles.staleNote} numberOfLines={1}>
            Refresh failed
          </Text>
        ) : null}
        <RefreshButton theme={theme} style={styles.refresh} busy={history.isFetching} onPress={refresh} />
      </ContentFrame>

      <FilterBar
        filters={filters}
        onChange={changeFilters}
        onResetFilters={resetFilters}
        onSubmit={search.flush}
        providers={providerOptions}
        projects={projectOptions}
        selectedProjectKeys={selectedProjectKeys}
        onToggleProject={toggleProjectFilter}
        onClearProjects={clearProjectFilter}
        labels={labelOptions}
        open={filtersOpen}
        onToggleOpen={toggleFiltersOpen}
        searching={search.waiting}
        searchError={search.error}
        searchNote={searchNote}
        indexNote={indexNote}
        theme={theme}
        frame={frame}
      />

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color={theme.colors.accent} />
        </View>
      ) : failed ? (
        <View style={styles.centered}>
          <Text style={styles.error}>{errorMessage(history.error)}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry loading the history"
            onPress={refresh}
            style={({ pressed }) => [styles.retry, pressed ? styles.retryPressed : null]}
          >
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      ) : total === 0 ? (
        <View style={styles.centered}>
          <Text style={styles.empty}>{`No conversation has been recorded on ${host.label}`}</Text>
        </View>
      ) : visible.length === 0 ? (
        <View style={styles.centered}>
          <Text style={styles.empty}>
            {searchActive && search.waiting
              ? "Searching conversations…"
              : searchActive
                ? "No conversations match this search"
                : "No conversation matches these filters"}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear all filters and the search"
            onPress={() => changeFilters(EMPTY_FILTERS)}
            style={({ pressed }) => [styles.retry, pressed ? styles.retryPressed : null]}
          >
            <Text style={styles.retryText}>Clear filters</Text>
          </Pressable>
        </View>
      ) : (
        <RememberedScroll key={scrollKey} position={position} style={styles.scroll} contentContainerStyle={styles.scrollContent}>
          <ContentFrame frame={frame} innerStyle={styles.content}>
          {grouped ? (
            (["active", "archived"] as const).map((group) => {
              const items = grouped[group];
              if (items.length === 0) return null;
              return (
                <GroupSection
                  key={`${group}:${collapsedVersion}`}
                  group={group}
                  count={items.length}
                  expanded={!persisted.collapsed.has(group)}
                  onToggle={toggleGroup}
                  theme={theme}
                  styles={styles}
                >
                  {items.slice(0, limits[group]).map(renderConversation)}
                  <ShowMoreButton
                    listKey={group}
                    shown={Math.min(items.length, limits[group])}
                    total={items.length}
                    onPress={showMore}
                    theme={theme}
                    styles={styles}
                  />
                </GroupSection>
              );
            })
          ) : (
            <>
              {visible.slice(0, limits.all).map(renderConversation)}
              <ShowMoreButton
                listKey="all"
                shown={Math.min(visible.length, limits.all)}
                total={visible.length}
                onPress={showMore}
                theme={theme}
                styles={styles}
              />
            </>
          )}
          </ContentFrame>
        </RememberedScroll>
      )}
    </View>
  );
}

/** One group: a header naming the state that folds its cards away. */
function GroupSection({
  group,
  count,
  expanded,
  onToggle,
  theme,
  styles,
  children,
}: {
  group: Group;
  count: number;
  expanded: boolean;
  onToggle(group: Group): void;
  theme: PluginTheme;
  styles: ScreenStyles;
  children: ReactNode;
}) {
  const [hovered, setHovered] = useState(false);
  const label = GROUP_LABELS[group];
  return (
    <View style={styles.group}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${pluralize(count, "conversation")}`}
        accessibilityState={{ expanded }}
        onHoverIn={() => setHovered(true)}
        onHoverOut={() => setHovered(false)}
        onPress={() => onToggle(group)}
        style={[styles.groupHeader, hovered ? styles.groupHeaderHovered : null]}
      >
        <Icon name={expanded ? "ChevronDown" : "ChevronRight"} size={14} color={theme.colors.foregroundMuted} />
        <Icon
          name={GROUP_ICONS[group]}
          size={15}
          color={group === "archived" ? theme.colors.statusWarning : theme.colors.statusSuccess}
        />
        <Text style={styles.groupLabel} numberOfLines={1}>
          {label}
        </Text>
        <View style={styles.groupCountBadge}>
          <Text style={styles.groupCount}>{count}</Text>
        </View>
      </Pressable>
      {expanded ? <View style={styles.groupRows}>{children}</View> : null}
    </View>
  );
}

/** Reveals the next page of a list; renders nothing once every row is shown. */
function ShowMoreButton({
  listKey,
  shown,
  total,
  onPress,
  theme,
  styles,
}: {
  listKey: ListKey;
  shown: number;
  total: number;
  onPress(key: ListKey): void;
  theme: PluginTheme;
  styles: ScreenStyles;
}) {
  const [hovered, setHovered] = useState(false);
  if (shown >= total) return null;
  const next = Math.min(PAGE_SIZE, total - shown);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Show ${pluralize(next, "more conversation")}, ${shown} of ${total} shown`}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      onPress={() => onPress(listKey)}
      style={({ pressed }) => [
        styles.showMore,
        hovered ? styles.showMoreHovered : null,
        pressed ? styles.retryPressed : null,
      ]}
    >
      <Icon name="ChevronDown" size={14} color={theme.colors.foregroundMuted} />
      <Text style={styles.showMoreText} numberOfLines={1}>
        {`Show ${next} more`}
      </Text>
      <Text style={styles.showMoreCount} numberOfLines={1}>
        {`${shown} of ${total}`}
      </Text>
    </Pressable>
  );
}

function RefreshButton({
  theme,
  style,
  busy,
  onPress,
}: {
  theme: PluginTheme;
  style: StyleProp<ViewStyle>;
  busy: boolean;
  onPress(): void;
}) {
  const [hovered, setHovered] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Refresh the history"
      accessibilityState={{ busy }}
      hitSlop={6}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      onPress={onPress}
      style={[
        style,
        hovered ? { backgroundColor: theme.colors.surface1 } : null,
      ]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={theme.colors.foregroundMuted} />
      ) : (
        <Icon name="RefreshCw" size={14} color={hovered ? theme.colors.foreground : theme.colors.foregroundMuted} />
      )}
    </Pressable>
  );
}

type ScreenStyles = ReturnType<typeof createStyles>;

function createStyles(theme: PluginTheme, frame: ContentFrameMetrics) {
  const compact = frame.compact;
  const gutter = frame.gutter;
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.colors.surface0 },
    header: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      minHeight: TABS_ROW_HEIGHT,
    },
    total: { color: theme.colors.foregroundMuted, fontSize: 12, flexShrink: 1 },
    staleNote: { color: theme.colors.statusWarning, fontSize: 12 },
    refresh: {
      width: 28,
      height: 28,
      borderRadius: 7,
      alignItems: "center",
      justifyContent: "center",
    },

    scroll: { flex: 1 },
    scrollContent: { paddingTop: LIST_TOP_PADDING, paddingBottom: 20 },
    content: { gap: 12 },

    group: { gap: GROUP_HEADER_GAP },
    groupHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      height: GROUP_HEADER_HEIGHT,
      paddingHorizontal: 4,
      borderRadius: 8,
    },
    groupHeaderHovered: { backgroundColor: theme.colors.surface1 },
    groupLabel: {
      color: theme.colors.foreground,
      fontSize: 13,
      fontWeight: "700",
      letterSpacing: 0.2,
      flexShrink: 1,
    },
    groupCountBadge: {
      minWidth: 22,
      height: 20,
      paddingHorizontal: 6,
      borderRadius: 10,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface1,
      alignItems: "center",
      justifyContent: "center",
    },
    groupCount: { color: theme.colors.foregroundMuted, fontSize: 12, fontWeight: "600" },
    groupRows: { gap: compact ? 8 : 10 },

    showMore: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      minHeight: 40,
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: 10,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface1,
    },
    showMoreHovered: { borderColor: theme.colors.foregroundMuted },
    showMoreText: { color: theme.colors.foreground, fontSize: 13, fontWeight: "600" },
    showMoreCount: { color: theme.colors.foregroundMuted, fontSize: 12 },

    centered: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: 12,
      padding: gutter,
    },
    empty: { color: theme.colors.foregroundMuted, fontSize: 14, textAlign: "center" },
    error: { color: theme.colors.statusDanger, fontSize: 14, textAlign: "center" },
    retry: {
      minHeight: 34,
      paddingVertical: 8,
      paddingHorizontal: 16,
      borderRadius: 9,
      backgroundColor: theme.colors.accent,
      alignItems: "center",
      justifyContent: "center",
    },
    retryPressed: { opacity: 0.85 },
    retryText: { color: theme.colors.accentForeground, fontSize: 13, fontWeight: "700" },
  });
}
