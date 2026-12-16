import type { PluginClientContext, PluginScreenProps } from "@getpaseo/plugin/client";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";
import { ProjectPicker } from "./project-picker";
import { useText } from "./ui";

type Rpc = PluginClientContext["rpc"];

export const CHATS_SCREEN = "chats";
export const CONNECT_SCREEN = "connect";

export function ConnectScreen({ theme, layout, host, params, navigation, rpc }: PluginScreenProps & { rpc: Rpc }) {
  const text = useText(theme);
  const agentId = params.agentId;
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.surface0 }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: layout.compact ? 16 : 24, gap: 12, maxWidth: 760, width: "100%", alignSelf: "center" }}
      >
        <Text style={text.title}>Connect chat to a project</Text>
        {agentId ? (
          <View style={{ borderWidth: 1, borderColor: theme.colors.border, borderRadius: 12, overflow: "hidden", backgroundColor: theme.colors.surface1 }}>
            <ProjectPicker
              theme={theme}
              rpc={rpc}
              agentId={agentId}
              hostLabel={host.label}
              compact={layout.compact}
              onConnected={(id) => navigation?.openAgent({ agentId: id })}
            />
          </View>
        ) : (
          <Text style={text.muted}>Open this from a quick chat.</Text>
        )}
      </ScrollView>
    </View>
  );
}
