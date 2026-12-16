import React, { useEffect, useMemo, useRef, useState } from "react";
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

/* ============================================================================
 * Theme & Shared Types
 * ========================================================================== */

export interface QuickChatThemeColors {
  foreground: string;
  foregroundMuted: string;
  surface0: string;
  surface1: string;
  surface2: string;
  border: string;
  statusDanger: string;
}

export interface QuickChatTheme {
  colors: QuickChatThemeColors;
}

const DEFAULT_COLORS: QuickChatThemeColors = {
  foreground: "#111318",
  foregroundMuted: "#68707C",
  surface0: "#FFFFFF",
  surface1: "#F7F8FA",
  surface2: "#ECEEF2",
  border: "#E2E5EC",
  statusDanger: "#D13B3B",
};

export type ConversationScope = "quick" | "all" | "project";
export type ConversationStatus = "active" | "attention" | "done" | "archived";
export type ConversationFilter = "all" | ConversationStatus;
export type ConversationSort = "activity" | "prompt" | "created";
export type ConversationGroupBy = "day" | "project";

export interface ConversationItem {
  linked?: boolean;
  id: string;
  title: string;
  provider: string;
  status: ConversationStatus;
  scope?: "quick" | "project";
  pinned?: boolean;
  pinOrder?: number;
  projectId?: string | null;
  projectName?: string | null;
  lastActivityAt: string | number;
  lastPromptAt?: string | number;
  createdAt: string | number;
  lastPromptPreview?: string;
  fileCount?: number;
  unreadCount?: number;
}

export interface CenterProps {
  pinsFirst?: boolean;
  theme?: QuickChatTheme;
  conversations: ConversationItem[];
  selectedConversationId?: string | null;
  scope: ConversationScope;
  projects?: SegmentedOption<string>[];
  projectScope?: string;
  onProjectChange?: (id: string) => void;
  filter: ConversationFilter;
  sort: ConversationSort;
  groupBy: ConversationGroupBy;
  searchQuery: string;
  emptyWorkspaceCount?: number;
  isLoading?: boolean;
  isCleaningUp?: boolean;
  /** Optional server-computed counts per filter when `conversations` is pre-filtered. */
  filterCounts?: Partial<Record<ConversationFilter, number>>;
  /** Set true if `conversations` is already filtered and sorted by the host. */
  disableClientFiltering?: boolean;

  onScopeChange: (scope: ConversationScope) => void;
  onFilterChange: (filter: ConversationFilter) => void;
  onSortChange: (sort: ConversationSort) => void;
  onGroupByChange: (groupBy: ConversationGroupBy) => void;
  onSearchChange: (query: string) => void;
  onCreateNew: () => void;
  onSelectConversation: (conversationId: string) => void;
  onTogglePin: (conversationId: string, nextPinned: boolean) => void;
  onReorderPinned: (orderedConversationIds: string[]) => void;
  onRenameConversation: (conversationId: string, nextTitle: string) => void;
  onArchiveConversation: (conversationId: string) => void;
  onRestoreConversation: (conversationId: string) => void;
  onLinkProject: (conversationId: string, projectId?: string | null) => void;
  onOpenFiles: (conversationId: string) => void;
  onConnectConversation: (conversationId: string) => void;
  onCleanupEmptyWorkspaces: () => void;
}

export type QuickChatFileCategory = "output" | "work";

export interface QuickChatFileItem {
  id: string;
  name: string;
  relativePath: string;
  fullPath: string;
  category: QuickChatFileCategory;
  sizeBytes: number;
  updatedAt?: string | number;
  previewText?: string;
  isBinary?: boolean;
  isPreviewTruncated?: boolean;
  isLoadingPreview?: boolean;
}

export interface FilesViewProps {
  managed?: boolean;
  theme?: QuickChatTheme;
  conversationTitle?: string;
  workspacePath?: string;
  files: QuickChatFileItem[];
  selectedFileId?: string | null;
  isLoading?: boolean;
  isCleaning?: boolean;

  onBack?: () => void;
  onSelectFile?: (fileId: string | null) => void;
  onCopyPath: (path: string, file?: QuickChatFileItem) => void;
  onOpenFolder: (scope?: "root" | QuickChatFileCategory) => void;
  onClean: (scope: "work" | "outputs" | "all") => void;
  onDeleteFile?: (fileId: string) => void;
}

export interface TransferTargetOption {
  id: string;
  name: string;
  path: string;
}

export interface TransferContentOptions {
  includeMessages: boolean;
  includeToolSummaries: boolean;
  includeToolOutputs: boolean;
  attachTranscript: boolean;
}

export interface TransferTruncationInfo {
  isTruncated: boolean;
  includedChars?: number;
  totalChars?: number;
  omittedMessages?: number;
  omittedToolOutputs?: number;
  reason?: string;
}

export type TransferConflictResolution = "rename" | "overwrite" | "skip";

export interface TransferFileSelection {
  id: string;
  name: string;
  relativePath: string;
  category: QuickChatFileCategory;
  sizeBytes: number;
  selected: boolean;
  hasConflict?: boolean;
  conflictResolution?: TransferConflictResolution;
  renameTo?: string;
}

export interface TransferViewProps {
  ready?: boolean;
  theme?: QuickChatTheme;
  conversationTitle: string;
  targetFolderPath: string;
  targetOptions?: TransferTargetOption[];
  contentOptions: TransferContentOptions;
  previewText: string;
  truncation?: TransferTruncationInfo;
  files: TransferFileSelection[];
  archiveAfterTransfer: boolean;
  isConnecting?: boolean;
  errorMessage?: string | null;

  onTargetFolderChange: (path: string) => void;
  onBrowseTargetFolder?: () => void;
  onContentOptionsChange: (next: TransferContentOptions) => void;
  onToggleFile: (fileId: string, selected: boolean) => void;
  onToggleAllFiles?: (selected: boolean) => void;
  onRenameFile: (fileId: string, nextName: string) => void;
  onConflictResolutionChange: (fileId: string, resolution: TransferConflictResolution) => void;
  onArchivePreferenceChange: (archive: boolean) => void;
  onBack: () => void;
  onConnect: () => void;
}

export interface SidebarBadgeProps {
  theme?: QuickChatTheme;
  count: number;
  attentionCount?: number;
  maxCount?: number;
  variant?: "default" | "attention" | "muted";
}

/* ============================================================================
 * Pure Formatting & Grouping Utilities
 * ========================================================================== */

function resolveColors(theme?: QuickChatTheme): QuickChatThemeColors {
  return theme?.colors ?? DEFAULT_COLORS;
}

function toTimestamp(value?: string | number): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === "string" && value.length > 0) {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

function formatRelativeTime(value?: string | number): string {
  const ts = toTimestamp(value);
  if (!ts) {
    return "";
  }
  const now = Date.now();
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 45) {
    return "now";
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `${diffMin}m`;
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return `${diffHr}h`;
  }
  const date = new Date(ts);
  const today = new Date(now);
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  if (ts >= startOfYesterday && ts < startOfToday) {
    return "Yesterday";
  }
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const monthLabel = months[date.getMonth()] ?? "";
  if (date.getFullYear() === today.getFullYear()) {
    return `${monthLabel} ${date.getDate()}`;
  }
  return `${monthLabel} ${date.getFullYear()}`;
}

function getDayBucket(value?: string | number): { key: string; label: string; rank: number } {
  const ts = toTimestamp(value);
  if (!ts) {
    return { key: "earlier", label: "Earlier", rank: 4 };
  }
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  const startOfWeek = startOfToday - 6 * 86_400_000;
  const startOfMonth = startOfToday - 29 * 86_400_000;

  if (ts >= startOfToday) {
    return { key: "today", label: "Today", rank: 0 };
  }
  if (ts >= startOfYesterday) {
    return { key: "yesterday", label: "Yesterday", rank: 1 };
  }
  if (ts >= startOfWeek) {
    return { key: "week", label: "Previous 7 days", rank: 2 };
  }
  if (ts >= startOfMonth) {
    return { key: "month", label: "Previous 30 days", rank: 3 };
  }
  return { key: "earlier", label: "Earlier", rank: 4 };
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`;
  }
  const mb = kb / 1024;
  if (mb < 1024) {
    return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB`;
  }
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

