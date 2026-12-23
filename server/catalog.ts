import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import {
  type PaseoApi,
  type Chats,
  listAgents,
  listWorkspaces,
  workspaceDir,
  CONNECTED_FROM_LABEL,
  refreshAgent,
  isBusy,
} from "./chats";
import { home, type Store } from "./state";
import type { Row, Catalog } from "../shared/rpc";
import { clean } from "./files";
import { loadAgentRecords } from "./history/census";
import { status } from "../shared/status";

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

/**
 * Paseo only lists active workspaces; archived workspaces (and workspaces of archived
 * projects) are absent from the list. A non-empty workspace id that is missing from it
 * therefore resolves to Paseo's workspace recovery page instead of the agent.
 */
function workspaceArchived(
  workspaceId: string | null | undefined,
  spaces: ReadonlyMap<string, object>
): boolean {
  if (!workspaceId) return false;
  const space = spaces.get(workspaceId) as { archivedAt?: string | null; archivingAt?: string | null } | undefined;
  return !space || Boolean(space.archivedAt) || Boolean(space.archivingAt);
}

export async function linkedChats(p: PaseoApi, id: string) {
  const [targets, spaces] = await Promise.all([
    listAgents(p, { labels: { [CONNECTED_FROM_LABEL]: id } }),
    listWorkspaces(p, true),
  ]);
  const active = new Map(spaces.map((w) => [w.id, w] as const));
  const unknown = new Set<string>();
  if (typeof p.workspaces?.ref === "function") {
    await Promise.all(targets.map(async (agent) => {
      if (!agent.workspaceId || active.has(agent.workspaceId)) return;
      try {
        const workspace = await p.workspaces.ref(agent.workspaceId).refresh();
        if (workspace && !workspace.archivingAt) active.set(agent.workspaceId, workspace);
      } catch {
        unknown.add(agent.workspaceId);
      }
    }));
  }
  return targets.map((a) => ({
    id: a.id,
    title: a.title?.trim() || "Untitled chat",
    archived: !!a.archivedAt,
    workspaceArchived: workspaceArchived(a.workspaceId, active) && !unknown.has(a.workspaceId ?? ""),
  }));
}

export async function snapshot(
  p: PaseoApi,
  store: Store,
  chats: Chats
): Promise<Catalog> {
  const roots = chatRoots(chats.directory, Object.values(store.data.sessions));
  const [results, activeSpaces, records] = await Promise.all([
    Promise.all([...roots].map(cwd => listAgents(p, { cwd }))),
    listWorkspaces(p, true),
    loadAgentRecords(),
  ]);
  const agents = new Map(results.flat().map(a => [a.id, a] as const));
  const active = new Map(activeSpaces.map((w) => [w.id, w] as const));
  // A host may still have a usable workspace omitted from a filtered listing; ask the host
  // about the specific id before treating it as archived/unavailable.
  const unknown = new Set<string>();
  if (typeof p.workspaces?.ref === "function") {
    const missing = new Set(
      [...agents.values()]
        .map((agent) => agent.workspaceId)
        .filter((id): id is string => Boolean(id) && !active.has(id!))
    );
    await Promise.all([...missing].map(async (id) => {
      try {
        const workspace = await p.workspaces.ref(id).refresh();
        if (workspace && !workspace.archivingAt) active.set(id, workspace);
      } catch {
        // A transient host failure is not evidence that the workspace is archived.
        unknown.add(id);
      }
    }));
  }
  const occupied = new Set<string | null | undefined>([...agents.values()].map((a) => a.workspaceId));
  const rows: Row[] = [];
  for (const a of agents.values()) {
    if (!chats.isChat(a.cwd, a.workspaceId)) continue;
    rows.push({
      id: a.id,
      workspaceId: a.workspaceId ?? "",
      title: a.title?.trim() || "Untitled chat",
      workspaceTitle: chats.native.title(a.cwd, a.workspaceId, chats.directory),
      provider: a.provider,
      archived: !!a.archivedAt,
      workspaceArchived: chats.native.owns(a.cwd, a.workspaceId)
        ? chats.native.archived(a.workspaceId)
        : workspaceArchived(a.workspaceId, active) && !unknown.has(a.workspaceId ?? ""),
      status: status(a),
      updated: Date.parse(a.updatedAt) || 0,
      created: Date.parse(a.createdAt) || 0,
      prompt: Date.parse(a.lastUserMessageAt || "") || 0,
    });
  }
  // Plugin IPC in 0.22.4 omits projectless agents. It also drops archived
  // conversations whose former project no longer exists. Keep their IDs intact.
  for (const a of records) {
    if (agents.has(a.id) || !chats.isChat(a.cwd, a.workspaceId)) continue;
    const native = chats.native.owns(a.cwd, a.workspaceId);
    if (!native && !a.archivedAt) continue;
    occupied.add(a.workspaceId);
    rows.push({
      id: a.id,
      workspaceId: a.workspaceId ?? "",
      title: a.title?.trim() || "Untitled chat",
      workspaceTitle: chats.native.title(a.cwd, a.workspaceId, chats.directory),
      provider: a.provider,
      archived: !!a.archivedAt,
      workspaceArchived: native ? chats.native.archived(a.workspaceId) : workspaceArchived(a.workspaceId, active),
      status: status({ ...a, status: a.lastStatus }),
      updated: Date.parse(a.updatedAt || a.lastActivityAt || "") || 0,
      created: Date.parse(a.createdAt) || 0,
      prompt: Date.parse(a.lastUserMessageAt || "") || 0,
    });
  }
  const empty = activeSpaces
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
      (await loadAgentRecords()).some(a => a.workspaceId === id) ||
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
  const agent = await refreshAgent(p, id);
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
        (await loadAgentRecords()).some(a => a.id !== id && !path.relative(a.cwd, agent.cwd)) ||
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
