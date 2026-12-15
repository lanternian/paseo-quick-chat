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
export async function snapshot(p: PaseoApi, store: Store, chats: Chats): Promise<Catalog> {
  await store.ready();
  const [agents, spaces] = await Promise.all([listAgents(p, {}), listWorkspaces(p, true)]);
  const byId = new Map(spaces.map((s) => [s.id, s]));
  const occupied = new Set(agents.map((a) => a.workspaceId));
  const links = new Map<string, string[]>();
  function add(a: string, b: string) {
    links.set(a, [...(links.get(a) ?? []), b]);
  }
  for (const a of agents) {
    const from = a.labels?.[CONNECTED_FROM_LABEL];
    if (from) {
      add(from, a.id);
      add(a.id, from);
    }
  }
  const rows: Row[] = [];
  for (const a of agents) {
    const w = byId.get(a.workspaceId ?? "");
    const quick = chats.isChat(a.cwd);
    if (!quick && (w?.internal || w?.background || (!w && !links.has(a.id)))) continue;
    const project = quick ? "Quick chats" : w?.projectCustomName || w?.projectDisplayName || path.basename(a.cwd);
    rows.push({
      id: a.id,
      workspaceId: a.workspaceId ?? "",
      quick,
      owned: store.owns(a.cwd),
      title: a.title?.trim() || "Untitled chat",
      provider: a.provider,
      project,
      projectId: quick ? "quick" : w?.projectId || a.cwd,
      workspace: w?.title || w?.name || "",
      archived: !!a.archivedAt,
      status: status(a),
      updated: Date.parse(a.updatedAt) || 0,
      created: Date.parse(a.createdAt) || 0,
      prompt: Date.parse(a.lastUserMessageAt || "") || 0,
      links: links.get(a.id) ?? [],
    });
  }
  const empty = spaces
    .filter((w) => w.background && !occupied.has(w.id) && store.data.sessions[w.id] === workspaceDir(w))
    .map((w) => ({ id: w.id, path: workspaceDir(w) }));
  return { rows, pins: store.data.pins, view: store.data.view, empty };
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
      (await listAgents(p, {})).some((a) => a.workspaceId === id)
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
        (await listAgents(p, {})).some((a) => a.id !== id && !path.relative(a.cwd, agent.cwd))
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
