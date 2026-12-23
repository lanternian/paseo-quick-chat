import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const ProjectChoiceSchema = z.object({
  /** A registered project without an open workspace is targeted by directory. */
  workspaceId: z.string().min(1).nullable(),
  /** Project name, then the workspace (branch or worktree) when it isn't the main checkout. */
  label: z.string(),
  directory: z.string(),
  /** The directory as shown: `~/…` under the home folder. */
  shortDirectory: z.string(),
  worktree: z.boolean(),
});
export type ProjectChoice = z.output<typeof ProjectChoiceSchema>;

export const listProjects = defineRpc({
  name: "quick-chat.projects",
  input: z.object({}),
  output: z.object({ projects: z.array(ProjectChoiceSchema) }),
});

/** Folders on the daemon host matching a search, as Paseo's own "Add project" finds them. */
export const findFolders = defineRpc({
  name: "quick-chat.folders",
  input: z.object({ query: z.string() }),
  output: z.object({
    folders: z.array(z.object({ directory: z.string(), shortDirectory: z.string() })),
    /** Set when the search isn't available (a daemon that needs a password, for one). */
    error: z.string().nullable(),
  }),
});

const id = z.string().min(1);
const row = z.object({
  id,
  workspaceId: z.string(),
  title: z.string(),
  /** The sidebar name of the chat's projectless workspace, when it has been given one. */
  workspaceTitle: z.string().optional(),
  provider: z.string(),
  /** The agent itself is archived. Kept separate from the workspace's archive state for filters. */
  archived: z.boolean(),
  /** The agent's workspace (or its project) is archived, so Paseo's workspace route shows recovery. */
  workspaceArchived: z.boolean().default(false),
  status: z.enum(["Needs input", "Failed", "Ready to review", "Working", "Waiting", "Done"]),
  updated: z.number(),
  created: z.number(),
  prompt: z.number(),
});
export type Row = z.infer<typeof row>;
const linkedChat = z.object({
  id,
  title: z.string(),
  archived: z.boolean(),
  workspaceArchived: z.boolean().default(false),
});
export type LinkedChat = z.infer<typeof linkedChat>;
export const listLinkedChats = defineRpc({
  name: "quick-chat.links",
  input: z.object({ id }),
  output: linkedChat.array(),
});
export const view = z.object({
  sort: z.enum(["updated", "created", "prompt"]),
});
export type ViewPrefs = z.infer<typeof view>;
export const catalog = z.object({
  rows: row.array(),
  pins: id.array(),
  view,
  empty: z.array(z.object({ id, path: id })),
});
export type Catalog = z.infer<typeof catalog>;
export const listChats = defineRpc({ name: "quick-chat.list", input: z.object({}), output: catalog });
export const change = defineRpc({
  name: "quick-chat.change",
  input: z.discriminatedUnion("action", [
    z.object({ action: z.literal("view"), view }),
    z.object({ action: z.literal("rename"), id, title: id.trim().min(1).max(200) }),
    z.object({ action: z.enum(["pin", "unpin", "up", "down", "archive", "restore", "clean", "empty"]), id }),
  ]),
  output: z.boolean(),
});
export const location = defineRpc({
  name: "quick-chat.location",
  input: z.object({ cwd: z.string(), workspaceId: id.optional() }),
  output: z.boolean(),
});
const file = z.object({ name: id, path: id, size: z.number(), recommended: z.boolean() });
export const listing = z.object({ root: id, managed: z.boolean(), files: file.array() });
export type Listing = z.infer<typeof listing>;
export const files = defineRpc({ name: "quick-chat.files", input: z.object({ id }), output: listing });
export const readFile = defineRpc({
  name: "quick-chat.read",
  input: z.object({ id, name: id }),
  output: z.object({ text: z.string(), truncated: z.boolean() }),
});
export const options = z.object({
  messages: z.boolean(),
  tools: z.boolean(),
  outputs: z.boolean(),
  full: z.boolean(),
  files: z.array(z.object({ name: id, as: id })),
  transcriptName: id,
});
export type Options = z.infer<typeof options>;
export const request = z.object({ agentId: id, workspaceId: id.optional(), directory: id.optional(), options });
export type Request = z.infer<typeof request>;
export const reusedTarget = z.object({ agentId: id, archived: z.boolean() });
export type ReusedTarget = z.infer<typeof reusedTarget>;
export const summary = z.object({
  directory: id,
  version: id,
  text: z.string(),
  length: z.number(),
  count: z.number(),
  missing: z.number(),
  truncated: z.boolean(),
  copies: z.array(z.object({ name: id, as: id, conflict: z.boolean() })),
  /** Set when connecting to this target would reuse an existing linked project chat. */
  reused: reusedTarget.nullable().default(null),
});
export type Summary = z.infer<typeof summary>;
export const preview = defineRpc({ name: "quick-chat.preview", input: request, output: summary });
export type ChatTarget = { workspaceId: string } | { directory: string };
const connection = z.object({ agentId: id, workspaceId: id, reused: z.boolean().default(false) });
export const directInput = z.union([
  z.strictObject({ agentId: id, workspaceId: id }),
  z.strictObject({ agentId: id, directory: id }),
]);
export const connectDirect = defineRpc({
  name: "quick-chat.connect-direct",
  input: directInput,
  output: connection,
});
export const connectChat = defineRpc({
  name: "quick-chat.connect",
  input: request.extend({ version: id, archiveOriginal: z.boolean() }),
  output: connection,
});

export const order = defineRpc({
  name: "quick-chat.reorder",
  input: z.object({ ids: id.array() }),
  output: z.boolean(),
});
export const reveal = defineRpc({ name: "quick-chat.reveal", input: z.object({ id }), output: z.boolean() });
