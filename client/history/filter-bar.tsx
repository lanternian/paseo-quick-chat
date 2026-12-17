import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, TextInput } from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import {
  ARCHIVED_MODES,
  ARCHIVED_MODE_LABELS,
  type ArchivedMode,
  type HistoryFilters,
  PERIOD_MODES,
  PERIOD_MODE_LABELS,
  type PeriodMode,
} from "../../shared/history/model";
import { ContentFrame } from "../content-frame";
import {
  FILTER_ROW_HEIGHT,
  HEADER_GAP,
  SEARCH_ROW_PADDING_HORIZONTAL,
  SEARCH_ROW_RADIUS,
  type ContentFrameMetrics,
} from "../content-layout";
import { Dropdown, type DropdownOption } from "./dropdown";

/**
 * Search box and collapsible filter tray: archived state, provider, project, label, and period. Active filters stay visible via a
 * count badge and one-click reset button even when the tray is collapsed.
 */
export interface FilterBarProps {
  filters: HistoryFilters;
  onChange(next: HistoryFilters): void;
  /** Reset all non-query filters back to their defaults. */
  onResetFilters(): void;
  /** Enter in the search box: run the transcript search now. */
  onSubmit(): void;
  providers: readonly DropdownOption[];
  projects: readonly DropdownOption[];
  selectedProjectKeys: ReadonlySet<string>;
  onToggleProject(key: string): void;
  onClearProjects(): void;
  labels: readonly DropdownOption[];
  /** Controlled open state of the filter tray so it persists across navigation. */
  open: boolean;
  onToggleOpen(): void;
  /** A transcript search is pending or running. */
  searching: boolean;
  /** Message from the last transcript search, shown under the bar. */
  searchError: string | null;
  /** One line describing the last transcript search, shown under the bar. */
  searchNote: string | null;
  /** State of the search index on this host, shown under the bar in ranked mode. */
  indexNote: string | null;
  theme: PluginTheme;
  frame: ContentFrameMetrics;
}

function toggled<Value>(set: ReadonlySet<Value>, value: Value): Set<Value> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

/** `Claude` for one choice, `2 selected` for more, null for none. */
function summarize(selected: ReadonlySet<string>, labelOf: (id: string) => string): string | null {
  if (selected.size === 0) return null;
  if (selected.size === 1) return labelOf([...selected][0] ?? "");
  return `${selected.size} selected`;
}

