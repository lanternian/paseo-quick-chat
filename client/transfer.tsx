import { useAgent, useSettings, type PluginClientContext } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { preferences } from "../shared/preferences";
import { preview, connectChat, files, type ChatTarget, type Listing, type Request, type Summary } from "../shared/rpc";
import { TransferView, type TransferContentOptions } from "./design";
import { Button, describe, type Theme } from "./ui";

export function Transfer({
  theme,
  rpc,
  agentId,
  target,
  back,
  done,
}: {
  theme: Theme;
  rpc: PluginClientContext["rpc"];
  agentId: string;
  target: ChatTarget;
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
  const [refresh, reload] = useState(0);
  const archiveOriginal = archive ?? (prefs.status === "ready" ? prefs.values.archiveAfterConnect : true);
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
    if (!current || !listing || busy || error || prefs.status !== "ready") return;
    setBusy(true);
    try {
      const a = await rpc(connectChat, { ...data, archiveOriginal, version: current.version });
      done(a.agentId);
    } catch (e) {
      setError(describe(e));
      setBusy(false);
    }
  };
  const toggle = (id: string, on: boolean) =>
    setSelected((old) => (on ? [...new Set([...old, id])] : old.filter((x) => x !== id)));
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.surface0 }}>
      {current?.copies
        .map((c) => (
          <Text key={c.name} style={{ fontSize: 12, color: theme.colors.foregroundMuted }} numberOfLines={1}>
            {c.conflict ? "Skip" : "Copy"} · {c.as}
          </Text>
        ))
        .slice(0, 3)}
      {current && current.missing > 0 ? (
        <Text style={{ color: theme.colors.foregroundMuted }}>{current.missing} tool results unavailable</Text>
      ) : null}
      {current?.copies.some((c) => c.conflict) ? (
        <Text style={{ color: theme.colors.statusDanger }}>
          Existing files are skipped. Rename or deselect conflicts.
        </Text>
      ) : null}
      {error ? (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Text style={{ flex: 1, color: theme.colors.statusDanger }}>{error}</Text>
          <Button theme={theme} label="Retry" onPress={() => reload((n) => n + 1)} />
        </View>
      ) : null}
      <TransferView
        ready={!!current && !!listing && !error && prefs.status === "ready"}
        theme={theme}
        conversationTitle={title?.trim() || "Quick chat"}
        targetFolderPath={
          result?.data.directory ?? ("directory" in target ? target.directory : "Loading project…")
        }
        onBrowseTargetFolder={back}
        onTargetFolderChange={back}
        contentOptions={content}
        onContentOptionsChange={setContent}
        previewText={current?.text ?? "Preparing preview…"}
        truncation={{
          isTruncated: !!current?.truncated,
          includedChars: current?.text.length,
          totalChars: current?.length,
          omittedToolOutputs: current?.missing,
        }}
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
    </View>
  );
}
