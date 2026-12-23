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
import type { Summary } from "../shared/rpc";
import { reconnectSummary, reuseNotice } from "./reconnect";
import { transferNotes } from "./transfer-notes";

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

export type ConversationStatus = "active" | "attention" | "done" | "archived";
export type ConversationFilter = "all" | ConversationStatus;
export type ConversationSort = "activity" | "prompt" | "created";

export interface ConversationItem {
  match?: import("../shared/history/contracts").AgentMatch;
  linked?: boolean;
  id: string;
  title: string;
  workspaceTitle?: string;
  provider: string;
  status: ConversationStatus;
  pinned?: boolean;
  pinOrder?: number;
  lastActivityAt: string | number;
  lastPromptAt?: string | number;
  createdAt: string | number;
  fileCount?: number;
  unreadCount?: number;
}

export interface CenterProps {
  tabs: React.ReactNode;
  /** Host-defined compact layout, shared with the Sessions page. */
  compact?: boolean;
  /** Measured panel frame shared with the Sessions page so switching tabs never jumps. */
  frame?: import("./content-layout").ContentFrameMetrics;
  position: import("./conversation-navigation").ListPosition;
  relevance: boolean;
  searchOrder: React.ReactNode;
  searching: boolean;
  searchNotice?: string;
  onSubmitSearch: () => void;
  pinsFirst?: boolean;
  theme?: QuickChatTheme;
  conversations: ConversationItem[];
  selectedConversationId?: string | null;
  filter: ConversationFilter;
  sort: ConversationSort;
  searchQuery: string;
  emptyWorkspaceCount?: number;
  isLoading?: boolean;
  isCleaningUp?: boolean;
  /** Optional server-computed counts per filter when `conversations` is pre-filtered. */
  filterCounts?: Partial<Record<ConversationFilter, number>>;
  /** Set true if `conversations` is already filtered and sorted by the host. */
  disableClientFiltering?: boolean;

