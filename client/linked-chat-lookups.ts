import type { LinkedChat } from "../shared/rpc";

export type LinkedChatLoader = (id: string) => Promise<LinkedChat[]>;
export type LinkedChatStatus = "idle" | "loading" | "ready" | "error";
export interface LinkedChatLookupState {
  status: LinkedChatStatus;
  links: LinkedChat[];
  error?: string;
}

/** The Linked chats panel always renders the latest lookup state for its conversation. */
export function linkedChatsPanel(state: LinkedChatLookupState | undefined) {
  if (!state || state.status === "idle" || state.status === "loading") {
    return { kind: "loading" as const, links: [] as LinkedChat[] };
  }
  if (state.status === "error") {
    return {
      kind: "error" as const,
      links: [] as LinkedChat[],
      error: state.error ?? "Couldn't load linked chats.",
    };
  }
  return { kind: "ready" as const, links: state.links };
}

/**
 * Runs `listLinkedChats` lookups with one latest request per conversation. A newer lookup
 * for a conversation makes older responses and errors stale; lookups for other conversations
 * stay independent. `invalidate` drops every in-flight lookup when the screen unmounts.
 */
export function createLinkedChatLookups(
  load: LinkedChatLoader,
  onUpdate: (id: string, linked: LinkedChat[]) => void,
  onError: (id: string, error: unknown) => void,
) {
  const latest = new Map<string, number>();
  let sequence = 0;
  return {
    request(id: string) {
      const token = ++sequence;
      latest.set(id, token);
      const current = () => latest.get(id) === token;
      let pending: Promise<LinkedChat[]>;
      try {
        pending = load(id);
      } catch (error) {
        pending = Promise.reject(error);
      }
      return pending.then(
        (targets) => {
          if (current()) onUpdate(id, targets);
        },
        (error) => {
          if (current()) onError(id, error);
        },
      );
    },
    invalidate() {
      latest.clear();
    },
  };
}

export type LinkedChatLookups = ReturnType<typeof createLinkedChatLookups>;
