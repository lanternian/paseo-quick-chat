import type { PluginClientContext, PluginScreenProps } from "@getpaseo/plugin/client";
import { saveReturnStates } from "./conversation-navigation";
import { onWebDraft, openWebDraft } from "./web";

// Only a fresh command should redirect. Back must not reopen the same draft.
let pending: string | undefined;

export function newChatScreen() {
  pending = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
  return { screenId: "new", params: { launch: pending } };
}

export function consumeLaunch(launch?: string) {
  if (!launch || launch !== pending) return false;
  pending = undefined;
  return true;
}

export function openNewChat({ host, openScreen }: Pick<PluginScreenProps, "host" | "openScreen">) {
  saveReturnStates(host.id);
  if (!openWebDraft(host.id)) openScreen(newChatScreen());
}

// Global commands receive no host, so the caller passes the one its surfaces
// have rendered on. Until then, the launcher screen still finds the draft.
export function openNewChatFromCommand(
  hostId: string | undefined, openScreen: PluginScreenProps["openScreen"],
) {
  if (hostId) {
    saveReturnStates(hostId);
    // The launcher is a history entry of its own; reset in place when already there.
    if (onWebDraft(hostId) && openWebDraft(hostId)) return;
  }
  openScreen(newChatScreen());
}

// Native phone clients cannot navigate to a parameterized /new route via
// paseo://new. Submit the first message and the managed workspace together.
export async function sendFirstMessage(
  client: PluginClientContext, provider: string, prompt: string, key: string,
) {
  if (!provider || !prompt.trim()) throw Error("Choose a model and enter a message.");
  let agentId: string | null = null;
  const workspace = await client.paseo.workspaces.create({
    source: { kind: "managed_directory" },
    idempotencyKey: key,
    firstAgentContext: { prompt },
    // A managed first agent gets its cwd from the daemon.
    agent: { cwd: "", config: { provider }, prompt },
    onEvent: (event) => { if (event.agentId) agentId = event.agentId; },
  });
  if (agentId) return agentId;
  const { entries } = await client.paseo.agents.list({ filter: { workspaceId: workspace.id } });
  const agent = entries.find(({ agent }) => agent.workspaceId === workspace.id)?.agent;
  if (!agent) throw Error("The conversation is not available yet. Try again.");
  return agent.id;
}
