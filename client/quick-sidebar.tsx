import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { Icon, SidebarRow } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type ViewStyle,
} from "react-native";
import type { makeFeed } from "./center";
import { CHATS_SCREEN, OPEN_AGENT_SCREEN } from "./screens";
import { recentChats } from "./recent";
import type { Row } from "../shared/rpc";

type Feed = ReturnType<typeof makeFeed>;
type ThemeColors = PluginSidebarItemProps["theme"]["colors"];

const collapsed = new WeakSet<Feed>();

function getActiveAgentId(currentScreen: PluginSidebarItemProps["currentScreen"]): string | undefined {
  if (currentScreen?.screenId !== OPEN_AGENT_SCREEN) return undefined;
  const params = "params" in currentScreen ? currentScreen.params : undefined;
  if (!params || typeof params !== "object" || !("agentId" in params)) return undefined;
  const agentId = (params as { agentId?: unknown }).agentId;
  return typeof agentId === "string" ? agentId : undefined;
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

export function QuickSidebar({ feed, currentScreen, theme, openScreen }: PluginSidebarItemProps & { feed: Feed }) {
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

  const activeAgentId = getActiveAgentId(currentScreen);
  const { colors } = theme;

  const handleToggle = () => {
    toggle((prev) => {
      const next = !prev;
      if (next) collapsed.delete(feed);
      else collapsed.add(feed);
      return next;
    });
  };

  const handleNewChat = (event?: GestureResponderEvent) => {
    event?.stopPropagation?.();
    openScreen({ screenId: "new" });
  };

  const handleOpenChats = (event?: GestureResponderEvent) => {
    event?.stopPropagation?.();
    openScreen({ screenId: CHATS_SCREEN });
  };

  return (
    <View>
      <SidebarRow
        id="center"
        icon="MessagesSquare"
        active={currentScreen?.screenId === CHATS_SCREEN}
        onPress={handleToggle}
        trailing={
          <View style={styles.trailing}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="New quick chat"
              style={styles.iconButton}
              onPress={handleNewChat}
            >
              <Icon name="Plus" size={15} color={colors.foreground} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open Quick chats"
              style={styles.iconButton}
              onPress={handleOpenChats}
            >
              <Icon name="ChevronRight" size={15} color={colors.foreground} />
            </Pressable>
          </View>
        }
      />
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
                onPress={() => openScreen({ screenId: OPEN_AGENT_SCREEN, params: { agentId: row.id } })}
                style={({ pressed }) => [
                  styles.childRow,
                  active && { backgroundColor: colors.surface2 },
                  !active && pressed && { backgroundColor: colors.surface1 },
                  pressed && styles.childRowPressed,
                ]}
              >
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
  trailing: {
    flexDirection: "row",
    alignItems: "center",
  },
  iconButton: {
    padding: 6,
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
