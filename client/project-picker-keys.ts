export interface PickerKeyState {
  key?: string;
  isComposing?: boolean;
  keyCode?: number;
}

export interface PickerKeyEvent {
  nativeEvent?: PickerKeyState | null;
}

export type PickerKeyAction = "ignore" | "next" | "previous" | "connect" | "cancel" | "none";

/** True while an IME is composing, including WebKit's keyCode 229 fallback. */
export function isImeComposing(event: PickerKeyEvent | null | undefined): boolean {
  const native = event?.nativeEvent;
  if (!native) return false;
  if (native.isComposing === true) return true;
  const code = Number(native.keyCode ?? (event as PickerKeyState | undefined)?.keyCode);
  return code === 229;
}

/**
 * Keyboard actions for the project picker. While composing, every key belongs to the IME:
 * Enter must not connect, arrows must not move the highlight and Escape must not cancel.
 * Once composition ends, normal keyboard navigation and connection work as before.
 */
export function pickerKeyAction(event: PickerKeyEvent | null | undefined): PickerKeyAction {
  if (isImeComposing(event)) return "ignore";
  switch (event?.nativeEvent?.key) {
    case "ArrowDown":
      return "next";
    case "ArrowUp":
      return "previous";
    case "Enter":
      return "connect";
    case "Escape":
      return "cancel";
    default:
      return "none";
  }
}
