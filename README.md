# Quick Chat for Paseo

A conversation-first fork of [5h0ov/paseo-quick-chat](https://github.com/5h0ov/paseo-quick-chat) for Paseo 0.21.4+. The sidebar opens a searchable conversation list. Use **New** or the **New quick chat** command to jump directly to the native provider and model picker.

## Install and update

```sh
paseo plugin add git:lanternian/paseo-quick-chat
paseo plugin update quick-chat
```

Only one installation can own the quick-chat ID. When changing sources, save the Quick Chat plugin preferences from your host first. Removing an installation also removes its settings. Remove only quick-chat, install the new source and restore the saved settings. Keep the existing scratch directory and agents. To roll back, follow the same procedure with `npm:@5h0ov/paseo-quick-chat@0.3.0`. The original plugin only recognizes the original shared directory. Use this fork again for its isolated sessions.

## Conversations

- Quick shows the shared legacy folder and isolated sessions. All includes ordinary project chats on the selected host. Project lets you focus on one project. The host remembers scope, grouping, sort order and pins.
- Select the overflow menu to pin, reorder, rename, archive, restore, browse files or connect a project. Rename uses the host Paseo CLI. Restoring an archived chat reloads its provider session.
- Attention covers failed, waiting-for-input and ready-to-review chats. Live agent notifications trigger refreshes. Opening the list also reloads the host snapshot.

## Files and transfer

The sidebar shows up to four unarchived Quick chats, pinned first and then by recent activity. Select Quick chats or its chevron to expand or collapse the list. Double-click Quick chats to open the conversation center. Select a conversation title to resume it. On desktop, hover over Quick chats to reveal + and start a chat. Use the scope menu to switch between Quick chats, all conversations on this host, or a specific project. The sort menu can also group results by project.

New opens Paseo’s native New workspace composer with the Quick Chat project selected. Choose a model, add attachments and send your first message. Closing the draft leaves no per-chat folder or workspace. The first use on a new host can register a shared background workspace for the project.

Submitting an agent from the Quick Chat project root creates an isolated background workspace, including when you select that project yourself in Paseo. Choosing another project uses its normal workflow. Paseo handles naming from the first message. Each chat gets a date and random ID under the configured host folder. The default is `$PASEO_HOME/quick-chat/YYYY-MM-DD/<random-id>/`, with `PASEO_HOME` falling back to `~/.paseo`. Changing the folder only affects new chats. Additional agents started inside an existing workspace share its folder.

Use work/ for intermediate files and outputs/ for deliverables. These folders organize files and do not restrict OS access. Open folder acts on the daemon computer. Text preview reads up to 64,000 bytes. Legacy chats list files attributable to recorded writes. Cleaning work/ removes all its contents, including hidden files, after confirmation. Empty workspace cleanup checks for existing agents and files. Archiving keeps files.

Connect to project previews a text handoff. It reads available history in pages and keeps the opening and recent messages for long prompts. Attach transcript saves the selected history as a text file in the destination. Tool results can include private data. Review before including them. Reasoning, provider state and original permissions stay behind. Only selected files are copied to the project root. Links and common sensitive file names are excluded. Existing names are skipped. Copies may remain after an interrupted transfer. Review the refreshed preview before retrying. The source is archived only after a successful handoff if enabled.

## Development

Run `bun install --frozen-lockfile`, `npm run typecheck` and `npm test`. The plugin runs as trusted code in Paseo. This fork retains the upstream MIT license.
