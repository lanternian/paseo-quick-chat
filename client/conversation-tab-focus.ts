/**
 * Remembers a keyboard/mouse tab activation across the page switch. Chats and Sessions render
 * ConversationTabs under different page components, so switching remounts the tab strip; the
 * newly mounted selected tab consumes this one-shot request to keep focus in place. Each Hub owns
 * its own coordinator so another Hub cannot consume a stale request.
 */
export function createTabFocusCoordinator() {
  let pending: string | null = null;
  return {
    /** Returns true when a focus restore should follow the switch. */
    press(id: string, selected: boolean, hadFocus: boolean): boolean {
      if (selected) return false;
      pending = hadFocus ? id : null;
      return hadFocus;
    },
    consume(view: string): boolean {
      if (pending !== view) return false;
      pending = null;
      return true;
    },
    clear() {
      pending = null;
    },
  };
}

export type TabFocusCoordinator = ReturnType<typeof createTabFocusCoordinator>;

export interface TabKeyEvent {
  key?: string;
  repeat?: boolean;
  nativeEvent?: { key?: string; repeat?: boolean };
  preventDefault?: () => void;
  stopPropagation?: () => void;
}

/**
 * Web tabs are rendered as role=tab (not a button), so React Native Web does not turn Space into
 * a press and lets it scroll. Handle Space here only; Enter stays with Pressable to avoid firing
 * twice. Returns whether the key should activate the tab.
 */
export function handleTabSpaceKey(event: TabKeyEvent): boolean {
  const key = event.nativeEvent?.key ?? event.key;
  if (key !== " " && key !== "Spacebar") return false;
  event.preventDefault?.();
  event.stopPropagation?.();
  return !(event.nativeEvent?.repeat ?? event.repeat ?? false);
}
