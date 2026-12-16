import React, { useEffect, useMemo, useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { Icon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import type { CenterProps, ConversationFilter, ConversationItem, ConversationSort } from "./design";

/* ============================================================================
 * Derived Types & Dark Theme Defaults
 * ========================================================================== */

type ThemeColors = NonNullable<CenterProps["theme"]>["colors"];
type ConversationScope = CenterProps["scope"];
type ConversationGroupBy = CenterProps["groupBy"];
type ProjectOption = NonNullable<CenterProps["projects"]>[number];

interface ConversationGroup {
  key: string;
  label: string;
  items: ConversationItem[];
}

const DEFAULT_COLORS: ThemeColors = {
  foreground: "#ECEEF2",
  foregroundMuted: "#8790A0",
  surface0: "#0B0C0F",
  surface1: "#13151B",
  surface2: "#1C1F28",
  border: "#232733",
  statusDanger: "#E05A5A",
};

const FILTER_OPTIONS: ReadonlyArray<{
  value: ConversationFilter;
  label: string;
}> = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "attention", label: "Attention" },
  { value: "done", label: "Done" },
  { value: "archived", label: "Archived" },
];

const SORT_OPTIONS: ReadonlyArray<{
  value: ConversationSort;
  label: string;
  shortLabel: string;
}> = [
  { value: "activity", label: "Recent activity", shortLabel: "Activity" },
  { value: "prompt", label: "Last prompt", shortLabel: "Prompt" },
  { value: "created", label: "Created date", shortLabel: "Created" },
];

const GROUP_OPTIONS: ReadonlyArray<{
  value: ConversationGroupBy;
  label: string;
}> = [
  { value: "day", label: "Day" },
  { value: "project", label: "Project" },
];

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/* ============================================================================
 * Helpers
 * ========================================================================== */

function resolveColors(theme?: CenterProps["theme"]): ThemeColors {
  const c = theme?.colors;
  if (!c) {
    return DEFAULT_COLORS;
  }
  return {
    foreground: c.foreground || DEFAULT_COLORS.foreground,
    foregroundMuted: c.foregroundMuted || DEFAULT_COLORS.foregroundMuted,
    surface0: c.surface0 || DEFAULT_COLORS.surface0,
    surface1: c.surface1 || DEFAULT_COLORS.surface1,
    surface2: c.surface2 || DEFAULT_COLORS.surface2,
    border: c.border || DEFAULT_COLORS.border,
    statusDanger: c.statusDanger || DEFAULT_COLORS.statusDanger,
  };
}

function isSentinelAll(value?: string | null): boolean {
  const normalized = value?.trim().toLowerCase() ?? "";
  return (
    !normalized ||
    normalized === "all" ||
    normalized === "__all__" ||
    normalized === "all projects" ||
    normalized === "all conversations"
  );
}

function toTimestamp(value?: string | number): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function getSortTimestamp(item: ConversationItem, sort: ConversationSort): number {
  if (sort === "prompt") {
    return toTimestamp(item.lastPromptAt ?? item.lastActivityAt);
  }
  if (sort === "created") {
    return toTimestamp(item.createdAt);
  }
  return toTimestamp(item.lastActivityAt);
}

