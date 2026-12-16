import type { PluginClientContext, PluginScreenProps } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import type { ChatTarget } from "../shared/rpc";
import { Transfer } from "./transfer";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";
import { ProjectPicker } from "./project-picker";
import { useText } from "./ui";

type Rpc = PluginClientContext["rpc"];

export const CHATS_SCREEN = "chats";
export const CONNECT_SCREEN = "connect";
export const OPEN_AGENT_SCREEN = "open-agent";

// Composer popovers can open a plugin screen. The screen owns host navigation.
export function OpenAgentScreen({ theme, params, host, navigation }: PluginScreenProps) {
  const text = useText(theme);
  const id = params.agentId;
  useEffect(() => {
    if (id) navigation?.openAgent({ agentId: id, serverId: host.id });
  }, [id, host.id, navigation]);
  return <Text style={text.muted}>{id && navigation ? "Opening project chat…" : "Project chat unavailable."}</Text>;
}

export function ConnectScreen({ theme, layout, host, params, navigation, rpc }: PluginScreenProps & { rpc: Rpc }) {
  const text = useText(theme);
  const agentId = params.agentId;
  const [target, setTarget] = useState<ChatTarget | undefined>(() =>
    params.workspaceId ? { workspaceId: params.workspaceId } : params.directory ? { directory: params.directory } : undefined
  );
  const [advanced, setAdvanced] = useState(!!target);
  const open = (id: string) => navigation?.openAgent({ agentId: id, serverId: host.id });
  if (agentId && target) {
    return (
      <Transfer
        theme={theme}
        rpc={rpc}
        agentId={agentId}
        target={target}
        back={() => setTarget(undefined)}
        done={open}
      />
    );
  }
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
              startAdvanced={advanced}
              onReview={(next) => {
                setAdvanced(true);
                setTarget(next);
              }}
              onConnected={open}
            />
          </View>
        ) : (
          <Text style={text.muted}>Open this from a quick chat.</Text>
        )}
      </ScrollView>
    </View>
  );
}
