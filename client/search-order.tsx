import { Icon } from "@getpaseo/plugin/client/ui";
import type { PluginTheme } from "@getpaseo/plugin";
import { Pressable, Text } from "react-native";

export function SearchOrder({ theme: { colors }, relevance, onChange }: {
  theme: PluginTheme;
  relevance: boolean;
  onChange: (value: boolean) => void;
}) {
  const label = relevance ? "Relevance" : "Recent";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Sorted by ${label}. Switch to ${relevance ? "recent activity" : "relevance"}`}
      onPress={() => onChange(!relevance)}
      style={({ pressed }) => ({
        flexDirection: "row", alignItems: "center", minHeight: 32, gap: 5, borderRadius: 8,
        paddingHorizontal: 8, backgroundColor: pressed ? colors.surface2 : colors.surface1,
      })}
    >
      <Icon name="ArrowUpDown" size={13} color={colors.foregroundMuted} />
      <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}
