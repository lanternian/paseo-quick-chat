/** Letters and digits only, lower case: spaces, "-", "_" and capitals don't matter. */
export const squashProjectText = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

export interface SearchableProject {
  label: string;
  directory: string;
  shortDirectory?: string;
}

export interface PickerRowLike {
  key: string;
  directory?: string;
  shortDirectory?: string;
}

export interface PickerListingSection<R extends PickerRowLike> {
  key: "exact" | "projects" | "folders";
  label: string;
  rows: R[];
}

export interface PickerListing<R extends PickerRowLike> {
  sections: PickerListingSection<R>[];
  rows: R[];
  fullPathQuery: boolean;
  exactMatchIndex: number | null;
  waitingForExactMatch: boolean;
}

/**
 * True for Windows drive ("D:/...", "D:\..."), UNC ("\\srv\share\...", "//srv/share/..."),
 * and Windows backslash home ("~\...") paths, which compare case-insensitively across slashes.
 * POSIX paths ("/srv/qa/...", "~/...") stay case-sensitive.
 */
export function isWindowsPath(value: string): boolean {
  const trimmed = value.trim();
  return (
    /^[a-zA-Z]:[\\/]/.test(trimmed) ||
    /^(?:\\\\|\/\/)[^\\/]+[\\/][^\\/]+/.test(trimmed) ||
    /^~\\/.test(trimmed)
  );
}

function normalizePathWithMode(value: string, windowsStyle: boolean): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (windowsStyle) {
    const isUnc = /^(\\\\|\/\/)/.test(trimmed);
    const normalized = isUnc
      ? `//${trimmed.replace(/^(\\\\|\/\/)+/, "").replaceAll("\\", "/").replace(/\/+/g, "/")}`
      : trimmed.replaceAll("\\", "/").replace(/\/+/g, "/");
    const stripped =
      normalized.length > 1 && !/^(?:~\/|[a-zA-Z]:\/)$/.test(normalized)
        ? normalized.replace(/\/+$/, "")
        : normalized;
    return stripped.toLowerCase();
  }
  const normalized = trimmed.replace(/\/+/g, "/");
  return normalized.length > 1 && normalized !== "~/" ? normalized.replace(/\/+$/, "") : normalized;
}

/**
 * Normalizes a filesystem path for exact-path comparison and deduplication.
 * Windows drive/UNC paths fold case and slashes; POSIX paths preserve case and only normalize
 * duplicate or trailing slashes.
 */
export function normalizePickerPath(value: string): string {
  return normalizePathWithMode(value, isWindowsPath(value));
}

export function samePickerPath(a: string, b: string): boolean {
  const windowsStyle = isWindowsPath(a) || isWindowsPath(b);
  const left = normalizePathWithMode(a, windowsStyle);
  const right = normalizePathWithMode(b, windowsStyle);
  return left.length > 0 && left === right;
}

/**
 * True when the query is an explicit full filesystem path (Windows drive, UNC, POSIX root, or
 * home-relative "~/...") rather than a fuzzy keyword search.
 */
export function isFullPathQuery(query: string): boolean {
  const needle = query.trim();
  if (!needle) return false;
  return (
    /^[a-zA-Z]:[\\/]/.test(needle) ||
    /^(?:\\\\|\/\/)[^\\/]+[\\/][^\\/]+/.test(needle) ||
    /^~[\\/]/.test(needle) ||
    needle.startsWith("/")
  );
}

export function pathMatchesExactQuery(
  target: { directory?: string; shortDirectory?: string },
  query: string,
): boolean {
  if (!isFullPathQuery(query)) return false;
  return Boolean(
    (target.directory && samePickerPath(target.directory, query)) ||
      (target.shortDirectory && samePickerPath(target.shortDirectory, query)),
  );
}

/**
 * Matches saved projects against the picker query.
 * A truly empty input lists every project, but non-empty input that has no letters or digits
 * (for example "/" or "...") must not squash to an empty needle and match everything. Those
 * inputs are left to the folder search instead.
 */
export function projectMatchesQuery(project: SearchableProject, query: string): boolean {
  const needle = query.trim();
  if (!needle) return true;
  if (pathMatchesExactQuery(project, needle)) return true;
  const lower = squashProjectText(needle);
  if (!lower) return false;
  return (
    squashProjectText(project.label).includes(lower) ||
    squashProjectText(project.directory).includes(lower) ||
    (project.shortDirectory ? squashProjectText(project.shortDirectory).includes(lower) : false)
  );
}

export function filterProjects<T extends SearchableProject>(projects: readonly T[], query: string): T[] {
  const matched = projects.filter((project) => projectMatchesQuery(project, query));
  if (!isFullPathQuery(query)) return matched;
  const exact: T[] = [];
  const similar: T[] = [];
  for (const project of matched) {
    if (pathMatchesExactQuery(project, query)) exact.push(project);
    else similar.push(project);
  }
  return [...exact, ...similar];
}

/** Keeps folder rows that do not duplicate an existing saved project or open workspace path. */
export function deduplicateFolderRows<R extends { directory: string }>(
  folderRows: readonly R[],
  projects: readonly { directory: string }[],
): R[] {
  return folderRows.filter(
    (row) => !projects.some((project) => samePickerPath(project.directory, row.directory)),
  );
}

