import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { order, reveal } from "./shared/rpc";
import type { PluginServerContext, PluginSettingsState } from "@getpaseo/plugin/server";
import { Store } from "./server/state";
import { nativeChats } from "./server/native";
import { snapshot, linkedChats, mutate } from "./server/catalog";
import { prepare, browse, inspect, projectDirectory } from "./server/files";
import { chatProject, listChats, listLinkedChats, change, location, files, readFile, preview, request } from "./shared/rpc";
import { Chats, defaultScratchDir } from "./server/chats";
import { preferences, type Preferences } from "./shared/preferences";
import { folderSearch, shortPath } from "./server/folders";
import { connectChat, connectDirect, findFolders, listProjects } from "./shared/rpc";

import registerHistory from "./server/history/register";

export default function contribute(server: PluginServerContext) {
  const store = new Store();
  const directory = defaultScratchDir();
  const folders = folderSearch();

  let current: Preferences = {
    scratchRoot: "",
    pinsFirst: true,
    archiveAfterConnect: true,
    noProjectNote: true,
  };
  const settings = server.registerSettings(preferences);
  const apply = (state: PluginSettingsState<typeof preferences.schema>) => {
    if (state.status === "ready") current = state.values;
  };
  const loaded = settings
    .read()
    .then(apply, (error: unknown) => console.error("[Quick Chat] could not read preferences", error));
  const stopSettings = settings.subscribe(apply);

  const native = nativeChats(directory, store, async () => {
    await loaded;
    return current.scratchRoot;
  });
  const chats = new Chats(directory, undefined, native.owns);
  server.addHook("workspace.create.before", async ({ request }, { paseo }) => native.before(request, paseo));
  server.addHook("workspace.create.after", async ({ workspace }) => native.after(workspace));

  // Added each time a chat's session opens, through Paseo's own instructions for plugins, so it
  // isn't saved on the agent: turning the preference off applies to existing chats too, and it
  // reaches resumed sessions and chats switched to another provider.
  server.addHook("agent.open.before", async ({ request }) => {
    await loaded;
    try {
      await store.ready();
    } catch {
      return;
    }
    const note = [
      current.noProjectNote ? chats.noteFor(request.cwd) : null,
      native.owns(request.cwd)
        ? "Use work/ for drafts and intermediate files. Put final deliverables in outputs/."
        : null,
    ]
      .filter(Boolean)
      .join(" ");
    if (!note) return undefined;
    return { ...request, appendSystemPrompt: [...(request.appendSystemPrompt ?? []), note] };
  });

  server.handle(location, async ({ cwd }) => {
    await store.ready();
    return chats.isChat(cwd);
  });
  server.handle(chatProject, async (_, { paseo }) => ({ projectId: await chats.projectId(paseo) }));
  server.handle(listChats, async (_, { paseo }) => snapshot(paseo, store, chats, native.pendingDirectories()));
  server.handle(listLinkedChats, async ({ id }, { paseo }) => linkedChats(paseo, id));
  server.handle(change, async (i, { paseo }) => {
    await store.ready();
    if (i.action === "view")
      await store.edit((s) => {
        s.view = i.view;
      });
    else await mutate(paseo, store, i.id, i.action, i.action === "rename" ? i.title : undefined);
    return true;
  });
  server.handle(order, async ({ ids }) => {
    await store.edit((s) => {
      const moved = [...new Set(ids)].filter((x) => s.pins.includes(x));
      const selected = new Set(moved);
      s.pins = s.pins.map((id) => (selected.has(id) ? moved.shift()! : id));
    });
    return true;
  });
  server.handle(reveal, async ({ id }, { paseo }) => {
    await store.ready();
    const { root } = await browse(paseo, id, chats, store);
    if (process.platform === "win32") {
      await promisify(execFile)("explorer.exe", [root], { timeout: 10000 }).catch((e) => {
        if (e.code !== 1) throw e;
      });
    } else
      await promisify(execFile)(process.platform === "darwin" ? "open" : "xdg-open", [root], { timeout: 10000 });
    return true;
  });
  server.handle(files, async ({ id }, { paseo }) => {
    await store.ready();
    return browse(paseo, id, chats, store);
  });
  server.handle(readFile, async ({ id, name }, { paseo }) => {
    await store.ready();
    return inspect(await browse(paseo, id, chats, store), name);
  });
  server.handle(preview, async (i, { paseo }) => {
    await store.ready();
    return prepare(paseo, chats, store, i);
  });
  server.handle(listProjects, async (_input, { paseo }) => {
    // The picker is opening: start listing folders, so its first search doesn't wait.
    folders.warm();
    await store.ready();
    return { projects: await chats.projects(paseo) };
  });
  server.handle(findFolders, async ({ query }) => {
    try {
      const found = await folders.find(query);
      return {
        folders: found.map((directory) => ({ directory, shortDirectory: shortPath(directory) })),
        error: null,
      };
    } catch (error) {
      return { folders: [], error: error instanceof Error ? error.message : String(error) };
    }
  });
  server.handle(connectDirect, async (input, { paseo }) => {
    await store.ready();
    const prefs = await settings.read();
    if (prefs.status !== "ready") throw Error("Check Quick Chat preferences before connecting.");
    const target = "directory" in input
      ? { directory: await projectDirectory(input.directory, chats, store) }
      : { workspaceId: input.workspaceId };
    return chats.connect(paseo, { agentId: input.agentId, ...target, archiveOriginal: prefs.values.archiveAfterConnect });
  });
  server.handle(connectChat, async (input, { paseo }) => {
    await store.ready();
    const r = request.parse(input);
    const check = await prepare(paseo, chats, store, r);
    if (check.version !== input.version) throw Error("Files or conversation changed. Refresh preview.");
    const target = r.workspaceId ? { workspaceId: r.workspaceId } : { directory: check.directory };
    return chats.connect(paseo, {
      agentId: r.agentId,
      ...target,
      archiveOriginal: input.archiveOriginal,
      expectedReused: check.reused,
      prepare: async (dir) => {
        const result = await prepare(paseo, chats, store, r, { dir, version: input.version });
        const saved = result.copies.filter((f) => !f.conflict).map((f) => f.as);
        return result.text + (saved.length ? "\nFiles copied to project: " + JSON.stringify(saved) : "");
      },
    });
  });

  const closeHistory = registerHistory(server, chats);
  return async () => {
    stopSettings();
    folders.close();
    await closeHistory();
  };
}
