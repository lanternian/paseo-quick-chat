import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import {
  type Agent,
  type PaseoApi,
  type Chats,
  listAgents,
  listWorkspaces,
  workspaceDir,
  CONNECTED_FROM_LABEL,
  isBusy,
} from "./chats";
import { home, type Store } from "./state";
import type { Row, Catalog } from "../shared/rpc";
import { clean } from "./files";

export function status(a: Agent): Row["status"] {
  if (a.pendingPermissions?.length || a.attentionReason === "permission") return "Needs input";
  if (a.status === "error" || a.attentionReason === "error") return "Failed";
  if (a.waitingOn) return "Waiting";
  if (isBusy(a)) return "Working";
  if (a.requiresAttention) return "Ready to review";
  if (a.backgroundWork?.count) return "Waiting";
  return "Done";
}

// Sessions are allocated under <root>/<date>/<id>. Query each custom root once,
// then check exact ownership so unrelated folders under it never become chats.
function chatRoots(directory: string, sessions: Iterable<string>) {
  const roots = new Set([directory]);
  for (const cwd of sessions) {
    const parent = path.dirname(cwd);
    roots.add(/^\d{4}-\d{2}-\d{2}$/.test(path.basename(parent)) ? path.dirname(parent) : cwd);
  }
  return roots;
}

export async function linkedChats(p: PaseoApi, id: string) {
  const targets = await listAgents(p, { labels: { [CONNECTED_FROM_LABEL]: id } });
  return targets.map((a) => ({ id: a.id, title: a.title?.trim() || "Untitled chat", archived: !!a.archivedAt }));
}

export async function snapshot(
  p: PaseoApi,
  store: Store,
  chats: Chats,
  pending: Iterable<string> = []
): Promise<Catalog> {
  await store.ready();
  const roots = chatRoots(chats.directory, [...Object.values(store.data.sessions), ...pending]);
  const results = await Promise.all([...roots].map(async (cwd) => {
    const [agents, spaces] = await Promise.all([listAgents(p, { cwd }), listWorkspaces(p, true, cwd)]);
    return { agents, spaces };
  }));
  // A custom root may overlap the default directory or an earlier root.
  const agents = new Map(results.flatMap((r) => r.agents.map((a) => [a.id, a] as const)));
  const spaces = new Map(results.flatMap((r) => r.spaces.map((w) => [w.id, w] as const)));
  const occupied = new Set([...agents.values()].map((a) => a.workspaceId));
  const rows: Row[] = [];
  for (const a of agents.values()) {
    if (!chats.isChat(a.cwd)) continue;
    rows.push({
      id: a.id,
      workspaceId: a.workspaceId ?? "",
      title: a.title?.trim() || "Untitled chat",
      provider: a.provider,
      archived: !!a.archivedAt,
      status: status(a),
      updated: Date.parse(a.updatedAt) || 0,
      created: Date.parse(a.createdAt) || 0,
      prompt: Date.parse(a.lastUserMessageAt || "") || 0,
    });
  }
  const empty = [...spaces.values()]
    .filter((w) => w.background && !occupied.has(w.id) && store.data.sessions[w.id] === workspaceDir(w))
    .map((w) => ({ id: w.id, path: workspaceDir(w) }));
  const visible = new Set(rows.map((row) => row.id));
  const pins = store.data.pins.filter((id) => visible.has(id));
  return { rows, pins, view: store.data.view, empty };
}

async function rename(id: string, name: string) {
  const args = ["agent", "update", id, "--name", name, "--home", home, "--json"];
  const opts = { timeout: 20000, windowsHide: true };
  if (process.platform !== "win32") return promisify(execFile)("paseo", args, opts);
  const app = path.join(process.env.LOCALAPPDATA || "", "Programs", "Paseo");
  const root = path.join(app, "resources");
  return promisify(execFile)(
    path.join(app, "Paseo.exe"),
    [
      path.join(root, "app.asar.unpacked/dist/daemon/node-entrypoint-runner.js"),
      "node-script",
      path.join(root, "app.asar/node_modules/@getpaseo/cli/dist/index.js"),
      ...args,
    ],
    { ...opts, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", PASEO_NODE_ENV: "production" } }
  );
}
export async function mutate(p: PaseoApi, store: Store, id: string, act: string, title?: string) {
  if (act === "empty") {
    const w = await p.workspaces.ref(id).refresh();
    if (
      !w?.background ||
      store.data.sessions[id] !== workspaceDir(w) ||
      (await listAgents(p, { workspaceId: id })).some((a) => a.workspaceId === id)
    )
      throw Error("Workspace is in use.");
    await clean(workspaceDir(w), true, () => p.workspaces.ref(id).archive());
    await store.edit((s) => {
      delete s.sessions[id];
    });
    return;
  }
  const ref = p.agents.ref(id);
  const agent = (await ref.refresh())?.agent;
  if (!agent) throw Error("Conversation unavailable");
  if (act === "restore") {
    if (agent.archivedAt) await ref.reload();
    return;
  }
  if (act === "rename") {
    await rename(agent.id, title!);
    return;
  }
  if (act === "archive" || act === "clean") {
    if (isBusy(agent) || agent.pendingPermissions.length) throw Error("Finish the current turn first.");
    if (act === "archive") await ref.archive();
    else {
      if (
        !store.owns(agent.cwd) ||
        (await listAgents(p, { cwd: agent.cwd })).some((a) => a.id !== id && !path.relative(a.cwd, agent.cwd))
      )
        throw Error("This folder is shared.");
      await clean(agent.cwd, false);
    }
    return;
  }
  await store.edit((s) => {
    const i = s.pins.indexOf(id);
    if (i >= 0) s.pins.splice(i, 1);
    if (act !== "unpin") s.pins.splice(act === "up" ? Math.max(0, i - 1) : act === "down" ? i + 1 : 0, 0, id);
  });
}
