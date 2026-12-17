import { useAgent, useSettings, type PluginClientContext } from "@getpaseo/plugin/client";
import { useEffect, useRef, useState } from "react";
import { preferences } from "../shared/preferences";
import { preview, connectChat, files, type ChatTarget, type Listing, type Request, type Summary } from "../shared/rpc";
import { TransferView, type TransferContentOptions } from "./design";
import {
  RECONNECT_CONFIRM_DELAY_MS,
  canConfirmReconnect,
  createOnceGate,
  resolveArchiveAfterConnect,
} from "./reconnect";
import { describe, type Theme } from "./ui";

export function Transfer({
  theme,
  rpc,
  agentId,
  target,
  reconnect = false,
  back,
  done,
}: {
  theme: Theme;
  rpc: PluginClientContext["rpc"];
  agentId: string;
  target: ChatTarget;
  reconnect?: boolean;
  back: () => void;
  done: (id: string) => void;
}) {
  const prefs = useSettings(preferences);
  const title = useAgent(agentId, (agent) => agent.title);
  const [listing, setListing] = useState<Listing>();
  const [content, setContent] = useState<TransferContentOptions>({
    includeMessages: true,
    includeToolSummaries: true,
    includeToolOutputs: false,
    attachTranscript: false,
  });
  const [names, setNames] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [archive, setArchive] = useState<boolean>();
  const [result, setResult] = useState<{ key: string; data: Summary }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(!reconnect);
  const [refresh, reload] = useState(0);
  const submitGate = useRef(createOnceGate());
  const targetKey = "workspaceId" in target ? "workspace:" + target.workspaceId : "directory:" + target.directory;
  const archiveOriginal = resolveArchiveAfterConnect(
    archive,
    prefs.status === "ready" ? prefs.values.archiveAfterConnect : true
  );
  const data: Request = {
    agentId,
    ...target,
    options: {
      messages: content.includeMessages,
      tools: content.includeToolSummaries,
      outputs: content.includeToolOutputs,
      full: content.attachTranscript,
      transcriptName: "quick-chat-" + agentId.slice(0, 8) + ".txt",
      files: selected.map((name) => ({ name, as: names[name] ?? name.split("/").pop()! })),
    },
  };
  const key = JSON.stringify(data);
  useEffect(() => {
    if (!reconnect) {
      setArmed(true);
      return;
    }
    setArmed(false);
    const timer = setTimeout(() => setArmed(true), RECONNECT_CONFIRM_DELAY_MS);
    return () => clearTimeout(timer);
  }, [reconnect, targetKey]);
  useEffect(() => {
    let live = true;
    rpc(files, { id: agentId }).then(
      (l) => {
        if (live) setListing(l);
      },
      (e) => {
        if (live) setError(describe(e));
      }
    );
    return () => {
      live = false;
    };
  }, [agentId, rpc, refresh]);
  useEffect(() => {
    let live = true;
    setError("");
    const timer = setTimeout(() => {
      rpc(preview, JSON.parse(key)).then(
        (v) => {
          if (live) setResult({ key, data: v });
        },
        (e) => {
          if (live) setError(describe(e));
        }
      );
    }, 220);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, rpc, refresh]);
  const current = result?.key === key ? result.data : null;
  const connect = async () => {
    if (!current || !listing || prefs.status !== "ready" || error) return;
    if (
      !canConfirmReconnect({
        reconnect,
        ready: true,
        armed,
        submitting: submitGate.current.taken,
        archivedTarget: !!current.reused?.archived,
      })
    )
      return;
    if (!submitGate.current.take()) return;
    const version = current.version;
    setBusy(true);
    try {
      const a = await rpc(connectChat, { ...data, archiveOriginal, version });
      done(a.agentId);
    } catch (e) {
      setError(describe(e));
      submitGate.current.reset();
      setBusy(false);
    }
  };
  const toggle = (id: string, on: boolean) =>
    setSelected((old) => (on ? [...new Set([...old, id])] : old.filter((x) => x !== id)));
  return (
    <TransferView
      ready={!!current && !!listing && !error && prefs.status === "ready" && armed}
      errorMessage={error}
      onRetry={() => {
        setResult(undefined);
        reload((n) => n + 1);
      }}
      theme={theme}
      reconnect={reconnect}
      reused={current?.reused ?? null}
      conversationTitle={title?.trim() || "Quick chat"}
      targetFolderPath={
        result?.data.directory ?? ("directory" in target ? target.directory : "Loading project…")
      }
      onBrowseTargetFolder={back}
      onTargetFolderChange={back}
      contentOptions={content}
      onContentOptionsChange={setContent}
      preview={current}
      files={(listing?.files ?? []).map((f) => ({
        id: f.name,
        name: f.name.split("/").pop()!,
        relativePath: f.name,
        category: f.name.startsWith("outputs/") ? "output" : "work",
        sizeBytes: f.size,
        selected: selected.includes(f.name),
        hasConflict: current?.copies.some((c) => c.name === f.name && c.conflict),
        renameTo: names[f.name],
        conflictResolution: names[f.name] !== undefined ? "rename" : "skip",
      }))}
      onToggleFile={toggle}
      onRenameFile={(id, next) => setNames((old) => ({ ...old, [id]: next }))}
      onConflictResolutionChange={(id, action) => {
        if (action === "rename") setNames((old) => ({ ...old, [id]: old[id] ?? id.split("/").pop()! }));
        else toggle(id, false);
      }}
      archiveAfterTransfer={archiveOriginal}
      onArchivePreferenceChange={setArchive}
      isConnecting={busy}
      onBack={back}
      onConnect={() => void connect()}
    />
  );
}
