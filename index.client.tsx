import type { PluginClientContext } from "@getpaseo/plugin/client";
import { QuickSidebar, createSelection } from "./client/quick-sidebar";
import { Hub, Launcher, makeFeed } from "./client/center";
import { location } from "./shared/rpc";
import { contributePills } from "./client/pills";
import { CHATS_SCREEN, CONNECT_SCREEN, ConnectScreen, OPEN_AGENT_SCREEN, OpenAgentScreen } from "./client/screens";
import { SettingsScreen } from "./client/settings-screen";

export default function contribute(client: PluginClientContext) {
  const feed = makeFeed(client);
  const selection = createSelection();
  const cleanups = [
    client.addComposerPillItem?.({
      id: "visible-chat",
      title: "Quick chats",
      Component: selection.VisibleAgent,
    }) ?? (() => {}),
    client.addScreen({
      id: CHATS_SCREEN,
      title: "Quick chats",
      Component: (props) => <Hub key={props.host.id} {...props} client={client} feed={feed} />,
    }),
    client.addScreen({
      id: "new",
      title: "New quick chat",
      Component: (props) => <Launcher {...props} client={client} />,
    }),
    client.addSidebarHeaderItem({
      id: "chats",
      title: "Quick chats",
      Component: (props) => <QuickSidebar selection={selection} key={props.host.id} {...props} feed={feed} />,
    }),
    client.addSettingsScreen({
      id: "preferences",
      title: "Open Preferences",
      icon: "MessagesSquare",
      Component: SettingsScreen,
    }),
    client.addScreen({ id: OPEN_AGENT_SCREEN, title: "Opening…", Component: OpenAgentScreen }),
    client.addScreen({
      id: CONNECT_SCREEN,
      title: "Connect chat to a project",
      Component: (props) => <ConnectScreen {...props} rpc={client.rpc} />,
    }),
    client.addCommandCenterItem({
      id: "new-chat",
      context: "global",
      title: "New quick chat",
      icon: "MessageSquarePlus",
      keywords: ["chat", "ask", "scratch", "general", "no project"],
      onSelect: (context) => context.openScreen({ screenId: "new" }),
    }),
    client.addCommandCenterItem({
      id: "connect-chat",
      context: "agent",
      title: "Connect this chat to a project",
      icon: "FolderInput",
      keywords: ["quick chat", "move", "project"],
      onSelect: async (context) => {
        if (await client.rpc(location, { cwd: context.agent.cwd }).catch(() => false)) {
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
