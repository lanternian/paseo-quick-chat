import type { PluginClientContext, PluginScreenProps } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import type { ChatTarget } from "../shared/rpc";
import { listLinkedChats } from "../shared/rpc";
import { Transfer } from "./transfer";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";
import { ProjectPicker } from "./project-picker";
import { useText } from "./ui";

type Rpc = PluginClientContext["rpc"];

export const ARCHIVE_SCREEN = "conversation";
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
  const explicitReconnect = Boolean(params.reconnect);
  const [knownLinked, setKnownLinked] = useState<boolean | undefined>(explicitReconnect ? true : undefined);
  const [target, setTarget] = useState<ChatTarget | undefined>(() =>
    params.workspaceId ? { workspaceId: params.workspaceId } : params.directory ? { directory: params.directory } : undefined
  );
  const [advanced, setAdvanced] = useState(!!target);
  useEffect(() => {
    if (explicitReconnect || !agentId) return;
    let live = true;
    rpc(listLinkedChats, { id: agentId }).then(
      (targets) => {
        if (live) setKnownLinked(targets.length > 0);
      },
      () => {
        // Without an answer, keep the confirmation step rather than taking the one-click path.
        if (live) setKnownLinked(true);
      }
    );
    return () => {
      live = false;
    };
  }, [agentId, explicitReconnect, rpc]);
  const reconnect = explicitReconnect || knownLinked === true;
  const holdDirect = !explicitReconnect && knownLinked === undefined;
  // While the linked-chat lookup is pending, any review path stays on the reconnect confirmation.
  const safeReconnect = explicitReconnect || knownLinked !== false;
  const open = (id: string) => navigation?.openAgent({ agentId: id, serverId: host.id });
  if (agentId && target) {
    return (
      <Transfer
        theme={theme}
        rpc={rpc}
        agentId={agentId}
        target={target}
        reconnect={safeReconnect}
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
        <Text style={text.title}>{reconnect ? "Reconnect chat to a project" : "Connect chat to a project"}</Text>
        {agentId ? (
          <View style={{ borderWidth: 1, borderColor: theme.colors.border, borderRadius: 12, overflow: "hidden", backgroundColor: theme.colors.surface1 }}>
            <ProjectPicker
              theme={theme}
              rpc={rpc}
              agentId={agentId}
              hostLabel={host.label}
              compact={layout.compact}
              startAdvanced={advanced}
              reconnect={reconnect}
              holdDirect={holdDirect}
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