function formatRelativeTime(timestamp: number): string {
  if (timestamp <= 0) {
    return "";
  }
  const now = Date.now();
  const diffMs = Math.max(0, now - timestamp);
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) {
    return "now";
  }
  if (minutes < 60) {
    return `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  if (days < 7) {
    return `${days}d`;
  }
  const date = new Date(timestamp);
  const currentYear = new Date(now).getFullYear();
  const month = SHORT_MONTHS[date.getMonth()] ?? "";
  if (date.getFullYear() === currentYear) {
    return `${month} ${date.getDate()}`;
  }
  return `${month} ${date.getFullYear()}`;
}

function getDayBucket(timestamp: number): {
  key: string;
  label: string;
  rank: number;
} {
  if (timestamp <= 0) {
    return { key: "older", label: "Older", rank: 4 };
  }
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayMs = 86_400_000;

  if (timestamp >= startOfToday) {
    return { key: "today", label: "Today", rank: 0 };
  }
  if (timestamp >= startOfToday - dayMs) {
    return { key: "yesterday", label: "Yesterday", rank: 1 };
  }
  if (timestamp >= startOfToday - dayMs * 6) {
    return { key: "week", label: "Past 7 days", rank: 2 };
  }
  if (timestamp >= startOfToday - dayMs * 29) {
    return { key: "month", label: "Past 30 days", rank: 3 };
  }
  return { key: "older", label: "Older", rank: 4 };
}

function matchesScope(item: ConversationItem, scope: ConversationScope, projectScope?: string): boolean {
  if (scope === "all") {
    return true;
  }
  const hasProject = Boolean(item.projectId || item.projectName?.trim());
  if (scope === "quick") {
    return item.scope === "quick" || (!item.scope && !hasProject);
  }
  const isProjectItem = item.scope === "project" || hasProject;
  if (!isProjectItem) {
    return false;
  }
  if (!isSentinelAll(projectScope)) {
    return item.projectId === projectScope;
  }
  return true;
}

function matchesFilter(item: ConversationItem, filter: ConversationFilter): boolean {
  if (filter === "all") {
    return item.status !== "archived";
  }
  return item.status === filter;
}

function matchesSearch(item: ConversationItem, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return true;
  }
  const haystacks = [item.title, item.provider, item.projectName ?? "", item.lastPromptPreview ?? ""];
  return haystacks.some((value) => value.toLowerCase().includes(needle));
}

/* ============================================================================
 * Main Component
 * ========================================================================== */

export function Center({
  pinsFirst = true,
  theme,
  conversations,
  selectedConversationId,
  scope,
  projects,
  projectScope,
  onProjectChange,
  filter,
  sort,
  groupBy,
  searchQuery,
  emptyWorkspaceCount = 0,
  isLoading = false,
  isCleaningUp = false,
  filterCounts,
  disableClientFiltering = false,
  onScopeChange,
  onFilterChange,
  onSortChange,
  onGroupByChange,
  onSearchChange,
  onCreateNew,
  onSelectConversation,
  onTogglePin,
  onReorderPinned,
  onRenameConversation,
  onArchiveConversation,
  onRestoreConversation,
  onLinkProject,
  onOpenFiles,
  onConnectConversation,
  onCleanupEmptyWorkspaces,
}: CenterProps) {
  const colors = resolveColors(theme);
  const [containerWidth, setContainerWidth] = useState(360);
  const [scopeMenuOpen, setScopeMenuOpen] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [isReorderingPinned, setIsReorderingPinned] = useState(false);
  const [confirmCleanup, setConfirmCleanup] = useState(false);

  const isCompact = containerWidth < 410;
  const isWide = containerWidth >= 680;

  const handleLayout = (event: LayoutChangeEvent) => {
    const nextWidth = Math.round(event.nativeEvent.layout.width);
    if (nextWidth > 0 && nextWidth !== containerWidth) {
      setContainerWidth(nextWidth);
    }
  };

  const namedProjects = useMemo<ProjectOption[]>(() => {
    const seen = new Set<string>();
    const list: ProjectOption[] = [];
    for (const option of projects ?? []) {
      const id = option.value?.trim() ?? "";
      const label = option.label?.trim() ?? "";
      if (!id || !label || isSentinelAll(id)) {
        continue;
      }
      if (seen.has(id)) {
        continue;
      }
      seen.add(id);
      list.push(option);
    }
    return list;
  }, [projects]);

  const activeProject = useMemo(() => {
    if (scope !== "project" || isSentinelAll(projectScope)) {
      return undefined;
    }
    return namedProjects.find((p) => p.value === projectScope);
  }, [scope, projectScope, namedProjects]);

  const scopeTriggerLabel = useMemo(() => {
    if (scope === "quick") {
      return "Quick chats";
    }
    if (scope === "all") {
      return "All conversations";
    }
    return activeProject?.label ?? "Projects";
  }, [scope, activeProject]);

  const scopeTriggerIcon = scope === "quick" ? "MessageSquare" : scope === "project" ? "Folder" : "Layers";

  const scopedConversations = useMemo(() => {
    if (disableClientFiltering) {
      return conversations;
    }
    return conversations.filter((item) => matchesScope(item, scope, projectScope));
  }, [conversations, scope, projectScope, disableClientFiltering]);

  const computedFilterCounts = useMemo<Record<ConversationFilter, number>>(() => {
    const counts: Record<ConversationFilter, number> = {
      all: 0,
      active: 0,
      attention: 0,
      done: 0,
      archived: 0,
    };
    for (const item of scopedConversations) {
      counts[item.status] += 1;
      if (item.status !== "archived") {
        counts.all += 1;
      }
    }
    if (filterCounts) {
      return {
        all: filterCounts.all ?? counts.all,
        active: filterCounts.active ?? counts.active,
        attention: filterCounts.attention ?? counts.attention,
        done: filterCounts.done ?? counts.done,
        archived: filterCounts.archived ?? counts.archived,
      };
    }
    return counts;
  }, [scopedConversations, filterCounts]);

  const visibleConversations = useMemo(() => {
    if (disableClientFiltering) {
      return conversations;
    }
    return scopedConversations.filter((item) => matchesFilter(item, filter) && matchesSearch(item, searchQuery));
  }, [scopedConversations, conversations, filter, searchQuery, disableClientFiltering]);

  const { pinnedItems, groupedUnpinned } = useMemo(() => {
    const pinned: ConversationItem[] = [];
    const unpinned: ConversationItem[] = [];

    for (const item of visibleConversations) {
      if (pinsFirst && item.pinned) {
        pinned.push(item);
      } else {
        unpinned.push(item);
      }
    }

    pinned.sort((a, b) => {
      const orderA = a.pinOrder ?? Number.MAX_SAFE_INTEGER;
      const orderB = b.pinOrder ?? Number.MAX_SAFE_INTEGER;
      if (orderA !== orderB) {
        return orderA - orderB;
      }
      return getSortTimestamp(b, sort) - getSortTimestamp(a, sort);
    });

    if (!disableClientFiltering) {
      unpinned.sort((a, b) => getSortTimestamp(b, sort) - getSortTimestamp(a, sort));
    }

    const groups: ConversationGroup[] = [];

    if (groupBy === "project") {
      const byProject = new Map<string, ConversationGroup>();
      const unlinked: ConversationItem[] = [];

      for (const item of unpinned) {
        const label = item.projectName?.trim();
        if (!label) {
          unlinked.push(item);
          continue;
        }
        const key = item.projectId ?? label.toLowerCase();
        const existing = byProject.get(key);
        if (existing) {
          existing.items.push(item);
        } else {
          byProject.set(key, { key, label, items: [item] });
        }
      }

      const namedGroups = Array.from(byProject.values()).sort((a, b) => a.label.localeCompare(b.label));
      groups.push(...namedGroups);
      if (unlinked.length > 0) {
        groups.push({
          key: "__unlinked__",
          label: "Quick workspace",
          items: unlinked,
        });
      }
    } else {
      const buckets = new Map<string, ConversationGroup & { rank: number }>();
      for (const item of unpinned) {
        const ts = getSortTimestamp(item, sort);
        const bucket = getDayBucket(ts);
        const existing = buckets.get(bucket.key);
        if (existing) {
          existing.items.push(item);
        } else {
          buckets.set(bucket.key, {
            key: bucket.key,
            label: bucket.label,
            rank: bucket.rank,
            items: [item],
          });
        }
      }
      const sortedBuckets = Array.from(buckets.values()).sort((a, b) => a.rank - b.rank);
      for (const bucket of sortedBuckets) {
        groups.push({
          key: bucket.key,
          label: bucket.label,
          items: bucket.items,
        });
      }
    }

    return { pinnedItems: pinned, groupedUnpinned: groups };
  }, [pinsFirst, visibleConversations, sort, groupBy, disableClientFiltering]);

  useEffect(() => {
    if (pinnedItems.length <= 1 && isReorderingPinned) {
      setIsReorderingPinned(false);
    }
  }, [pinnedItems.length, isReorderingPinned]);

  useEffect(() => {
    if (emptyWorkspaceCount <= 0 && confirmCleanup) {
      setConfirmCleanup(false);
    }
  }, [emptyWorkspaceCount, confirmCleanup]);

  const closeMenus = () => {
    setScopeMenuOpen(false);
    setSortMenuOpen(false);
    setOpenMenuId(null);
  };

  const toggleScopeMenu = () => {
    const next = !scopeMenuOpen;
    closeMenus();
    setScopeMenuOpen(next);
  };

  const toggleSortMenu = () => {
    const next = !sortMenuOpen;
    closeMenus();
    setSortMenuOpen(next);
  };

  const toggleRowMenu = (id: string) => {
    const next = openMenuId === id ? null : id;
    setScopeMenuOpen(false);
    setSortMenuOpen(false);

    setOpenMenuId(next);
  };

  const selectScopeOption = (nextScope: "quick" | "all") => {
    setScopeMenuOpen(false);
    if (scope !== nextScope) {
      onScopeChange(nextScope);
    }
  };

  const selectProjectOption = (projectId: string) => {
    setScopeMenuOpen(false);
    if (onProjectChange) onProjectChange(projectId);
    else {
      onScopeChange("project");
    }
  };

  const movePinnedItem = (id: string, direction: -1 | 1) => {
    const ids = pinnedItems.map((item) => item.id);
    const index = ids.indexOf(id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= ids.length) {
      return;
    }
    const nextIds = [...ids];
    const [moved] = nextIds.splice(index, 1);
    nextIds.splice(target, 0, moved!);
    onReorderPinned(nextIds);
  };

  const beginRename = (item: ConversationItem) => {
    setRenamingId(item.id);
    setRenameDraft(item.title);
    setOpenMenuId(null);
  };

  const cancelRename = () => {
    setRenamingId(null);
    setRenameDraft("");
  };

  const commitRename = (item: ConversationItem) => {
    const trimmed = renameDraft.trim();
    if (trimmed && trimmed !== item.title) {
      onRenameConversation(item.id, trimmed);
    }
    setRenamingId(null);
    setRenameDraft("");
  };

  const handleConfirmCleanup = () => {
    if (isCleaningUp) {
      return;
    }
    setConfirmCleanup(false);
    onCleanupEmptyWorkspaces();
  };

  const innerFrameStyle: ViewStyle = isWide
    ? { width: "100%", maxWidth: 640, alignSelf: "center" }
    : { width: "100%" };

  const activeSortOption = SORT_OPTIONS.find((option) => option.value === sort) ?? SORT_OPTIONS[0]!;

  const renderRow = (item: ConversationItem, pinnedIndex?: number, pinnedTotal?: number) => {
    const isSelected = selectedConversationId === item.id;
    const isMenuOpen = openMenuId === item.id;
    const isRenaming = renamingId === item.id;

    const isArchived = item.status === "archived";
    const showReorderControls = isReorderingPinned && pinnedIndex !== undefined && pinnedTotal !== undefined;

    const timestampLabel = formatRelativeTime(getSortTimestamp(item, sort));
    const showProjectMeta = groupBy !== "project" && Boolean(item.projectName?.trim());
    const hasFiles = Boolean(item.fileCount && item.fileCount > 0);
    const hasUnread = Boolean(item.unreadCount && item.unreadCount > 0);
    const preview = item.lastPromptPreview?.trim();

    const rowContainerStyle: ViewStyle = {
      backgroundColor: isSelected ? colors.surface1 : isMenuOpen ? colors.surface1 : "transparent",
      borderColor: isSelected || isMenuOpen ? colors.border : "transparent",
    };

    return (
      <View key={item.id} style={[styles.rowCard, rowContainerStyle]}>
        {isSelected ? <View style={[styles.selectedIndicator, { backgroundColor: colors.foreground }]} /> : null}

        {isRenaming ? (
          <View style={styles.renameRow}>
            <TextInput
              value={renameDraft}
              onChangeText={setRenameDraft}
              autoFocus
              selectTextOnFocus
              returnKeyType="done"
              onSubmitEditing={() => commitRename(item)}
              placeholder="Conversation title"
              placeholderTextColor={colors.foregroundMuted}
              style={[
                styles.renameInput,
                {
                  color: colors.foreground,
                  backgroundColor: colors.surface0,
                  borderColor: colors.border,
                },
              ]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Save title"
              onPress={() => commitRename(item)}
              style={({ pressed }) => [
                styles.inlineActionBtn,
                {
                  backgroundColor: colors.foreground,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <Text style={[styles.inlineActionText, { color: colors.surface0 }]}>Save</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel rename"
              onPress={cancelRename}
              style={({ pressed }) => [
                styles.inlineActionBtn,
                {
                  backgroundColor: colors.surface2,
                  opacity: pressed ? 0.75 : 1,
                },
              ]}
            >
              <Text style={[styles.inlineActionText, { color: colors.foreground }]}>Cancel</Text>
            </Pressable>
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={item.title || "Untitled conversation"}
            onPress={() => {
              closeMenus();
              onSelectConversation(item.id);
            }}
            style={({ pressed }) => [
              styles.rowBody,
              pressed && { backgroundColor: colors.surface2, borderRadius: 7 },
            ]}
          >
            {/* Primary line: title + right-aligned timestamp / actions */}
            <View style={styles.rowTopLine}>
              <View style={styles.rowTitleGroup}>
                {item.status === "attention" ? (
                  <View style={[styles.statusDot, { backgroundColor: colors.statusDanger }]} />
                ) : item.status === "active" ? (
                  <View style={[styles.statusDot, { backgroundColor: colors.foreground, opacity: 0.75 }]} />
                ) : null}

                <Text
                  numberOfLines={1}
                  ellipsizeMode="tail"
                  style={[
                    styles.rowTitle,
                    {
                      color: isArchived ? colors.foregroundMuted : colors.foreground,
                    },
                  ]}
                >
                  {item.title || "Untitled conversation"}
                </Text>

                {hasUnread ? (
                  <View style={[styles.unreadBadge, { backgroundColor: colors.surface2 }]}>
                    <Text style={[styles.unreadText, { color: colors.foreground }]}>{item.unreadCount}</Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.rowRightGroup}>
                {timestampLabel ? (
                  <Text style={[styles.timeText, { color: colors.foregroundMuted }]}>{timestampLabel}</Text>
                ) : null}

                {showReorderControls ? (
                  <View style={styles.reorderButtons}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Move pinned conversation up"
                      disabled={pinnedIndex === 0}
                      hitSlop={6}
                      onPress={() => movePinnedItem(item.id, -1)}
                      style={({ pressed }) => [
                        styles.iconButton,
                        {
                          opacity: pinnedIndex === 0 ? 0.25 : pressed ? 0.6 : 1,
                        },
                      ]}
                    >
                      <Icon name="ChevronUp" size={14} color={colors.foreground} />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Move pinned conversation down"
                      disabled={pinnedIndex === pinnedTotal - 1}
                      hitSlop={6}
                      onPress={() => movePinnedItem(item.id, 1)}
                      style={({ pressed }) => [
                        styles.iconButton,
                        {
                          opacity: pinnedIndex === pinnedTotal - 1 ? 0.25 : pressed ? 0.6 : 1,
                        },
                      ]}
                    >
                      <Icon name="ChevronDown" size={14} color={colors.foreground} />
                    </Pressable>
                  </View>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Actions for ${item.title}`}
                    hitSlop={8}
                    onPress={(event) => {
                      event.stopPropagation();
                      toggleRowMenu(item.id);
                    }}
                    style={({ pressed }) => [
                      styles.iconButton,
                      isMenuOpen && { backgroundColor: colors.surface2 },
                      pressed && { opacity: 0.65 },
                    ]}
                  >
                    <Icon
                      name="MoreHorizontal"
                      size={14}
                      color={isMenuOpen ? colors.foreground : colors.foregroundMuted}
                    />
                  </Pressable>
                )}
              </View>
            </View>

            {/* Optional prompt preview */}
            {preview ? (
              <Text
                numberOfLines={1}
                ellipsizeMode="tail"
                style={[styles.previewText, { color: colors.foregroundMuted }]}
              >
                {preview}
              </Text>
            ) : null}

            {/* Metadata line: provider (already includes status) + subtle signals */}
            <View style={styles.metaLine}>
              <Text
                numberOfLines={1}
                ellipsizeMode="tail"
                style={[styles.metaText, { color: colors.foregroundMuted }]}
              >
                {item.provider}
              </Text>

              {showProjectMeta ? (
                <>
                  <Text style={[styles.metaSep, { color: colors.foregroundMuted }]}>·</Text>
                  <Text
                    numberOfLines={1}
                    ellipsizeMode="tail"
                    style={[styles.metaProjectText, { color: colors.foregroundMuted }]}
                  >
                    {item.projectName}
                  </Text>
                </>
              ) : null}

              {item.pinned && !pinsFirst ? (
                <View style={styles.metaIconWrap}>
                  <Icon name="Pin" size={10} color={colors.foregroundMuted} />
                </View>
              ) : null}

              {item.linked ? (
                <View style={styles.metaIconWrap}>
                  <Icon name="Link" size={10} color={colors.foregroundMuted} />
                </View>
              ) : null}

              {hasFiles ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${item.fileCount} files`}
                  hitSlop={6}
                  onPress={() => {
                    closeMenus();
                    onOpenFiles(item.id);
                  }}
                  style={({ pressed }) => [
                    styles.fileChip,
                    {
                      backgroundColor: colors.surface2,
                      opacity: pressed ? 0.7 : 1,
                    },
                  ]}
                >
                  <Icon name="FileText" size={10} color={colors.foregroundMuted} />
                  <Text style={[styles.fileChipText, { color: colors.foregroundMuted }]}>{item.fileCount}</Text>
                </Pressable>
              ) : null}
            </View>
          </Pressable>
        )}

        {/* Expanded inline action tray */}
        {isMenuOpen && !isRenaming ? (
          <View style={[styles.actionTray, { borderTopColor: colors.border }]}>
            <View style={styles.actionGrid}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setOpenMenuId(null);
                  onTogglePin(item.id, !item.pinned);
                }}
                style={({ pressed }) => [
                  styles.actionPill,
                  {
                    backgroundColor: pressed ? colors.surface2 : colors.surface0,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Icon name="Pin" size={12} color={colors.foregroundMuted} />
                <Text style={[styles.actionPillText, { color: colors.foreground }]}>
                  {item.pinned ? "Unpin" : "Pin"}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={() => beginRename(item)}
                style={({ pressed }) => [
                  styles.actionPill,
                  {
                    backgroundColor: pressed ? colors.surface2 : colors.surface0,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Icon name="Pencil" size={12} color={colors.foregroundMuted} />
                <Text style={[styles.actionPillText, { color: colors.foreground }]}>Rename</Text>
              </Pressable>

              {item.scope === "quick" && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setOpenMenuId(null);
                    onOpenFiles(item.id);
                  }}
                  style={({ pressed }) => [
                    styles.actionPill,
                    {
                      backgroundColor: pressed ? colors.surface2 : colors.surface0,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Icon name="FileText" size={12} color={colors.foregroundMuted} />
                  <Text style={[styles.actionPillText, { color: colors.foreground }]}>
                    {hasFiles ? `Files (${item.fileCount})` : "Files"}
                  </Text>
                </Pressable>
              )}
              {item.scope === "quick" && !isArchived && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setOpenMenuId(null);
                    onConnectConversation(item.id);
                  }}
                  style={({ pressed }) => [
                    styles.actionPill,
                    {
                      backgroundColor: pressed ? colors.surface2 : colors.surface0,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Icon name="Link" size={12} color={colors.foregroundMuted} />
                  <Text style={[styles.actionPillText, { color: colors.foreground }]}>
                    {item.linked ? "Reconnect" : "Connect"}
                  </Text>
                </Pressable>
              )}

              {item.linked && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setOpenMenuId(null);
                    onLinkProject(item.id);
                  }}
                  style={({ pressed }) => [
                    styles.actionPill,
                    { backgroundColor: pressed ? colors.surface2 : colors.surface0, borderColor: colors.border },
                  ]}
                >
                  <Icon name="Link2" size={12} color={colors.foregroundMuted} />
                  <Text style={[styles.actionPillText, { color: colors.foreground }]}>Linked chats</Text>
                </Pressable>
              )}
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setOpenMenuId(null);
                  if (isArchived) {
                    onRestoreConversation(item.id);
                  } else {
                    onArchiveConversation(item.id);
                  }
                }}
                style={({ pressed }) => [
                  styles.actionPill,
                  {
                    backgroundColor: pressed ? colors.surface2 : colors.surface0,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Icon name={isArchived ? "RotateCcw" : "Archive"} size={12} color={colors.foregroundMuted} />
                <Text style={[styles.actionPillText, { color: colors.foreground }]}>
                  {isArchived ? "Restore" : "Archive"}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>
    );
  };

  const hasVisibleItems = pinnedItems.length > 0 || groupedUnpinned.length > 0;

  return (
    <View onLayout={handleLayout} style={[styles.root, { backgroundColor: colors.surface0 }]}>
      {/* Top Header: Scope Dropdown, Sort/Group, New, Search, Filters */}
      <View
        style={[
          styles.header,
          {
            borderBottomColor: colors.border,
            backgroundColor: colors.surface0,
          },
        ]}
      >
        <View style={innerFrameStyle}>
          {/* Row 1: Integrated scope dropdown + view menu + new */}
          <View style={styles.topBar}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Scope: ${scopeTriggerLabel}`}
              onPress={toggleScopeMenu}
              style={({ pressed }) => [
                styles.scopeTrigger,
                {
                  backgroundColor: scopeMenuOpen || pressed ? colors.surface2 : colors.surface1,
                  borderColor: colors.border,
                },
              ]}
            >
              <Icon name={scopeTriggerIcon} size={13} color={colors.foregroundMuted} />
              <Text
                numberOfLines={1}
                ellipsizeMode="tail"
                style={[styles.scopeTriggerText, { color: colors.foreground }]}
              >
                {scopeTriggerLabel}
              </Text>
              <Icon name={scopeMenuOpen ? "ChevronUp" : "ChevronDown"} size={13} color={colors.foregroundMuted} />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Sort and group: ${activeSortOption.label}`}
              onPress={toggleSortMenu}
              style={({ pressed }) => [
                styles.sortTrigger,
                {
                  backgroundColor: sortMenuOpen || pressed ? colors.surface2 : colors.surface1,
                  borderColor: colors.border,
                },
              ]}
            >
              <Icon
                name="ArrowUpDown"
                size={13}
                color={sortMenuOpen ? colors.foreground : colors.foregroundMuted}
              />
              {!isCompact ? (
                <Text
                  style={[
                    styles.sortTriggerText,
                    {
                      color: sortMenuOpen ? colors.foreground : colors.foregroundMuted,
                    },
                  ]}
                >
                  {activeSortOption.shortLabel}
                </Text>
              ) : null}
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="New conversation"
              onPress={() => {
                closeMenus();
                onCreateNew();
              }}
              style={({ pressed }) => [
                styles.newButton,
                {
                  backgroundColor: colors.foreground,
                  paddingHorizontal: isCompact ? 9 : 11,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <Icon name="Plus" size={14} color={colors.surface0} />
              {!isCompact ? <Text style={[styles.newButtonText, { color: colors.surface0 }]}>New</Text> : null}
            </Pressable>
          </View>

          {/* Integrated Scope Dropdown Panel */}
          {scopeMenuOpen ? (
            <View
              style={[
                styles.dropdownPanel,
                {
                  backgroundColor: colors.surface1,
                  borderColor: colors.border,
                },
              ]}
            >
              <Pressable
                accessibilityRole="button"
                onPress={() => selectScopeOption("quick")}
                style={({ pressed }) => [
                  styles.dropdownItem,
                  (pressed || scope === "quick") && {
                    backgroundColor: colors.surface2,
                  },
                ]}
              >
                <View style={styles.dropdownItemLeft}>
                  <Icon name="MessageSquare" size={13} color={colors.foregroundMuted} />
                  <Text style={[styles.dropdownItemText, { color: colors.foreground }]}>Quick chats</Text>
                </View>
                {scope === "quick" ? <Icon name="Check" size={13} color={colors.foreground} /> : null}
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={() => selectScopeOption("all")}
                style={({ pressed }) => [
                  styles.dropdownItem,
                  (pressed || scope === "all") && {
                    backgroundColor: colors.surface2,
                  },
                ]}
              >
                <View style={styles.dropdownItemLeft}>
                  <Icon name="Layers" size={13} color={colors.foregroundMuted} />
                  <Text style={[styles.dropdownItemText, { color: colors.foreground }]}>All conversations</Text>
                </View>
                {scope === "all" ? <Icon name="Check" size={13} color={colors.foreground} /> : null}
              </Pressable>

              {namedProjects.length > 0 ? (
                <>
                  <View style={[styles.dropdownDivider, { backgroundColor: colors.border }]} />
                  <Text style={[styles.dropdownSectionLabel, { color: colors.foregroundMuted }]}>PROJECTS</Text>
                  <ScrollView
                    style={styles.projectDropdownScroll}
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                  >
                    {namedProjects.map((project) => {
                      const isActiveProject = scope === "project" && projectScope === project.value;
                      return (
                        <Pressable
                          key={project.value}
                          accessibilityRole="button"
                          onPress={() => selectProjectOption(project.value)}
                          style={({ pressed }) => [
                            styles.dropdownItem,
                            (pressed || isActiveProject) && {
                              backgroundColor: colors.surface2,
                            },
                          ]}
                        >
                          <View style={styles.dropdownItemLeft}>
                            <Icon name="Folder" size={13} color={colors.foregroundMuted} />
                            <Text
                              numberOfLines={1}
                              ellipsizeMode="tail"
                              style={[styles.dropdownItemText, { color: colors.foreground }]}
                            >
                              {project.label}
                            </Text>
                          </View>
                          {isActiveProject ? <Icon name="Check" size={13} color={colors.foreground} /> : null}
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </>
              ) : null}
            </View>
          ) : null}

          {/* Integrated Sort & Group Panel */}
          {sortMenuOpen ? (
            <View
              style={[
                styles.dropdownPanel,
                {
                  backgroundColor: colors.surface1,
                  borderColor: colors.border,
                },
              ]}
            >
              <Text style={[styles.dropdownSectionLabel, { color: colors.foregroundMuted }]}>SORT BY</Text>
              {SORT_OPTIONS.map((option) => {
                const isActive = sort === option.value;
                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="button"
                    onPress={() => {
                      onSortChange(option.value);
                      setSortMenuOpen(false);
                    }}
                    style={({ pressed }) => [
                      styles.dropdownItem,
                      (pressed || isActive) && {
                        backgroundColor: colors.surface2,
                      },
                    ]}
                  >
                    <Text style={[styles.dropdownItemText, { color: colors.foreground }]}>{option.label}</Text>
                    {isActive ? <Icon name="Check" size={13} color={colors.foreground} /> : null}
                  </Pressable>
                );
              })}

              <View style={[styles.dropdownDivider, { backgroundColor: colors.border }]} />

              <Text style={[styles.dropdownSectionLabel, { color: colors.foregroundMuted }]}>GROUP BY</Text>
              <View style={styles.groupSegmentRow}>
                {GROUP_OPTIONS.map((option) => {
                  const isActive = groupBy === option.value;
                  return (
                    <Pressable
                      key={option.value}
                      accessibilityRole="button"
                      onPress={() => {
                        onGroupByChange(option.value);
                        setSortMenuOpen(false);
                      }}
                      style={({ pressed }) => [
                        styles.groupSegmentPill,
                        {
                          backgroundColor: isActive ? colors.surface2 : colors.surface0,
                          borderColor: isActive ? colors.border : "transparent",
                          opacity: pressed ? 0.8 : 1,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.groupSegmentText,
                          {
                            color: isActive ? colors.foreground : colors.foregroundMuted,
                          },
                        ]}
                      >
                        {option.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {/* Row 2: Search */}
          <View
            style={[
              styles.searchBar,
              {
                backgroundColor: colors.surface1,
                borderColor: colors.border,
              },
            ]}
          >
            <Icon name="Search" size={13} color={colors.foregroundMuted} />
            <TextInput
              value={searchQuery}
              onChangeText={onSearchChange}
              placeholder="Search conversations…"
              placeholderTextColor={colors.foregroundMuted}
              returnKeyType="search"
              style={[styles.searchInput, { color: colors.foreground }]}
            />
            {searchQuery.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                hitSlop={8}
                onPress={() => onSearchChange("")}
                style={({ pressed }) => [styles.clearSearchBtn, pressed && { opacity: 0.6 }]}
              >
                <Icon name="X" size={13} color={colors.foregroundMuted} />
              </Pressable>
            ) : null}
          </View>

          {/* Row 3: Compact Filter Pills */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.filterStrip}
          >
            {FILTER_OPTIONS.map((option) => {
              const isActive = filter === option.value;
              const count = computedFilterCounts[option.value];
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="button"
                  onPress={() => onFilterChange(option.value)}
                  style={({ pressed }) => [
                    styles.filterPill,
                    {
                      backgroundColor: isActive ? colors.surface2 : pressed ? colors.surface1 : "transparent",
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.filterPillLabel,
                      {
                        color: isActive ? colors.foreground : colors.foregroundMuted,
                      },
                    ]}
                  >
                    {option.label}
                  </Text>
                  <Text
                    style={[
                      styles.filterPillCount,
                      {
                        color: colors.foregroundMuted,
                        opacity: isActive ? 0.9 : 0.65,
                      },
                    ]}
                  >
                    {count}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </View>

      {/* Scrollable Conversation List */}
      <ScrollView
        style={styles.listScroll}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={innerFrameStyle}>
          {isLoading && !hasVisibleItems ? (
            <View style={styles.emptyState}>
              <Text style={[styles.emptySubtitle, { color: colors.foregroundMuted }]}>Loading conversations…</Text>
            </View>
          ) : !hasVisibleItems ? (
            <View style={styles.emptyState}>
              <View
                style={[
                  styles.emptyIconWrap,
                  {
                    backgroundColor: colors.surface1,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Icon
                  name={searchQuery.trim() ? "Search" : "MessageSquare"}
                  size={16}
                  color={colors.foregroundMuted}
                />
              </View>
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                {searchQuery.trim()
                  ? "No matching conversations"
                  : filter === "archived"
                  ? "No archived conversations"
                  : "No conversations"}
              </Text>
              <Text style={[styles.emptySubtitle, { color: colors.foregroundMuted }]}>
                {searchQuery.trim()
                  ? "Try a different keyword or clear the search filter."
                  : "Start a new conversation to get going."}
              </Text>
              {searchQuery.trim() ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => onSearchChange("")}
                  style={({ pressed }) => [
                    styles.emptyActionBtn,
                    {
                      backgroundColor: colors.surface1,
                      borderColor: colors.border,
                      opacity: pressed ? 0.75 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.emptyActionText, { color: colors.foreground }]}>Clear search</Text>
                </Pressable>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  onPress={onCreateNew}
                  style={({ pressed }) => [
                    styles.emptyActionBtn,
                    {
                      backgroundColor: colors.surface1,
                      borderColor: colors.border,
                      opacity: pressed ? 0.75 : 1,
                    },
                  ]}
                >
                  <Icon name="Plus" size={13} color={colors.foreground} />
                  <Text style={[styles.emptyActionText, { color: colors.foreground }]}>New conversation</Text>
                </Pressable>
              )}
            </View>
          ) : (
            <>
              {/* Pinned Section */}
              {pinnedItems.length > 0 ? (
                <View style={styles.sectionBlock}>
                  <View style={styles.sectionHeader}>
                    <View style={styles.sectionHeaderLeft}>
                      <Icon name="Pin" size={10} color={colors.foregroundMuted} />
                      <Text style={[styles.sectionLabel, { color: colors.foregroundMuted }]}>PINNED</Text>
                      <Text style={[styles.sectionCount, { color: colors.foregroundMuted }]}>
                        {pinnedItems.length}
                      </Text>
                    </View>

                    {pinnedItems.length > 1 ? (
                      <Pressable
                        accessibilityRole="button"
                        hitSlop={6}
                        onPress={() => setIsReorderingPinned((prev) => !prev)}
                        style={({ pressed }) => [styles.sectionActionBtn, pressed && { opacity: 0.65 }]}
                      >
                        <Text
                          style={[
                            styles.sectionActionText,
                            {
                              color: isReorderingPinned ? colors.foreground : colors.foregroundMuted,
                            },
                          ]}
                        >
                          {isReorderingPinned ? "Done" : "Reorder"}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>

                  {pinnedItems.map((item, index) => renderRow(item, index, pinnedItems.length))}
                </View>
              ) : null}

              {/* Grouped Unpinned Sections */}
              {groupedUnpinned.map((group) => (
                <View key={group.key} style={styles.sectionBlock}>
                  <View style={styles.sectionHeader}>
                    <View style={styles.sectionHeaderLeft}>
                      <Text numberOfLines={1} style={[styles.sectionLabel, { color: colors.foregroundMuted }]}>
                        {group.label.toUpperCase()}
                      </Text>
                      <Text style={[styles.sectionCount, { color: colors.foregroundMuted }]}>
                        {group.items.length}
                      </Text>
                    </View>
                  </View>

                  {group.items.map((item) => renderRow(item))}
                </View>
              ))}
            </>
          )}
        </View>
      </ScrollView>

      {/* Quiet Empty-Workspace Cleanup Footer */}
      {emptyWorkspaceCount > 0 ? (
        <View
          style={[
            styles.cleanupFooter,
            {
              backgroundColor: colors.surface0,
              borderTopColor: colors.border,
            },
          ]}
        >
          <View style={[innerFrameStyle, styles.cleanupInner]}>
            {confirmCleanup ? (
              <>
                <Text numberOfLines={1} style={[styles.cleanupLabel, { color: colors.foregroundMuted }]}>
                  Remove {emptyWorkspaceCount} empty {emptyWorkspaceCount === 1 ? "workspace" : "workspaces"}?
                </Text>
                <View style={styles.cleanupActions}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isCleaningUp}
                    onPress={() => setConfirmCleanup(false)}
                    style={({ pressed }) => [
                      styles.cleanupBtn,
                      { opacity: isCleaningUp ? 0.4 : pressed ? 0.65 : 1 },
                    ]}
                  >
                    <Text style={[styles.cleanupBtnText, { color: colors.foregroundMuted }]}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isCleaningUp}
                    onPress={handleConfirmCleanup}
                    style={({ pressed }) => [
                      styles.cleanupConfirmBtn,
                      {
                        borderColor: colors.border,
                        backgroundColor: colors.surface1,
                        opacity: isCleaningUp ? 0.5 : pressed ? 0.75 : 1,
                      },
                    ]}
                  >
                    <Text style={[styles.cleanupBtnText, { color: colors.statusDanger }]}>
                      {isCleaningUp ? "Cleaning…" : "Confirm"}
                    </Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <>
                <Text numberOfLines={1} style={[styles.cleanupLabel, { color: colors.foregroundMuted }]}>
                  {emptyWorkspaceCount} empty {emptyWorkspaceCount === 1 ? "workspace" : "workspaces"}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={isCleaningUp}
                  onPress={() => setConfirmCleanup(true)}
                  style={({ pressed }) => [
                    styles.cleanupBtn,
                    { opacity: isCleaningUp ? 0.5 : pressed ? 0.65 : 1 },
                  ]}
                >
                  <Icon name="Trash2" size={12} color={colors.foregroundMuted} />
                  <Text style={[styles.cleanupBtnText, { color: colors.foregroundMuted }]}>
                    {isCleaningUp ? "Cleaning…" : "Clean up"}
                  </Text>
                </Pressable>
              </>
            )}
          </View>
        </View>
      ) : null}
    </View>
  );
}

export default Center;

/* ============================================================================
 * Styles
 * ========================================================================== */

const TABULAR_NUMS: TextStyle = {
  fontVariant: ["tabular-nums"],
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  scopeTrigger: {
    flex: 1,
    minWidth: 0,
    height: 32,
    paddingHorizontal: 9,
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  scopeTriggerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: "600",
    letterSpacing: -0.1,
  },
  sortTrigger: {
    height: 32,
    paddingHorizontal: 9,
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  sortTriggerText: {
    fontSize: 12,
    fontWeight: "500",
  },
  newButton: {
    height: 32,
    borderRadius: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  newButtonText: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  dropdownPanel: {
    marginTop: 6,
    padding: 5,
    borderRadius: 9,
    borderWidth: 1,
    gap: 2,
  },
  dropdownItem: {
    minHeight: 30,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  dropdownItemLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  dropdownItemText: {
    flexShrink: 1,
    fontSize: 12.5,
    fontWeight: "500",
  },
  dropdownDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 4,
    marginHorizontal: 4,
  },
  dropdownSectionLabel: {
    fontSize: 10,
    fontWeight: "600",
    letterSpacing: 0.7,
    paddingHorizontal: 8,
    paddingTop: 3,
    paddingBottom: 2,
  },
  projectDropdownScroll: {
    maxHeight: 176,
  },
  groupSegmentRow: {
    flexDirection: "row",
    gap: 4,
    paddingHorizontal: 4,
    paddingBottom: 2,
  },
  groupSegmentPill: {
    flex: 1,
    height: 28,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  groupSegmentText: {
    fontSize: 12,
    fontWeight: "500",
  },
  searchBar: {
    marginTop: 8,
    height: 32,
    paddingHorizontal: 9,
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 12.5,
    paddingVertical: 0,
  },
  clearSearchBtn: {
    width: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  filterStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingTop: 8,
  },
  filterPill: {
    height: 26,
    paddingHorizontal: 8,
    borderRadius: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  filterPillLabel: {
    fontSize: 12,
    fontWeight: "500",
  },
  filterPillCount: {
    ...TABULAR_NUMS,
    fontSize: 11,
    fontWeight: "500",
  },
  listScroll: {
    flex: 1,
  },
  listContent: {
    paddingTop: 4,
    paddingBottom: 20,
  },
  sectionBlock: {
    marginTop: 6,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 4,
  },
  sectionHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    flex: 1,
    minWidth: 0,
  },
  sectionLabel: {
    fontSize: 10.5,
    fontWeight: "600",
    letterSpacing: 0.7,
    flexShrink: 1,
  },
  sectionCount: {
    ...TABULAR_NUMS,
    fontSize: 10.5,
    fontWeight: "500",
    opacity: 0.65,
  },
  sectionActionBtn: {
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  sectionActionText: {
    fontSize: 11.5,
    fontWeight: "500",
  },
  rowCard: {
    marginHorizontal: 8,
    marginVertical: 1.5,
    borderRadius: 8,
    borderWidth: 1,
    position: "relative",
    overflow: "hidden",
  },
  selectedIndicator: {
    position: "absolute",
    left: 0,
    top: 8,
    bottom: 8,
    width: 2,
    borderTopRightRadius: 2,
    borderBottomRightRadius: 2,
  },
  rowBody: {
    paddingVertical: 8,
    paddingHorizontal: 10,
    gap: 3,
  },
  rowTopLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  rowTitleGroup: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    flexShrink: 0,
  },
  rowTitle: {
    flexShrink: 1,
    fontSize: 13.5,
    fontWeight: "500",
    letterSpacing: -0.1,
  },
  unreadBadge: {
    minWidth: 16,
    height: 16,
    paddingHorizontal: 4,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  unreadText: {
    ...TABULAR_NUMS,
    fontSize: 10,
    fontWeight: "600",
  },
  rowRightGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flexShrink: 0,
  },
  timeText: {
    ...TABULAR_NUMS,
    fontSize: 11,
    opacity: 0.8,
  },
  reorderButtons: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  iconButton: {
    width: 22,
    height: 22,
    borderRadius: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  previewText: {
    fontSize: 12,
    lineHeight: 16,
    opacity: 0.85,
  },
  metaLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 1,
  },
  metaText: {
    fontSize: 11.5,
    flexShrink: 1,
    opacity: 0.85,
  },
  metaSep: {
    fontSize: 11,
    opacity: 0.5,
  },
  metaProjectText: {
    fontSize: 11.5,
    flexShrink: 1,
    opacity: 0.8,
  },
  metaIconWrap: {
    marginLeft: 1,
    opacity: 0.75,
  },
  fileChip: {
    marginLeft: "auto",
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  fileChipText: {
    ...TABULAR_NUMS,
    fontSize: 10.5,
    fontWeight: "500",
  },
  renameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    padding: 8,
  },
  renameInput: {
    flex: 1,
    minWidth: 0,
    height: 30,
    paddingHorizontal: 8,
    borderRadius: 6,
    borderWidth: 1,
    fontSize: 13,
  },
  inlineActionBtn: {
    height: 30,
    paddingHorizontal: 9,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  inlineActionText: {
    fontSize: 12,
    fontWeight: "600",
  },
  actionTray: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  actionGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  actionPill: {
    height: 27,
    paddingHorizontal: 8,
    borderRadius: 6,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  actionPillText: {
    fontSize: 11.5,
    fontWeight: "500",
  },
  emptyState: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    paddingVertical: 48,
    gap: 8,
  },
  emptyIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: "600",
    textAlign: "center",
  },
  emptySubtitle: {
    fontSize: 12.5,
    textAlign: "center",
    lineHeight: 18,
    maxWidth: 260,
  },
  emptyActionBtn: {
    marginTop: 6,
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  emptyActionText: {
    fontSize: 12.5,
    fontWeight: "500",
  },
  cleanupFooter: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  cleanupInner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  cleanupLabel: {
    flex: 1,
    minWidth: 120,
    fontSize: 11.5,
  },
  cleanupActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  cleanupBtn: {
    height: 26,
    paddingHorizontal: 7,
    borderRadius: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  cleanupConfirmBtn: {
    height: 26,
    paddingHorizontal: 9,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  cleanupBtnText: {
    fontSize: 11.5,
    fontWeight: "500",
  },
});
