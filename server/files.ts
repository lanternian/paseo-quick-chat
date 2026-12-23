import { lstat, readdir, open, realpath, rm, rmdir, copyFile, writeFile, constants } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import type { Listing, Request, Summary } from "../shared/rpc";
import { TRANSCRIPT_ID } from "../shared/transfer";
import type { PaseoApi, Chats, ConnectionTarget } from "./chats";
import { refreshAgent } from "./chats";
import { readTimeline } from "./history";
import type { AgentTimelineItem } from "./handoff";
import { buildTranscript } from "./handoff";
import type { Store } from "./state";

const hidden =
  /^\.|(?:^|[._-])(?:token|secrets?|credentials?|passwords?|private[_-]?key|api[_-]?key)(?:[._-]|$)|^(node_modules|credentials?|secrets?|id_(rsa|ed25519)|desktop\.ini)(\.|$)|\.(key|pem|pfx|p12|kdbx|lnk|url|env|exe|cmd|bat|scr|com|msi|ps1|dll)$/i;
export function safeName(n: string) {
  if (
    !n ||
    n.length > 220 ||
    hidden.test(n) ||
    /[\\/:*?"<>|\x00-\x1f]/.test(n) ||
    /[. ]$/.test(n) ||
    /^(con|aux|prn|nul|com\d|lpt\d)(\.|$)/i.test(n)
  )
    throw Error("Unsafe file name: " + n);
  return n;
}
async function root(dir: string) {
  if (
    !path.isAbsolute(dir) ||
    !(await lstat(dir)).isDirectory() ||
    path.relative(dir, await realpath(dir)) !== ""
  )
    throw Error("Use an existing folder without links.");
  return dir;
}
async function regular(dir: string, name: string) {
  await root(dir);
  let current = dir;
  for (const part of name.split("/")) {
    current = path.join(current, safeName(part));
    const info = await lstat(current);
    if (info.isSymbolicLink() || (info.isFile() && info.nlink !== 1)) throw Error("Linked file skipped.");
  }
  const st = await lstat(current);
  if (!st.isFile()) throw Error("File unavailable");
  return { path: current, size: st.size, modified: st.mtimeMs };
}
async function scan(dir: string, managed: boolean, written: Set<string>) {
  const files: Listing["files"] = [];
  async function walk(folder: string, prefix: string) {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      if (entry.isSymbolicLink() || hidden.test(entry.name)) continue;
      const name = prefix + entry.name;
      const abs = path.join(folder, entry.name);
      if (entry.isDirectory() && managed) {
        await walk(abs, name + "/");
        continue;
      }
      if (!entry.isFile()) continue;
      const stat = await lstat(abs);
      if (stat.nlink !== 1 || stat.isSymbolicLink()) continue;
      files.push({ name, path: abs, size: stat.size, recommended: managed ? name.startsWith("outputs/") : true });
    }
  }
  if (managed) await walk(dir, "");
  else
    for (const abs of written) {
      const name = path.relative(dir, abs).split(path.sep).join("/");
      try {
        const info = await regular(dir, name);
        files.push({ name, ...info, recommended: true });
      } catch {
        continue;
      }
    }
  return files.sort((a, b) => Number(b.recommended) - Number(a.recommended) || a.name.localeCompare(b.name));
}
async function source(p: PaseoApi, id: string, chats: Chats, store: Store) {
  const a = await refreshAgent(p, id);
  if (!a || !chats.isChat(a.cwd, a.workspaceId)) throw Error("Select a quick chat.");
  const dir = await root(a.cwd);
  return { dir, managed: store.owns(dir), native: chats.native.isPrivateDirectory(dir, a.workspaceId) };
}
export async function browse(p: PaseoApi, id: string, chats: Chats, store: Store): Promise<Listing> {
  const { dir, managed, native } = await source(p, id, chats, store);
  const written = new Set<string>();
  if (!managed && !native)
    for (const i of await readTimeline(p, id)) {
      if (
        i.type === "tool_call" &&
        (i.detail.type === "write" || i.detail.type === "edit") &&
        i.status === "completed"
      )
        written.add(path.resolve(dir, i.detail.filePath));
    }
  return { root: dir, managed, files: await scan(dir, managed || native, written) };
}
export async function inspect(data: Listing, name: string) {
  if (!data.files.some((f) => f.name === name)) throw Error("File not listed");
  const file = await regular(data.root, name);
  const handle = await open(file.path, "r");
  try {
    const b = Buffer.alloc(64000);
    const { bytesRead } = await handle.read(b, 0, b.length, 0);
    const buf = b.subarray(0, bytesRead);
    return {
      text: buf.includes(0) ? "Binary file · Open the workspace to view it." : buf.toString(),
      truncated: file.size > bytesRead,
    };
  } finally {
    await handle.close();
  }
}
export async function clean(dir: string, empty: boolean, archive?: () => Promise<unknown>) {
  await root(dir);
  const work = await root(path.join(dir, "work"));
  if (!empty) {
    for (const name of await readdir(work)) await rm(path.join(work, name), { recursive: true });
    return;
  }
  const outputs = await root(path.join(dir, "outputs"));
  if ((await readdir(dir)).length !== 2 || (await readdir(work)).length || (await readdir(outputs)).length)
    throw Error("Folder is not empty.");
  await archive?.();
  await rmdir(work);
  await rmdir(outputs);
  for (let i = 0; ; i++) {
    try {
      await rmdir(dir);
      break;
    } catch (e) {
      if (i >= 7 || !["EPERM", "EBUSY"].includes((e as NodeJS.ErrnoException).code ?? "")) throw e;
      await new Promise((resolve) => setTimeout(resolve, 250 * (i + 1)));
    }
  }
}
function picked(t: AgentTimelineItem[], o: Request["options"]) {
  const items: AgentTimelineItem[] = [];
  let missing = 0;
  for (const i of t) {
    if (i.type === "tool_call") {
      if (o.tools) items.push(i);
      if (o.outputs) {
        const d = i.detail as Record<string, unknown>;
        const out = d.output ?? d.content ?? d.result ?? d.text ?? i.error;
        if (out == null) {
          missing++;
          continue;
        }
        items.push({
          type: "assistant_message",
          text: "Tool output (" + i.name + ")\n" + (typeof out === "string" ? out : JSON.stringify(out)),
        } as AgentTimelineItem);
      }
    } else if (o.messages && (i.type === "user_message" || i.type === "assistant_message")) items.push(i);
  }
  return { items, missing };
}
export async function projectDirectory(dir: string, chats: Chats, store: Store) {
  const directory = await root(dir);
  const insideSession = [...Object.values(store.data.sessions), ...chats.native.paths()].some((session) => {
    const relative = path.relative(session, directory);
    return !path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + path.sep);
  });
  if (chats.isChat(directory) || insideSession) throw Error("Choose a project outside Quick Chat.");
  return directory;
}

