import type { Chats } from "../chats";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { buildCensus, clearCensusCaches } from "./census";
import { getIndexStatus, requestSync, stopIndexer } from "./indexer";
import { abortAllSearches, runSearch } from "./search";
import { clearTranscriptCaches } from "./transcripts";
import { indexStatus, listHistory, searchHistory } from "../../shared/history/contracts";

export default function contribute(server: PluginServerContext, chats: Chats) {
  server.handle(listHistory, async () => {
    const census = await buildCensus();
    // The screen asked for the census, so it is open: bring the search index up to date.
    requestSync("census");
    return census;
  });
  server.handle(searchHistory, (input, { paseo }) => runSearch(input, { paseo, chats }));
  server.handle(indexStatus, () => {
    // Chats can search messages without first loading the full host census.
    const status = getIndexStatus();
    if (status.available && status.state === "idle" &&
        (!status.lastRunAt || Date.now() - Date.parse(status.lastRunAt) > 30_000)) {
      requestSync("search");
      return getIndexStatus();
    }
    return status;
  });
  return async () => {
    abortAllSearches();
    await stopIndexer();
    clearCensusCaches();
    clearTranscriptCaches();
  };
}
