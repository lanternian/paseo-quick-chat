import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { z } from "zod";
import { view } from "../shared/rpc";

const schema = z.object({
  version: z.literal(1),
  pins: z.string().array(),
  view,
  sessions: z.record(z.string(), z.string()),
});
type State = z.infer<typeof schema>;
export const home = process.env.PASEO_HOME || path.join(homedir(), ".paseo");
export class Store {
  data: State = { version: 1, pins: [], view: { sort: "updated" }, sessions: {} };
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
      // The v1 reader in 0.6.1 requires both keys when rolling back.
      const saved = { ...data, view: { ...data.view, scope: "quick", group: false } };
      await writeFile(tmp, JSON.stringify(saved), { flag: "wx", mode: 0o600 });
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
}
