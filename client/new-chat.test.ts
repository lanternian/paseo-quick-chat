import { afterEach, expect, it, vi } from "vitest";
import type { PluginClientContext } from "@getpaseo/plugin/client";
import { clearReturnState, returnState, trackReturnState } from "./conversation-navigation";
import { consumeLaunch, newChatScreen, openNewChat, openNewChatFromCommand, sendFirstMessage } from "./new-chat";
import { openWebDraft } from "./web";

vi.mock("react-native", () => ({ Platform: { OS: "web" } }));

afterEach(() => vi.unstubAllGlobals());

it("opens the native No project composer for this host without allocating a workspace", () => {
  const pushState = vi.fn(), replaceState = vi.fn(), dispatch = vi.fn();
  vi.stubGlobal("history", { pushState, replaceState });
  vi.stubGlobal("PopStateEvent", Event);
  vi.stubGlobal("dispatchEvent", dispatch);
  const openScreen = vi.fn();
  openNewChat({ host: { id: "host & 1", label: "Test" }, openScreen });
  expect(pushState).toHaveBeenCalledWith(null, "", "/new?serverId=host%20%26%201&noProject=1");
  expect(openScreen).not.toHaveBeenCalled();
  expect(dispatch.mock.calls[0]?.[0].type).toEqual("popstate");
  openWebDraft("host", true);
  expect(replaceState).toHaveBeenCalledWith(null, "", "/new?serverId=host&noProject=1");
});

it("only redirects on deliberate launches, including a second click after Back", () => {
  const first = newChatScreen();
  expect(consumeLaunch(first.params.launch)).toBe(true);
  expect(consumeLaunch(first.params.launch)).toBe(false);
  const second = newChatScreen();
  expect(consumeLaunch(first.params.launch)).toBe(false);
  expect(consumeLaunch(second.params.launch)).toBe(true);
});

it("opens a draft when the client cannot navigate to the parameterized route", () => {
  vi.stubGlobal("history", undefined);
  const openScreen = vi.fn();
  openNewChat({ host: { id: "host", label: "Test" }, openScreen });
  expect(openScreen).toHaveBeenCalledWith({ screenId: "new", params: { launch: expect.any(String) } });
});

it("waits for a message and requests the managed workspace and first agent in one submission", async () => {
  const create = vi.fn(async ({ onEvent }) => {
    onEvent({ agentId: "first" });
    return { id: "workspace" };
  });
  const client = { paseo: { workspaces: { create } } } as unknown as PluginClientContext;
  await expect(sendFirstMessage(client, "test/model", "  ", "key")).rejects.toThrow();
  expect(create).not.toHaveBeenCalled();
  expect(await sendFirstMessage(client, "test/model", "hello", "key")).toBe("first");
  expect(create).toHaveBeenCalledTimes(1);
  expect(create.mock.calls[0]?.[0]).toMatchObject({
    source: { kind: "managed_directory" }, idempotencyKey: "key", firstAgentContext: { prompt: "hello" },
    agent: { config: { provider: "test/model" }, prompt: "hello" },
  });
});

const HOST = "host-1";
const DRAFT = "/new?serverId=host-1&noProject=1";

/** A browser history that, like the real one, grows on every push. */
function stubBrowser(start: string) {
  const entries = [start];
  let at = 0;
  const show = () => {
    const url = new URL(entries[at]!, "http://paseo.test");
    vi.stubGlobal("location", { pathname: url.pathname, search: url.search });
  };
  const push = (url: string) => { entries.splice(++at, Infinity, url); show(); };
  vi.stubGlobal("history", {
    pushState: (_: null, __: string, url: string) => push(url),
    replaceState: (_: null, __: string, url: string) => { entries[at] = url; show(); },
  });
  vi.stubGlobal("PopStateEvent", Event);
  const dispatch = vi.fn(() => true);
  vi.stubGlobal("dispatchEvent", dispatch);
  show();
  return { entries, dispatch, push, back: () => { at--; show(); return entries[at]; } };
}

/** Paseo 0.22.4 remounts /new, resetting its pickers, when this changes. */
function hostScreen(url: string) {
  const query = new URL(url, "http://paseo.test").searchParams;
  const [serverId, dir, name, projectId, draftId] =
    ["serverId", "dir", "name", "projectId", "draftId"].map(key => query.get(key));
  return { key: JSON.stringify([serverId, dir, name, projectId, draftId, query.get("noProject")]), draftId };
}

