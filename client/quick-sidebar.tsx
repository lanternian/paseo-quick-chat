import { useWorkspaceLayout, type PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from "react-native";
import type { makeFeed } from "./center";
import { CHATS_SCREEN, OPEN_AGENT_SCREEN } from "./screens";
import { recentChats } from "./recent";
import type { Row } from "../shared/rpc";

type Feed = ReturnType<typeof makeFeed>;
type ThemeColors = PluginSidebarItemProps["theme"]["colors"];

const collapsed = new WeakSet<Feed>();

export function createSelection() {
  const listeners = new Set<() => void>();
  let selected: string | undefined;
  let navigationUntil = 0;
  function select(id: string | undefined) {
    if (id === selected) return;
    selected = id;
    listeners.forEach((listener) => listener());
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    read: () => selected,
    select(id: string) {
      navigationUntil = Date.now() + 2000;
      select(id);
    },
    VisibleAgent({ agentId, workspaceId }: { agentId: string; workspaceId: string }) {
      const focused = useWorkspaceLayout(workspaceId, (layout) =>
        layout.tabs.find((tab) => tab.id === layout.focusedTabId)?.params.agentId
      );
      useEffect(() => {
        if (focused !== undefined && focused !== agentId) return;
        if (Date.now() < navigationUntil && selected !== agentId) return;
        select(agentId);
        return () => {
          if (selected === agentId && Date.now() >= navigationUntil) select(undefined);
        };
      }, [agentId, focused, workspaceId]);
      return null;
    },
  };
}
function formatTitle(title: string): string {
  const normalized = title.replace(/\s+/g, " ").trim();
  return normalized.length > 0 ? normalized : "Untitled chat";
}

function getStatusDotStyle(status: Row["status"], colors: ThemeColors): ViewStyle {
  switch (status) {
    case "Failed":
      return { backgroundColor: colors.statusDanger };
    case "Needs input":
      return { backgroundColor: colors.foreground };
    case "Working":
      return { borderWidth: 1.5, borderColor: colors.foreground, backgroundColor: "transparent" };
    case "Ready to review":
      return { backgroundColor: colors.foregroundMuted };
    case "Waiting":
      return { borderWidth: 1.25, borderColor: colors.foregroundMuted, backgroundColor: "transparent" };
    case "Done":
      return { backgroundColor: colors.foregroundMuted, opacity: 0.4 };
  }
}

export function QuickSidebar({ selection, feed, currentScreen, theme, openScreen }: PluginSidebarItemProps & { feed: Feed; selection: ReturnType<typeof createSelection> }) {
  const [expanded, toggle] = useState(!collapsed.has(feed));
  const [rows, setRows] = useState<Row[]>([]);

  useEffect(() => {
    if (!expanded) return;
    feed.refresh();
    const stop = feed.watch((data) => setRows(recentChats(data)));
    const timer = setInterval(feed.refresh, 30000);
    return () => {
      stop();
      clearInterval(timer);
    };
  }, [feed, expanded]);

  const visibleId = useSyncExternalStore(selection.subscribe, selection.read, selection.read);
  const activeAgentId = currentScreen ? undefined : visibleId;
  const { colors } = theme;

  const [hovered, setHovered] = useState(false);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);

  function cancelPending() {
    if (pending.current !== null) clearTimeout(pending.current);
    pending.current = null;
  }

  useEffect(() => () => cancelPending(), [feed]);

  function handleToggle() {
    cancelPending();
    if (expanded) collapsed.add(feed);
    else collapsed.delete(feed);
    toggle(!expanded);
  }

  function handleTitlePress() {
    if (pending.current !== null) {
      cancelPending();
      openScreen({ screenId: CHATS_SCREEN });
      return;
    }
    pending.current = setTimeout(handleToggle, 250);
  }

  return (
    <View>
      <View
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        style={styles.header}
      >
        {(hovered || currentScreen?.screenId === CHATS_SCREEN) && (
          <View pointerEvents="none" style={[styles.tint, { backgroundColor: colors.foreground, opacity: 0.06 }]} />
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Quick chats"
          accessibilityHint="Double-click to open Quick chats"
          accessibilityState={{ expanded }}
          style={styles.heading}
          onPress={handleTitlePress}
        >
          <Icon name="MessagesSquare" size={15} color={colors.foregroundMuted} />
          <Text numberOfLines={1} style={[styles.label, { color: colors.foregroundMuted }]}>Quick chats</Text>
        </Pressable>
        {(hovered || Platform.OS !== "web") && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New quick chat"
            style={styles.iconButton}
            onPress={() => {
              cancelPending();
              openScreen({ screenId: "new" });
            }}
          >
            <Icon name="Plus" size={15} color={colors.foregroundMuted} />
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={expanded ? "Collapse chats" : "Expand chats"}
          accessibilityState={{ expanded }}
          style={styles.iconButton}
          onPress={handleToggle}
        >
          <Icon name={expanded ? "ChevronDown" : "ChevronRight"} size={14} color={colors.foregroundMuted} />
        </Pressable>
      </View>
      {expanded && rows.length > 0 && (
        <View style={styles.childList}>
          {rows.map((row) => {
            const title = formatTitle(row.title);
            const active = activeAgentId === row.id;
            const mutedTitle = !active && row.status === "Done";

            return (
              <Pressable
                key={row.id}
                accessibilityRole="button"
                accessibilityLabel={`${title}, ${row.status}`}
                accessibilityState={{ selected: active }}
                onPress={() => {
                  selection.select(row.id);
                  openScreen({ screenId: OPEN_AGENT_SCREEN, params: { agentId: row.id } });
                }}
                style={({ pressed }) => [
                  styles.childRow,

                  !active && pressed && { backgroundColor: colors.surface1 },
                  pressed && styles.childRowPressed,
                ]}
              >
                {active && <View pointerEvents="none" style={[styles.tint, { backgroundColor: colors.foreground }]} />}
                <View
                  style={styles.statusSlot}
                  accessible={false}
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                >
                  <View style={[styles.statusDot, getStatusDotStyle(row.status, colors)]} />
                </View>
                <Text
                  numberOfLines={1}
                  ellipsizeMode="tail"
                  style={[
                    styles.childTitle,
                    { color: mutedTitle ? colors.foregroundMuted : colors.foreground },
                    active && styles.childTitleActive,
                  ]}
                >
                  {title}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tint: { ...StyleSheet.absoluteFillObject, borderRadius: 6, opacity: 0.13 },
  header: {
    marginHorizontal: 8,
    minHeight: 30,
    borderRadius: 6,
    flexDirection: "row",
    alignItems: "center",
  },
  label: { fontSize: 13, flexShrink: 1 },
  heading: {
    flex: 1,
    alignSelf: "stretch",
    paddingLeft: 6,
    gap: 7,
    flexDirection: "row",
    alignItems: "center",
  },
  iconButton: {
    width: 24,
    minHeight: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  childList: {
    paddingVertical: 2,
    minWidth: 0,
  },
  childRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 28,
    marginHorizontal: 8,
    marginVertical: 1,
    paddingHorizontal: 6,
    paddingVertical: 5,
    borderRadius: 6,
    minWidth: 0,
    overflow: "hidden",
  },
  childRowPressed: {
    opacity: 0.8,
  },
  statusSlot: {
    width: 14,
    marginRight: 7,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  childTitle: {
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "400",
  },
  childTitleActive: {
    fontWeight: "500",
  },
});
