import { describe, expect, it } from "vitest";
import {
  activeExplicitKey,
  buildPickerListing,
  choosePickerRow,
  createPickerSearchSelection,
  deduplicateFolderRows,
  filterProjects,
  isFullPathQuery,
  isWindowsPath,
  normalizePickerPath,
  pathMatchesExactQuery,
  projectMatchesQuery,
  resolveHighlightIndex,
  resolveSubmitRow,
  samePickerPath,
  squashProjectText,
  stepHighlightKey,
  updatePickerQuery,
} from "./project-picker-search";
import { isImeComposing, pickerKeyAction } from "./project-picker-keys";
import { pickerAction } from "./reconnect";

const Alpha = { label: "Alpha", directory: "/tmp/Alpha" };

interface MockRow {
  key: string;
  label: string;
  directory: string;
  shortDirectory: string;
}

const projectRow = (directory: string, label: string, workspaceId?: string): MockRow => ({
  key: workspaceId ?? `project:${directory}`,
  label,
  directory,
  shortDirectory: directory,
});

const folderRow = (directory: string, label: string): MockRow => ({
  key: `dir:${directory}`,
  label,
  directory,
  shortDirectory: directory,
});

it("lists every project only for truly empty input", () => {
  expect(filterProjects([Alpha], "")).toEqual([Alpha]);
  expect(filterProjects([Alpha], "   ")).toEqual([Alpha]);
  expect(filterProjects([Alpha], "\t\n")).toEqual([Alpha]);
});

it("does not let punctuation-only or symbol-only input squash into matching every project", () => {
  for (const query of ["...", "/", "\\", "../..", "!!!", "---", "🙂"]) {
    expect(squashProjectText(query.trim()), query).toBe("");
    expect(projectMatchesQuery(Alpha, query), query).toBe(false);
    expect(filterProjects([Alpha], query), query).toEqual([]);
  }
});

it("keeps fuzzy matching and legitimate folder path queries", () => {
  expect(projectMatchesQuery(Alpha, "alpha")).toBe(true);
  expect(projectMatchesQuery(Alpha, "ALP")).toBe(true);
  expect(projectMatchesQuery(Alpha, "/tmp/Alpha")).toBe(true);
  expect(projectMatchesQuery(Alpha, "/tmp/alpha/")).toBe(true);
  expect(projectMatchesQuery({ label: "rename-me-test", directory: "/tmp/rename-me-test" }, "rename me")).toBe(true);
  expect(projectMatchesQuery({ label: "renameMe", directory: "/tmp/renameMe" }, "rename_me")).toBe(true);
  expect(projectMatchesQuery(Alpha, "Beta")).toBe(false);
  expect(projectMatchesQuery(Alpha, "不存在的词")).toBe(false);
});

