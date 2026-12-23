import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { Icon, SidebarRow } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { openNewChat } from "./new-chat";
import { CHATS_SCREEN } from "./screens";

export function QuickSidebar({ host, currentScreen, layout, theme, openScreen }: PluginSidebarItemProps) {
  const [hovered, setHovered] = useState(false);
  const showNew = hovered || layout.compact || Platform.OS !== "web";

  return (
    <View onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}>
      <SidebarRow
        icon="MessagesSquare"
        active={currentScreen?.screenId === CHATS_SCREEN}
        onPress={() => openScreen({ screenId: CHATS_SCREEN })}
        trailing={showNew ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New quick chat"
            style={{ padding: 4 }}
            onPress={(event) => {
              event.stopPropagation();
              openNewChat({ host, openScreen });
            }}
          >
            <Icon name="Plus" size={16} color={theme.colors.foregroundMuted} />
          </Pressable>
        ) : null}
      />
    </View>
  );
}