  onFilterChange: (filter: ConversationFilter) => void;
  onSortChange: (sort: ConversationSort) => void;
  onSearchChange: (query: string) => void;
  onCreateNew: () => void;
  onSelectConversation: (conversationId: string) => void;
  onTogglePin: (conversationId: string, nextPinned: boolean) => void;
  onReorderPinned: (orderedConversationIds: string[]) => void;
  onRenameConversation: (conversationId: string, nextTitle: string) => void;
  onArchiveConversation: (conversationId: string) => void;
  onRestoreConversation: (conversationId: string) => void;
  onMenuOpen: (conversationId: string) => void;
  onLinkProject: (conversationId: string) => void;
  onOpenFiles: (conversationId: string) => void;
  onConnectConversation: (conversationId: string, reconnect?: boolean) => void;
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
  preview: Summary | null;
  files: TransferFileSelection[];
  archiveAfterTransfer: boolean;
  reconnect?: boolean;
  reused?: Summary["reused"];
  isConnecting?: boolean;
  errorMessage?: string | null;
  onRetry: () => void;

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

/* ============================================================================
 * Pure Formatting & Grouping Utilities
 * ========================================================================== */

function resolveColors(theme?: QuickChatTheme): QuickChatThemeColors {
  return theme?.colors ?? DEFAULT_COLORS;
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
  preview,
  files,
  archiveAfterTransfer,
  reconnect = false,
  reused = null,
  isConnecting = false,
  errorMessage,
  onRetry,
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
  const previewText = preview?.text ?? (errorMessage ? "Preview unavailable." : "Preparing preview…");
  const notes = preview && transferNotes(preview);
  const reuse = reused ? reuseNotice(reused) : null;
  const confirm = reconnect ? reconnectSummary(targetFolderPath, archiveAfterTransfer) : null;

  const unresolvedConflictsCount = useMemo(() => files.filter((f) => isFileConflictUnresolved(f)).length, [files]);

  const canConnect =
    ready &&
    targetFolderPath.trim().length > 0 &&
    (reused ? !reused.archived : unresolvedConflictsCount === 0) &&
    !isConnecting;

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

  const renderPreviewPanel = () => {
    if (reuse) {
      return (
        <View style={styles.transferSection}>
          <SectionHeader label="Existing project chat" colors={colors} />
          <View style={styles.transferFieldWrap}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "flex-start",
                gap: 8,
                padding: 12,
                borderRadius: 8,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: reused?.archived ? colors.statusDanger : colors.border,
                backgroundColor: colors.surface1,
              }}
            >
              <Icon
                name={reused?.archived ? "AlertCircle" : "Info"}
                size={14}
                color={reused?.archived ? colors.statusDanger : colors.foregroundMuted}
              />
              <Text
                style={{
                  flex: 1,
                  fontSize: 12,
                  lineHeight: 17,
                  color: reused?.archived ? colors.statusDanger : colors.foregroundMuted,
                }}
              >
                No new preview will be sent. Reconnecting reuses the linked project chat; your selected history and
                files are ignored.
              </Text>
            </View>
          </View>
        </View>
      );
    }
    return (
      <View style={styles.transferSection}>
        <SectionHeader
          label="Transfer preview"
          colors={colors}
          rightAccessory={
            preview ? (
              <Text style={[styles.sectionMetaLabel, styles.tabularText, { color: colors.foregroundMuted }]}>
                {formatCompactCount(preview.text.length)}
                {preview.truncated ? ` of ${formatCompactCount(preview.length)}` : ""} chars
              </Text>
            ) : null
          }
        />

        {notes?.limit ? (
          <View
            style={[
              styles.truncationBanner,
              {
                backgroundColor: colors.surface1,
                borderBottomColor: colors.border,
              },
            ]}
          >
            <Icon name="Info" size={14} color={colors.foregroundMuted} />
            <Text style={[styles.truncationDetails, { color: colors.foregroundMuted }]}>
              {notes.limit}
            </Text>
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
  };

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

      {confirm ? (
        <View style={styles.transferSection}>
          <SectionHeader label="Confirm reconnect" colors={colors} />
          <View style={styles.transferFieldWrap}>
            <View
              style={{
                borderRadius: 8,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: colors.border,
                backgroundColor: colors.surface1,
                padding: 12,
                gap: 8,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
                <Icon name="Folder" size={14} color={colors.foregroundMuted} />
                <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                  <Text style={{ fontSize: 11, fontWeight: "600", color: colors.foregroundMuted }}>Target</Text>
                  <Text selectable style={{ fontSize: 13, lineHeight: 18, color: colors.foreground }}>
                    {confirm.target}
                  </Text>
                </View>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Icon name="Archive" size={14} color={colors.foregroundMuted} />
                <Text style={{ flex: 1, fontSize: 12, lineHeight: 17, color: colors.foreground }}>
                  {confirm.outcome}
                </Text>
              </View>
            </View>
          </View>
        </View>
      ) : null}

      {reuse ? (
        <View style={styles.transferSection}>
          <View style={styles.transferFieldWrap}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "flex-start",
                gap: 8,
                padding: 12,
                borderRadius: 8,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: reuse.tone === "warning" ? colors.statusDanger : colors.border,
                backgroundColor: colors.surface1,
              }}
            >
              <Icon
                name={reuse.tone === "warning" ? "AlertCircle" : "Info"}
                size={14}
                color={reuse.tone === "warning" ? colors.statusDanger : colors.foregroundMuted}
              />
              <Text
                style={{
                  flex: 1,
                  fontSize: 12,
                  lineHeight: 17,
                  color: reuse.tone === "warning" ? colors.statusDanger : colors.foreground,
                }}
              >
                {reuse.message}
              </Text>
            </View>
          </View>
        </View>
      ) : null}

      {reconnect ? (
        <View style={styles.transferSection}>
          <SectionHeader label="After reconnecting" colors={colors} />
          <ToggleOptionRow
            icon="Archive"
            title="Archive quick chat"
            description="Move this quick conversation to Archived after reconnecting"
            value={archiveAfterTransfer}
            onChange={onArchivePreferenceChange}
            colors={colors}
          />
        </View>
      ) : null}

      {!reuse ? (
        <>
      {/* Context Toggles */}
      <View style={styles.transferSection}>
        <SectionHeader label="Context to carry over" colors={colors} />
        <View style={styles.toggleList}>
          <ToggleOptionRow
            icon="MessageSquare"
            title="Messages"
            description="Include your messages and the assistant’s replies"
            value={contentOptions.includeMessages}
            onChange={(val) => updateContentOption("includeMessages", val)}
            colors={colors}
          />
          <Hairline color={colors.border} insetLeft={42} />
          <ToggleOptionRow
            icon="Wrench"
            title="Tool summaries"
            description="List actions such as files read and commands run"
            value={contentOptions.includeToolSummaries}
            onChange={(val) => updateContentOption("includeToolSummaries", val)}
            colors={colors}
          />
          <Hairline color={colors.border} insetLeft={42} />
          <ToggleOptionRow
            icon="Terminal"
            title="Tool outputs"
            description="Include results and logs. Check for sensitive data."
            detail={notes?.outputs}
            value={contentOptions.includeToolOutputs}
            onChange={(val) => updateContentOption("includeToolOutputs", val)}
            colors={colors}
          />
          <Hairline color={colors.border} insetLeft={42} />
          <ToggleOptionRow
            icon="Paperclip"
            title="Attach transcript"
            description="Save the selected history as a text file in the project"
            detail={notes?.transcript}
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
                      {file.hasConflict ? (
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
        </>
      ) : null}

      {/* Archive Preference */}
      {!reconnect ? (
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
      ) : null}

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
            <Text style={[styles.pageTitle, { color: colors.foreground }]}>
              {reconnect ? "Reconnect to project" : "Connect to project"}
            </Text>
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
          <Pressable accessibilityRole="button" onPress={onRetry} hitSlop={6}>
            <Text style={[styles.secondaryBtnLabel, { color: colors.foreground }]}>Retry</Text>
          </Pressable>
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
                color:
                  (!reused && unresolvedConflictsCount > 0) || reused?.archived
                    ? colors.statusDanger
                    : colors.foregroundMuted,
              },
            ]}
            numberOfLines={1}
          >
            {!reused && unresolvedConflictsCount > 0
              ? `${unresolvedConflictsCount} ${
                  unresolvedConflictsCount === 1 ? "conflict" : "conflicts"
                } to resolve`
              : targetFolderPath.trim().length === 0
              ? "Choose a target folder"
              : reused?.archived
              ? "Restore the existing project chat first"
              : reused
              ? "Existing project chat reused; nothing new will be sent"
              : reconnect
              ? archiveAfterTransfer
                ? "Target confirmed · archive quick chat"
                : "Target confirmed · keep quick chat"
              : notes?.files}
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
            {isConnecting
              ? reconnect
                ? "Reconnecting…"
                : "Connecting…"
              : reconnect
              ? "Confirm reconnect"
              : "Connect"}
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
  detail?: string;
  value: boolean;
  onChange: (next: boolean) => void;
  colors: QuickChatThemeColors;
}

function ToggleOptionRow({ icon, title, description, detail, value, onChange, colors }: ToggleOptionRowProps) {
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
        <Text style={[styles.toggleOptionDesc, { color: colors.foregroundMuted }]}>
          {description}
        </Text>
        {detail ? <Text style={[styles.toggleOptionDesc, { color: colors.foregroundMuted }]}>{detail}</Text> : null}
      </View>
      <NativeToggle value={value} onValueChange={onChange} colors={colors} accessibilityLabel={title} />
    </Pressable>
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

  /* Banners */
  confirmBanner: ViewStyle;
  confirmBannerLeft: ViewStyle;
  confirmBannerText: TextStyle;
  confirmBannerActions: ViewStyle;
  errorBanner: ViewStyle;
  errorBannerText: TextStyle;
  searchInput: TextStyle;
  segmentedTrack: ViewStyle;
  segmentedItem: ViewStyle;
  segmentedLabel: TextStyle;

  /* Sections & List */
  listContent: ViewStyle;
  listSection: ViewStyle;
  sectionHeader: ViewStyle;
  sectionHeaderLeft: ViewStyle;
  sectionHeaderLabel: TextStyle;
  sectionHeaderCount: TextStyle;
  sectionActionText: TextStyle;
  sectionMetaLabel: TextStyle;
  selectedAccentBar: ViewStyle;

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
  truncationDetails: TextStyle;
  transferPreviewReader: ViewStyle;
  transferPreviewScrollWide: ViewStyle;
  transferPreviewScrollCompact: ViewStyle;
  transferFooter: ViewStyle;
  transferFooterLeft: ViewStyle;
  footerStatusNote: TextStyle;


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
  searchInput: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    paddingVertical: 0,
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
  selectedAccentBar: {
    position: "absolute",
    left: 0,
    top: 4,
    bottom: 4,
    width: 2,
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
  truncationDetails: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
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
});