it("preserves POSIX case sensitivity while keeping Windows drive and UNC case/slash compatibility", () => {
  // Windows drive & UNC paths remain case-insensitive and slash-compatible.
  expect(isWindowsPath("D:/qa/demo")).toBe(true);
  expect(isWindowsPath("D:\\qa\\Demo\\")).toBe(true);
  expect(isWindowsPath("\\\\srv\\Share\\Demo")).toBe(true);
  expect(isWindowsPath("//srv/share/demo")).toBe(true);
  expect(normalizePickerPath("D:/qa/demo")).toBe("d:/qa/demo");
  expect(normalizePickerPath("D:\\qa\\Demo\\")).toBe("d:/qa/demo");
  expect(samePickerPath("D:/qa/demo", "D:\\qa\\Demo")).toBe(true);
  expect(samePickerPath("D:/qa/demo", "D:/qa/demo-old")).toBe(false);
  expect(samePickerPath("~/qa/demo/", "~\\qa\\Demo")).toBe(true);
  expect(samePickerPath("\\\\srv\\Share\\Demo\\", "//srv/share/demo")).toBe(true);

  // POSIX paths preserve case and only normalize duplicate/trailing slashes.
  expect(isWindowsPath("/srv/qa/Demo")).toBe(false);
  expect(isWindowsPath("/srv/qa/demo")).toBe(false);
  expect(isWindowsPath("~/qa/Demo")).toBe(false);
  expect(normalizePickerPath("/srv/qa/Demo/")).toBe("/srv/qa/Demo");
  expect(normalizePickerPath("/srv/qa//demo/")).toBe("/srv/qa/demo");
  expect(samePickerPath("/srv/qa/Demo", "/srv/qa/demo")).toBe(false);
  expect(samePickerPath("/srv/qa/demo", "/srv/qa/demo/")).toBe(true);
  expect(samePickerPath("~/qa/Demo", "~/qa/demo")).toBe(false);
  expect(samePickerPath("~/qa/demo", "~/qa/demo/")).toBe(true);

  expect(isFullPathQuery("D:/qa/demo")).toBe(true);
  expect(isFullPathQuery("D:\\qa\\demo")).toBe(true);
  expect(isFullPathQuery("/srv/qa/demo")).toBe(true);
  expect(isFullPathQuery("~/qa/demo")).toBe(true);
  expect(isFullPathQuery("\\\\srv\\share\\demo")).toBe(true);

  expect(isFullPathQuery("")).toBe(false);
  expect(isFullPathQuery("demo")).toBe(false);
  expect(isFullPathQuery("rename me")).toBe(false);
  expect(isFullPathQuery("qa/demo")).toBe(false);
});

it("keeps case-different POSIX folder /srv/qa/demo distinct from saved /srv/qa/Demo and routes Enter accurately", () => {
  const query = "/srv/qa/demo";
  const savedUpper = { label: "Demo", directory: "/srv/qa/Demo", shortDirectory: "/srv/qa/Demo" };
  const savedUpperRow = projectRow("/srv/qa/Demo", "Demo");
  const lowerFolderRow = folderRow("/srv/qa/demo", "demo");

  // Saved /srv/qa/Demo matches fuzzily (visible for explicit selection), but is NOT an exact POSIX match.
  expect(projectMatchesQuery(savedUpper, query)).toBe(true);
  expect(pathMatchesExactQuery(savedUpper, query)).toBe(false);

  // 1. While findFolders is still pending, Enter must NOT default-send to uppercase /srv/qa/Demo.
  const waiting = buildPickerListing({
    projectRows: [savedUpperRow],
    folderRows: [],
    query,
    foldersPending: true,
    hostLabel: "Linux Host",
  });
  expect(waiting.exactMatchIndex).toBeNull();
  expect(waiting.waitingForExactMatch).toBe(true);
  expect(resolveHighlightIndex(waiting, null)).toBeNull();
  expect(resolveSubmitRow(waiting, null)).toBeNull();

  // 2. When findFolders returns lowercase /srv/qa/demo, deduplication must keep it and Enter must target /srv/qa/demo.
  const dedupedFolders = deduplicateFolderRows([lowerFolderRow], [savedUpper]);
  expect(dedupedFolders).toEqual([lowerFolderRow]);
  const arrived = buildPickerListing({
    projectRows: [savedUpperRow],
    folderRows: dedupedFolders,
    query,
    foldersPending: false,
    hostLabel: "Linux Host",
  });
  expect(arrived.exactMatchIndex).toBe(0);
  expect(arrived.waitingForExactMatch).toBe(false);
  expect(arrived.rows.map((row) => row.directory)).toEqual(["/srv/qa/demo", "/srv/qa/Demo"]);
  expect(resolveHighlightIndex(arrived, null)).toBe(0);
  expect(resolveSubmitRow(arrived, null)?.directory).toBe("/srv/qa/demo");

  // 3. When findFolders finds no lowercase /srv/qa/demo, Enter still does not default-send to /srv/qa/Demo,
  //    while explicit arrow selection still allows choosing /srv/qa/Demo.
  const noExact = buildPickerListing({
    projectRows: [savedUpperRow],
    folderRows: [],
    query,
    foldersPending: false,
    hostLabel: "Linux Host",
  });
  expect(noExact.exactMatchIndex).toBeNull();
  expect(resolveHighlightIndex(noExact, null)).toBeNull();
  expect(resolveSubmitRow(noExact, null)).toBeNull();
  const explicitKey = stepHighlightKey(noExact, null, "next");
  expect(explicitKey).toBe(savedUpperRow.key);
  expect(resolveSubmitRow(noExact, explicitKey)?.directory).toBe("/srv/qa/Demo");

  // 4. Exact-case POSIX duplicates and Windows/UNC case-different duplicates are still deduplicated.
  expect(deduplicateFolderRows([folderRow("/srv/qa/Demo", "Demo")], [savedUpper])).toEqual([]);
  expect(
    deduplicateFolderRows(
      [folderRow("d:/qa/demo/", "demo")],
      [{ directory: "D:\\qa\\Demo" }],
    ),
  ).toEqual([]);
  expect(
    deduplicateFolderRows(
      [folderRow("//srv/share/demo", "demo")],
      [{ directory: "\\\\srv\\Share\\Demo" }],
    ),
  ).toEqual([]);
});

