import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { PluginHookRequests } from "@getpaseo/plugin/server";
import { Chats, type PaseoApi } from "./chats";
import { Store } from "./state";
import { nativeChats } from "./native";

let base: string;
beforeEach(async () => {
  base = await mkdtemp(path.join(tmpdir(), "quick-chat-native-"));
});
afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

function setup() {
  const directory = path.join(base, "quick-chat");
  const stateFile = path.join(base, "state.json");
  const store = new Store(stateFile);
  const custom = path.join(base, "custom");
  const scratch = vi.fn(async () => custom);
  const native = nativeChats(directory, store, scratch);
  const chats = new Chats(directory, undefined, native.owns);
  const list = vi.fn(async () => ({ projects: [{ projectId: "qc", projectRootPath: directory }] }));
  const api = { projects: { list } } as unknown as PaseoApi;
  const request = {
    source: { kind: "directory", projectId: "qc", path: directory },
    idempotencyKey: "draft1",
    metadata: { color: "blue" },
    firstAgentContext: { prompt: "hello" },
    agent: {
      config: { cwd: directory, provider: "codex", model: "model", modeId: "mode", thinkingOptionId: "low" },
      labels: {},
      initialPrompt: "hello",
      clientMessageId: "draft1:initial-message",
      attachments: [{ type: "uploaded_file", id: "file", fileName: "a.txt", mimeType: "text/plain", size: 4, path: "a.txt" }],
    },
  } satisfies PluginHookRequests["workspace.create.before"];
  return { native, store, chats, list, scratch, api, request, custom, stateFile };
}

it("keeps the complete native submission, including naming context and attachments", async () => {
  const { native, store, chats, api, request, custom, stateFile } = setup();
  const draft = await native.before(request, api);
  const cwd = draft!.source.path;
  expect(path.dirname(path.dirname(cwd))).toBe(custom);
  expect(await readdir(cwd)).toEqual(["outputs", "work"]);
  expect(draft).toStrictEqual({ ...request, source: { ...request.source, path: cwd } });
  expect(request.source.path).toBe(chats.directory);
  expect(store.data.sessions).toEqual({});
  expect(chats.noteFor(cwd)).toContain("general chat");
  expect(native.owns(cwd)).toBe(true);
  await native.after({ id: "other", projectId: "different", cwd });
  await native.after({ id: "unrelated", projectId: "qc", cwd: custom });
  expect(store.data.sessions).toEqual({});
  await native.after({ id: "created", projectId: "qc", cwd });
  await native.after({ id: "duplicate", projectId: "qc", cwd });
  const reloaded = new Store(stateFile);
  await reloaded.ready();
  expect(reloaded.data.sessions).toEqual({ created: cwd });
  expect(reloaded.owns(cwd)).toBe(true);
});

it("preserves explicit foreground visibility while allocating an isolated directory", async () => {
  const { native, api, request } = setup();
  const draft = await native.before({ ...request, background: false }, api);
  expect(draft?.background).toBe(false);
  expect(draft!.source.path).not.toBe(request.source.path);
});

it("keeps concurrent submissions separate even if they finish in reverse order", async () => {
  const { native, store, api, request } = setup();
  const [a, b] = await Promise.all([
    native.before(request, api),
    native.before({ ...request, idempotencyKey: "draft2" }, api),
  ]);
  expect(a!.source.path).not.toBe(b!.source.path);
  await Promise.all([
    native.after({ id: "b", projectId: "qc", cwd: b!.source.path }),
    native.after({ id: "a", projectId: "qc", cwd: a!.source.path }),
  ]);
  expect(store.data.sessions).toEqual({ a: a!.source.path, b: b!.source.path });
});

it("ignores other projects, extra agents, nested paths and non-chat requests", async () => {
  const { native, api, request, scratch, list } = setup();
  const nested = path.join(request.source.path, "existing");
  for (const patch of [
    { source: { ...request.source, path: nested } },
    { source: { ...request.source, projectId: undefined } },
    { source: { kind: "worktree" as const, projectId: "qc" } },
    { agent: undefined },
    { agent: { ...request.agent, config: { ...request.agent.config, cwd: nested } } },
    { callerAgentId: "parent" },
    { background: true },
  ]) expect(await native.before({ ...request, ...patch }, api)).toBeUndefined();
  expect(list).not.toHaveBeenCalled();
  expect(await native.before({ ...request, source: { ...request.source, projectId: "wrong" } }, api)).toBeUndefined();
  expect(scratch).not.toHaveBeenCalled();
});

it("fails a bad scratch setting without launching in the shared folder", async () => {
  const { native, api, request, scratch, store } = setup();
  scratch.mockResolvedValue("relative");
  await expect(native.before(request, api)).rejects.toThrow("absolute");
  expect(store.data.sessions).toEqual({});
});