it("resets the draft screen in place each time + or the command is used on it", () => {
  const browser = stubBrowser("/list");
  const openScreen = vi.fn();
  const plus = () => openNewChat({ host: { id: HOST, label: "Test" }, openScreen });
  plus();
  expect(browser.entries).toEqual(["/list", DRAFT]);
  const screens = [hostScreen(browser.entries[1]!)];
  for (const again of [plus, plus, () => openNewChatFromCommand(HOST, openScreen)]) {
    browser.dispatch.mockClear();
    again();
    expect(browser.dispatch).toHaveBeenCalledTimes(1);
    expect(browser.entries).toHaveLength(2);
    expect(browser.entries[1]).toMatch(/^\/new\?serverId=host-1&noProject=1&name=quick-chat-/);
    screens.push(hostScreen(browser.entries[1]!));
  }
  // A new screen every time, always over the same unsent draft.
  expect(new Set(screens.map(screen => screen.key)).size).toBe(screens.length);
  expect(screens.every(screen => screen.draftId === null)).toBe(true);
  expect(openScreen).not.toHaveBeenCalled();
  expect(browser.back()).toBe("/list");
});

it("does not treat another host's reset draft as its own", () => {
  const from = "/new?serverId=host-2&noProject=1&name=quick-chat-old";
  const browser = stubBrowser(from);
  openNewChat({ host: { id: HOST, label: "Test" }, openScreen: vi.fn() });
  expect(browser.entries).toEqual([from, DRAFT]);
});

it.each([
  "/new?serverId=host-2&noProject=1",
  "/new?serverId=host-1",
  "/new?serverId=host-1&projectId=p",
  "/new?serverId=host-1&noProject=1&projectId=p",
  "/new?serverId=host-1&noProject=1&dir=%2Fsample",
  "/new?serverId=host-1&noProject=1&name=Sample",
  "/new?serverId=host-1&noProject=1&draftId=fork",
  "/h/host-1/new?serverId=host-1&noProject=1",
])("still enters the no-project draft from %s", from => {
  const browser = stubBrowser(from);
  openNewChat({ host: { id: HOST, label: "Test" }, openScreen: vi.fn() });
  expect(browser.entries).toEqual([from, DRAFT]);
});

it("recognizes the same draft when the router reorders its params", () => {
  const browser = stubBrowser("/new?noProject=1&serverId=host-1");
  openNewChat({ host: { id: HOST, label: "Test" }, openScreen: vi.fn() });
  expect(browser.entries).toHaveLength(1);
  expect(browser.entries[0]).toContain("&name=quick-chat-");
});

it("routes the command through the launcher away from the draft, or before the host is known", () => {
  stubBrowser("/new?serverId=host-2&noProject=1");
  const openScreen = vi.fn();
  openNewChatFromCommand(HOST, openScreen);
  openNewChatFromCommand(undefined, openScreen);
  expect(openScreen).toHaveBeenCalledTimes(2);
  expect(openScreen).toHaveBeenLastCalledWith({ screenId: "new", params: { launch: expect.any(String) } });
});

it.each([
  ["+ and New", () => openNewChat({ host: { id: HOST, label: "Test" }, openScreen: vi.fn() })],
  ["the command", () => openNewChatFromCommand(HOST, vi.fn())],
])("remembers the mounted list when leaving through %s", (_, leave) => {
  const browser = stubBrowser("/list");
  const state = returnState(HOST, "chats");
  Object.assign(state, { search: "开题", filter: "archived", relevance: true, chats: { y: 120 } });
  const unmount = trackReturnState(HOST, "chats", () => state);
  const unmountOther = trackReturnState("host-2", "chats", () => ({ ...state, search: "other" }));
  leave();
  unmount();
  // Pressing again on the draft, with the list gone, must not lose what was saved.
  leave();
  expect(returnState(HOST, "chats")).toEqual(state);
  expect(returnState("host-2", "chats").search).toBe("");
  if (browser.entries.length > 1) expect(browser.back()).toBe("/list");
  unmountOther();
  clearReturnState(HOST, "chats");
});
