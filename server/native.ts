import path from "node:path";
import { readWorkspaces, type WorkspaceRecord } from "./history/census";

// The live SDK omits archived workspaces. Use the same registry as Sessions,
// so archive/restore never changes membership and missing projects stay distinct.
export class Projectless {
  private directories = new Map<string, WorkspaceRecord>();

  async refresh() {
    const workspaces = await readWorkspaces();
    this.directories = new Map(workspaces.filter(w => w.projectId === null).map(w => [w.workspaceId, w]));
  }

  owns(cwd: string, workspaceId?: string | null) {
    if (workspaceId) {
      const dir = this.directories.get(workspaceId);
      return !!dir && path.relative(dir.cwd, cwd) === "";
    }
    return [...this.directories.values()].some(dir => path.relative(dir.cwd, cwd) === "");
  }

  // The sidebar name of a chat's own workspace. Only its title counts: the display name
  // is a folder name or the "New workspace" placeholder, and project workspaces are shared.
  // Older versions named the workspace of their shared folder "Quick chats"; after it moves
  // to No project that name still describes every chat in it, so it identifies none.
  title(cwd: string, workspaceId: string | null | undefined, sharedDirectory: string) {
    if (!workspaceId || !this.owns(cwd, workspaceId)) return undefined;
    const title = this.directories.get(workspaceId)?.title?.trim();
    if (title === "Quick chats" && path.relative(sharedDirectory, cwd) === "") return undefined;
    return title === "New workspace" ? undefined : title || undefined;
  }

  isPrivateDirectory(cwd: string, workspaceId?: string | null) {
    return !!workspaceId && this.directories.get(workspaceId)?.isPaseoOwnedDirectory === true &&
      this.owns(cwd, workspaceId);
  }

  archived(workspaceId?: string | null) {
    return !!workspaceId && !!this.directories.get(workspaceId)?.archivedAt;
  }

  paths() {
    return [...this.directories.values()].map(w => w.cwd);
  }
}
