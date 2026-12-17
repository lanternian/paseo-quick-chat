import { expect, it } from "vitest";
import type { LinkedChat } from "../shared/rpc";
import { createLinkedChatLookups, linkedChatsPanel } from "./linked-chat-lookups";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const oneLink: LinkedChat[] = [
  { id: "linked-target", title: "Project", archived: false, workspaceArchived: false },
];

function menuState(linked: Record<string, LinkedChat[]>, id: string) {
  const targets = linked[id] ?? [];
  const hasLinks = targets.length > 0;
  return {
    connectLabel: hasLinks ? "Reconnect" : "Connect",
    showsLinkedChats: hasLinks,
    links: targets,
  };
}

function setup() {
  const pending = new Map<string, Array<ReturnType<typeof deferred<LinkedChat[]>>>>();
  const linked: Record<string, LinkedChat[]> = {};
  const errors: unknown[] = [];
  const lookups = createLinkedChatLookups(
    (id) => {
      const request = deferred<LinkedChat[]>();
      const queue = pending.get(id) ?? [];
      queue.push(request);
      pending.set(id, queue);
      return request.promise;
    },
    (id, targets) => {
      linked[id] = targets;
    },
    (id, error) => errors.push({ id, error }),
  );
  return { lookups, linked, errors, pending };
}

async function settle() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

it("keeps a newer linked lookup when an older response for the same conversation arrives last", async () => {
  const { lookups, linked, errors, pending } = setup();
  // Open Actions for a row (A), close it, then reopen the same row (B).
  const first = lookups.request("row");
  const second = lookups.request("row");
  const [a, b] = pending.get("row")!;

  // B answers first with a linked project: Reconnect and Linked chats are shown.
  b!.resolve(oneLink);
  await settle();
  expect(menuState(linked, "row")).toMatchObject({
    connectLabel: "Reconnect",
    showsLinkedChats: true,
    links: oneLink,
  });

  // The older A answering [] must not roll the row back to Connect.
  a!.resolve([]);
  await Promise.all([first, second]);
  expect(menuState(linked, "row")).toMatchObject({
    connectLabel: "Reconnect",
    showsLinkedChats: true,
    links: oneLink,
  });
  expect(errors).toEqual([]);
});

it("ignores stale errors but still reports a failure from the latest lookup", async () => {
  const { lookups, linked, errors, pending } = setup();
  const first = lookups.request("row");
  const second = lookups.request("row");
  const [a, b] = pending.get("row")!;

  a!.reject(new Error("stale failure"));
  await first;
  expect(errors).toEqual([]);
  expect(linked.row).toBeUndefined();

  b!.reject(new Error("current failure"));
  await second;
  expect(errors).toHaveLength(1);
  expect((errors[0] as { error: Error }).error.message).toBe("current failure");

  // A response that succeeds after a newer request started is stale too.
  const third = lookups.request("row");
  const fourth = lookups.request("row");
  const [, , c, d] = pending.get("row")!;
  c!.resolve(oneLink);
  await third;
  expect(linked.row).toBeUndefined();
  d!.resolve(oneLink);
  await fourth;
  expect(linked.row).toEqual(oneLink);
});

it("isolates lookups for different rows and only lets each row's latest request update it", async () => {
  const { lookups, linked, errors, pending } = setup();
  const rowOne = lookups.request("row-1");
  const rowTwoOld = lookups.request("row-2");
  const rowTwoNew = lookups.request("row-2");
  const [one] = pending.get("row-1")!;
  const [twoOld, twoNew] = pending.get("row-2")!;

  one!.resolve(oneLink);
  await rowOne;
  expect(linked["row-1"]).toEqual(oneLink);

  twoOld!.reject(new Error("stale row-2 error"));
  await rowTwoOld;
  expect(errors).toEqual([]);
  expect(linked["row-2"]).toBeUndefined();

  twoNew!.resolve([]);
  await rowTwoNew;
  expect(linked["row-2"]).toEqual([]);
  expect(linked["row-1"]).toEqual(oneLink);
});

it("drops pending lookups when the screen unmounts but still accepts later requests", async () => {
  const { lookups, linked, errors, pending } = setup();
  const request = lookups.request("row");
  const [a] = pending.get("row")!;
  lookups.invalidate();
  a!.resolve(oneLink);
  await request;
  expect(linked.row).toBeUndefined();

  const next = lookups.request("row");
  const [, b] = pending.get("row")!;
  b!.resolve(oneLink);
  await next;
  expect(linked.row).toEqual(oneLink);
  expect(errors).toEqual([]);
});

it("uses the current lookup state for the Linked chats panel across reopen and stale responses", async () => {
  const pending = new Map<string, Array<ReturnType<typeof deferred<LinkedChat[]>>>>();
  const links: Record<string, LinkedChat[]> = {};
  const status: Record<string, "idle" | "loading" | "ready" | "error"> = {};
  const failures: Record<string, string> = {};
  const lookups = createLinkedChatLookups(
    (id) => {
      const request = deferred<LinkedChat[]>();
      const queue = pending.get(id) ?? [];
      queue.push(request);
      pending.set(id, queue);
      return request.promise;
    },
    (id, targets) => {
      links[id] = targets;
      status[id] = "ready";
      delete failures[id];
    },
    (id, error) => {
      status[id] = "error";
      failures[id] = error instanceof Error ? error.message : String(error);
    },
  );
  const requestLinked = (id: string) => {
    status[id] = "loading";
    delete failures[id];
    return lookups.request(id);
  };
  const panel = (id: string) => linkedChatsPanel({ status: status[id] ?? "idle", links: links[id] ?? [], error: failures[id] });

  // First open completes with a linked chat.
  const first = requestLinked("row");
  pending.get("row")![0]!.resolve(oneLink);
  await first;
  expect(panel("row")).toEqual({ kind: "ready", links: oneLink });

  // Reopen starts a new request; clicking Linked chats immediately must not show the old snapshot.
  const second = requestLinked("row");
  expect(panel("row")).toEqual({ kind: "loading", links: [] });
  pending.get("row")![1]!.resolve([]);
  await second;
  expect(panel("row")).toEqual({ kind: "ready", links: [] });

  // A failed latest lookup shows the failure instead of stale links; retry loads current archived state.
  const third = requestLinked("row");
  pending.get("row")![2]!.reject(new Error("offline"));
  await third;
  expect(panel("row")).toEqual({ kind: "error", links: [], error: "offline" });
  const archivedLink: LinkedChat[] = [
    { id: "old-link", title: "Old project", archived: true, workspaceArchived: false },
  ];
  const retry = requestLinked("row");
  pending.get("row")![3]!.resolve(archivedLink);
  await retry;
  expect(panel("row")).toEqual({ kind: "ready", links: archivedLink });
});
