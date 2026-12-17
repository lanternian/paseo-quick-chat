/** Mount delay before a reconnect confirmation can fire, so a retried click or carried-over Enter can't land on it. */
export const RECONNECT_CONFIRM_DELAY_MS = 600;

export type PickerAction = "direct" | "review";

/** Reconnects always review the target and archive option; first connects keep the one-click path. */
export function pickerAction(options: { reconnect: boolean; advanced: boolean }): PickerAction {
  return options.reconnect || options.advanced ? "review" : "direct";
}

export function canConfirmReconnect(options: {
  reconnect: boolean;
  ready: boolean;
  armed: boolean;
  submitting: boolean;
  archivedTarget?: boolean;
}): boolean {
  if (!options.ready || options.submitting || options.archivedTarget) return false;
  return !options.reconnect || options.armed;
}

/** A one-shot latch for selection and submit handlers; failing an attempt resets it for a retry. */
export function createOnceGate() {
  let taken = false;
  return {
    take() {
      if (taken) return false;
      taken = true;
      return true;
    },
    reset() {
      taken = false;
    },
    get taken() {
      return taken;
    },
  };
}

export function reuseNotice(reused: { archived: boolean }): { tone: "info" | "warning"; message: string } {
  if (reused.archived) {
    return {
      tone: "warning",
      message:
        "This quick chat is already linked to an archived project chat. Restore that project chat before reconnecting, or choose another target.",
    };
  }
  return {
    tone: "info",
    message:
      "This quick chat is already linked to this target. Reconnecting reuses the existing project chat and won't send conversation history, transcript or workspace files again. Only the archive option applies.",
  };
}

export function reconnectSummary(target: string, archiveAfterReconnect: boolean): { target: string; outcome: string } {
  return {
    target,
    outcome: archiveAfterReconnect
      ? "This quick chat will be archived after reconnecting."
      : "This quick chat will stay in Quick chats after reconnecting.",
  };
}

export function resolveArchiveAfterConnect(choice: boolean | undefined, preference: boolean): boolean {
  return choice ?? preference;
}
