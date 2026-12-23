# Quick Chat for Paseo

A conversation-first fork of [5h0ov/paseo-quick-chat](https://github.com/5h0ov/paseo-quick-chat) for Paseo 0.22.4+. The sidebar opens a searchable conversation list. Use **New** or the **New quick chat** command to jump directly to the native provider and model picker.

## Install and update

```sh
paseo plugin add git:lanternian/paseo-quick-chat
paseo plugin update quick-chat
```

Only one installation can own the quick-chat ID. When changing sources, save the Quick Chat plugin preferences from your host first. Removing an installation also removes its settings. Remove only quick-chat, install the new source and restore the saved settings. Keep legacy chat files and the Quick Chat state when changing installations.

## Conversations

- The default **Chats** tab lists Paseo’s **No project** conversations, including those created outside the plugin. Earlier Quick Chat sessions in shared or custom folders remain accessible. All shows unarchived quick chats. Select Archived for older archived chats. The host remembers sort order and pins.
- Select the overflow menu to pin, reorder, rename, archive, restore, browse files or connect a project. Rename uses the host Paseo CLI. Restoring an archived chat reloads its provider session.
- Attention covers failed, waiting-for-input and ready-to-review chats. Live agent notifications trigger refreshes. Opening the list also reloads the host snapshot.

In **Chats**, search by title, No project workspace name (the one in the Paseo sidebar), provider or message content. A result found by its workspace name shows that name. Matching messages show an excerpt. Counts reflect the query, including matches under Archived. Tab changes stay within the page so Back leaves the conversation center in one step.

## Search across Paseo

Switch to **Sessions** for a flat list of active and archived conversations, sorted by each conversation’s activity. The Command Center action **Search all conversations** opens Sessions directly. Filter sessions by provider, project, labels, time and archive state. Opening an archived conversation from either tab, including search results and linked chats, keeps it archived. Use Paseo’s unarchive button to resume it, or choose **Restore** from the Chats menu. Returning restores your tab, query, filters and scroll position.

Both tabs match titles immediately and search messages after a 250 ms pause or on Enter. A single character works, including Chinese characters. For example, `uick` finds `Quick`. Space-separated terms must all occur in the same message or together in the conversation metadata, in any order. Matching ignores case. Include a slash or backslash to search directory paths. Use **Recent** to switch to **Relevance**, which favors matching titles and exact phrases. Clearing the search restores the normal list order.

The host searches indexed transcripts and reads OpenCode user and assistant text from its local SQLite database in read-only mode. If messages are unavailable there, readable Paseo timelines supply additional results. A search covers up to 2,000 agents. The UI flags incomplete results. Use the separate Agents History plugin for regex and raw tool output searches.

Searching messages in Chats or opening Sessions starts a local index of user and assistant text at `$PASEO_HOME/plugin-data/quick-chat-history/search.sqlite`. Treat this file as sensitive. It is separate from the standalone plugin's index. The integration adapts [Agents History](https://github.com/lanternian/paseo-agents-history/tree/adcfe95) under its [MIT license](HISTORY-LICENSE).

## Files and transfer

Select Quick chats to open the conversation center. Hover over the row on desktop to reveal +. On compact layouts and mobile, + stays visible. Paseo lists new chats under Workspaces. Earlier background chats remain available in the conversation center. Chats are grouped by date. Sort by recent activity, last prompt or creation date.

**New** and the sidebar **+** open a **No project** draft. Desktop and web use Paseo’s composer with its model picker and attachments. The phone app offers a text draft and model picker. Sending the first message creates the workspace. Leaving the draft creates nothing. Paseo manages the workspace directory and lifecycle. Quick Chat no longer registers a project, creates a scratch directory or redirects workspace creation.

The plugin reads the v2 workspace registry, including archived workspaces. Filter **Sessions** by **No project** to see those conversations. Upgrading the plugin alone leaves existing project assignments and working paths intact.

**Files** lists files in native managed workspaces and previous isolated sessions. In the old shared folder it lists only recorded writes for that chat. Open folder acts on the host computer. Text preview reads up to 64,000 bytes. Cleaning work/ is available only for previous isolated sessions and removes the contents after confirmation. Archiving a Paseo-managed workspace can remove its directory. Save important files first.

## Connect to project

Select **Connect to project** above the composer to open the project picker in place. It lists saved Paseo projects, including those without an open workspace, alongside active worktrees. You can also search folders on the host. Click a result or use the arrow keys and Enter to connect immediately. A new workspace is created only when you connect. The command center and conversation list open the same picker on a separate screen.

The new project chat keeps the original title and a link to the source. Connecting creates a separate workspace in the same project, titled with the original chat title so it is easy to find in the sidebar. Connecting to the same destination again opens the linked chat without transferring files a second time.

By default, a project agent receives messages and short tool summaries. Quick Chat reads available history in pages and keeps the opening and recent messages for long prompts. Direct connections skip the file scan and copy no files. The host setting **Archive chats once connected** controls what happens to the original.

The preview shows up to 40,000 characters of history for the project chat. A transcript file includes the full available selection before shortening. Some tool calls have no readable result. Their count appears under **Tool outputs** independently of the character limit.

Turn on **Advanced options** before choosing a destination to preview the context, select files or adjust archiving for this transfer. **Attach transcript** saves the selected history as a text file in the destination. Tool results can include private data. Review before including them. Reasoning, provider state and original permissions stay behind. Only selected files are copied to the project root. Links and common sensitive file names are excluded. Existing names are skipped. Copies may remain after an interrupted transfer. Review the refreshed preview before retrying. The source is archived only after a successful handoff if enabled. Open the original chat’s action menu to look up its linked project chats. Select **Linked chats** to open a destination.

## Development

Run `bun install --frozen-lockfile`, `npm run typecheck` and `npm test`. The plugin runs as trusted code in Paseo. This fork retains the upstream MIT license.
