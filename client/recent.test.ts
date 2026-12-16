import { expect, it } from "vitest";
import { recentChats } from "./recent";
import type { Row } from "../shared/rpc";

it("limits shortcuts to four active Quick chats, respecting manual pin order", () => {
  const rows = Array.from({ length: 8 }, (_, n) => ({
    id: String(n),
    quick: n !== 7,
    archived: n === 6,
    updated: n,
  })) as Row[];
  const result = recentChats({ rows, pins: ["6", "7", "0", "1"] });
  expect(result.map((r) => r.id)).toEqual(["0", "1", "5", "4"]);
  expect(rows[0]?.id).toBe("0");
});
