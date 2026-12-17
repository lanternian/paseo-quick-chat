import type { PluginClientContext } from "@getpaseo/plugin/client";
import { Icon, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, Text, View } from "react-native";
import { connectDirect, findFolders, listProjects, type ChatTarget, type ProjectChoice } from "../shared/rpc";
import { createOnceGate, pickerAction } from "./reconnect";
import { isImeComposing, pickerKeyAction } from "./project-picker-keys";
import {
  activeExplicitKey,
  buildPickerListing,
  choosePickerRow,
  createPickerSearchSelection,
  deduplicateFolderRows,
  filterProjects,
  resolveHighlightIndex,
  resolveSubmitRow,
  stepHighlightKey,
  updatePickerQuery,
} from "./project-picker-search";
import { describe, type Theme } from "./ui";

type Rpc = PluginClientContext["rpc"];

const MAX_SHOWN = 30;
const SEARCH_DELAY_MS = 200;
// Short enough that header, search, list and key hints all fit in the composer popover, which
// otherwise scrolls as a whole and hides the hints.
const LIST_HEIGHT = 220;

interface Row {
  key: string;
  title: string;
  subtitle: string;
  directory: string;
  shortDirectory: string;
  icon: string;
  target: ChatTarget;
}

const baseName = (path: string) =>
  path
    .replace(/[\\/]+$/, "")
    .split(/[\\/]/)
    .pop() || path;

/**
 * Picks a saved project, an open workspace or a folder on the host.
 * Only the final connection opens a workspace for a directory.
 */
