import { Platform } from "react-native";

// The project and host picked on the draft never reach its URL, and Paseo only
// resets them when the screen's route key changes. `name` is part of that key but
// is otherwise ignored without a project, so a fresh value resets the pickers and
// leaves the unsent chat draft, which is keyed by `draftId`, alone.
const RESET_PREFIX = "quick-chat-";

/** Whether the URL is already this host's no-project draft. */
export function onWebDraft(hostId: string): boolean {
  if (Platform.OS !== "web") return false;
  const { location } = globalThis as { location?: { pathname: string; search: string } };
  if (location?.pathname !== "/new") return false;
  const query = new URLSearchParams(location.search);
  return query.get("serverId") === hostId && query.get("noProject") === "1"
    && !["dir", "projectId", "draftId"].some(key => query.has(key))
    && (query.get("name") ?? RESET_PREFIX).startsWith(RESET_PREFIX);
}

// Paseo 0.22 routes /new with noProject=1 to its native projectless composer.
// Its paseo://new link strips both the host and project selection.
export function openWebDraft(hostId: string, replace = false): boolean {
  if (Platform.OS !== "web") return false;
  const web = globalThis as typeof globalThis & {
    history?: {
      pushState(state: null, title: string, url: string): void;
      replaceState(state: null, title: string, url: string): void;
    };
    PopStateEvent?: new (name: string) => Event;
    dispatchEvent?: (event: Event) => boolean;
  };
  if (!web.history || !web.PopStateEvent || !web.dispatchEvent) return false;
  // Already there: reset it in place rather than stacking another Back entry.
  const again = onWebDraft(hostId);
  const route = "/new?serverId=" + encodeURIComponent(hostId) + "&noProject=1"
    + (again ? "&name=" + RESET_PREFIX + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2) : "");
  const event = new web.PopStateEvent("popstate");
  try {
    if (replace || again) web.history.replaceState(null, "", route);
    else web.history.pushState(null, "", route);
  } catch {
    return false;
  }
  web.dispatchEvent(event);
  return true;
}