export function FilterBar({
  filters,
  onChange,
  onResetFilters,
  onSubmit,
  providers,
  projects,
  selectedProjectKeys,
  onToggleProject,
  onClearProjects,
  labels,
  open,
  onToggleOpen,
  searching,
  searchError,
  searchNote,
  indexNote,
  theme,
  frame,
}: FilterBarProps) {
  const compact = frame.compact;
  const styles = useMemo(() => createStyles(theme, frame), [theme, frame]);
  const [filterHover, setFilterHover] = useState(false);
  const [resetHover, setResetHover] = useState(false);

  const activeCount = [
    filters.archived !== "all",
    filters.period !== "all",
    filters.providers.size > 0,
    selectedProjectKeys.size > 0,
    filters.labels.size > 0,
  ].filter(Boolean).length;

  const providerNames = useMemo(
    () => new Map(providers.map((option) => [option.id, option.label])),
    [providers],
  );
  const projectNames = useMemo(
    () => new Map(projects.map((option) => [option.id, option.label])),
    [projects],
  );
  const labelNames = useMemo(() => new Map(labels.map((option) => [option.id, option.label])), [labels]);
  const archivedOptions = useMemo(
    () => ARCHIVED_MODES.map((mode: ArchivedMode) => ({ id: mode, label: ARCHIVED_MODE_LABELS[mode] })),
    [],
  );
  const periodOptions = useMemo(
    () => PERIOD_MODES.map((mode: PeriodMode) => ({ id: mode, label: PERIOD_MODE_LABELS[mode] })),
    [],
  );
  const archivedSelected = useMemo(() => new Set([filters.archived]), [filters.archived]);
  const periodSelected = useMemo(() => new Set([filters.period]), [filters.period]);

  const showIndexNote = Boolean(indexNote && (open || !indexNote.endsWith(" indexed")));

  return (
    <View style={styles.bar}>
      <ContentFrame frame={frame} style={styles.barFrame} innerStyle={styles.barContent}>
        <View style={styles.searchRow}>
          <Icon name="Search" size={14} color={theme.colors.foregroundMuted} />
          <TextInput
            accessibilityLabel="Search conversation titles and messages"
            placeholder={compact ? "Search history…" : "Search conversations, messages, and projects…"}
            placeholderTextColor={theme.colors.foregroundMuted}
            maxLength={500}
            value={filters.query}
            onChangeText={(query) => onChange({ ...filters, query })}
            onSubmitEditing={onSubmit}
            blurOnSubmit={false}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            style={styles.searchInput}
          />
          {searching ? (
            <ActivityIndicator size="small" color={theme.colors.foregroundMuted} />
          ) : null}
          {filters.query.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={6}
              onPress={() => onChange({ ...filters, query: "" })}
              style={styles.clear}
            >
              <Icon name="X" size={14} color={theme.colors.foregroundMuted} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.actionsRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={activeCount > 0 ? `Filters, ${activeCount} active` : "Filters"}
            accessibilityState={{ expanded: open }}
            onHoverIn={() => setFilterHover(true)}
            onHoverOut={() => setFilterHover(false)}
            onPress={onToggleOpen}
            style={({ pressed }) => [
              styles.filterButton,
              open ? styles.filterButtonOpen : null,
              activeCount > 0 ? styles.filterButtonActive : null,
              filterHover ? styles.filterButtonHovered : null,
              pressed ? styles.pressed : null,
            ]}
          >
            <Icon
              name="SlidersHorizontal"
              size={13}
              color={activeCount > 0 || open ? theme.colors.foreground : theme.colors.foregroundMuted}
            />
            {!compact ? (
              <Text
                style={[
                  styles.filterButtonText,
                  activeCount > 0 || open ? styles.filterButtonTextActive : null,
                ]}
                numberOfLines={1}
              >
                Filters
              </Text>
            ) : null}
            {activeCount > 0 ? (
              <View style={styles.countPill}>
                <Text style={styles.countPillText}>{activeCount}</Text>
              </View>
            ) : null}
            <Icon
              name={open ? "ChevronUp" : "ChevronDown"}
              size={12}
              color={theme.colors.foregroundMuted}
            />
          </Pressable>

          {activeCount > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Reset filters"
              onHoverIn={() => setResetHover(true)}
              onHoverOut={() => setResetHover(false)}
              onPress={onResetFilters}
              style={({ pressed }) => [
                styles.resetButton,
                resetHover ? styles.filterButtonHovered : null,
                pressed ? styles.pressed : null,
              ]}
            >
              <Icon name="RotateCcw" size={12} color={theme.colors.foregroundMuted} />
              {!compact ? (
                <Text style={styles.resetButtonText} numberOfLines={1}>
                  Reset
                </Text>
              ) : null}
            </Pressable>
          ) : null}
        </View>

        {open ? (
          <View style={styles.selectors}>
            <Dropdown
              label="Archived"
              icon="Archive"
              summary={filters.archived === "all" ? null : ARCHIVED_MODE_LABELS[filters.archived]}
              options={archivedOptions}
              selected={archivedSelected}
              multi={false}
              onToggle={(id) => onChange({ ...filters, archived: id as ArchivedMode })}
              theme={theme}
              compact={compact}
            />
            <Dropdown
              label="Provider"
              icon="Bot"
              summary={summarize(filters.providers, (id) => providerNames.get(id) ?? id)}
              options={providers}
              selected={filters.providers}
              multi
              onToggle={(id) => onChange({ ...filters, providers: toggled(filters.providers, id) })}
              onClear={() => onChange({ ...filters, providers: new Set() })}
              theme={theme}
              compact={compact}
            />
            <Dropdown
              label="Project"
              icon="FolderGit2"
              summary={summarize(selectedProjectKeys, (id) => projectNames.get(id) ?? id)}
              options={projects}
              selected={selectedProjectKeys}
              multi
              onToggle={onToggleProject}
              onClear={onClearProjects}
              theme={theme}
              compact={compact}
            />
            <Dropdown
              label="Label"
              icon="Tag"
              summary={summarize(filters.labels, (id) => labelNames.get(id) ?? id)}
              options={labels}
              selected={filters.labels}
              multi
              onToggle={(id) => onChange({ ...filters, labels: toggled(filters.labels, id) })}
              onClear={() => onChange({ ...filters, labels: new Set() })}
              theme={theme}
              compact={compact}
            />
            <Dropdown
              label="Period"
              icon="CalendarClock"
              summary={filters.period === "all" ? null : PERIOD_MODE_LABELS[filters.period]}
              options={periodOptions}
              selected={periodSelected}
              multi={false}
              onToggle={(id) => onChange({ ...filters, period: id as PeriodMode })}
              theme={theme}
              compact={compact}
            />
          </View>
        ) : null}

        {searchError ? (
          <Text style={styles.error} numberOfLines={2}>
            {searchError}
          </Text>
        ) : searchNote ? (
          <Text style={styles.note} numberOfLines={1}>
            {searchNote}
          </Text>
        ) : null}
        {showIndexNote ? (
          <Text style={styles.note} numberOfLines={1}>
            {indexNote}
          </Text>
        ) : null}
      </ContentFrame>
    </View>
  );
}