it("prioritizes late exact findFolders match over saved demo-old and blocks default Enter while waiting", () => {
  const query = "D:/qa/demo";
  const savedDemoOld = projectRow("D:\\qa\\demo-old", "demo-old");
  const exactDemo = folderRow("D:\\qa\\demo", "demo");

  // 1. While findFolders has not returned yet, demo-old matches fuzzily, so Enter must NOT mis-send to demo-old.
  const waiting = buildPickerListing({
    projectRows: [savedDemoOld],
    folderRows: [],
    query,
    foldersPending: true,
    hostLabel: "Mock Host",
  });
  expect(waiting.fullPathQuery).toBe(true);
  expect(waiting.exactMatchIndex).toBeNull();
  expect(waiting.waitingForExactMatch).toBe(true);
  expect(resolveHighlightIndex(waiting, null)).toBeNull();
  expect(resolveSubmitRow(waiting, null)).toBeNull();

  // 2. When findFolders returns exact D:\qa\demo later, exact match takes row 0 and Enter sends to D:\qa\demo.
  const arrived = buildPickerListing({
    projectRows: [savedDemoOld],
    folderRows: [exactDemo],
    query,
    foldersPending: false,
    hostLabel: "Mock Host",
  });
  expect(arrived.exactMatchIndex).toBe(0);
  expect(arrived.waitingForExactMatch).toBe(false);
  expect(arrived.sections.map((section) => section.key)).toEqual(["exact", "projects"]);
  expect(arrived.rows.map((row) => row.directory)).toEqual(["D:\\qa\\demo", "D:\\qa\\demo-old"]);
  expect(resolveHighlightIndex(arrived, null)).toBe(0);
  expect(resolveSubmitRow(arrived, null)?.directory).toBe("D:\\qa\\demo");
});

it("does not default-submit similar directories when no exact match exists, while allowing explicit selection", () => {
  const query = "D:/qa/demo";
  const savedDemoOld = projectRow("D:\\qa\\demo-old", "demo-old");
  const folderDemoBackup = folderRow("D:\\qa\\demo-backup", "demo-backup");

  const noExact = buildPickerListing({
    projectRows: [savedDemoOld],
    folderRows: [folderDemoBackup],
    query,
    foldersPending: false,
    hostLabel: "Mock Host",
  });
  expect(noExact.exactMatchIndex).toBeNull();
  expect(noExact.waitingForExactMatch).toBe(false);
  expect(resolveHighlightIndex(noExact, null)).toBeNull();
  expect(resolveSubmitRow(noExact, null)).toBeNull();

  // Explicit keyboard navigation selects a similar row so Enter can submit the user's deliberate choice.
  const downKey = stepHighlightKey(noExact, null, "next");
  expect(downKey).toBe(savedDemoOld.key);
  expect(resolveHighlightIndex(noExact, downKey)).toBe(0);
  expect(resolveSubmitRow(noExact, downKey)).toEqual(savedDemoOld);

  const upKey = stepHighlightKey(noExact, null, "previous");
  expect(upKey).toBe(folderDemoBackup.key);
  expect(resolveHighlightIndex(noExact, upKey)).toBe(1);
  expect(resolveSubmitRow(noExact, upKey)).toEqual(folderDemoBackup);
});

