import type { PluginClientContext } from "@getpaseo/plugin/client";
import { AgentChat } from "@getpaseo/plugin/client/ui";
import { openNewChatFromCommand } from "./client/new-chat";
import { QuickSidebar } from "./client/quick-sidebar";
import { Launcher } from "./client/launcher";
import { Hub, makeFeed } from "./client/center";
import { location } from "./shared/rpc";
import { contributePills } from "./client/pills";
import { ARCHIVE_SCREEN, CHATS_SCREEN, CONNECT_SCREEN, ConnectScreen, OPEN_AGENT_SCREEN, OpenAgentScreen } from "./client/screens";
import { SettingsScreen } from "./client/settings-screen";

export default function contribute(client: PluginClientContext) {
  const feed = makeFeed(client);
  // Each host has its own installation; its surfaces tell us which one this is.
  let hostId: string | undefined;
  const cleanups = [
    client.addScreen({
      id: CHATS_SCREEN,
      title: "Quick chats",
      Component: (props) => {
        hostId = props.host.id;
        return <Hub key={JSON.stringify([props.host.id, props.params.view])} {...props} client={client} feed={feed} />;
      },
    }),
    client.addScreen({
      id: ARCHIVE_SCREEN,
      title: "Conversation",
      Component: ({ host, params }) => params.agentId
        ? <AgentChat key={params.agentId} agentId={params.agentId} hostId={host.id} />
        : null,
    }),
    client.addScreen({
      id: "new",
      title: "New quick chat",
      Component: (props) => <Launcher key={JSON.stringify([props.host.id, props.params.launch])} {...props} client={client} />,
    }),
    client.addSidebarHeaderItem({
      id: "chats",
      title: "Quick chats",
      Component: (props) => {
        hostId = props.host.id;
        return <QuickSidebar {...props} />;
      },
    }),
    client.addSettingsScreen({
      id: "preferences",
      title: "Open Preferences",
      icon: "MessagesSquare",
      Component: SettingsScreen,
    }),
    client.addScreen({
      id: OPEN_AGENT_SCREEN,
      title: "Open project chat",
      Component: OpenAgentScreen,
    }),
    client.addScreen({
      id: CONNECT_SCREEN,
      title: "Connect chat to a project",
      Component: (props) => (
        <ConnectScreen
          key={JSON.stringify([props.host.id, props.params.agentId, props.params.workspaceId, props.params.directory, props.params.reconnect])}
          {...props}
          rpc={client.rpc}
        />
      ),
    }),
    client.addCommandCenterItem({
      id: "search-history",
      context: "global",
      title: "Search all conversations",
      icon: "History",
      keywords: ["quick chat", "agents history", "archived", "projects", "workspaces", "transcript"],
      onSelect: ({ openScreen }) => openScreen({ screenId: CHATS_SCREEN, params: { view: "sessions" } }),
    }),
    client.addCommandCenterItem({
      id: "new-chat",
      context: "global",
      title: "New quick chat",
      icon: "MessageSquarePlus",
      keywords: ["chat", "ask", "scratch", "general", "no project"],
      onSelect: (context) => openNewChatFromCommand(hostId, context.openScreen),
    }),
    client.addCommandCenterItem({
      id: "connect-chat",
      context: "agent",
      title: "Connect this chat to a project",
      icon: "FolderInput",
      keywords: ["quick chat", "move", "project"],
      onSelect: async (context) => {
        if (await client.rpc(location, { cwd: context.agent.cwd, workspaceId: context.agent.workspaceId }).catch(() => false)) {
          context.openScreen({ screenId: CONNECT_SCREEN, params: { agentId: context.agent.id } });
        } else {
          context.openScreen({ screenId: CHATS_SCREEN });
        }
      },
    }),
    contributePills(client, feed),
    feed.close,
  ];
  return () => {
    for (const cleanup of cleanups.reverse()) cleanup();
  };
}