function createStyles(theme: PluginTheme, frame: ContentFrameMetrics) {
  const compact = frame.compact;
  return StyleSheet.create({
    bar: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.colors.border,
    },
    barFrame: {
      paddingBottom: HEADER_GAP,
    },
    barContent: {
      gap: HEADER_GAP,
    },
    searchRow: {
      width: "100%",
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      height: frame.searchHeight,
      paddingHorizontal: SEARCH_ROW_PADDING_HORIZONTAL,
      borderRadius: SEARCH_ROW_RADIUS,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface1,
    },
    actionsRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      height: FILTER_ROW_HEIGHT,
    },
    searchInput: {
      flex: 1,
      color: theme.colors.foreground,
      fontSize: 13,
      paddingVertical: 6,
      minWidth: 0,
    },
    clear: { width: 24, height: 24, alignItems: "center", justifyContent: "center" },

    filterButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      height: FILTER_ROW_HEIGHT,
      paddingHorizontal: compact ? 10 : 11,
      borderRadius: 9,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface1,
    },
    filterButtonOpen: {
      backgroundColor: theme.colors.surface2,
    },
    filterButtonActive: {
      borderColor: theme.colors.accent,
    },
    filterButtonHovered: {
      backgroundColor: theme.colors.surface2,
    },
    filterButtonText: {
      color: theme.colors.foregroundMuted,
      fontSize: 13,
      fontWeight: "600",
    },
    filterButtonTextActive: {
      color: theme.colors.foreground,
    },
    countPill: {
      minWidth: 18,
      height: 18,
      paddingHorizontal: 5,
      borderRadius: 9,
      backgroundColor: theme.colors.accent,
      alignItems: "center",
      justifyContent: "center",
    },
    countPillText: {
      color: theme.colors.accentForeground,
      fontSize: 11,
      fontWeight: "700",
    },

    resetButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      height: FILTER_ROW_HEIGHT,
      paddingHorizontal: compact ? 10 : 10,
      borderRadius: 9,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface1,
    },
    resetButtonText: {
      color: theme.colors.foregroundMuted,
      fontSize: 12,
      fontWeight: "600",
    },
    pressed: { opacity: 0.8 },

    selectors: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
      alignItems: "center",
      paddingTop: 2,
    },
    divider: {
      width: StyleSheet.hairlineWidth,
      height: 18,
      backgroundColor: theme.colors.border,
      marginHorizontal: 2,
    },
    error: { color: theme.colors.statusWarning, fontSize: 12 },
    note: { color: theme.colors.foregroundMuted, fontSize: 12 },
  });
}
