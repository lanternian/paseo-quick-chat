import { expect, it } from "vitest";
import {
  RECONNECT_CONFIRM_DELAY_MS,
  canConfirmReconnect,
  createOnceGate,
  pickerAction,
  reconnectSummary,
  resolveArchiveAfterConnect,
  reuseNotice,
} from "./reconnect";

it("keeps the one-click path for first connects but always reviews reconnects", () => {
  expect(RECONNECT_CONFIRM_DELAY_MS).toBeGreaterThan(0);
  expect(pickerAction({ reconnect: false, advanced: false })).toBe("direct");
  expect(pickerAction({ reconnect: false, advanced: true })).toBe("review");
  expect(pickerAction({ reconnect: true, advanced: false })).toBe("review");
  expect(pickerAction({ reconnect: true, advanced: true })).toBe("review");
});

it("requires an armed confirmation for reconnects and blocks repeated or archived sends", () => {
  const base = { ready: true, submitting: false, archivedTarget: false };
  expect(canConfirmReconnect({ ...base, reconnect: false, armed: false })).toBe(true);
  expect(canConfirmReconnect({ ...base, reconnect: true, armed: false })).toBe(false);
  expect(canConfirmReconnect({ ...base, reconnect: true, armed: true })).toBe(true);
  expect(canConfirmReconnect({ ...base, reconnect: true, armed: true, submitting: true })).toBe(false);
  expect(canConfirmReconnect({ ...base, reconnect: true, armed: true, archivedTarget: true })).toBe(false);
  expect(canConfirmReconnect({ ...base, reconnect: true, armed: true, ready: false })).toBe(false);
});

it("drops repeated selection or confirmation attempts until reset", () => {
  const gate = createOnceGate();
  expect(gate.take()).toBe(true);
  expect(gate.take()).toBe(false);
  expect(gate.taken).toBe(true);
  gate.reset();
  expect(gate.take()).toBe(true);
});

it("explains reuse without resending history or files and warns on archived targets", () => {
  const notice = reuseNotice({ archived: false });
  expect(notice.tone).toBe("info");
  expect(notice.message).toMatch(/reuses the existing project chat/i);
  expect(notice.message).toMatch(/won't send conversation history, transcript or workspace files again/i);
  expect(notice.message).toMatch(/archive option/i);
  const archived = reuseNotice({ archived: true });
  expect(archived.tone).toBe("warning");
  expect(archived.message).toMatch(/archived project chat/i);
  expect(archived.message).toMatch(/Restore/i);
});

it("shows the target and chosen archive outcome in the reconnect summary", () => {
  expect(reconnectSummary("/repo", true)).toEqual({
    target: "/repo",
    outcome: "This quick chat will be archived after reconnecting.",
  });
  expect(reconnectSummary("/repo", false)).toEqual({
    target: "/repo",
    outcome: "This quick chat will stay in Quick chats after reconnecting.",
  });
});

it("passes an explicit archive choice and otherwise follows preferences", () => {
  expect(resolveArchiveAfterConnect(undefined, true)).toBe(true);
  expect(resolveArchiveAfterConnect(undefined, false)).toBe(false);
  expect(resolveArchiveAfterConnect(false, true)).toBe(false);
  expect(resolveArchiveAfterConnect(true, false)).toBe(true);
});
