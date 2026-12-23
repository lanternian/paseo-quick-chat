# Changelog

## 0.10.0 (2026-12-23)

- Open a No project draft from the sidebar, conversation list or Command Center. Create the workspace when sending the first message.
- On web, asking for a new chat while already on that draft switches it back to No project, keeping the unsent message and adding no history entry. Back returns to the list with its search, tab and filter.
- Create Quick Chats in native No project workspaces on Paseo 0.22.4 or later. Retire the custom folder setting and the workspace creation hook.
- Find a No project chat in Chats by its workspace name as shown in the Paseo sidebar, and show which name matched.
- Include native and archived chats in Chats and add a No project filter to Sessions. Keep older folders and project connections accessible.

## 0.9.0 (2026-12-17)

- Search Quick Chat messages in Chats or browse all Paseo conversations in Sessions. Both tabs share a responsive layout and preserve search and scroll position on return.
- Preview archived chats without restoring them. Use the native unarchive action to resume a conversation.
- Review the destination and archive setting before reconnecting. Improve handling of existing linked chats, full paths and input method confirmation.
- Message search uses a local index. See the README for its location and privacy considerations.

## 0.8.4 (2026-12-17)

- Retry the connection inside the workspace it created, so a linked copy left in a project's shared workspace by an older version no longer blocks creating the separate workspace.

## 0.8.3 (2026-12-16)

- Create a separate workspace for each connected chat, attached to the chosen project and titled with the original chat title, instead of reusing the project's existing workspace.
- List each destination directory once in Connect to project even when connected chats have their own workspaces there.

## 0.8.2 (2026-12-16)

- Show unavailable tool outputs and the transcript filename beside their options. Keep the inline history limit in the preview and count the transcript and skipped files in the footer.

## 0.8.1 (2026-12-16)

- Show saved Paseo projects in Connect to project even when they have no open workspace. Reuse open checkouts and keep worktrees available separately.

## 0.8.0 (2026-12-16)

- Open Connect to project in a composer popover. Pick a project or folder to connect immediately with messages and tool summaries.
- Turn on Advanced options before picking a destination for previews, file transfer and archive controls. Use the available screen space for the review.
- Keep paginated history and archive preferences. Ignore stale folder results and guard against duplicate submissions.

## 0.7.0 (2026-12-16)

- Show only Quick Chat sessions in the conversation center. Keep date grouping, sorting and pins when upgrading from a project view.
- Query chat directories on refresh and look up linked project chats when the action menu opens.

## 0.6.1 (2026-12-16)

- Use Paseo's native sidebar row. Click Quick chats to open the conversation center or + to start a chat.
- Leave new workspace visibility to Paseo. Keep existing background chats in the conversation center.

## 0.6.0 (2026-12-16)

- Open Paseo’s native New workspace composer with Quick Chat selected. Sending the first message creates an isolated background workspace and passes the message to Paseo for naming.
- Keep custom scratch folders and recognize a new chat as soon as its first agent opens.

## 0.3.0 (2026-12-05)

- Requires Paseo 0.17.1 or later.
- The no-project note now uses Paseo's plugin instructions, added each time a chat's session opens instead of saved on the agent. Turning it off in Open Preferences also applies to existing chats, and it reaches resumed sessions and chats switched to another provider.
- Smaller screenshots (WebP): the package is about a third of its previous size.
- Built against the Paseo 0.19 plugin SDK; tested on Paseo 0.19.

## 0.2.0 (2026-11-20)

- Requires Paseo 0.15 or later: uses its renamed plugin hooks (the old ones are removed after 2027-04-30).
- Built against the Paseo 0.16 plugin SDK; tested on Paseo 0.16.2.

## 0.1.0 (2026-10-30)

First version.

- Chats without a project, from the sidebar or the command center, listed in one place.
- Connect a chat to a project later: its conversation carries over to a new agent there.
- Pick an open project or search for any folder, on every drive; spaces, "-", "_" and capitals don't matter.
- Works in Paseo's desktop, web and mobile apps.
