import { expect, it, vi } from "vitest";
import { createTabFocusCoordinator, handleTabSpaceKey } from "./conversation-tab-focus";

it("restores focus only for an activated tab that had focus", () => {
  const focus = createTabFocusCoordinator();
  expect(focus.consume("chats")).toBe(false);
  expect(focus.press("sessions", false, true)).toBe(true);
  expect(focus.consume("chats")).toBe(false);
  expect(focus.consume("sessions")).toBe(true);
  expect(focus.consume("sessions")).toBe(false);

  // A mouse/touch press that never focused the tab must not steal focus after the switch.
  expect(focus.press("chats", false, false)).toBe(false);
  expect(focus.consume("chats")).toBe(false);

  // Selecting the already-selected tab does nothing; a newer activation wins.
  expect(focus.press("sessions", true, true)).toBe(false);
  expect(focus.consume("sessions")).toBe(false);
  focus.press("sessions", false, true);
  focus.press("chats", false, true);
  expect(focus.consume("sessions")).toBe(false);
  expect(focus.consume("chats")).toBe(true);
});

it("keeps coordinators isolated between Hub instances and drops pending work on unmount", () => {
  const hubA = createTabFocusCoordinator();
  const hubB = createTabFocusCoordinator();
  hubA.press("sessions", false, true);
  expect(hubB.consume("sessions")).toBe(false);
  expect(hubA.consume("sessions")).toBe(true);

  hubA.press("chats", false, true);
  hubA.clear();
  const remounted = createTabFocusCoordinator();
  expect(hubA.consume("chats")).toBe(false);
  expect(remounted.consume("chats")).toBe(false);
});

it("activates web tabs on Space without scrolling and leaves Enter alone", () => {
  const preventDefault = vi.fn();
  const stopPropagation = vi.fn();
  expect(handleTabSpaceKey({ key: "Enter", preventDefault, stopPropagation })).toBe(false);
  expect(preventDefault).not.toHaveBeenCalled();
  expect(stopPropagation).not.toHaveBeenCalled();

  expect(handleTabSpaceKey({ key: " ", preventDefault, stopPropagation })).toBe(true);
  expect(preventDefault).toHaveBeenCalledTimes(1);
  expect(stopPropagation).toHaveBeenCalledTimes(1);

  expect(handleTabSpaceKey({
    nativeEvent: { key: "Spacebar", repeat: true },
    preventDefault,
    stopPropagation,
  })).toBe(false);
  expect(preventDefault).toHaveBeenCalledTimes(2);
});
