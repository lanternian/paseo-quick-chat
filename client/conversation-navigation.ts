import type { ConversationFilter } from "./design";
import type { ConversationView } from "./conversation-tabs";

export interface ListPosition {
  y: number;
}

export interface ReturnState {
  scope: ConversationView;
  search: string;
  filter: ConversationFilter;
  relevance: boolean;
  chats: ListPosition;
  sessions: ListPosition;
}

// Paseo can unmount the plugin screen when opening an agent. Keep this client-local,
// separate for the sidebar and the Search all conversations command on each host.
const pending = new Map<string, ReturnState>();

export function returnState(hostId: string, entry: ConversationView): ReturnState {
  const key = JSON.stringify([hostId, entry]);
  return pending.get(key) ?? {
    scope: entry, search: "", filter: "all", relevance: false,
    chats: { y: 0 }, sessions: { y: 0 },
  };
}

const mounted = new Set<{ hostId: string; save: () => void }>();

/** A mounted list offers its current state, for exits it does not handle itself. */
export function trackReturnState(hostId: string, entry: ConversationView, read: () => ReturnState) {
  const list = { hostId, save: () => { pending.set(JSON.stringify([hostId, entry]), read()); } };
  mounted.add(list);
  return () => { mounted.delete(list); };
}

/** Call before leaving for a new chat: from the list, the sidebar or a command. */
export function saveReturnStates(hostId: string) {
  for (const list of mounted) if (list.hostId === hostId) list.save();
}

export function clearReturnState(hostId: string, entry: ConversationView) {
  pending.delete(JSON.stringify([hostId, entry]));
}

export interface ConversationOpenTarget {
  id: string;
  /** The agent itself is archived. */
  archived: boolean;
  /** The agent's workspace is archived, even if the agent is still active. */
  workspaceArchived?: boolean;
}

/** Click handler shared by Hub chat rows and the Linked chats menu. */
export function openConversationTarget(
  open: (agentId: string, preview?: boolean) => void,
  target: ConversationOpenTarget,
) {
  open(target.id, target.archived || Boolean(target.workspaceArchived));
}

export function conversationNavigation(
  hostId: string, entry: ConversationView, state: ReturnState,
  navigate: (target: { agentId: string; serverId: string }) => void,
  restore: (id: string) => Promise<unknown>,
  showPreview: (id: string) => void,
) {
  const open = (agentId: string, preview = false) => {
    pending.set(JSON.stringify([hostId, entry]), state);
    // Navigating to an archived workspace only shows its recovery page.
    // AgentChat can render the agent directly, including Paseo's Unarchive action.
    if (preview) showPreview(agentId);
    else navigate({ agentId, serverId: hostId });
  };
  return {
    open,
    async restoreAndOpen(id: string, workspaceArchived = false) {
      await restore(id);
      open(id, workspaceArchived);
    },
  };
}
