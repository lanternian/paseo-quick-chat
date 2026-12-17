import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, type ComponentProps } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { useContentFrame } from "./content-frame";
import { tabsDisplay } from "./content-layout";
import {
  createTabFocusCoordinator,
  handleTabSpaceKey,
  type TabFocusCoordinator,
  type TabKeyEvent,
} from "./conversation-tab-focus";

const tabs = [
  { id: "chats", label: "Chats", icon: "MessagesSquare" },
  { id: "sessions", label: "Sessions", icon: "History" },
] as const;

export type ConversationView = (typeof tabs)[number]["id"];

export function ConversationTabs({ theme: { colors }, view, onChange, panelWidth, focusCoordinator }: {
  theme: PluginTheme;
  view: ConversationView;
  onChange: (view: ConversationView) => void;
  panelWidth?: number;
  /** Owned by the Hub so it survives the Chats/Sessions remount and is discarded with the Hub. */
  focusCoordinator?: TabFocusCoordinator;
}) {
  const shared = useContentFrame();
  const width = typeof panelWidth === "number" && Number.isFinite(panelWidth) && panelWidth > 0
    ? panelWidth
    : shared.width;
  const { paddingHorizontal, showInactiveLabels } = tabsDisplay(width);
  const localCoordinator = useRef<TabFocusCoordinator | null>(null);
  localCoordinator.current ??= createTabFocusCoordinator();
  const coordinator = focusCoordinator ?? localCoordinator.current;
  const tabRefs = useRef<Partial<Record<ConversationView, { focus?: () => void } | null>>>({});
  const tabFocused = useRef(false);
  useEffect(() => {
    if (!coordinator.consume(view)) return;
    tabRefs.current[view]?.focus?.();
  }, [view, coordinator]);
  const activate = (id: ConversationView) => {
    if (id === view) return;
    coordinator.press(id, false, tabFocused.current);
    onChange(id);
  };
  return (
    <View style={{ marginRight: "auto", flexShrink: 0, maxWidth: "100%" }}>
      <View accessibilityRole="tablist" style={{
        flexDirection: "row", alignSelf: "flex-start", padding: 2, borderRadius: 10,
        backgroundColor: colors.surface1, maxWidth: "100%",
      }}>
        {tabs.map(({ id, label, icon }) => {
          const selected = view === id;
          const color = selected ? colors.foreground : colors.foregroundMuted;
          const keyProps: Partial<ComponentProps<typeof Pressable>> = Platform.OS === "web"
            ? {
                onKeyDown: (event: unknown) => {
                  if (!handleTabSpaceKey(event as TabKeyEvent)) return;
                  activate(id);
                },
              } as Partial<ComponentProps<typeof Pressable>>
            : {};
          return (
            <Pressable
              key={id}
              ref={(node) => {
                tabRefs.current[id] = node as unknown as { focus?: () => void } | null;
              }}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              aria-selected={selected}
              onFocus={() => {
                tabFocused.current = true;
              }}
              onBlur={() => {
                tabFocused.current = false;
              }}
              onPress={() => activate(id)}
              {...keyProps}
              style={({ pressed }) => ({
                flexDirection: "row", alignItems: "center", justifyContent: "center",
                gap: 5, minHeight: 32, minWidth: 34, flexShrink: 1,
                paddingHorizontal, borderRadius: 8,
                backgroundColor: selected || pressed ? colors.surface2 : "transparent",
              })}
            >
              <Icon name={icon} size={15} color={color} />
              {showInactiveLabels ? (
                <Text numberOfLines={1} style={{ color, flexShrink: 1, fontSize: 13, fontWeight: "600" }}>
                  {label}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
