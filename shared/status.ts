import type { Row } from "./rpc";

export function status(a: {
  status?: string | null;
  pendingPermissions?: readonly unknown[];
  attentionReason?: string | null;
  requiresAttention?: boolean;
  activeTurn?: unknown;
  waitingOn?: unknown;
  backgroundWork?: { count: number } | null;
}): Row["status"] {
  if (a.pendingPermissions?.length || a.attentionReason === "permission") return "Needs input";
  if (a.status === "error" || a.attentionReason === "error") return "Failed";
  if (a.waitingOn) return "Waiting";
  if (a.status === "running" || a.status === "initializing" || a.activeTurn) return "Working";
  if (a.requiresAttention) return "Ready to review";
  if (a.backgroundWork?.count) return "Waiting";
  return "Done";
}
