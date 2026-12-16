import type { PluginButtonContentProps, PluginClientContext, PluginButtonRegistration } from "@getpaseo/plugin/client";
import type { makeFeed } from "./center";
import { View } from "react-native";
import { ProjectPicker } from "./project-picker";
import { CONNECT_SCREEN, OPEN_AGENT_SCREEN } from "./screens";

export function contributePills(client: PluginClientContext, feed: ReturnType<typeof makeFeed>) {
  const pills = new Map<string, PluginButtonRegistration>();
  const life = new AbortController();
  function Content(props: PluginButtonContentProps) {
    if (props.context !== "agent") return null;
    const { theme, host, layout, agentId, close } = props;
    return (
      <View style={{ width: 440, maxWidth: "100%" }}>
        <ProjectPicker
          theme={theme}
          rpc={client.rpc}
          agentId={agentId}
          hostLabel={host.label}
          compact={layout.compact}
          onCancel={close}
          onReview={(target) => {
            close();
            client.openScreen({ screenId: CONNECT_SCREEN, params: { agentId, ...target } });
          }}
          onConnected={(id) => {
            close();
            client.openScreen({ screenId: OPEN_AGENT_SCREEN, params: { agentId: id } });
          }}
        />
      </View>
    );
  }

  const stop = feed.watch((d) => {
    const chats = d.rows.filter((a) => !a.archived && a.workspaceId);
    const ids = new Set(chats.map((a) => a.id));
    for (const [id, p] of pills)
      if (!ids.has(id)) {
        p.remove();
        pills.delete(id);
      }
    for (const a of chats)
      if (!pills.has(a.id)) {
        try {
          pills.set(
            a.id,
            client.addComposerPill({
              id: "connect",
              agentId: a.id,
              workspaceId: a.workspaceId,
              button: {
                title: "Connect to project",
                label: "Connect to project",
                icon: "FolderInput",
                behavior: { kind: "popover", Content },
              },
            })
          );
        } catch (e) {
          console.warn("Composer action unavailable", e);
        }
      }
  });
  // Only subscribe to changes. The directory-scoped feed supplies the actual rows.
  void client.paseo.agents
    .list({ filter: { includeBackground: true }, subscribe: {}, signal: life.signal, page: { limit: 1 } })
    .then(({ subscription }) => {
      subscription.subscribe({ snapshot: feed.refresh, update: feed.refresh });
    })
    .catch((e) => {
      if (!life.signal.aborted) console.warn("Agent events unavailable", e);
    });
  feed.refresh();
  return () => {
    life.abort();
    stop();
    for (const p of pills.values()) p.remove();
  };
}