export async function prepare(
  p: PaseoApi,
  chats: Chats,
  store: Store,
  r: Request,
  commit?: { dir: string; version: string }
): Promise<Summary> {
  if (r.options.files.some((f) => f.name === TRANSCRIPT_ID)) throw Error("Reserved file name");
  if (!!r.workspaceId === !!r.directory) throw Error("Choose one target");
  let target: ConnectionTarget;
  let directory: string;
  if (r.workspaceId) {
    target = await chats.resolveTarget(p, r.agentId, { workspaceId: r.workspaceId });
    directory = await projectDirectory(target.directory, chats, store);
  } else {
    directory = await projectDirectory(r.directory || "", chats, store);
    target = await chats.resolveTarget(p, r.agentId, { directory });
  }
  if (commit && path.relative(directory, commit.dir) !== "") throw Error("Project folder changed. Review again.");
  const reuseTarget = await chats.reusableTarget(p, {
    agentId: r.agentId,
    directory: target.directory,
    ...(target.projectId ? { projectId: target.projectId } : {}),
  });
  const reused = reuseTarget ? { agentId: reuseTarget.agentId, archived: reuseTarget.archived } : null;
  const data = await browse(p, r.agentId, chats, store);
  const { items, missing } = picked(await readTimeline(p, r.agentId), r.options);
  const full = buildTranscript(items, Number.MAX_SAFE_INTEGER);
  const text = buildTranscript(items);
  const copies: Summary["copies"] = [];
  const sources = new Map<string, string>();
  const stamps: number[] = [];
  const names = new Set<string>();
  const selections = [...r.options.files];
  if (r.options.full) selections.push({ name: TRANSCRIPT_ID, as: r.options.transcriptName });
  for (const f of selections) {
    const dest = path.join(directory, safeName(f.as));
    if (names.has(dest.toLowerCase())) throw Error("Duplicate destination: " + f.as);
    names.add(dest.toLowerCase());
    if (f.name !== TRANSCRIPT_ID) {
      if (!data.files.some((x) => x.name === f.name)) throw Error("File unavailable: " + f.name);
      const s = await regular(data.root, f.name);
      sources.set(f.name, s.path);
      stamps.push(s.size, s.modified, (await lstat(s.path)).ctimeMs);
    }
    const conflict = await lstat(dest).then(
      () => true,
      (e) => {
        if (e.code === "ENOENT") return false;
        throw e;
      }
    );
    copies.push({ ...f, conflict });
  }
  const reuseIdentity = reuseTarget
    ? [reuseTarget.agentId, reuseTarget.workspaceId, reuseTarget.archived]
    : null;
  const targetIdentity = [r.workspaceId ? target.projectId ?? null : null];
  const version = createHash("sha256")
    .update(JSON.stringify([r, directory, targetIdentity, stamps, copies, full, reuseIdentity]))
    .digest("hex");
  if (commit) {
    if (version !== commit.version) throw Error("Preview changed. Review again before connecting.");
    for (const c of copies) {
      if (c.conflict) continue;
      const dest = path.join(directory, c.as);
      if (c.name === TRANSCRIPT_ID) await writeFile(dest, full, { flag: "wx" });
      else {
        await regular(data.root, c.name);
        await copyFile(sources.get(c.name)!, dest, constants.COPYFILE_EXCL);
      }
    }
  }
  return {
    version,
    directory,
    text,
    length: full.length,
    count: items.length,
    missing,
    truncated: text !== full,
    copies,
    reused,
  };
}