/**
 * Builds the ordered picker sections and flat row list.
 * For an explicit full-path query (e.g. "D:/qa/demo"), an exact path match from either saved
 * projects or host folders always ranks first; while waiting for folder search or when only
 * similar directories match, exactMatchIndex stays null so Enter won't auto-send to a similar path.
 */
export function buildPickerListing<R extends PickerRowLike>({
  projectRows,
  folderRows,
  query,
  foldersPending,
  hostLabel,
}: {
  projectRows: readonly R[];
  folderRows: readonly R[];
  query: string;
  foldersPending: boolean;
  hostLabel?: string;
}): PickerListing<R> {
  const needle = query.trim();
  const fullPathQuery = isFullPathQuery(needle);
  const folderLabel = `Folders on ${hostLabel ?? "this host"}`;
  const sections: PickerListingSection<R>[] = [];

  if (!fullPathQuery) {
    if (projectRows.length) sections.push({ key: "projects", label: "Projects", rows: [...projectRows] });
    if (folderRows.length) sections.push({ key: "folders", label: folderLabel, rows: [...folderRows] });
    return {
      sections,
      rows: sections.flatMap((section) => section.rows),
      fullPathQuery: false,
      exactMatchIndex: null,
      waitingForExactMatch: false,
    };
  }

  const exactProjects: R[] = [];
  const otherProjects: R[] = [];
  for (const row of projectRows) {
    if (pathMatchesExactQuery(row, needle)) exactProjects.push(row);
    else otherProjects.push(row);
  }

  const exactFolders: R[] = [];
  const otherFolders: R[] = [];
  for (const row of folderRows) {
    if (pathMatchesExactQuery(row, needle)) exactFolders.push(row);
    else otherFolders.push(row);
  }

  let exactMatchIndex: number | null = null;
  if (exactProjects.length > 0) {
    exactMatchIndex = 0;
    sections.push({ key: "projects", label: "Projects", rows: [...exactProjects, ...otherProjects] });
    if (folderRows.length) {
      sections.push({ key: "folders", label: folderLabel, rows: [...exactFolders, ...otherFolders] });
    }
  } else if (exactFolders.length > 0) {
    exactMatchIndex = 0;
    sections.push({ key: "exact", label: "Exact match", rows: [...exactFolders] });
    if (otherProjects.length) sections.push({ key: "projects", label: "Projects", rows: [...otherProjects] });
    if (otherFolders.length) sections.push({ key: "folders", label: folderLabel, rows: [...otherFolders] });
  } else {
    if (otherProjects.length) sections.push({ key: "projects", label: "Projects", rows: [...otherProjects] });
    if (otherFolders.length) sections.push({ key: "folders", label: folderLabel, rows: [...otherFolders] });
  }

  return {
    sections,
    rows: sections.flatMap((section) => section.rows),
    fullPathQuery: true,
    exactMatchIndex,
    waitingForExactMatch: exactMatchIndex === null && foldersPending,
  };
}

export interface PickerSearchSelection {
  query: string;
  revision: number;
  explicitChoice: { revision: number; key: string } | null;
}

export function createPickerSearchSelection(query = ""): PickerSearchSelection {
  return { query, revision: 0, explicitChoice: null };
}

/**
 * Updates the search query and discards any prior manual selection so clearing and re-entering
 * the same path can never resurrect an old ArrowDown/ArrowUp choice.
 */
export function updatePickerQuery(
  state: PickerSearchSelection,
  nextQuery: string,
): PickerSearchSelection {
  if (nextQuery === state.query) return state;
  return {
    query: nextQuery,
    revision: state.revision + 1,
    explicitChoice: null,
  };
}

export function choosePickerRow(
  state: PickerSearchSelection,
  key: string,
): PickerSearchSelection {
  return {
    ...state,
    explicitChoice: { revision: state.revision, key },
  };
}

export function activeExplicitKey(state: PickerSearchSelection): string | null {
  return state.explicitChoice && state.explicitChoice.revision === state.revision
    ? state.explicitChoice.key
    : null;
}

/**
 * Resolves which row index is armed for keyboard Enter.
 * - Explicit arrow selection (tracked by stable row key) is always honored while that row exists.
 * - Full-path queries only auto-arm an exact match; waiting or similar-only listings return null.
 * - Fuzzy and empty queries keep auto-arming row 0.
 */
export function resolveHighlightIndex<R extends PickerRowLike>(
  listing: PickerListing<R>,
  explicitKey: string | null,
): number | null {
  if (listing.rows.length === 0) return null;
  if (explicitKey !== null) {
    const found = listing.rows.findIndex((row) => row.key === explicitKey);
    if (found >= 0) return found;
  }
  if (listing.fullPathQuery) return listing.exactMatchIndex;
  return 0;
}

export function stepHighlightKey<R extends PickerRowLike>(
  listing: PickerListing<R>,
  currentHighlight: number | null,
  direction: "next" | "previous",
): string | null {
  const count = listing.rows.length;
  if (count === 0) return null;
  const nextIndex =
    currentHighlight === null
      ? direction === "next"
        ? 0
        : count - 1
      : (currentHighlight + (direction === "next" ? 1 : count - 1)) % count;
  return listing.rows[nextIndex]?.key ?? null;
}

export function resolveSubmitRow<R extends PickerRowLike>(
  listing: PickerListing<R>,
  explicitKey: string | null,
): R | null {
  const index = resolveHighlightIndex(listing, explicitKey);
  return index === null ? null : listing.rows[index] ?? null;
}
