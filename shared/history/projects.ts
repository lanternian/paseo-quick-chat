import type { ProjectSummary, WorkspaceSummary } from "./contracts";
import { type HistoryWorkspace, NO_PROJECT, projectLabel } from "./model";

export function historicalRoot(workspace: WorkspaceSummary): string {
  return workspace.mainRepoRoot || (workspace.kind === "worktree" ? "" : workspace.cwd);
}

export function pathKey(path: string): string {
  if (!path) return "";
  return /^[A-Za-z]:[\\/]|^\\\\/.test(path)
    ? path.replaceAll("/", "\\").replace(/\\+$/, "").toLowerCase()
    : path.replace(/\/+$/, "");
}

function folderBaseName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? "";
}

export type ProjectGroupStatus = "Current" | "Removed" | "Unassigned";

export interface ProjectGroup {
  /** Stable key: normalized folder path when unique, otherwise projectId or "unassigned". */
  key: string;
  /** Every projectId merged into this group (e.g. a re-added folder keeps old archived IDs). */
  projectIds: string[];
  title: string;
  status: ProjectGroupStatus;
  count: number;
}

/**
 * Groups workspaces by project, merging removed project records whose unique folder matches a
 * current project (or another removed record for the same folder) so removing and re-adding a
 * folder in Paseo stays one project instead of duplicating.
 */
export function groupProjects(
  rows: readonly HistoryWorkspace[],
  projects: readonly ProjectSummary[],
): ProjectGroup[] {
  const groups = new Map<string, ProjectGroup>();
  const currentById = new Map<string, ProjectSummary>();
  const currentByPath = new Map<string, ProjectSummary>();

  function makeCurrent(project: ProjectSummary): ProjectGroup {
    const key = pathKey(project.rootPath) || project.projectId;
    return {
      key,
      projectIds: [project.projectId],
      title: projectLabel(project),
      status: "Current",
      count: 0,
    };
  }

  for (const project of projects) {
    currentById.set(project.projectId, project);
    const normalized = pathKey(project.rootPath);
    if (normalized && !currentByPath.has(normalized)) currentByPath.set(normalized, project);
  }

  // First pass: resolve each removed projectId's distinct folder paths so a multi-folder project
  // stays intact instead of splitting across its workspaces' subfolders.
  const removedPathsById = new Map<string, Map<string, string>>();
  for (const row of rows) {
    if (row.synthetic) continue;
    const rawId = row.workspace.projectId;
    if (!rawId || row.project || currentById.has(rawId)) continue;
    const root = historicalRoot(row.workspace);
    const normalized = pathKey(root);
    let paths = removedPathsById.get(rawId);
    if (!paths) {
      paths = new Map();
      removedPathsById.set(rawId, paths);
    }
    if (normalized && !paths.has(normalized)) paths.set(normalized, root);
  }

  for (const row of rows) {
    if (row.synthetic) continue;
    const rawId = row.workspace.projectId;
    let matchedCurrent = row.project ?? (rawId ? currentById.get(rawId) : undefined) ?? null;

    const removedPaths = rawId && !matchedCurrent ? removedPathsById.get(rawId) : undefined;
    const uniquePath = removedPaths && removedPaths.size === 1 ? [...removedPaths.values()][0] ?? "" : "";
    const uniqueKey = uniquePath ? pathKey(uniquePath) : "";

    if (!matchedCurrent && uniqueKey) {
      matchedCurrent = currentByPath.get(uniqueKey) ?? null;
    }

    let key: string;
    if (matchedCurrent) {
      key = pathKey(matchedCurrent.rootPath) || matchedCurrent.projectId;
    } else if (rawId) {
      key = uniqueKey || rawId;
    } else {
      key = "unassigned";
    }

    let group = groups.get(key);
    if (!group) {
      if (matchedCurrent) {
        group = makeCurrent(matchedCurrent);
      } else if (rawId) {
        // For multi-folder removed projects, pick the shortest path (typically the parent folder).
        const displayPath =
          uniquePath ||
          [...(removedPaths?.values() ?? [])].sort((a, b) => a.length - b.length)[0] ||
          "";
        group = {
          key,
          projectIds: [rawId],
          title: folderBaseName(displayPath) || rawId,
          status: "Removed",
          count: 0,
        };
      } else {
        group = {
          key: "unassigned",
          projectIds: [NO_PROJECT],
          title: "No project",
          status: "Unassigned",
          count: 0,
        };
      }
      groups.set(key, group);
    }

    if (rawId && !group.projectIds.includes(rawId)) {
      group.projectIds.push(rawId);
    }
    group.count++;
  }

  return [...groups.values()];
}
