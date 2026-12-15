import { mkdir, readFile, writeFile, rename, realpath, lstat } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { z } from "zod";
import { view } from "../shared/rpc";
import type { PaseoApi } from "./chats";

const schema = z.object({
  version: z.literal(1),
  pins: z.string().array(),
  view,
  sessions: z.record(z.string(), z.string()),
});
type State = z.infer<typeof schema>;
export const home = process.env.PASEO_HOME || path.join(homedir(), ".paseo");
export const defaultRoot =
  process.platform === "win32" ? "D:/playground/temp/quick-chat" : path.join(home, "quick-chat-sessions");
export class Store {
  data: State = { version: 1, pins: [], view: { scope: "quick", sort: "updated", group: false }, sessions: {} };
  private queue: Promise<void> = Promise.resolve();
  constructor(private file = path.join(home, "quick-chat-state", "v1.json")) {
    this.queue = readFile(file, "utf8").then(
      (text) => {
        this.data = schema.parse(JSON.parse(text));
      },
      (e) => {
        if (e.code !== "ENOENT") throw e;
      }
    );
    void this.queue.catch((e) => console.error("Quick Chat state unavailable", e));
  }
  ready() {
    return this.queue;
  }
  edit(fn: (s: State) => void) {
    const write = this.queue.then(async () => {
      const data = structuredClone(this.data);
      fn(data);
      await mkdir(path.dirname(this.file), { recursive: true });
      const tmp = this.file + "." + randomUUID();
      await writeFile(tmp, JSON.stringify(data), { flag: "wx", mode: 0o600 });
      await rename(tmp, this.file);
      this.data = data;
    });
    this.queue = write.then(
      () => {},
      () => {}
    );
    return write;
  }
  owns(cwd: string) {
    return Object.values(this.data.sessions).some((x) => path.relative(x, cwd) === "");
  }
  async create(p: PaseoApi, setting: string, projectId: string) {
    await this.ready();
    const base = setting.trim() || defaultRoot;
    if (!path.isAbsolute(base)) throw Error("Choose an absolute folder on this host.");
    const now = new Date();
    const date = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0"),
    ].join("-");
    await mkdir(base, { recursive: true });
    const parent = path.join(await realpath(base), date);
    await mkdir(parent, { recursive: true });
    if ((await lstat(parent)).isSymbolicLink()) throw Error("Choose a real folder.");
    const slug = randomUUID().slice(0, 12);
    const cwd = path.join(parent, slug);
    await mkdir(cwd);
    await Promise.all(["work", "outputs"].map((n) => mkdir(path.join(cwd, n))));
    const w = await p.workspaces.create({
      source: { kind: "directory", path: cwd, projectId },
      title: "Quick chat · " + slug,
      background: true,
    });
    await this.edit((s) => {
      s.sessions[w.id] = cwd;
    });
    return { workspaceId: w.id };
  }
}
