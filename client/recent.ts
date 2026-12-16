import type { Catalog } from "../shared/rpc";

export function recentChats({ rows, pins }: Pick<Catalog, "rows" | "pins">) {
  const rank = new Map(pins.map((id, index) => [id, index]));
  return rows
    .filter((row) => row.quick && !row.archived)
    .sort((a, b) => (rank.get(a.id) ?? pins.length) - (rank.get(b.id) ?? pins.length) || b.updated - a.updated)
    .slice(0, 4);
}
