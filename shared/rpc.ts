import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const ProjectChoiceSchema = z.object({
  workspaceId: z.string(),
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
  quick: z.boolean(),
  owned: z.boolean(),
  title: z.string(),
  provider: z.string(),
  project: z.string(),
  projectId: z.string(),
  workspace: z.string(),
  archived: z.boolean(),
  status: z.enum(["Needs input", "Failed", "Ready to review", "Working", "Waiting", "Done"]),
  updated: z.number(),
  created: z.number(),
  prompt: z.number(),
  links: z.string().array(),
});
export type Row = z.infer<typeof row>;
export const view = z.object({
  scope: z.string(),
  sort: z.enum(["updated", "created", "prompt"]),
  group: z.boolean(),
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
export const chatProject = defineRpc({
  name: "quick-chat.project",
  input: z.object({}),
  output: z.object({ projectId: id }),
});
export const location = defineRpc({
  name: "quick-chat.location",
  input: z.object({ cwd: z.string() }),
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
export const summary = z.object({
  directory: id,
  version: id,
  text: z.string(),
  length: z.number(),
  count: z.number(),
  missing: z.number(),
  truncated: z.boolean(),
  copies: z.array(z.object({ name: id, as: id, conflict: z.boolean() })),
});
export type Summary = z.infer<typeof summary>;
export const preview = defineRpc({ name: "quick-chat.preview", input: request, output: summary });
export const connectChat = defineRpc({
  name: "quick-chat.connect",
  input: request.extend({ version: id, archiveOriginal: z.boolean() }),
  output: z.object({ agentId: id, workspaceId: id }),
});

export const order = defineRpc({
  name: "quick-chat.reorder",
  input: z.object({ ids: id.array() }),
  output: z.boolean(),
});
export const reveal = defineRpc({ name: "quick-chat.reveal", input: z.object({ id }), output: z.boolean() });