it("puts an exact saved project ahead of similar saved projects immediately", () => {
  const projects = [
    { label: "demo-old", directory: "D:\\qa\\demo-old", shortDirectory: "D:\\qa\\demo-old" },
    { label: "demo", directory: "D:\\qa\\demo", shortDirectory: "D:\\qa\\demo" },
  ];
  const filtered = filterProjects(projects, "D:/qa/demo");
  expect(filtered.map((item) => item.directory)).toEqual(["D:\\qa\\demo", "D:\\qa\\demo-old"]);

  const listing = buildPickerListing({
    projectRows: filtered.map((item) => projectRow(item.directory, item.label)),
    folderRows: [],
    query: "D:/qa/demo",
    foldersPending: true,
  });
  expect(listing.exactMatchIndex).toBe(0);
  expect(listing.waitingForExactMatch).toBe(false);
  expect(resolveSubmitRow(listing, null)?.directory).toBe("D:\\qa\\demo");
});

it("preserves normal fuzzy search, IME composition guard, and reconnect review behavior", () => {
  const savedDemoOld = projectRow("D:\\qa\\demo-old", "demo-old");
  const folderDemo = folderRow("D:\\qa\\demo", "demo");

  const fuzzy = buildPickerListing({
    projectRows: [savedDemoOld],
    folderRows: [folderDemo],
    query: "demo",
    foldersPending: false,
  });
  expect(fuzzy.fullPathQuery).toBe(false);
  expect(resolveHighlightIndex(fuzzy, null)).toBe(0);
  expect(resolveSubmitRow(fuzzy, null)).toEqual(savedDemoOld);

  // IME Enter is still ignored even when a row is ready.
  const composingEnter = { nativeEvent: { key: "Enter", isComposing: true, keyCode: 229 } };
  expect(isImeComposing(composingEnter)).toBe(true);
  expect(pickerKeyAction(composingEnter)).toBe("ignore");
  expect(pickerKeyAction({ nativeEvent: { key: "Enter" } })).toBe("connect");

  // Reconnect still routes through the review confirmation path instead of direct connect.
  expect(pickerAction({ reconnect: true, advanced: false })).toBe("review");
  expect(pickerAction({ reconnect: false, advanced: false })).toBe("direct");
});