export function ProjectPicker({
  theme,
  rpc,
  agentId,
  hostLabel,
  compact,
  onCancel,
  startAdvanced = false,
  reconnect = false,
  holdDirect = false,
  onReview,
  onConnected,
  maxShown = MAX_SHOWN,
}: {
  theme: Theme;
  rpc: Rpc;
  agentId: string;
  hostLabel?: string;
  compact?: boolean;
  onCancel?(): void;
  startAdvanced?: boolean;
  reconnect?: boolean;
  /** Until linked-chat status is known, keep selections on the review path without changing the copy. */
  holdDirect?: boolean;
  onReview(target: ChatTarget): void | Promise<void>;
  onConnected(agentId: string): void;
  maxShown?: number;
}) {
  const colors = theme.colors;

  const [projects, setProjects] = useState<ProjectChoice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState(() => createPickerSearchSelection());
  const [folders, setFolders] = useState<{ query: string; rows: Row[]; error: string | null } | null>(null);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const toast = useToast();
  const [advanced, setAdvanced] = useState(startAdvanced);
  const [busy, setBusy] = useState<string | null>(null);
  const submitting = useRef(false);
  const selectGate = useRef(createOnceGate());
  const input = useRef<{ focus(): void; isFocused?(): boolean } | null>(null);

  // The popover moves focus to itself once it has opened (after its animation), so autoFocus, or one
  // early focus(), loses. Keep focusing the search until it holds, for up to a second, so arrow keys
  // reach it instead of moving focus between the popover's buttons.
  useEffect(() => {
    if (compact) return;
    let tries = 0;
    let held = 0;
    const timer = setInterval(() => {
      const field = input.current;
      tries += 1;
      if (field?.isFocused?.()) held += 1;
      else {
        held = 0;
        field?.focus();
      }
      if (held >= 3 || tries >= 20) clearInterval(timer);
    }, 50);
    return () => clearInterval(timer);
  }, [compact]);

  useEffect(() => {
    let live = true;
    rpc(listProjects, {}).then(
      (result) => live && setProjects(result.projects),
      (failure: unknown) => live && setError(describe(failure))
    );
    return () => {
      live = false;
    };
  }, [rpc]);

  // Folder search runs on the host, a moment after typing stops.
  const query = search.query;
  const needle = query.trim();
  useEffect(() => {
    if (!needle) return setFolders(null);
    let live = true;
    const timer = setTimeout(() => {
      rpc(findFolders, { query: needle }).then(
        (result) =>
          live &&
          setFolders({
            query: needle,
            error: result.error,
            rows: result.folders.map((folder) => ({
              key: `dir:${folder.directory}`,
              title: baseName(folder.directory),
              subtitle: folder.shortDirectory,
              directory: folder.directory,
              shortDirectory: folder.shortDirectory,
              icon: "Folder",
              target: { directory: folder.directory },
            })),
          }),
        (failure: unknown) => live && setFolders({ query: needle, rows: [], error: describe(failure) })
      );
    }, SEARCH_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [rpc, needle]);

  const listing = useMemo(() => {
    // As the folder search does: "rename me" finds rename-me-test, renameMe and rename_me.
    const matching = filterProjects(projects ?? [], needle);
    const projectRows: Row[] = matching.slice(0, maxShown).map((p) => ({
      key: p.workspaceId ?? `project:${p.directory}`,
      title: p.label,
      subtitle: p.shortDirectory,
      directory: p.directory,
      shortDirectory: p.shortDirectory,
      icon: p.worktree ? "GitBranch" : "FolderOpen",
      target: p.workspaceId ? { workspaceId: p.workspaceId } : { directory: p.directory },
    }));
    // A saved project or an open workspace takes precedence over a duplicate folder.
    const listed = projects ?? [];
    const foldersPending = needle.length > 0 && folders?.query !== needle;
    const folderRows = deduplicateFolderRows(folders?.query === needle ? folders.rows : [], listed);
    return buildPickerListing({
      projectRows,
      folderRows,
      query: needle,
      foldersPending,
      hostLabel,
    });
  }, [projects, folders, needle, maxShown, hostLabel]);

  const rows = listing.rows;
  const explicitKey = activeExplicitKey(search);
  const highlight = resolveHighlightIndex(listing, explicitKey);
  useEffect(() => {
    setHoveredKey(null);
  }, [search.revision]);

  const connect = async (row: Row) => {
    // Web may emit both Enter and submit before React renders the busy state.
    if (submitting.current) return;
    if (pickerAction({ reconnect: reconnect || holdDirect, advanced }) === "review") {
      if (reconnect) {
        // Once a reconnect target is chosen, the picker must never send again during the screen switch.
        if (!selectGate.current.take()) return;
        submitting.current = true;
        setBusy(row.key);
        try {
          await onReview(row.target);
        } catch (failure) {
          selectGate.current.reset();
          submitting.current = false;
          setBusy(null);
          toast.show(describe(failure), { variant: "error" });
        }
        return;
      }
      submitting.current = true;
      try {
        await onReview(row.target);
      } catch (failure) {
        toast.show(describe(failure), { variant: "error" });
      } finally {
        submitting.current = false;
      }
      return;
    }
    submitting.current = true;
    try {
      setBusy(row.key);
      const { agentId: destination } = await rpc(connectDirect, { agentId, ...row.target });
      onConnected(destination);
    } catch (failure) {
      toast.show(describe(failure), { variant: "error" });
    } finally {
      submitting.current = false;
      setBusy(null);
    }
  };

  // The list scrolls on its own, so the row picked with the arrow keys can be kept in view.
  const list = useRef<{ scrollTo(options: { y: number; animated?: boolean }): void } | null>(null);
  const rowFrames = useRef(new Map<number, { y: number; height: number }>());
  const scrollY = useRef(0);
  const viewHeight = useRef(LIST_HEIGHT);
  useEffect(() => {
    if (highlight === null) return;
    const frame = rowFrames.current.get(highlight);
    if (!frame) return;
    // The section label above the first row of each group comes along when scrolling up.
    const top = frame.y - 24;
    const bottom = frame.y + frame.height;
    if (top < scrollY.current) list.current?.scrollTo({ y: Math.max(0, top), animated: false });
    else if (bottom > scrollY.current + viewHeight.current)
      list.current?.scrollTo({ y: bottom - viewHeight.current, animated: false });
  }, [highlight]);

  const onKey = (event: { nativeEvent: { key: string; isComposing?: boolean; keyCode?: number }; preventDefault?(): void; stopPropagation?(): void }) => {
    const action = pickerKeyAction(event);
    // Leave composing keys to the input method; in particular react-native-web calls onKeyPress
    // before filtering the matching submit, so Enter here would otherwise connect.
    if (action === "ignore") return;
    if (action === "next" || action === "previous") {
      event.preventDefault?.();
      event.stopPropagation?.();
      const nextKey = stepHighlightKey(listing, highlight, action);
      if (nextKey) setSearch((prev) => choosePickerRow(prev, nextKey));
    } else if (action === "connect") {
      event.preventDefault?.();
      event.stopPropagation?.();
      const row = resolveSubmitRow(listing, explicitKey);
      if (row) void connect(row);
    } else if (action === "cancel" && !submitting.current) onCancel?.();
  };

  const divider = { height: 1, backgroundColor: colors.border };
  const muted = { color: colors.foregroundMuted, fontSize: 12 };
  const showHints = Platform.OS === "web" && !compact;

  const section = (label: string) => (
    <Text
      style={{ ...muted, fontSize: 11, fontWeight: "600", paddingHorizontal: 14, paddingTop: 8, paddingBottom: 4 }}
    >
      {label}
    </Text>
  );

  const review = reconnect || advanced;
  const reviewLabel = reconnect ? "Review reconnect to" : "Review transfer to";
  const renderRow = (row: Row, index: number) => {
    const active = index === highlight;
    const hovered = hoveredKey === row.key;
    return (
      <Pressable
        key={row.key}
        accessibilityRole="button"
        accessibilityLabel={`${review ? reviewLabel : "Continue in"} ${row.title}`}
        accessibilityHint={
          reconnect
            ? "Choose this target and confirm before reconnecting"
            : advanced
            ? "Choose context and files"
            : "Continue this chat with a project agent"
        }
        disabled={busy !== null}
        onPress={() => void connect(row)}
        onHoverIn={() => {
          setHoveredKey(row.key);
          // For full-path queries, hover gives visual feedback without arming Enter on a similar row.
          if (!listing.fullPathQuery) setSearch((prev) => choosePickerRow(prev, row.key));
        }}
        onHoverOut={() => setHoveredKey((current) => (current === row.key ? null : current))}
        onLayout={(event) => rowFrames.current.set(index, event.nativeEvent.layout)}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          paddingHorizontal: 14,
          paddingVertical: 8,
          backgroundColor: active || hovered || pressed ? colors.surface2 : "transparent",
          opacity: busy && busy !== row.key ? 0.5 : 1,
        })}
      >
        <Icon name={row.icon} size={16} color={colors.foregroundMuted} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: colors.foreground, fontSize: 14 }} numberOfLines={1}>
            {row.title}
          </Text>
          <Text style={muted} numberOfLines={1}>
            {row.subtitle}
          </Text>
        </View>
        {busy === row.key ? <ActivityIndicator size="small" color={colors.foregroundMuted} /> : null}
      </Pressable>
    );
  };

  const hint = (keys: string, label: string) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <View
        style={{ backgroundColor: colors.surface2, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 }}
      >
        <Text style={{ color: colors.foreground, fontSize: 11 }}>{keys}</Text>
      </View>
      <Text style={muted}>{label}</Text>
    </View>
  );

  let body;
  if (error)
    body = (
      <Text style={{ color: colors.statusDanger, fontSize: 13, padding: 14 }}>
        Couldn't list projects: {error}
      </Text>
    );
  else if (projects === null) body = <Text style={{ ...muted, padding: 14 }}>Loading projects…</Text>;
  else
    body = (
      <ScrollView
        ref={list as never}
        style={{ maxHeight: LIST_HEIGHT }}
        contentContainerStyle={{ paddingVertical: 4 }}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onScroll={(event) => (scrollY.current = event.nativeEvent.contentOffset.y)}
        onLayout={(event) => (viewHeight.current = event.nativeEvent.layout.height)}
      >
        {listing.waitingForExactMatch && rows.length > 0 ? (
          <Text style={{ ...muted, paddingHorizontal: 14, paddingTop: 6, paddingBottom: 2 }}>
            Searching for exact folder…
          </Text>
        ) : listing.fullPathQuery && listing.exactMatchIndex === null && !listing.waitingForExactMatch && rows.length > 0 ? (
          <Text style={{ ...muted, paddingHorizontal: 14, paddingTop: 6, paddingBottom: 2 }}>
            No exact match for “{needle}”. Select a similar target explicitly.
          </Text>
        ) : null}
        {(() => {
          let offset = 0;
          return listing.sections.map((group) => {
            const start = offset;
            offset += group.rows.length;
            return (
              <Fragment key={group.key}>
                {section(group.label)}
                {group.rows.map((row, i) => renderRow(row, start + i))}
              </Fragment>
            );
          });
        })()}
        {rows.length === 0 ? (
          <Text style={{ ...muted, fontSize: 13, paddingHorizontal: 14, paddingVertical: 10 }}>
            {!needle
              ? "No other projects available. Search for a folder."
              : folders?.query !== needle
              ? "Searching…"
              : folders.error
              ? `No project matches. Folder search isn't available: ${folders.error}`
              : `Nothing matches “${needle}”.`}
          </Text>
        ) : null}
      </ScrollView>
    );

  return (
    <View>
      <View
        style={{
          flexDirection: "row",
          alignItems: "baseline",
          gap: 8,
          paddingHorizontal: 14,
          paddingTop: 4,
          paddingBottom: 10,
        }}
      >
        <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "600" }}>
          {reconnect ? "Reconnect to a project" : "Connect to project"}
        </Text>
        {hostLabel ? <Text style={muted}>{hostLabel}</Text> : null}
      </View>
      {reconnect ? (
        <Text style={{ ...muted, paddingHorizontal: 14, paddingBottom: 10 }}>
          Choose a project, then confirm the target and archive option. Selecting a project here won't send anything yet.
        </Text>
      ) : null}
      <TextInput
        editable={!busy}
        value={query}
        onChangeText={(nextQuery) => setSearch((prev) => updatePickerQuery(prev, nextQuery))}
        onKeyPress={onKey}
        onSubmitEditing={(event) => {
          if (isImeComposing(event as { nativeEvent?: { isComposing?: boolean; keyCode?: number } })) return;
          const row = resolveSubmitRow(listing, explicitKey);
          if (row) void connect(row);
        }}
        ref={input as never}
        placeholder="Search projects and folders…"
        placeholderTextColor={colors.foregroundMuted}
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel="Search projects and folders"
        style={
          {
            color: colors.foreground,
            fontSize: 14,
            paddingHorizontal: 14,
            paddingVertical: 10,
            borderTopWidth: 1,
            borderColor: colors.border,
            outlineStyle: "none",
          } as never
        }
      />
      <View style={divider} />
      {body}
      <View style={divider} />
      {reconnect ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9, paddingHorizontal: 14 }}>
          <Icon name="Info" size={15} color={colors.foregroundMuted} />
          <Text style={{ ...muted, flex: 1 }}>
            You'll confirm the target and archive option before reconnecting.
          </Text>
        </View>
      ) : (
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel="Advanced options"
          accessibilityState={{ checked: advanced, disabled: !!busy }}
          disabled={!!busy}
          onPress={() => {
            setAdvanced((value) => !value);
            if (!compact) input.current?.focus();
          }}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            paddingVertical: 9,
            paddingHorizontal: 14,
            backgroundColor: pressed ? colors.surface2 : "transparent",
          })}
        >
          <Icon name="SlidersHorizontal" size={15} color={colors.foregroundMuted} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.foreground, fontSize: theme.fontSize?.base ?? 14 }}>Advanced options</Text>
            <Text style={muted}>{advanced ? "Choose a project to review context and files" : "Off · Messages and tool summaries only"}</Text>
          </View>
          <View style={{
            width: 30, height: 18, borderRadius: 9, padding: 3,
            alignItems: advanced ? "flex-end" : "flex-start",
            backgroundColor: advanced ? colors.foreground : colors.border,
          }}>
            <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: colors.surface0 }} />
          </View>
        </Pressable>
      )}
      {showHints ? (
        <>
          <View style={divider} />
          <View style={{ flexDirection: "row", gap: 16, paddingHorizontal: 14, paddingVertical: 8 }}>
            {hint("↑↓", "Navigate")}
            {hint("↵", review ? "Review" : "Connect")}
            {onCancel ? hint("Esc", "Close") : null}
          </View>
        </>
      ) : null}
    </View>
  );
}
