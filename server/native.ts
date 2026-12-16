import path from "node:path";
import type { PluginHookRequests, PluginHookWorkspace } from "@getpaseo/plugin/server";
import type { PaseoApi } from "./chats";
import type { Store } from "./state";

type CreateRequest = PluginHookRequests["workspace.create.before"];

export function nativeChats(directory: string, store: Store, scratchRoot: () => Promise<string>) {
  // The daemon assigns the workspace ID after the before hook. Only claim directories
  // allocated by this instance, even when another plugin supplies similar metadata.
  const pending = new Map<string, { projectId: string; expires: number }>();

  async function before(request: CreateRequest, paseo: PaseoApi) {
    const { source, agent } = request;
    if (
      source.kind !== "directory" || !source.projectId || !agent ||
      request.callerAgentId || request.background || agent.callerAgentId ||
      path.relative(directory, source.path) !== "" ||
      path.relative(directory, agent.config.cwd) !== ""
    ) return;

    const { projects } = await paseo.projects.list();
    if (!projects.some((p) => p.projectId === source.projectId && !path.relative(directory, p.projectRootPath)))
      return;

    // Paseo deduplicates retries before this hook and rebases the agent's cwd on the returned source.
    const cwd = await store.allocateDirectory(await scratchRoot());
    const now = Date.now();
    for (const [dir, item] of pending) if (item.expires < now) pending.delete(dir);
    pending.set(cwd, { projectId: source.projectId, expires: now + 30 * 60_000 });
    return { ...request, source: { ...source, path: cwd } };
  }

  async function after(workspace: Pick<PluginHookWorkspace, "id" | "projectId" | "cwd">) {
    const dir = [...pending.keys()].find((cwd) => !path.relative(cwd, workspace.cwd));
    if (!dir || pending.get(dir)?.projectId !== workspace.projectId) return;
    await store.registerSession(workspace.id, dir);
    pending.delete(dir);
  }

  // Notification hooks do not block the first agent opening.
  function owns(cwd: string) {
    return store.owns(cwd) || [...pending.keys()].some((dir) => !path.relative(dir, cwd));
  }

  return { before, after, owns, pendingDirectories: () => pending.keys() };
}