it("discards a prior ArrowDown selection after clearing and re-pasting the same path", () => {
  const query = "/srv/qa/demo";
  const savedDemoOld = projectRow("/srv/qa/demo-old", "demo-old");
  const exactDemo = folderRow("/srv/qa/demo", "demo");

  // 1. Enter /srv/qa/demo and press ArrowDown before findFolders returns (without submitting).
  let selection = updatePickerQuery(createPickerSearchSelection(), query);
  const waitingFirst = buildPickerListing({
    projectRows: [savedDemoOld],
    folderRows: [],
    query,
    foldersPending: true,
    hostLabel: "Linux Host",
  });
  const pickedKey = stepHighlightKey(waitingFirst, resolveHighlightIndex(waitingFirst, activeExplicitKey(selection)), "next");
  expect(pickedKey).toBe(savedDemoOld.key);
  selection = choosePickerRow(selection, pickedKey!);
  // Within the same query, explicit selection remains active.
  expect(activeExplicitKey(selection)).toBe(savedDemoOld.key);
  expect(resolveSubmitRow(waitingFirst, activeExplicitKey(selection))?.directory).toBe("/srv/qa/demo-old");

  // 2. Clear input and re-paste the exact same path: prior manual choice must stay discarded.
  selection = updatePickerQuery(selection, "");
  expect(activeExplicitKey(selection)).toBeNull();
  selection = updatePickerQuery(selection, query);
  expect(activeExplicitKey(selection)).toBeNull();

  // 3. While waiting after re-paste, Enter must NOT send to demo-old.
  const waitingAfterRepaste = buildPickerListing({
    projectRows: [savedDemoOld],
    folderRows: [],
    query,
    foldersPending: true,
    hostLabel: "Linux Host",
  });
  expect(resolveHighlightIndex(waitingAfterRepaste, activeExplicitKey(selection))).toBeNull();
  expect(resolveSubmitRow(waitingAfterRepaste, activeExplicitKey(selection))).toBeNull();

  // 4. When findFolders returns exact /srv/qa/demo, Enter selects /srv/qa/demo (not demo-old).
  const exactArrived = buildPickerListing({
    projectRows: [savedDemoOld],
    folderRows: [exactDemo],
    query,
    foldersPending: false,
    hostLabel: "Linux Host",
  });
  expect(resolveHighlightIndex(exactArrived, activeExplicitKey(selection))).toBe(0);
  expect(resolveSubmitRow(exactArrived, activeExplicitKey(selection))?.directory).toBe("/srv/qa/demo");

  // 5. When findFolders returns empty, Enter still does NOT send to demo-old.
  const emptyArrived = buildPickerListing({
    projectRows: [savedDemoOld],
    folderRows: [],
    query,
    foldersPending: false,
    hostLabel: "Linux Host",
  });
  expect(resolveHighlightIndex(emptyArrived, activeExplicitKey(selection))).toBeNull();
  expect(resolveSubmitRow(emptyArrived, activeExplicitKey(selection))).toBeNull();

  // 6. Explicitly pressing ArrowDown in this new query still selects demo-old.
  const reselectedKey = stepHighlightKey(emptyArrived, null, "next");
  selection = choosePickerRow(selection, reselectedKey!);
  expect(resolveSubmitRow(emptyArrived, activeExplicitKey(selection))?.directory).toBe("/srv/qa/demo-old");
});

describe("delayed findFolders simulation", () => {
  it("waits for the exact D:/qa/demo folder instead of submitting saved demo-old", async () => {
    const query = "D:/qa/demo";
    const savedDemoOld = projectRow("D:\\qa\\demo-old", "demo-old");
    let resolveFolders!: (folders: { directory: string; shortDirectory: string }[]) => void;
    const findFolders = () => new Promise<{ directory: string; shortDirectory: string }[]>((resolve) => {
      resolveFolders = resolve;
    });

    // User pastes the full path; the folder search is still in flight.
    const request = findFolders();
    const projectRows = filterProjects(
      [{ label: "demo-old", directory: "D:\\qa\\demo-old", shortDirectory: "D:\\qa\\demo-old" }],
      query,
    ).map((project) => projectRow(project.directory, project.label));
    const waiting = buildPickerListing({
      projectRows,
      folderRows: [],
      query,
      foldersPending: true,
      hostLabel: "Mock Host",
    });
    expect(resolveHighlightIndex(waiting, null)).toBeNull();
    expect(resolveSubmitRow(waiting, null)).toBeNull();

    // The delayed host response returns the exact directory; it must be first and armed for Enter.
    resolveFolders([{ directory: "D:\\qa\\demo", shortDirectory: "D:\\qa\\demo" }]);
    const folderRows = deduplicateFolderRows(
      (await request).map((folder) => folderRow(folder.directory, "demo")),
      projectRows,
    );
    const arrived = buildPickerListing({
      projectRows,
      folderRows,
      query,
      foldersPending: false,
      hostLabel: "Mock Host",
    });
    expect(arrived.rows.map((row) => row.directory)).toEqual(["D:\\qa\\demo", "D:\\qa\\demo-old"]);
    expect(resolveHighlightIndex(arrived, null)).toBe(0);
    expect(resolveSubmitRow(arrived, null)?.directory).toBe("D:\\qa\\demo");
  });
});
