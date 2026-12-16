import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { Icon, SidebarRow } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Badge, type makeFeed } from "./center";
import { CHATS_SCREEN, OPEN_AGENT_SCREEN } from "./screens";
import { recentChats } from "./recent";
import type { Row } from "../shared/rpc";

type Feed = ReturnType<typeof makeFeed>;
const collapsed = new WeakSet<Feed>();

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
  return (
    <View>
      <SidebarRow
        id="center"
        icon="MessagesSquare"
        active={currentScreen?.screenId === CHATS_SCREEN}
        onPress={() => openScreen({ screenId: CHATS_SCREEN })}
        trailing={
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <Badge feed={feed} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="New quick chat"
              style={{ padding: 6 }}
              onPress={() => openScreen({ screenId: "new" })}
            >
              <Icon name="Plus" size={15} color={theme.colors.foreground} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={expanded ? "Collapse chats" : "Expand chats"}
              accessibilityState={{ expanded }}
              style={{ padding: 6 }}
              onPress={() => {
                if (expanded) collapsed.add(feed);
                else collapsed.delete(feed);
                toggle(!expanded);
              }}
            >
              <Icon name={expanded ? "ChevronDown" : "ChevronRight"} size={15} color={theme.colors.foreground} />
            </Pressable>
          </View>
        }
      />
      {expanded &&
        rows.map((row) => (
          <View key={row.id} style={{ paddingLeft: 16 }}>
            <SidebarRow
              id={row.id}
              label={row.title}
              onPress={() => openScreen({ screenId: OPEN_AGENT_SCREEN, params: { agentId: row.id } })}
            />
          </View>
        ))}
    </View>
  );
}
