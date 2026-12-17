import type { PaseoApi } from "./chats";
import type { AgentTimelineItem } from "./handoff";
export async function* timelinePages(p: PaseoApi, id: string) {
  const timeline = p.agents.ref(id).timeline;
  let page = await timeline.refetch({ direction: "tail", limit: 300 });
  const cursors = new Set<string>();
  for (;;) {
    yield page.entries.map((e) => e.item);
    if (!page.hasOlder) break;
    const cursor = page.startCursor;
    if (!cursor || cursors.has(JSON.stringify(cursor))) throw Error("History changed. Please retry.");
    cursors.add(JSON.stringify(cursor));
    page = await timeline.refetch({ direction: "before", cursor, limit: 300 });
  }
}

export async function readTimeline(p: PaseoApi, id: string) {
  const chunks: AgentTimelineItem[][] = [];
  for await (const page of timelinePages(p, id)) chunks.push(page);
  return chunks.reverse().flat();
}
