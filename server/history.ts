import type { PaseoApi } from "./chats";
import type { AgentTimelineItem } from "./handoff";
export async function readTimeline(p: PaseoApi, id: string) {
  const timeline = p.agents.ref(id).timeline;
  let page = await timeline.refetch({ direction: "tail", limit: 300 });
  const chunks: AgentTimelineItem[][] = [];
  const cursors = new Set<string>();
  for (;;) {
    chunks.push(page.entries.map((e) => e.item));
    if (!page.hasOlder) break;
    const cursor = page.startCursor;
    if (!cursor || cursors.has(JSON.stringify(cursor))) throw Error("History changed. Please retry.");
    cursors.add(JSON.stringify(cursor));
    page = await timeline.refetch({ direction: "before", cursor, limit: 300 });
  }
  return chunks.reverse().flat();
}