function formatCompactCount(value: number): string {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)}M`;
  }
  if (value >= 1_000) {
    return `${(value / 1_000).toFixed(1)}k`;
  }
  return String(value);
}

function getSortTimestamp(item: ConversationItem, sort: ConversationSort): number {
  if (sort === "created") {
    return toTimestamp(item.createdAt);
  }
  if (sort === "prompt") {
    return toTimestamp(item.lastPromptAt ?? item.lastActivityAt);
  }
  return toTimestamp(item.lastActivityAt);
}

function matchesScope(item: ConversationItem, scope: ConversationScope): boolean {
  if (scope === "all") {
    return true;
  }
  const itemScope = item.scope ?? (item.projectId ? "project" : "quick");
  return itemScope === scope;
}

function matchesFilter(item: ConversationItem, filter: ConversationFilter): boolean {
  if (filter === "all") {
    return item.status !== "archived";
  }
  return item.status === filter;
}

function matchesSearch(item: ConversationItem, query: string): boolean {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) {
    return true;
  }
  const haystack = [item.title, item.provider, item.projectName ?? "", item.lastPromptPreview ?? ""]
    .join(" ")
    .toLowerCase();
  return haystack.includes(trimmed);
}

function isFileConflictUnresolved(file: TransferFileSelection): boolean {
  if (!file.selected || !file.hasConflict) {
    return false;
  }
  const mode = file.conflictResolution ?? "rename";
  if (mode === "overwrite" || mode === "skip") {
    return false;
  }
  const nextName = (file.renameTo ?? "").trim();
  return nextName.length === 0 || nextName === file.name;
}

/* ============================================================================
 * Shared Primitives (Restrained Editorial Native Controls)
 * ========================================================================== */

interface HairlineProps {
  color: string;
  insetLeft?: number;
}

function Hairline({ color, insetLeft = 0 }: HairlineProps) {
  return <View style={[styles.hairline, { backgroundColor: color, marginLeft: insetLeft }]} />;
}

interface SectionHeaderProps {
  label: string;
  count?: number;
  colors: QuickChatThemeColors;
  rightAccessory?: React.ReactNode;
}

function SectionHeader({ label, count, colors, rightAccessory }: SectionHeaderProps) {
  return (
    <View style={[styles.sectionHeader, { backgroundColor: colors.surface0, borderBottomColor: colors.border }]}>
      <View style={styles.sectionHeaderLeft}>
        <Text style={[styles.sectionHeaderLabel, { color: colors.foregroundMuted }]} numberOfLines={1}>
          {label.toUpperCase()}
        </Text>
        {typeof count === "number" ? (
          <Text style={[styles.sectionHeaderCount, styles.tabularText, { color: colors.foregroundMuted }]}>
            {count}
          </Text>
        ) : null}
      </View>
      {rightAccessory ? <View>{rightAccessory}</View> : null}
    </View>
  );
}

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  colors: QuickChatThemeColors;
}

function SegmentedControl<T extends string>({ options, value, onChange, colors }: SegmentedControlProps<T>) {
  return (
    <View style={[styles.segmentedTrack, { backgroundColor: colors.surface1, borderColor: colors.border }]}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable
            key={opt.value}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(opt.value)}
            style={({ pressed }) => [
              styles.segmentedItem,
              active && {
                backgroundColor: colors.surface0,
                borderColor: colors.border,
              },
              pressed && !active && { opacity: 0.7 },
            ]}
          >
            <Text
              style={[
                styles.segmentedLabel,
                {
                  color: active ? colors.foreground : colors.foregroundMuted,
                  fontWeight: active ? "600" : "500",
                },
              ]}
              numberOfLines={1}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

interface NativeToggleProps {
  value: boolean;
  onValueChange: (next: boolean) => void;
  colors: QuickChatThemeColors;
  disabled?: boolean;
  accessibilityLabel: string;
}

function NativeToggle({ value, onValueChange, colors, disabled = false, accessibilityLabel }: NativeToggleProps) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onValueChange(!value)}
      hitSlop={6}
      style={({ pressed }) => [
        styles.toggleTrack,
        {
          backgroundColor: value ? colors.foreground : colors.surface2,
          borderColor: value ? colors.foreground : colors.border,
          justifyContent: value ? "flex-end" : "flex-start",
          opacity: disabled ? 0.45 : pressed ? 0.85 : 1,
        },
      ]}
    >
      <View style={[styles.toggleThumb, { backgroundColor: colors.surface0 }]} />
    </Pressable>
  );
}

interface NativeCheckboxProps {
  checked: boolean;
  onToggle: () => void;
  colors: QuickChatThemeColors;
  accessibilityLabel: string;
}

function NativeCheckbox({ checked, onToggle, colors, accessibilityLabel }: NativeCheckboxProps) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked }}
      onPress={onToggle}
      hitSlop={6}
      style={({ pressed }) => [
        styles.checkboxBox,
        {
          backgroundColor: checked ? colors.foreground : colors.surface0,
          borderColor: checked ? colors.foreground : colors.border,
          opacity: pressed ? 0.75 : 1,
        },
      ]}
    >
      {checked ? <Icon name="Check" size={11} color={colors.surface0} /> : null}
    </Pressable>
  );
}

interface ActionChipProps {
  icon: string;
  label: string;
  onPress: () => void;
  colors: QuickChatThemeColors;
  danger?: boolean;
  disabled?: boolean;
}

function ActionChip({ icon, label, onPress, colors, danger = false, disabled = false }: ActionChipProps) {
  const ink = danger ? colors.statusDanger : colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionChip,
        {
          backgroundColor: pressed ? colors.surface2 : colors.surface0,
          borderColor: colors.border,
          opacity: disabled ? 0.4 : 1,
        },
      ]}
    >
      <Icon name={icon} size={13} color={ink} />
      <Text style={[styles.actionChipLabel, { color: ink }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/* ============================================================================
 * Center (Conversation-First Hub)
 * ========================================================================== */

const SCOPE_OPTIONS: ReadonlyArray<SegmentedOption<ConversationScope>> = [
  { value: "quick", label: "Quick" },
  { value: "all", label: "All" },
  { value: "project", label: "Project" },
];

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
}> = [
  { value: "activity", label: "Activity" },
  { value: "prompt", label: "Prompt" },
  { value: "created", label: "Created" },
];

interface ConversationGroup {
  key: string;
  label: string;
  items: ConversationItem[];
}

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
  const [containerWidth, setContainerWidth] = useState(800);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [isReorderingPinned, setIsReorderingPinned] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [confirmCleanup, setConfirmCleanup] = useState(false);

  const isWide = containerWidth >= 680;

  const handleLayout = (event: LayoutChangeEvent) => {
    const nextWidth = Math.round(event.nativeEvent.layout.width);
    if (nextWidth > 0 && nextWidth !== containerWidth) {
      setContainerWidth(nextWidth);
    }
  };

  const scopedConversations = useMemo(() => {
    if (disableClientFiltering) {
      return conversations;
    }
    return conversations.filter((item) => matchesScope(item, scope));
  }, [conversations, scope, disableClientFiltering]);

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

  const commitRename = (id: string) => {
    const trimmed = renameDraft.trim();
    if (trimmed.length > 0) {
      onRenameConversation(id, trimmed);
    }
    setRenamingId(null);
    setRenameDraft("");
  };

  const cancelRename = () => {
    setRenamingId(null);
    setRenameDraft("");
  };

  const currentSortLabel = SORT_OPTIONS.find((opt) => opt.value === sort)?.label ?? "Activity";

  const renderStatusGlyph = (status: ConversationStatus) => {
    if (status === "attention") {
      return (
        <View style={styles.statusInline}>
          <View style={[styles.statusDot, { backgroundColor: colors.statusDanger }]} />
          <Text style={[styles.statusInlineText, { color: colors.statusDanger }]}>Attention</Text>
        </View>
      );
    }
    if (status === "active") {
      return <View style={[styles.statusDot, { backgroundColor: colors.foreground }]} />;
    }
    if (status === "done") {
      return <Icon name="CheckCircle2" size={12} color={colors.foregroundMuted} />;
    }
    return <Icon name="Archive" size={12} color={colors.foregroundMuted} />;
  };

  const renderConversationRow = (
    item: ConversationItem,
    index: number,
    listLength: number,
    isPinnedSection: boolean
  ) => {
    const isSelected = selectedConversationId === item.id;
    const isMenuOpen = openMenuId === item.id;
    const isRenaming = renamingId === item.id;
    const timeValue =
      sort === "created"
        ? item.createdAt
        : sort === "prompt"
        ? item.lastPromptAt ?? item.lastActivityAt
        : item.lastActivityAt;
    const timeLabel = formatRelativeTime(timeValue);

    return (
      <View key={item.id}>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            if (!isRenaming) {
              onSelectConversation(item.id);
            }
          }}
          style={({ pressed }) => [
            styles.convRow,
            {
              backgroundColor: isSelected ? colors.surface1 : pressed ? colors.surface1 : colors.surface0,
            },
          ]}
        >
          {/* Active selection hairline accent on left */}
          {isSelected ? <View style={[styles.selectedAccentBar, { backgroundColor: colors.foreground }]} /> : null}

          <View style={styles.convRowMain}>
            {/* Top Line: Status, Title (or inline rename), Timestamp, Actions */}
            <View style={styles.convTopLine}>
              <View style={styles.convTitleCluster}>
                {item.status !== "attention" ? (
                  <View style={styles.statusLeadSlot}>{renderStatusGlyph(item.status)}</View>
                ) : null}

                {isRenaming ? (
                  <View style={styles.renameRow}>
                    <TextInput
                      value={renameDraft}
                      onChangeText={setRenameDraft}
                      autoFocus
                      selectTextOnFocus
                      returnKeyType="done"
                      onSubmitEditing={() => commitRename(item.id)}
                      placeholder="Conversation title"
                      placeholderTextColor={colors.foregroundMuted}
                      style={[
                        styles.renameInput,
                        {
                          color: colors.foreground,
                          backgroundColor: colors.surface0,
                          borderColor: colors.foreground,
                        },
                      ]}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Save title"
                      onPress={() => commitRename(item.id)}
                      style={({ pressed }) => [
                        styles.renameIconBtn,
                        {
                          backgroundColor: colors.foreground,
                          opacity: pressed ? 0.8 : 1,
                        },
                      ]}
                    >
                      <Icon name="Check" size={13} color={colors.surface0} />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Cancel rename"
                      onPress={cancelRename}
                      style={({ pressed }) => [
                        styles.renameIconBtn,
                        {
                          backgroundColor: colors.surface1,
                          borderColor: colors.border,
                          borderWidth: StyleSheet.hairlineWidth,
                          opacity: pressed ? 0.7 : 1,
                        },
                      ]}
                    >
                      <Icon name="X" size={13} color={colors.foregroundMuted} />
                    </Pressable>
                  </View>
                ) : (
                  <Text
                    style={[
                      styles.convTitle,
                      {
                        color: item.status === "archived" ? colors.foregroundMuted : colors.foreground,
                        fontWeight: item.status === "attention" || isSelected ? "600" : "500",
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {item.title}
                  </Text>
                )}

                {!isRenaming && item.status === "attention" ? renderStatusGlyph(item.status) : null}
              </View>

              {!isRenaming ? (
                <View style={styles.convRightCluster}>
                  {isPinnedSection && isReorderingPinned ? (
                    <View style={styles.reorderGroup}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Move pinned conversation up"
                        disabled={index === 0}
                        onPress={() => movePinnedItem(item.id, -1)}
                        hitSlop={4}
                        style={({ pressed }) => [
                          styles.tinyIconBtn,
                          {
                            backgroundColor: pressed ? colors.surface2 : colors.surface1,
                            borderColor: colors.border,
                            opacity: index === 0 ? 0.3 : 1,
                          },
                        ]}
                      >
                        <Icon name="ChevronUp" size={13} color={colors.foreground} />
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Move pinned conversation down"
                        disabled={index === listLength - 1}
                        onPress={() => movePinnedItem(item.id, 1)}
                        hitSlop={4}
                        style={({ pressed }) => [
                          styles.tinyIconBtn,
                          {
                            backgroundColor: pressed ? colors.surface2 : colors.surface1,
                            borderColor: colors.border,
                            opacity: index === listLength - 1 ? 0.3 : 1,
                          },
                        ]}
                      >
                        <Icon name="ChevronDown" size={13} color={colors.foreground} />
                      </Pressable>
                    </View>
                  ) : (
                    <Text
                      style={[styles.convTime, styles.tabularText, { color: colors.foregroundMuted }]}
                      numberOfLines={1}
                    >
                      {timeLabel}
                    </Text>
                  )}

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Actions for ${item.title}`}
                    onPress={() => {
                      setOpenMenuId(isMenuOpen ? null : item.id);
                    }}
                    hitSlop={6}
                    style={({ pressed }) => [
                      styles.moreBtn,
                      {
                        backgroundColor: isMenuOpen || pressed ? colors.surface2 : "transparent",
                      },
                    ]}
                  >
                    <Icon
                      name="MoreHorizontal"
                      size={15}
                      color={isMenuOpen ? colors.foreground : colors.foregroundMuted}
                    />
                  </Pressable>
                </View>
              ) : null}
            </View>

            {/* Bottom Metadata Line: Provider, Project, Files, Prompt snippet */}
            <View style={styles.convMetaLine}>
              <Text style={[styles.convMetaText, { color: colors.foregroundMuted }]} numberOfLines={1}>
                {item.provider}
              </Text>

              {item.projectName ? (
                <>
                  <Text style={[styles.metaSep, { color: colors.foregroundMuted }]}>·</Text>
                  <View style={styles.metaInlineChip}>
                    <Icon name="Folder" size={11} color={colors.foregroundMuted} />
                    <Text style={[styles.convMetaText, { color: colors.foregroundMuted }]} numberOfLines={1}>
                      {item.projectName}
                    </Text>
                  </View>
                </>
              ) : null}

              {typeof item.fileCount === "number" && item.fileCount > 0 ? (
                <>
                  <Text style={[styles.metaSep, { color: colors.foregroundMuted }]}>·</Text>
                  <View style={styles.metaInlineChip}>
                    <Icon name="Paperclip" size={11} color={colors.foregroundMuted} />
                    <Text style={[styles.convMetaText, styles.tabularText, { color: colors.foregroundMuted }]}>
                      {item.fileCount}
                    </Text>
                  </View>
                </>
              ) : null}

              {isWide && item.lastPromptPreview ? (
                <>
                  <Text style={[styles.metaSep, { color: colors.foregroundMuted }]}>·</Text>
                  <Text style={[styles.convPreviewSnippet, { color: colors.foregroundMuted }]} numberOfLines={1}>
                    {item.lastPromptPreview}
                  </Text>
                </>
              ) : null}
            </View>
          </View>
        </Pressable>

        {/* Quiet Inline Action Tray when `...` is active */}
        {isMenuOpen ? (
          <View
            style={[
              styles.rowActionTray,
              {
                backgroundColor: colors.surface1,
                borderTopColor: colors.border,
              },
            ]}
          >
            <View style={styles.rowActionChips}>
              <ActionChip
                icon={item.pinned ? "PinOff" : "Pin"}
                label={item.pinned ? "Unpin" : "Pin"}
                colors={colors}
                onPress={() => {
                  onTogglePin(item.id, !item.pinned);
                  setOpenMenuId(null);
                }}
              />
              {isPinnedSection && listLength > 1 ? (
                <>
                  <ActionChip
                    icon="ChevronUp"
                    label="Move up"
                    colors={colors}
                    disabled={index === 0}
                    onPress={() => movePinnedItem(item.id, -1)}
                  />
                  <ActionChip
                    icon="ChevronDown"
                    label="Move down"
                    colors={colors}
                    disabled={index === listLength - 1}
                    onPress={() => movePinnedItem(item.id, 1)}
                  />
                </>
              ) : null}
              <ActionChip icon="Pencil" label="Rename" colors={colors} onPress={() => beginRename(item)} />
              {item.linked ? (
                <ActionChip
                  icon="Link2"
                  label="Linked chats"
                  colors={colors}
                  onPress={() => {
                    onLinkProject(item.id);
                    setOpenMenuId(null);
                  }}
                />
              ) : null}
              {item.scope === "quick" ? (
                <ActionChip
                  icon="FolderOpen"
                  label="Files"
                  colors={colors}
                  onPress={() => {
                    onOpenFiles(item.id);
                    setOpenMenuId(null);
                  }}
                />
              ) : null}
              {item.scope === "quick" && item.status !== "archived" ? (
                <ActionChip
                  icon="ArrowUpRight"
                  label="Connect"
                  colors={colors}
                  onPress={() => {
                    onConnectConversation(item.id);
                    setOpenMenuId(null);
                  }}
                />
              ) : null}
              {item.status === "archived" ? (
                <ActionChip
                  icon="ArchiveRestore"
                  label="Restore"
                  colors={colors}
                  onPress={() => {
                    onRestoreConversation(item.id);
                    setOpenMenuId(null);
                  }}
                />
              ) : (
                <ActionChip
                  icon="Archive"
                  label="Archive"
                  colors={colors}
                  onPress={() => {
                    onArchiveConversation(item.id);
                    setOpenMenuId(null);
                  }}
                />
              )}
            </View>

            {/* Optional Inline Project Picker */}
          </View>
        ) : null}

        {index < listLength - 1 ? <Hairline color={colors.border} insetLeft={16} /> : null}
      </View>
    );
  };

  const hasAnyResults = pinnedItems.length > 0 || groupedUnpinned.length > 0;

  return (
    <View onLayout={handleLayout} style={[styles.root, { backgroundColor: colors.surface0 }]}>
      {/* Top Editorial Header */}
      <View style={[styles.header, { borderBottomColor: colors.border, backgroundColor: colors.surface0 }]}>
        <View style={styles.headerTitleGroup}>
          <Text style={[styles.pageTitle, { color: colors.foreground }]}>Quick Chat</Text>
          <Text style={[styles.headerCount, styles.tabularText, { color: colors.foregroundMuted }]}>
            {visibleConversations.length}
          </Text>
        </View>

        <View style={styles.headerActions}>
          {emptyWorkspaceCount > 0 && !confirmCleanup ? (
            <Pressable
              accessibilityRole="button"
              disabled={isCleaningUp}
              onPress={() => setConfirmCleanup(true)}
              style={({ pressed }) => [
                styles.secondaryBtn,
                {
                  borderColor: colors.border,
                  backgroundColor: pressed ? colors.surface2 : colors.surface1,
                  opacity: isCleaningUp ? 0.5 : 1,
                },
              ]}
            >
              <Icon name="Trash2" size={13} color={colors.foregroundMuted} />
              <Text style={[styles.secondaryBtnLabel, { color: colors.foregroundMuted }]} numberOfLines={1}>
                {isWide ? `Clean ${emptyWorkspaceCount} empty` : `${emptyWorkspaceCount} empty`}
              </Text>
            </Pressable>
          ) : null}

          <Pressable
            accessibilityRole="button"
            onPress={onCreateNew}
            style={({ pressed }) => [
              styles.primaryBtn,
              {
                backgroundColor: colors.foreground,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Icon name="Plus" size={14} color={colors.surface0} />
            <Text style={[styles.primaryBtnLabel, { color: colors.surface0 }]}>New</Text>
          </Pressable>
        </View>
      </View>

      {/* Quiet Inline Confirmation Strip for Empty Workspace Cleanup */}
      {confirmCleanup ? (
        <View
          style={[
            styles.confirmBanner,
            {
              backgroundColor: colors.surface1,
              borderBottomColor: colors.border,
            },
          ]}
        >
          <View style={styles.confirmBannerLeft}>
            <Icon name="Trash2" size={13} color={colors.statusDanger} />
            <Text style={[styles.confirmBannerText, { color: colors.foreground }]} numberOfLines={2}>
              Remove {emptyWorkspaceCount} empty quick {emptyWorkspaceCount === 1 ? "workspace" : "workspaces"}?
            </Text>
          </View>
          <View style={styles.confirmBannerActions}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setConfirmCleanup(false)}
              style={({ pressed }) => [styles.tinyGhostBtn, { opacity: pressed ? 0.6 : 1 }]}
            >
              <Text style={[styles.tinyGhostBtnText, { color: colors.foregroundMuted }]}>Cancel</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={isCleaningUp}
              onPress={() => {
                setConfirmCleanup(false);
                onCleanupEmptyWorkspaces();
              }}
              style={({ pressed }) => [
                styles.tinyDangerBtn,
                {
                  backgroundColor: colors.statusDanger,
                  opacity: isCleaningUp || pressed ? 0.8 : 1,
                },
              ]}
            >
              <Text style={[styles.tinyDangerBtnText, { color: colors.surface0 }]}>
                {isCleaningUp ? "Cleaning…" : "Clean up"}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Search + Scope Toolbar */}
      <View
        style={[
          styles.toolbar,
          isWide ? styles.toolbarWide : styles.toolbarCompact,
          { borderBottomColor: colors.border },
        ]}
      >
        <View
          style={[
            styles.searchField,
            isWide && styles.searchFieldWide,
            {
              backgroundColor: colors.surface1,
              borderColor: colors.border,
            },
          ]}
        >
          <Icon name="Search" size={14} color={colors.foregroundMuted} />
          <TextInput
            value={searchQuery}
            onChangeText={onSearchChange}
            placeholder="Search conversations, providers, projects…"
            placeholderTextColor={colors.foregroundMuted}
            returnKeyType="search"
            style={[styles.searchInput, { color: colors.foreground }]}
          />
          {searchQuery.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              onPress={() => onSearchChange("")}
              hitSlop={6}
            >
              <Icon name="X" size={13} color={colors.foregroundMuted} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.toolbarControls}>
          <SegmentedControl options={SCOPE_OPTIONS} value={scope} onChange={onScopeChange} colors={colors} />
        </View>
      </View>

      {scope === "project" && projects && onProjectChange && (
        <View style={[styles.toolbar, { borderBottomColor: colors.border }]}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ alignItems: "center" }}
          >
            <SegmentedControl
              options={[{ value: "project", label: "All projects" }, ...projects]}
              value={projects.some((p) => p.value === projectScope) ? projectScope! : "project"}
              onChange={onProjectChange}
              colors={colors}
            />
          </ScrollView>
        </View>
      )}

      {/* Filter Tabs + Group/Sort Controls */}
      <View style={[styles.filterBar, { borderBottomColor: colors.border, backgroundColor: colors.surface0 }]}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterTabsContent}
        >
          {FILTER_OPTIONS.map((tab) => {
            const active = filter === tab.value;
            const count = computedFilterCounts[tab.value];
            const isAttentionWithItems = tab.value === "attention" && count > 0;
            return (
              <Pressable
                key={tab.value}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => onFilterChange(tab.value)}
                style={({ pressed }) => [
                  styles.filterTab,
                  active && {
                    borderBottomColor: colors.foreground,
                  },
                  pressed && !active && { opacity: 0.7 },
                ]}
              >
                {isAttentionWithItems ? (
                  <View style={[styles.tabDot, { backgroundColor: colors.statusDanger }]} />
                ) : null}
                <Text
                  style={[
                    styles.filterTabLabel,
                    {
                      color: active ? colors.foreground : colors.foregroundMuted,
                      fontWeight: active ? "600" : "500",
                    },
                  ]}
                >
                  {tab.label}
                </Text>
                <Text
                  style={[
                    styles.filterTabCount,
                    styles.tabularText,
                    {
                      color: isAttentionWithItems ? colors.statusDanger : colors.foregroundMuted,
                    },
                  ]}
                >
                  {count}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.viewControls}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Group by ${groupBy === "day" ? "project" : "day"}`}
            onPress={() => onGroupByChange(groupBy === "day" ? "project" : "day")}
            style={({ pressed }) => [
              styles.microControlBtn,
              {
                backgroundColor: pressed ? colors.surface2 : colors.surface1,
                borderColor: colors.border,
              },
            ]}
          >
            <Icon name={groupBy === "day" ? "Clock" : "Layers"} size={12} color={colors.foregroundMuted} />
            <Text style={[styles.microControlText, { color: colors.foregroundMuted }]}>
              {groupBy === "day" ? "By day" : "By project"}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Change sort order"
            onPress={() => setSortMenuOpen((prev) => !prev)}
            style={({ pressed }) => [
              styles.microControlBtn,
              {
                backgroundColor: sortMenuOpen || pressed ? colors.surface2 : colors.surface1,
                borderColor: colors.border,
              },
            ]}
          >
            <Icon name="ArrowDownUp" size={12} color={sortMenuOpen ? colors.foreground : colors.foregroundMuted} />
            <Text
              style={[
                styles.microControlText,
                {
                  color: sortMenuOpen ? colors.foreground : colors.foregroundMuted,
                },
              ]}
            >
              {currentSortLabel}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Quiet Sort Selector Strip */}
      {sortMenuOpen ? (
        <View
          style={[
            styles.sortDrawer,
            {
              backgroundColor: colors.surface1,
              borderBottomColor: colors.border,
            },
          ]}
        >
          <Text style={[styles.sortDrawerLabel, { color: colors.foregroundMuted }]}>SORT BY</Text>
          <View style={styles.sortDrawerOptions}>
            {SORT_OPTIONS.map((opt) => {
              const active = opt.value === sort;
              return (
                <Pressable
                  key={opt.value}
                  accessibilityRole="button"
                  onPress={() => {
                    onSortChange(opt.value);
                    setSortMenuOpen(false);
                  }}
                  style={({ pressed }) => [
                    styles.sortOptionPill,
                    {
                      backgroundColor: active ? colors.foreground : pressed ? colors.surface2 : colors.surface0,
                      borderColor: active ? colors.foreground : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.sortOptionText,
                      {
                        color: active ? colors.surface0 : colors.foreground,
                        fontWeight: active ? "600" : "500",
                      },
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {/* Unified Conversation List */}
      <ScrollView
        style={styles.flexOne}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
      >
        {isLoading && !hasAnyResults ? (
          <View style={styles.emptyState}>
            <Text style={[styles.emptyTitle, { color: colors.foregroundMuted }]}>Loading conversations…</Text>
          </View>
        ) : !hasAnyResults ? (
          <View style={styles.emptyState}>
            <Icon name="Inbox" size={20} color={colors.foregroundMuted} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              {searchQuery.trim().length > 0
                ? "No matching conversations"
                : filter === "archived"
                ? "No archived conversations"
                : "No conversations yet"}
            </Text>
            <Text style={[styles.emptySubtitle, { color: colors.foregroundMuted }]}>
              {searchQuery.trim().length > 0
                ? "Try a different keyword or adjust scope and status filters."
                : "Start a quick conversation without setting up a project first."}
            </Text>
            {searchQuery.trim().length > 0 ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => onSearchChange("")}
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  {
                    borderColor: colors.border,
                    backgroundColor: pressed ? colors.surface2 : colors.surface1,
                    marginTop: 4,
                  },
                ]}
              >
                <Text style={[styles.secondaryBtnLabel, { color: colors.foreground }]}>Clear search</Text>
              </Pressable>
            ) : (
              <Pressable
                accessibilityRole="button"
                onPress={onCreateNew}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  {
                    backgroundColor: colors.foreground,
                    opacity: pressed ? 0.85 : 1,
                    marginTop: 4,
                  },
                ]}
              >
                <Icon name="Plus" size={14} color={colors.surface0} />
                <Text style={[styles.primaryBtnLabel, { color: colors.surface0 }]}>New quick chat</Text>
              </Pressable>
            )}
          </View>
        ) : (
          <>
            {/* Pinned Section */}
            {pinnedItems.length > 0 ? (
              <View style={styles.listSection}>
                <SectionHeader
                  label="Pinned"
                  count={pinnedItems.length}
                  colors={colors}
                  rightAccessory={
                    pinnedItems.length > 1 ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setIsReorderingPinned((prev) => !prev)}
                        hitSlop={6}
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
                    ) : null
                  }
                />
                {pinnedItems.map((item, idx) => renderConversationRow(item, idx, pinnedItems.length, true))}
              </View>
            ) : null}

            {/* Day or Project Groups */}
            {groupedUnpinned.map((group) => (
              <View key={group.key} style={styles.listSection}>
                <SectionHeader label={group.label} count={group.items.length} colors={colors} />
                {group.items.map((item, idx) => renderConversationRow(item, idx, group.items.length, false))}
              </View>
            ))}
          </>
        )}
      </ScrollView>
    </View>
  );
}

/* ============================================================================
 * FilesView (Outputs & Work Files)
 * ========================================================================== */

type FilesFilterTab = "all" | "output" | "work";

const FILES_FILTER_OPTIONS: ReadonlyArray<SegmentedOption<FilesFilterTab>> = [
  { value: "all", label: "All" },
  { value: "output", label: "Outputs" },
  { value: "work", label: "Work" },
];

export function FilesView({
  managed = false,
  theme,
  conversationTitle,
  workspacePath,
  files,
  selectedFileId,
  isLoading = false,
  isCleaning = false,
  onBack,
  onSelectFile,
  onCopyPath,
  onOpenFolder,
  onClean,
  onDeleteFile,
}: FilesViewProps) {
  const colors = resolveColors(theme);
  const [containerWidth, setContainerWidth] = useState(800);
  const [categoryFilter, setCategoryFilter] = useState<FilesFilterTab>("all");
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [cleanPromptOpen, setCleanPromptOpen] = useState(false);

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const isSplitDesktop = containerWidth >= 760;
  const activeFileId = selectedFileId !== undefined ? selectedFileId : internalSelectedId;

  const handleLayout = (event: LayoutChangeEvent) => {
    const nextWidth = Math.round(event.nativeEvent.layout.width);
    if (nextWidth > 0 && nextWidth !== containerWidth) {
      setContainerWidth(nextWidth);
    }
  };

  const triggerCopy = (key: string, path: string, file?: QuickChatFileItem) => {
    onCopyPath(path, file);
    setCopiedKey(key);
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = setTimeout(() => {
      setCopiedKey(null);
    }, 1500);
  };

  const selectFile = (fileId: string | null) => {
    setInternalSelectedId(fileId);
    if (onSelectFile) {
      onSelectFile(fileId);
    }
  };

  const { outputFiles, workFiles, totalBytes } = useMemo(() => {
    const outputs: QuickChatFileItem[] = [];
    const work: QuickChatFileItem[] = [];
    let bytes = 0;
    for (const f of files) {
      bytes += f.sizeBytes;
      if (f.category === "output") {
        outputs.push(f);
      } else {
        work.push(f);
      }
    }
    return { outputFiles: outputs, workFiles: work, totalBytes: bytes };
  }, [files]);

  const activeFile = useMemo(() => files.find((f) => f.id === activeFileId) ?? null, [files, activeFileId]);

  const renderPreviewContent = (file: QuickChatFileItem, compact: boolean) => {
    const isCopied = copiedKey === `preview:${file.id}`;
    return (
      <View
        style={[
          compact ? styles.inlinePreviewBox : styles.splitPreviewPane,
          {
            backgroundColor: colors.surface1,
            borderColor: colors.border,
          },
        ]}
      >
        <View style={[styles.previewHeader, { borderBottomColor: colors.border }]}>
          <View style={styles.previewHeaderMeta}>
            <Text style={[styles.previewFileName, { color: colors.foreground }]} numberOfLines={1}>
              {file.name}
            </Text>
            <Text
              style={[styles.previewFileSub, styles.tabularText, { color: colors.foregroundMuted }]}
              numberOfLines={1}
            >
              {file.relativePath} · {formatBytes(file.sizeBytes)}
            </Text>
          </View>
          <View style={styles.previewHeaderActions}>
            <Pressable
              accessibilityRole="button"
              onPress={() => triggerCopy(`preview:${file.id}`, file.fullPath, file)}
              style={({ pressed }) => [
                styles.microControlBtn,
                {
                  backgroundColor: pressed ? colors.surface2 : colors.surface0,
                  borderColor: colors.border,
                },
              ]}
            >
              <Icon name={isCopied ? "Check" : "Copy"} size={12} color={colors.foreground} />
              <Text style={[styles.microControlText, { color: colors.foreground }]}>
                {isCopied ? "Copied" : "Copy path"}
              </Text>
            </Pressable>
            {compact ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close preview"
                onPress={() => selectFile(null)}
                hitSlop={6}
              >
                <Icon name="X" size={14} color={colors.foregroundMuted} />
              </Pressable>
            ) : null}
          </View>
        </View>

        {file.isLoadingPreview ? (
          <View style={styles.previewEmptyState}>
            <Text style={[styles.previewEmptyText, { color: colors.foregroundMuted }]}>Loading preview…</Text>
          </View>
        ) : file.isBinary ? (
          <View style={styles.previewEmptyState}>
            <Icon name="File" size={18} color={colors.foregroundMuted} />
            <Text style={[styles.previewEmptyText, { color: colors.foregroundMuted }]}>
              Binary file · open folder to inspect
            </Text>
          </View>
        ) : file.previewText !== undefined && file.previewText.length > 0 ? (
          <ScrollView
            style={compact ? styles.inlinePreviewScroll : styles.flexOne}
            contentContainerStyle={styles.previewTextPad}
          >
            <Text selectable style={[styles.previewBodyText, { color: colors.foreground }]}>
              {file.previewText}
            </Text>
            {file.isPreviewTruncated ? (
              <Text style={[styles.previewTruncatedNote, { color: colors.foregroundMuted }]}>
                Preview truncated for large file.
              </Text>
            ) : null}
          </ScrollView>
        ) : (
          <View style={styles.previewEmptyState}>
            <Text style={[styles.previewEmptyText, { color: colors.foregroundMuted }]}>
              No text preview available.
            </Text>
          </View>
        )}
      </View>
    );
  };

  const renderFileRow = (file: QuickChatFileItem, index: number, length: number) => {
    const isSelected = activeFileId === file.id;
    const isCopied = copiedKey === file.id;

    return (
      <View key={file.id}>
        <Pressable
          accessibilityRole="button"
          onPress={() => selectFile(isSelected && !isSplitDesktop ? null : file.id)}
          style={({ pressed }) => [
            styles.fileRow,
            {
              backgroundColor: isSelected || pressed ? colors.surface1 : colors.surface0,
            },
          ]}
        >
          {isSelected ? <View style={[styles.selectedAccentBar, { backgroundColor: colors.foreground }]} /> : null}

          <Icon
            name={file.isBinary ? "File" : "FileText"}
            size={15}
            color={isSelected ? colors.foreground : colors.foregroundMuted}
          />

          <View style={styles.fileRowInfo}>
            <Text
              style={[
                styles.fileRowName,
                {
                  color: colors.foreground,
                  fontWeight: isSelected ? "600" : "500",
                },
              ]}
              numberOfLines={1}
            >
              {file.name}
            </Text>
            <Text style={[styles.fileRowPath, { color: colors.foregroundMuted }]} numberOfLines={1}>
              {file.relativePath}
            </Text>
          </View>

          <Text style={[styles.fileRowSize, styles.tabularText, { color: colors.foregroundMuted }]}>
            {formatBytes(file.sizeBytes)}
          </Text>

          <View style={styles.fileRowActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Preview ${file.name}`}
              onPress={() => selectFile(isSelected ? null : file.id)}
              hitSlop={4}
              style={({ pressed }) => [
                styles.tinyIconBtn,
                {
                  backgroundColor: isSelected || pressed ? colors.surface2 : "transparent",
                  borderColor: isSelected ? colors.border : "transparent",
                },
              ]}
            >
              <Icon
                name={isSelected ? "EyeOff" : "Eye"}
                size={13}
                color={isSelected ? colors.foreground : colors.foregroundMuted}
              />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Copy path for ${file.name}`}
              onPress={() => triggerCopy(file.id, file.fullPath, file)}
              hitSlop={4}
              style={({ pressed }) => [
                styles.tinyIconBtn,
                {
                  backgroundColor: pressed ? colors.surface2 : "transparent",
                  borderColor: "transparent",
                },
              ]}
            >
              <Icon
                name={isCopied ? "Check" : "Copy"}
                size={13}
                color={isCopied ? colors.foreground : colors.foregroundMuted}
              />
            </Pressable>

            {onDeleteFile ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Delete ${file.name}`}
                onPress={() => onDeleteFile(file.id)}
                hitSlop={4}
                style={({ pressed }) => [
                  styles.tinyIconBtn,
                  {
                    backgroundColor: pressed ? colors.surface2 : "transparent",
                    borderColor: "transparent",
                  },
                ]}
              >
                <Icon name="Trash2" size={13} color={colors.foregroundMuted} />
              </Pressable>
            ) : null}
          </View>
        </Pressable>

        {!isSplitDesktop && isSelected ? renderPreviewContent(file, true) : null}

        {index < length - 1 ? <Hairline color={colors.border} insetLeft={38} /> : null}
      </View>
    );
  };

  const showOutputs = categoryFilter === "all" || categoryFilter === "output";
  const showWork = categoryFilter === "all" || categoryFilter === "work";
  const visibleCount = (showOutputs ? outputFiles.length : 0) + (showWork ? workFiles.length : 0);

  return (
    <View onLayout={handleLayout} style={[styles.root, { backgroundColor: colors.surface0 }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: colors.border, backgroundColor: colors.surface0 }]}>
        <View style={styles.headerTitleGroup}>
          {onBack ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              onPress={onBack}
              hitSlop={6}
              style={({ pressed }) => [styles.backIconBtn, { opacity: pressed ? 0.6 : 1 }]}
            >
              <Icon name="ArrowLeft" size={16} color={colors.foreground} />
            </Pressable>
          ) : null}
          <View style={styles.headerTitleStack}>
            <Text style={[styles.pageTitle, { color: colors.foreground }]}>Files</Text>
            {conversationTitle ? (
              <Text style={[styles.headerSubtitle, { color: colors.foregroundMuted }]} numberOfLines={1}>
                {conversationTitle}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={styles.headerActions}>
          <Pressable
            accessibilityRole="button"
            onPress={() => onOpenFolder("root")}
            style={({ pressed }) => [
              styles.secondaryBtn,
              {
                borderColor: colors.border,
                backgroundColor: pressed ? colors.surface2 : colors.surface1,
              },
            ]}
          >
            <Icon name="FolderOpen" size={13} color={colors.foreground} />
            <Text style={[styles.secondaryBtnLabel, { color: colors.foreground }]}>Open folder</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            disabled={!managed || isCleaning || workFiles.length === 0}
            onPress={() => setCleanPromptOpen((prev) => !prev)}
            style={({ pressed }) => [
              styles.secondaryBtn,
              {
                borderColor: colors.border,
                backgroundColor: cleanPromptOpen || pressed ? colors.surface2 : colors.surface1,
                opacity: !managed || isCleaning || workFiles.length === 0 ? 0.4 : 1,
              },
            ]}
          >
            <Icon name="Trash2" size={13} color={colors.statusDanger} />
            <Text style={[styles.secondaryBtnLabel, { color: colors.statusDanger }]}>Clean</Text>
          </Pressable>
        </View>
      </View>

      {/* Clean Confirmation Bar */}
      {cleanPromptOpen ? (
        <View
          style={[
            styles.confirmBanner,
            {
              backgroundColor: colors.surface1,
              borderBottomColor: colors.border,
            },
          ]}
        >
          <View style={styles.confirmBannerLeft}>
            <Icon name="AlertTriangle" size={13} color={colors.statusDanger} />
            <Text style={[styles.confirmBannerText, { color: colors.foreground }]}>
              Delete the contents of work/? Outputs are kept.
            </Text>
          </View>
          <View style={styles.confirmBannerActions}>
            {workFiles.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                disabled={isCleaning}
                onPress={() => {
                  setCleanPromptOpen(false);
                  onClean("work");
                }}
                style={({ pressed }) => [
                  styles.microControlBtn,
                  {
                    backgroundColor: pressed ? colors.surface2 : colors.surface0,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Text style={[styles.microControlText, { color: colors.foreground }]}>
                  Work only ({workFiles.length})
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              accessibilityRole="button"
              onPress={() => setCleanPromptOpen(false)}
              style={styles.tinyGhostBtn}
            >
              <Text style={[styles.tinyGhostBtnText, { color: colors.foregroundMuted }]}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Filter & Path Summary Bar */}
      <View style={[styles.filesSubbar, { borderBottomColor: colors.border, backgroundColor: colors.surface0 }]}>
        <SegmentedControl
          options={FILES_FILTER_OPTIONS}
          value={categoryFilter}
          onChange={setCategoryFilter}
          colors={colors}
        />

        <View style={styles.filesStatsRight}>
          <Text style={[styles.filesSummaryText, styles.tabularText, { color: colors.foregroundMuted }]}>
            {files.length} {files.length === 1 ? "file" : "files"} · {formatBytes(totalBytes)}
          </Text>
          {workspacePath ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => triggerCopy("workspace", workspacePath)}
              style={({ pressed }) => [
                styles.microControlBtn,
                {
                  backgroundColor: pressed ? colors.surface2 : colors.surface1,
                  borderColor: colors.border,
                },
              ]}
            >
              <Icon name={copiedKey === "workspace" ? "Check" : "Copy"} size={11} color={colors.foregroundMuted} />
              <Text style={[styles.microControlText, { color: colors.foregroundMuted }]}>
                {copiedKey === "workspace" ? "Copied" : "Path"}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Main Content: Split View on Desktop, Single List + Inline Preview on Compact */}
      <View style={[styles.flexOne, isSplitDesktop && styles.splitRow]}>
        <ScrollView
          style={isSplitDesktop ? styles.splitLeftList : styles.flexOne}
          contentContainerStyle={styles.listContent}
        >
          {isLoading && files.length === 0 ? (
            <View style={styles.emptyState}>
              <Text style={[styles.emptyTitle, { color: colors.foregroundMuted }]}>Scanning workspace…</Text>
            </View>
          ) : visibleCount === 0 ? (
            <View style={styles.emptyState}>
              <Icon name="Folder" size={20} color={colors.foregroundMuted} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No files in this view</Text>
              <Text style={[styles.emptySubtitle, { color: colors.foregroundMuted }]}>
                Generated outputs and working artifacts from this chat appear here.
              </Text>
            </View>
          ) : (
            <>
              {showOutputs && outputFiles.length > 0 ? (
                <View style={styles.listSection}>
                  <SectionHeader
                    label="Outputs"
                    count={outputFiles.length}
                    colors={colors}
                    rightAccessory={
                      <Pressable accessibilityRole="button" onPress={() => onOpenFolder("output")} hitSlop={6}>
                        <Text style={[styles.sectionActionText, { color: colors.foregroundMuted }]}>Open</Text>
                      </Pressable>
                    }
                  />
                  {outputFiles.map((file, idx) => renderFileRow(file, idx, outputFiles.length))}
                </View>
              ) : null}

              {showWork && workFiles.length > 0 ? (
                <View style={styles.listSection}>
                  <SectionHeader
                    label="Work"
                    count={workFiles.length}
                    colors={colors}
                    rightAccessory={
                      <Pressable accessibilityRole="button" onPress={() => onOpenFolder("work")} hitSlop={6}>
                        <Text style={[styles.sectionActionText, { color: colors.foregroundMuted }]}>Open</Text>
                      </Pressable>
                    }
                  />
                  {workFiles.map((file, idx) => renderFileRow(file, idx, workFiles.length))}
                </View>
              ) : null}
            </>
          )}
        </ScrollView>

        {isSplitDesktop ? (
          <View
            style={[
              styles.splitRightPanel,
              {
                borderLeftColor: colors.border,
                backgroundColor: colors.surface1,
              },
            ]}
          >
            {activeFile ? (
              renderPreviewContent(activeFile, false)
            ) : (
              <View style={styles.previewEmptyState}>
                <Icon name="Eye" size={18} color={colors.foregroundMuted} />
                <Text style={[styles.previewEmptyText, { color: colors.foregroundMuted }]}>
                  Select a file to inspect its contents
                </Text>
              </View>
            )}
          </View>
        ) : null}
      </View>
    </View>
  );
}

/* ============================================================================
 * TransferView (Connect Quick Chat to Folder)
 * ========================================================================== */

const CONFLICT_MODES: ReadonlyArray<{
  value: TransferConflictResolution;
  label: string;
}> = [
  { value: "rename", label: "Rename" },

  { value: "skip", label: "Skip" },
];

export function TransferView({
  ready = true,
  theme,
  conversationTitle,
  targetFolderPath,
  targetOptions,
  contentOptions,
  previewText,
  truncation,
  files,
  archiveAfterTransfer,
  isConnecting = false,
  errorMessage,
  onTargetFolderChange,
  onBrowseTargetFolder,
  onContentOptionsChange,
  onToggleFile,
  onToggleAllFiles,
  onRenameFile,
  onConflictResolutionChange,
  onArchivePreferenceChange,
  onBack,
  onConnect,
}: TransferViewProps) {
  const colors = resolveColors(theme);
  const [containerWidth, setContainerWidth] = useState(840);

  const isWide = containerWidth >= 820;

  const handleLayout = (event: LayoutChangeEvent) => {
    const nextWidth = Math.round(event.nativeEvent.layout.width);
    if (nextWidth > 0 && nextWidth !== containerWidth) {
      setContainerWidth(nextWidth);
    }
  };

  const selectedFilesCount = useMemo(() => files.filter((f) => f.selected).length, [files]);

  const unresolvedConflictsCount = useMemo(() => files.filter((f) => isFileConflictUnresolved(f)).length, [files]);

  const canConnect =
    ready && targetFolderPath.trim().length > 0 && unresolvedConflictsCount === 0 && !isConnecting;

  const updateContentOption = (key: keyof TransferContentOptions, value: boolean) => {
    onContentOptionsChange({
      ...contentOptions,
      [key]: value,
    });
  };

  const handleSelectAllToggle = (next: boolean) => {
    if (onToggleAllFiles) {
      onToggleAllFiles(next);
      return;
    }
    for (const file of files) {
      if (file.selected !== next) {
        onToggleFile(file.id, next);
      }
    }
  };

  const renderPreviewPanel = () => (
    <View style={styles.transferSection}>
      <SectionHeader
        label="Transfer preview"
        colors={colors}
        rightAccessory={
          truncation?.includedChars !== undefined ? (
            <Text style={[styles.sectionMetaLabel, styles.tabularText, { color: colors.foregroundMuted }]}>
              {formatCompactCount(truncation.includedChars)} chars
            </Text>
          ) : null
        }
      />

      {truncation?.isTruncated ? (
        <View
          style={[
            styles.truncationBanner,
            {
              backgroundColor: colors.surface1,
              borderBottomColor: colors.border,
            },
          ]}
        >
          <Icon name="AlertTriangle" size={13} color={colors.statusDanger} />
          <View style={styles.truncationBannerBody}>
            <Text style={[styles.truncationTitle, { color: colors.foreground }]}>
              Context truncated to fit transfer limit
            </Text>
            <Text style={[styles.truncationDetails, styles.tabularText, { color: colors.foregroundMuted }]}>
              {[
                truncation.includedChars !== undefined && truncation.totalChars !== undefined
                  ? `${formatCompactCount(truncation.includedChars)} / ${formatCompactCount(
                      truncation.totalChars
                    )} chars`
                  : null,
                truncation.omittedMessages ? `${truncation.omittedMessages} messages omitted` : null,
                truncation.omittedToolOutputs ? `${truncation.omittedToolOutputs} tool outputs trimmed` : null,
                truncation.reason ?? null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          </View>
        </View>
      ) : null}

      <View
        style={[
          styles.transferPreviewReader,
          {
            backgroundColor: colors.surface1,
            borderColor: colors.border,
          },
        ]}
      >
        <ScrollView
          style={isWide ? styles.transferPreviewScrollWide : styles.transferPreviewScrollCompact}
          contentContainerStyle={styles.previewTextPad}
        >
          {previewText.trim().length > 0 ? (
            <Text selectable style={[styles.previewBodyText, { color: colors.foreground }]}>
              {previewText}
            </Text>
          ) : (
            <Text style={[styles.previewEmptyText, { color: colors.foregroundMuted }]}>
              Enable at least one context option to preview carried-over content.
            </Text>
          )}
        </ScrollView>
      </View>
    </View>
  );

  const renderConfigurationBody = () => (
    <>
      {/* Target Folder */}
      <View style={styles.transferSection}>
        <SectionHeader label="Target folder" colors={colors} />
        <View style={styles.transferFieldWrap}>
          <View style={styles.targetInputRow}>
            <View
              style={[
                styles.targetInputShell,
                {
                  backgroundColor: colors.surface1,
                  borderColor: colors.border,
                },
              ]}
            >
              <Icon name="Folder" size={14} color={colors.foregroundMuted} />
              <TextInput
                value={targetFolderPath}
                editable={false}
                placeholder="/path/to/project"
                placeholderTextColor={colors.foregroundMuted}
                style={[styles.searchInput, { color: colors.foreground }]}
              />
            </View>
            {onBrowseTargetFolder ? (
              <Pressable
                accessibilityRole="button"
                onPress={onBrowseTargetFolder}
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  {
                    borderColor: colors.border,
                    backgroundColor: pressed ? colors.surface2 : colors.surface1,
                  },
                ]}
              >
                <Icon name="FolderOpen" size={13} color={colors.foreground} />
                <Text style={[styles.secondaryBtnLabel, { color: colors.foreground }]}>Browse</Text>
              </Pressable>
            ) : null}
          </View>

          {targetOptions && targetOptions.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.targetOptionsRow}
            >
              {targetOptions.map((opt) => {
                const isSelected = targetFolderPath === opt.path;
                return (
                  <Pressable
                    key={opt.id}
                    accessibilityRole="button"
                    onPress={() => onTargetFolderChange(opt.path)}
                    style={({ pressed }) => [
                      styles.targetOptionChip,
                      {
                        backgroundColor: isSelected
                          ? colors.foreground
                          : pressed
                          ? colors.surface2
                          : colors.surface1,
                        borderColor: isSelected ? colors.foreground : colors.border,
                      },
                    ]}
                  >
                    <Icon name="Folder" size={11} color={isSelected ? colors.surface0 : colors.foregroundMuted} />
                    <Text
                      style={[
                        styles.targetOptionChipText,
                        {
                          color: isSelected ? colors.surface0 : colors.foreground,
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {opt.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}
        </View>
      </View>

      {/* Context Toggles */}
      <View style={styles.transferSection}>
        <SectionHeader label="Context to carry over" colors={colors} />
        <View style={styles.toggleList}>
          <ToggleOptionRow
            icon="MessageSquare"
            title="Messages"
            description="Include user prompts and assistant replies"
            value={contentOptions.includeMessages}
            onChange={(val) => updateContentOption("includeMessages", val)}
            colors={colors}
          />
          <Hairline color={colors.border} insetLeft={42} />
          <ToggleOptionRow
            icon="Wrench"
            title="Tool summaries"
            description="Carry concise summaries of tool invocations"
            value={contentOptions.includeToolSummaries}
            onChange={(val) => updateContentOption("includeToolSummaries", val)}
            colors={colors}
          />
          <Hairline color={colors.border} insetLeft={42} />
          <ToggleOptionRow
            icon="Terminal"
            title="Tool outputs"
            description="Include available results. Review for sensitive content."
            value={contentOptions.includeToolOutputs}
            onChange={(val) => updateContentOption("includeToolOutputs", val)}
            colors={colors}
          />
          <Hairline color={colors.border} insetLeft={42} />
          <ToggleOptionRow
            icon="Paperclip"
            title="Attach transcript"
            description="Save all selected history as a project text file"
            value={contentOptions.attachTranscript}
            onChange={(val) => updateContentOption("attachTranscript", val)}
            colors={colors}
          />
        </View>
      </View>

      {/* Files & Conflict Resolution */}
      <View style={styles.transferSection}>
        <SectionHeader
          label="Workspace files"
          count={files.length}
          colors={colors}
          rightAccessory={
            files.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => handleSelectAllToggle(selectedFilesCount < files.length)}
                hitSlop={6}
              >
                <Text style={[styles.sectionActionText, { color: colors.foregroundMuted }]}>
                  {selectedFilesCount < files.length ? "Select all" : "Deselect all"}
                </Text>
              </Pressable>
            ) : null
          }
        />

        {files.length === 0 ? (
          <View style={styles.inlineEmptyRow}>
            <Text style={[styles.inlineEmptyText, { color: colors.foregroundMuted }]}>
              No workspace files to copy.
            </Text>
          </View>
        ) : (
          files.map((file, idx) => {
            const resolution = file.conflictResolution ?? "rename";
            const showConflictControls = Boolean(
              file.selected && (file.hasConflict || file.renameTo !== undefined)
            );
            const invalidRename = showConflictControls && isFileConflictUnresolved(file);

            return (
              <View key={file.id}>
                <View style={styles.transferFileRow}>
                  <NativeCheckbox
                    checked={file.selected}
                    onToggle={() => onToggleFile(file.id, !file.selected)}
                    colors={colors}
                    accessibilityLabel={`Include ${file.name}`}
                  />

                  <View style={styles.transferFileInfo}>
                    <View style={styles.transferFileTitleRow}>
                      <Text
                        style={[
                          styles.fileRowName,
                          {
                            color: file.selected ? colors.foreground : colors.foregroundMuted,
                          },
                        ]}
                        numberOfLines={1}
                      >
                        {file.name}
                      </Text>
                      <Text
                        style={[
                          styles.categoryTag,
                          {
                            color: colors.foregroundMuted,
                            borderColor: colors.border,
                            backgroundColor: colors.surface1,
                          },
                        ]}
                      >
                        {file.category === "output" ? "Output" : "Work"}
                      </Text>
                      {showConflictControls ? (
                        <View style={styles.conflictBadge}>
                          <Icon name="AlertCircle" size={11} color={colors.statusDanger} />
                          <Text style={[styles.conflictBadgeText, { color: colors.statusDanger }]}>Exists</Text>
                        </View>
                      ) : null}
                    </View>

                    <Text
                      style={[styles.fileRowPath, styles.tabularText, { color: colors.foregroundMuted }]}
                      numberOfLines={1}
                    >
                      {file.relativePath} · {formatBytes(file.sizeBytes)}
                    </Text>

                    {showConflictControls ? (
                      <View
                        style={[
                          styles.conflictBox,
                          {
                            backgroundColor: colors.surface1,
                            borderColor: invalidRename ? colors.statusDanger : colors.border,
                          },
                        ]}
                      >
                        <View style={styles.conflictModeRow}>
                          {CONFLICT_MODES.map((mode) => {
                            const active = resolution === mode.value;
                            return (
                              <Pressable
                                key={mode.value}
                                accessibilityRole="button"
                                onPress={() => onConflictResolutionChange(file.id, mode.value)}
                                style={({ pressed }) => [
                                  styles.conflictModeBtn,
                                  {
                                    backgroundColor: active
                                      ? colors.foreground
                                      : pressed
                                      ? colors.surface2
                                      : colors.surface0,
                                    borderColor: active ? colors.foreground : colors.border,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.conflictModeLabel,
                                    {
                                      color: active ? colors.surface0 : colors.foreground,
                                    },
                                  ]}
                                >
                                  {mode.label}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>

                        {resolution === "rename" ? (
                          <View style={styles.conflictRenameWrap}>
                            <TextInput
                              value={file.renameTo ?? ""}
                              onChangeText={(val) => onRenameFile(file.id, val)}
                              placeholder={`New name (e.g. copy-${file.name})`}
                              placeholderTextColor={colors.foregroundMuted}
                              style={[
                                styles.conflictRenameInput,
                                {
                                  color: colors.foreground,
                                  backgroundColor: colors.surface0,
                                  borderColor: invalidRename ? colors.statusDanger : colors.border,
                                },
                              ]}
                            />
                            {invalidRename ? (
                              <Text style={[styles.conflictValidationText, { color: colors.statusDanger }]}>
                                Enter a different filename to avoid overwriting.
                              </Text>
                            ) : null}
                          </View>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                </View>

                {idx < files.length - 1 ? <Hairline color={colors.border} insetLeft={40} /> : null}
              </View>
            );
          })
        )}
      </View>

      {/* Archive Preference */}
      <View style={styles.transferSection}>
        <SectionHeader label="After connecting" colors={colors} />
        <ToggleOptionRow
          icon="Archive"
          title="Archive quick chat"
          description="Move this quick conversation to Archived once connected"
          value={archiveAfterTransfer}
          onChange={onArchivePreferenceChange}
          colors={colors}
        />
      </View>

      {!isWide ? renderPreviewPanel() : null}
    </>
  );

  return (
    <View onLayout={handleLayout} style={[styles.root, { backgroundColor: colors.surface0 }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: colors.border, backgroundColor: colors.surface0 }]}>
        <View style={styles.headerTitleGroup}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={onBack}
            hitSlop={6}
            style={({ pressed }) => [styles.backIconBtn, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Icon name="ArrowLeft" size={16} color={colors.foreground} />
          </Pressable>
          <View style={styles.headerTitleStack}>
            <Text style={[styles.pageTitle, { color: colors.foreground }]}>Connect to folder</Text>
            <Text style={[styles.headerSubtitle, { color: colors.foregroundMuted }]} numberOfLines={1}>
              {conversationTitle}
            </Text>
          </View>
        </View>
      </View>

      {errorMessage ? (
        <View
          style={[
            styles.errorBanner,
            {
              backgroundColor: colors.surface1,
              borderBottomColor: colors.border,
            },
          ]}
        >
          <Icon name="AlertCircle" size={14} color={colors.statusDanger} />
          <Text style={[styles.errorBannerText, { color: colors.statusDanger }]}>{errorMessage}</Text>
        </View>
      ) : null}

      {/* Responsive Body */}
      {isWide ? (
        <View style={[styles.flexOne, styles.splitRow]}>
          <ScrollView
            style={styles.transferLeftCol}
            contentContainerStyle={styles.transferScrollPad}
            keyboardShouldPersistTaps="handled"
          >
            {renderConfigurationBody()}
          </ScrollView>
          <View
            style={[
              styles.transferRightCol,
              {
                borderLeftColor: colors.border,
                backgroundColor: colors.surface0,
              },
            ]}
          >
            {renderPreviewPanel()}
          </View>
        </View>
      ) : (
        <ScrollView
          style={styles.flexOne}
          contentContainerStyle={styles.transferScrollPad}
          keyboardShouldPersistTaps="handled"
        >
          {renderConfigurationBody()}
        </ScrollView>
      )}

      {/* Pinned Footer: Back & Connect */}
      <View
        style={[
          styles.transferFooter,
          {
            borderTopColor: colors.border,
            backgroundColor: colors.surface0,
          },
        ]}
      >
        <View style={styles.transferFooterLeft}>
          <Pressable
            accessibilityRole="button"
            onPress={onBack}
            style={({ pressed }) => [
              styles.secondaryBtn,
              {
                borderColor: colors.border,
                backgroundColor: pressed ? colors.surface2 : colors.surface1,
              },
            ]}
          >
            <Text style={[styles.secondaryBtnLabel, { color: colors.foreground }]}>Back</Text>
          </Pressable>

          <Text
            style={[
              styles.footerStatusNote,
              styles.tabularText,
              {
                color: unresolvedConflictsCount > 0 ? colors.statusDanger : colors.foregroundMuted,
              },
            ]}
            numberOfLines={1}
          >
            {unresolvedConflictsCount > 0
              ? `${unresolvedConflictsCount} ${
                  unresolvedConflictsCount === 1 ? "conflict" : "conflicts"
                } to resolve`
              : targetFolderPath.trim().length === 0
              ? "Choose a target folder"
              : `${selectedFilesCount} ${selectedFilesCount === 1 ? "file" : "files"} selected`}
          </Text>
        </View>

        <Pressable
          accessibilityRole="button"
          disabled={!canConnect}
          onPress={onConnect}
          style={({ pressed }) => [
            styles.primaryBtn,
            {
              backgroundColor: colors.foreground,
              opacity: !canConnect ? 0.35 : pressed ? 0.85 : 1,
            },
          ]}
        >
          <Icon name="ArrowUpRight" size={14} color={colors.surface0} />
          <Text style={[styles.primaryBtnLabel, { color: colors.surface0 }]}>
            {isConnecting ? "Connecting…" : "Connect"}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

interface ToggleOptionRowProps {
  icon: string;
  title: string;
  description: string;
  value: boolean;
  onChange: (next: boolean) => void;
  colors: QuickChatThemeColors;
}

function ToggleOptionRow({ icon, title, description, value, onChange, colors }: ToggleOptionRowProps) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)}
      style={({ pressed }) => [
        styles.toggleOptionRow,
        { backgroundColor: pressed ? colors.surface1 : colors.surface0 },
      ]}
    >
      <View style={styles.toggleOptionIcon}>
        <Icon name={icon} size={14} color={colors.foregroundMuted} />
      </View>
      <View style={styles.toggleOptionCopy}>
        <Text style={[styles.toggleOptionTitle, { color: colors.foreground }]}>{title}</Text>
        <Text style={[styles.toggleOptionDesc, { color: colors.foregroundMuted }]} numberOfLines={2}>
          {description}
        </Text>
      </View>
      <NativeToggle value={value} onValueChange={onChange} colors={colors} accessibilityLabel={title} />
    </Pressable>
  );
}

/* ============================================================================
 * SidebarBadge
 * ========================================================================== */

export function SidebarBadge({
  theme,
  count,
  attentionCount = 0,
  maxCount = 99,
  variant = "default",
}: SidebarBadgeProps) {
  const colors = resolveColors(theme);
  const effectiveCount = Math.max(0, Math.floor(count));
  const hasAttention = variant === "attention" || attentionCount > 0;

  if (effectiveCount <= 0 && attentionCount <= 0) {
    return null;
  }

  const displayNumber = effectiveCount > 0 ? effectiveCount : attentionCount;
  const formatted = displayNumber > maxCount ? `${maxCount}+` : String(displayNumber);

  const badgeBg = hasAttention ? colors.statusDanger : variant === "muted" ? colors.surface1 : colors.surface2;

  const badgeInk = hasAttention
    ? colors.surface0
    : variant === "muted"
    ? colors.foregroundMuted
    : colors.foreground;

  const badgeBorder = hasAttention ? colors.statusDanger : colors.border;

  return (
    <View
      accessibilityRole="text"
      accessibilityLabel={`${displayNumber} ${hasAttention ? "needing attention" : "conversations"}`}
      style={[
        styles.sidebarBadge,
        {
          backgroundColor: badgeBg,
          borderColor: badgeBorder,
        },
      ]}
    >
      <Text style={[styles.sidebarBadgeText, styles.tabularText, { color: badgeInk }]} numberOfLines={1}>
        {formatted}
      </Text>
    </View>
  );
}

/* ============================================================================
 * Styles
 * ========================================================================== */

interface Styles {
  root: ViewStyle;
  flexOne: ViewStyle;
  hairline: ViewStyle;
  tabularText: TextStyle;

  /* Header */
  header: ViewStyle;
  headerTitleGroup: ViewStyle;
  headerTitleStack: ViewStyle;
  pageTitle: TextStyle;
  headerSubtitle: TextStyle;
  headerCount: TextStyle;
  headerActions: ViewStyle;
  backIconBtn: ViewStyle;

  /* Buttons */
  primaryBtn: ViewStyle;
  primaryBtnLabel: TextStyle;
  secondaryBtn: ViewStyle;
  secondaryBtnLabel: TextStyle;
  microControlBtn: ViewStyle;
  microControlText: TextStyle;
  tinyIconBtn: ViewStyle;
  tinyGhostBtn: ViewStyle;
  tinyGhostBtnText: TextStyle;
  tinyDangerBtn: ViewStyle;
  tinyDangerBtnText: TextStyle;

  /* Banners */
  confirmBanner: ViewStyle;
  confirmBannerLeft: ViewStyle;
  confirmBannerText: TextStyle;
  confirmBannerActions: ViewStyle;
  errorBanner: ViewStyle;
  errorBannerText: TextStyle;

  /* Toolbar & Filters */
  toolbar: ViewStyle;
  toolbarWide: ViewStyle;
  toolbarCompact: ViewStyle;
  searchField: ViewStyle;
  searchFieldWide: ViewStyle;
  searchInput: TextStyle;
  toolbarControls: ViewStyle;
  segmentedTrack: ViewStyle;
  segmentedItem: ViewStyle;
  segmentedLabel: TextStyle;
  filterBar: ViewStyle;
  filterTabsContent: ViewStyle;
  filterTab: ViewStyle;
  filterTabLabel: TextStyle;
  filterTabCount: TextStyle;
  tabDot: ViewStyle;
  viewControls: ViewStyle;
  sortDrawer: ViewStyle;
  sortDrawerLabel: TextStyle;
  sortDrawerOptions: ViewStyle;
  sortOptionPill: ViewStyle;
  sortOptionText: TextStyle;

  /* Sections & List */
  listContent: ViewStyle;
  listSection: ViewStyle;
  sectionHeader: ViewStyle;
  sectionHeaderLeft: ViewStyle;
  sectionHeaderLabel: TextStyle;
  sectionHeaderCount: TextStyle;
  sectionActionText: TextStyle;
  sectionMetaLabel: TextStyle;

  /* Conversation Row */
  convRow: ViewStyle;
  selectedAccentBar: ViewStyle;
  convRowMain: ViewStyle;
  convTopLine: ViewStyle;
  convTitleCluster: ViewStyle;
  statusLeadSlot: ViewStyle;
  statusDot: ViewStyle;
  statusInline: ViewStyle;
  statusInlineText: TextStyle;
  convTitle: TextStyle;
  convRightCluster: ViewStyle;
  convTime: TextStyle;
  moreBtn: ViewStyle;
  reorderGroup: ViewStyle;
  convMetaLine: ViewStyle;
  convMetaText: TextStyle;
  metaSep: TextStyle;
  metaInlineChip: ViewStyle;
  convPreviewSnippet: TextStyle;

  /* Inline Rename & Row Actions */
  renameRow: ViewStyle;
  renameInput: TextStyle;
  renameIconBtn: ViewStyle;
  rowActionTray: ViewStyle;
  rowActionChips: ViewStyle;
  actionChip: ViewStyle;
  actionChipLabel: TextStyle;
  inlinePicker: ViewStyle;
  inlinePickerHeader: ViewStyle;
  inlinePickerTitle: TextStyle;
  inlineUnlinkBtn: ViewStyle;
  inlineUnlinkText: TextStyle;
  inlinePickerRow: ViewStyle;
  inlinePickerRowLeft: ViewStyle;
  inlinePickerName: TextStyle;

  /* Empty States */
  emptyState: ViewStyle;
  emptyTitle: TextStyle;
  emptySubtitle: TextStyle;
  inlineEmptyRow: ViewStyle;
  inlineEmptyText: TextStyle;

  /* FilesView */
  filesSubbar: ViewStyle;
  filesStatsRight: ViewStyle;
  filesSummaryText: TextStyle;
  splitRow: ViewStyle;
  splitLeftList: ViewStyle;
  splitRightPanel: ViewStyle;
  fileRow: ViewStyle;
  fileRowInfo: ViewStyle;
  fileRowName: TextStyle;
  fileRowPath: TextStyle;
  fileRowSize: TextStyle;
  fileRowActions: ViewStyle;
  inlinePreviewBox: ViewStyle;
  splitPreviewPane: ViewStyle;
  previewHeader: ViewStyle;
  previewHeaderMeta: ViewStyle;
  previewFileName: TextStyle;
  previewFileSub: TextStyle;
  previewHeaderActions: ViewStyle;
  inlinePreviewScroll: ViewStyle;
  previewTextPad: ViewStyle;
  previewBodyText: TextStyle;
  previewTruncatedNote: TextStyle;
  previewEmptyState: ViewStyle;
  previewEmptyText: TextStyle;

  /* TransferView */
  transferLeftCol: ViewStyle;
  transferRightCol: ViewStyle;
  transferScrollPad: ViewStyle;
  transferSection: ViewStyle;
  transferFieldWrap: ViewStyle;
  targetInputRow: ViewStyle;
  targetInputShell: ViewStyle;
  targetOptionsRow: ViewStyle;
  targetOptionChip: ViewStyle;
  targetOptionChipText: TextStyle;
  toggleList: ViewStyle;
  toggleOptionRow: ViewStyle;
  toggleOptionIcon: ViewStyle;
  toggleOptionCopy: ViewStyle;
  toggleOptionTitle: TextStyle;
  toggleOptionDesc: TextStyle;
  toggleTrack: ViewStyle;
  toggleThumb: ViewStyle;
  checkboxBox: ViewStyle;
  transferFileRow: ViewStyle;
  transferFileInfo: ViewStyle;
  transferFileTitleRow: ViewStyle;
  categoryTag: TextStyle;
  conflictBadge: ViewStyle;
  conflictBadgeText: TextStyle;
  conflictBox: ViewStyle;
  conflictModeRow: ViewStyle;
  conflictModeBtn: ViewStyle;
  conflictModeLabel: TextStyle;
  conflictRenameWrap: ViewStyle;
  conflictRenameInput: TextStyle;
  conflictValidationText: TextStyle;
  truncationBanner: ViewStyle;
  truncationBannerBody: ViewStyle;
  truncationTitle: TextStyle;
  truncationDetails: TextStyle;
  transferPreviewReader: ViewStyle;
  transferPreviewScrollWide: ViewStyle;
  transferPreviewScrollCompact: ViewStyle;
  transferFooter: ViewStyle;
  transferFooterLeft: ViewStyle;
  footerStatusNote: TextStyle;

  /* SidebarBadge */
  sidebarBadge: ViewStyle;
  sidebarBadgeText: TextStyle;
}

const styles = StyleSheet.create<Styles>({
  root: {
    flex: 1,
  },
  flexOne: {
    flex: 1,
  },
  hairline: {
    height: StyleSheet.hairlineWidth,
  },
  tabularText: {
    fontVariant: ["tabular-nums"],
  },

  /* Header */
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  headerTitleGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  headerTitleStack: {
    flex: 1,
    minWidth: 0,
  },
  pageTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  headerSubtitle: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 1,
  },
  headerCount: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  backIconBtn: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: -6,
  },

  /* Buttons */
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    height: 30,
    paddingHorizontal: 11,
    borderRadius: 6,
  },
  primaryBtnLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "600",
  },
  secondaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    height: 30,
    paddingHorizontal: 10,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  secondaryBtnLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
  },
  microControlBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 24,
    paddingHorizontal: 8,
    borderRadius: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  microControlText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "500",
  },
  tinyIconBtn: {
    width: 24,
    height: 24,
    borderRadius: 5,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  tinyGhostBtn: {
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  tinyGhostBtnText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
  },
  tinyDangerBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 5,
  },
  tinyDangerBtnText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "600",
  },

  /* Banners */
  confirmBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  confirmBannerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
    minWidth: 160,
  },
  confirmBannerText: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "500",
    flexShrink: 1,
  },
  confirmBannerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  errorBannerText: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "500",
    flex: 1,
  },

  /* Toolbar & Filters */
  toolbar: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  toolbarWide: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  toolbarCompact: {
    flexDirection: "column",
  },
  searchField: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchFieldWide: {
    flex: 1,
    maxWidth: 420,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    paddingVertical: 0,
  },
  toolbarControls: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  segmentedTrack: {
    flexDirection: "row",
    alignItems: "center",
    padding: 2,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  segmentedItem: {
    maxWidth: 220,
    height: 26,
    paddingHorizontal: 9,
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "transparent",
    alignItems: "center",
    justifyContent: "center",
  },
  segmentedLabel: {
    fontSize: 12,
    lineHeight: 15,
  },
  filterBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingRight: 16,
  },
  filterTabsContent: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 16,
    paddingRight: 12,
    gap: 14,
  },
  filterTab: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingVertical: 9,
    borderBottomWidth: 1.5,
    borderBottomColor: "transparent",
  },
  filterTabLabel: {
    fontSize: 12,
    lineHeight: 16,
  },
  filterTabCount: {
    fontSize: 11,
    lineHeight: 14,
  },
  tabDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  viewControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingLeft: 8,
  },
  sortDrawer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  sortDrawerLabel: {
    fontSize: 10,
    lineHeight: 14,
    fontWeight: "600",
    letterSpacing: 0.7,
  },
  sortDrawerOptions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  sortOptionPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  sortOptionText: {
    fontSize: 11,
    lineHeight: 14,
  },

  /* Sections & List */
  listContent: {
    paddingBottom: 24,
  },
  listSection: {
    marginBottom: 4,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sectionHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  sectionHeaderLabel: {
    fontSize: 10,
    lineHeight: 14,
    fontWeight: "600",
    letterSpacing: 0.8,
  },
  sectionHeaderCount: {
    fontSize: 10,
    lineHeight: 14,
    fontWeight: "500",
  },
  sectionActionText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "500",
  },
  sectionMetaLabel: {
    fontSize: 11,
    lineHeight: 14,
  },

  /* Conversation Row */
  convRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 16,
    paddingRight: 12,
    paddingVertical: 9,
    position: "relative",
  },
  selectedAccentBar: {
    position: "absolute",
    left: 0,
    top: 4,
    bottom: 4,
    width: 2,
  },
  convRowMain: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  convTopLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  convTitleCluster: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    flex: 1,
    minWidth: 0,
  },
  statusLeadSlot: {
    width: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusInline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  statusInlineText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "600",
  },
  convTitle: {
    fontSize: 13.5,
    lineHeight: 19,
    flexShrink: 1,
  },
  convRightCluster: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  convTime: {
    fontSize: 11,
    lineHeight: 15,
  },
  moreBtn: {
    width: 24,
    height: 24,
    borderRadius: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  reorderGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  convMetaLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingLeft: 21,
  },
  convMetaText: {
    fontSize: 11.5,
    lineHeight: 15,
    flexShrink: 1,
  },
  metaSep: {
    fontSize: 11,
    lineHeight: 15,
  },
  metaInlineChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    flexShrink: 1,
  },
  convPreviewSnippet: {
    fontSize: 11.5,
    lineHeight: 15,
    flex: 1,
  },

  /* Inline Rename & Row Actions */
  renameRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  renameInput: {
    flex: 1,
    height: 28,
    paddingHorizontal: 8,
    borderRadius: 5,
    borderWidth: 1,
    fontSize: 13,
    lineHeight: 18,
    paddingVertical: 0,
  },
  renameIconBtn: {
    width: 26,
    height: 26,
    borderRadius: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  rowActionTray: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  rowActionChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  actionChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 26,
    paddingHorizontal: 9,
    borderRadius: 5,
    borderWidth: StyleSheet.hairlineWidth,
  },
  actionChipLabel: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: "500",
  },
  inlinePicker: {
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  inlinePickerHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  inlinePickerTitle: {
    fontSize: 10,
    lineHeight: 13,
    fontWeight: "600",
    letterSpacing: 0.7,
  },
  inlineUnlinkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  inlineUnlinkText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "500",
  },
  inlinePickerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  inlinePickerRowLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    flex: 1,
    minWidth: 0,
  },
  inlinePickerName: {
    fontSize: 12.5,
    lineHeight: 16,
    flex: 1,
  },

  /* Empty States */
  emptyState: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    paddingVertical: 48,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "600",
    textAlign: "center",
  },
  emptySubtitle: {
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
    maxWidth: 320,
  },
  inlineEmptyRow: {
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  inlineEmptyText: {
    fontSize: 12.5,
    lineHeight: 17,
  },

  /* FilesView */
  filesSubbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  filesStatsRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  filesSummaryText: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  splitRow: {
    flexDirection: "row",
  },
  splitLeftList: {
    flex: 11,
  },
  splitRightPanel: {
    flex: 9,
    borderLeftWidth: StyleSheet.hairlineWidth,
  },
  fileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingLeft: 16,
    paddingRight: 12,
    paddingVertical: 9,
    position: "relative",
  },
  fileRowInfo: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  fileRowName: {
    fontSize: 13,
    lineHeight: 18,
  },
  fileRowPath: {
    fontSize: 11,
    lineHeight: 15,
  },
  fileRowSize: {
    fontSize: 11,
    lineHeight: 15,
  },
  fileRowActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  inlinePreviewBox: {
    marginHorizontal: 16,
    marginBottom: 10,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  splitPreviewPane: {
    flex: 1,
  },
  previewHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  previewHeaderMeta: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  previewFileName: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: "600",
  },
  previewFileSub: {
    fontSize: 11,
    lineHeight: 14,
  },
  previewHeaderActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  inlinePreviewScroll: {
    maxHeight: 220,
  },
  previewTextPad: {
    padding: 12,
    gap: 8,
  },
  previewBodyText: {
    fontSize: 12,
    lineHeight: 18,
  },
  previewTruncatedNote: {
    fontSize: 11,
    lineHeight: 15,
    fontStyle: "italic",
  },
  previewEmptyState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 8,
  },
  previewEmptyText: {
    fontSize: 12,
    lineHeight: 17,
    textAlign: "center",
  },

  /* TransferView */
  transferLeftCol: {
    flex: 11,
  },
  transferRightCol: {
    flex: 9,
    borderLeftWidth: StyleSheet.hairlineWidth,
  },
  transferScrollPad: {
    paddingBottom: 24,
  },
  transferSection: {
    marginBottom: 6,
  },
  transferFieldWrap: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 6,
    gap: 8,
  },
  targetInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  targetInputShell: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  targetOptionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  targetOptionChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 24,
    paddingHorizontal: 8,
    borderRadius: 5,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: 180,
  },
  targetOptionChipText: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: "500",
  },
  toggleList: {
    paddingVertical: 2,
  },
  toggleOptionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  toggleOptionIcon: {
    width: 18,
    alignItems: "center",
  },
  toggleOptionCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  toggleOptionTitle: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: "500",
  },
  toggleOptionDesc: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  toggleTrack: {
    width: 34,
    height: 20,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 2,
    flexDirection: "row",
    alignItems: "center",
  },
  toggleThumb: {
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  checkboxBox: {
    width: 16,
    height: 16,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  transferFileRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  transferFileInfo: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  transferFileTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  categoryTag: {
    fontSize: 10,
    lineHeight: 14,
    fontWeight: "500",
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  conflictBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  conflictBadgeText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "600",
  },
  conflictBox: {
    marginTop: 6,
    padding: 8,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  conflictModeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  conflictModeBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  conflictModeLabel: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "500",
  },
  conflictRenameWrap: {
    gap: 4,
  },
  conflictRenameInput: {
    height: 28,
    paddingHorizontal: 8,
    borderRadius: 5,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 12,
    lineHeight: 16,
    paddingVertical: 0,
  },
  conflictValidationText: {
    fontSize: 11,
    lineHeight: 14,
  },
  truncationBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  truncationBannerBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  truncationTitle: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "600",
  },
  truncationDetails: {
    fontSize: 11,
    lineHeight: 15,
  },
  transferPreviewReader: {
    marginHorizontal: 16,
    marginTop: 10,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  transferPreviewScrollWide: {
    maxHeight: 520,
  },
  transferPreviewScrollCompact: {
    maxHeight: 220,
  },
  transferFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  transferFooterLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  footerStatusNote: {
    fontSize: 12,
    lineHeight: 16,
    flexShrink: 1,
  },

  /* SidebarBadge */
  sidebarBadge: {
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  sidebarBadgeText: {
    fontSize: 10.5,
    lineHeight: 13,
    fontWeight: "600",
  },
});
