import { useSettings, type PluginClientContext, type PluginScreenProps } from "@getpaseo/plugin/client";
import { copyText, useToast, ScrollView } from "@getpaseo/plugin/client/ui";
import { useEffect, useState, useRef, useCallback } from "react";
import { Text, View } from "react-native";
import {
  newChat,
  listChats,
  order,
  reveal,
  change,
  files,
  readFile,
  type Catalog,
  type ViewPrefs,
  type Row,
  type Listing,
} from "../shared/rpc";
import { preferences } from "../shared/preferences";
import { Center, FilesView, SidebarBadge, type ConversationFilter, type ConversationItem } from "./design";
import { Button, describe } from "./ui";
import { CONNECT_SCREEN } from "./screens";

type Client = PluginClientContext;
type Props = PluginScreenProps & { client: Client };
type Listener = (data: Catalog) => void;
export function makeFeed(client: Client) {
  const listeners = new Set<Listener>();
  let dirty = false,
    cache: Catalog | undefined,
    timer: ReturnType<typeof setTimeout> | undefined,
    pending: Promise<void> | undefined;
  const reload = (): Promise<void> => {
    if (pending) {
      dirty = true;
      return pending;
    }
    pending = client
      .rpc(listChats, {})
      .then((data) => {
        cache = data;
        for (const cb of listeners) cb(data);
      })
      .finally(() => {
        pending = undefined;
        if (dirty) {
          dirty = false;
          refresh();
        }
      });
    return pending;
  };
  const refresh = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      void reload().catch((e) => console.warn("Refresh failed", e));
    }, 300);
  };
  return {
    refresh,
    reload,
    watch(cb: Listener) {
      listeners.add(cb);
      if (cache) cb(cache);
      return () => {
        listeners.delete(cb);
      };
    },
    close() {
      clearTimeout(timer);
      listeners.clear();
    },
  };
}
type Feed = ReturnType<typeof makeFeed>;
const attention = (r: Row) => ["Failed", "Ready to review", "Needs input"].includes(r.status);
export function Badge({ feed }: { feed: Feed }) {
  const prefs = useSettings(preferences);
  const [count, set] = useState(0);
  useEffect(() => {
    feed.refresh();
    return feed.watch((d) => set(d.rows.filter((r) => !r.archived && r.quick && attention(r)).length));
  }, [feed]);
  return count && prefs.status === "ready" && prefs.values.showCount ? (
    <SidebarBadge count={count} attentionCount={count} />
  ) : null;
}
export function Launcher({ client, navigation }: Props) {
  const started = useRef(false);
  const [err, set] = useState("");
  function launch() {
    if (started.current) return;
    started.current = true;
    client
      .rpc(newChat, {})
      .then((w) => navigation?.openWorkspace(w))
      .catch((e) => {
        started.current = false;
        set(describe(e));
      });
  }
  useEffect(launch, []);
  return <Text onPress={launch}>{err || "Opening…"}</Text>;
}
export function Hub({ theme, host, client, navigation, openScreen, feed }: Props & { feed: Feed }) {
  const prefs = useSettings(preferences),
    toast = useToast();
  const [catalog, set] = useState<Catalog>();
  const [search, query] = useState("");
  const [filter, filterBy] = useState<ConversationFilter>("all");
  const [folder, show] = useState<Row>();
  const [links, showLinks] = useState<Row>();
  const [err, error] = useState("");
  const [busy, lock] = useState(false);
  const inflight = useRef(false);
  const notifications = useRef(toast);
  notifications.current = toast;
  const alert = useCallback((e: unknown) => notifications.current.show(describe(e), { variant: "error" }), []);
  useEffect(() => {
    const stop = feed.watch((d) => {
      set(d);
      error("");
    });
    void feed.reload().catch((e) => error(describe(e)));
    const t = setInterval(feed.refresh, 30000);
    return () => {
      stop();
      clearInterval(t);
    };
  }, [feed]);
  const run = async (fn: () => Promise<unknown>) => {
    if (inflight.current) return;
    inflight.current = true;
    lock(true);
    try {
      await fn();
      await feed.reload();
    } catch (e) {
      alert(e);
    } finally {
      inflight.current = false;
      lock(false);
    }
  };
  const act = (id: string, action: "archive" | "restore" | "pin" | "unpin" | "clean") =>
    void run(() => client.rpc(change, { action, id }));
  const open = (id: string) => {
    const row = catalog?.rows.find((x) => x.id === id);
    if (row?.archived) {
      void run(async () => {
        await client.rpc(change, { action: "restore", id });
        navigation?.openAgent({ agentId: id, serverId: host.id });
      });
      return;
    }
    navigation?.openAgent({ agentId: id, serverId: host.id });
  };
  if (folder)
    return (
      <Browser
        row={folder}
        client={client}
        theme={theme}
        back={() => show(undefined)}
        alert={alert}
        clean={() => act(folder.id, "clean")}
      />
    );
  const view = catalog?.view ?? { scope: "quick", sort: "updated", group: false };
  const setView = (v: Partial<ViewPrefs>) =>
    void run(() => client.rpc(change, { action: "view", view: { ...view, ...v } }));
  const rows = catalog?.rows ?? [],
    pins = catalog?.pins ?? [];
  const projects = new Map(rows.filter((r) => !r.quick).map((r) => [r.projectId, r.project]));
  const items: ConversationItem[] = rows
    .filter((r) => ["quick", "all", "project"].includes(view.scope) || r.projectId === view.scope)
    .map((r) => ({
      id: r.id,
      title: r.title,
      provider: r.provider + " · " + r.status,
      status: r.archived ? "archived" : attention(r) ? "attention" : r.status === "Done" ? "done" : "active",
      scope: r.quick ? "quick" : "project",
      projectId: r.quick ? null : r.projectId,
      projectName: r.quick ? null : r.project,
      pinned: pins.includes(r.id),
      pinOrder: pins.indexOf(r.id),
      lastActivityAt: r.updated,
      lastPromptAt: r.prompt || r.created,
      createdAt: r.created,
      lastPromptPreview: r.quick ? "" : r.workspace,
      linked: r.links.length > 0,
    }));
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.surface0 }}>
      {err ? (
        <Text style={{ color: theme.colors.statusDanger }} onPress={feed.refresh}>
          {err} · Retry
        </Text>
      ) : null}
      {links ? (
        <View style={{ padding: 10, gap: 6 }}>
          {links.links.map((id) => (
            <Button
              theme={theme}
              key={id}
              label={rows.find((r) => r.id === id)?.title ?? id}
              onPress={() => open(id)}
            />
          ))}
          <Button theme={theme} label="Close" onPress={() => showLinks(undefined)} />
        </View>
      ) : null}
      {!["quick", "all"].includes(view.scope) ? (
        <ScrollView horizontal style={{ maxHeight: 46 }} contentContainerStyle={{ paddingHorizontal: 10, gap: 6 }}>
          {Array.from(projects).map(([id, label]) => (
            <Button
              theme={theme}
              key={id}
              label={label}
              disabled={id === view.scope}
              onPress={() => setView({ scope: id })}
            />
          ))}
        </ScrollView>
      ) : null}
      <Center
        theme={theme}
        conversations={items}
        scope={view.scope === "quick" ? "quick" : view.scope === "all" ? "all" : "project"}
        pinsFirst={prefs.status !== "ready" || prefs.values.pinsFirst}
        filter={filter}
        sort={view.sort === "updated" ? "activity" : view.sort}
        groupBy={view.group ? "project" : "day"}
        searchQuery={search}
        emptyWorkspaceCount={catalog?.empty.length}
        isLoading={!catalog && !err}
        isCleaningUp={busy}
        onScopeChange={(scope) => setView({ scope })}
        onFilterChange={filterBy}
        onSortChange={(sort) => setView({ sort: sort === "activity" ? "updated" : sort })}
        onGroupByChange={(group) => setView({ group: group === "project" })}
        onSearchChange={query}
        onCreateNew={() =>
          void run(async () => {
            const w = await client.rpc(newChat, {});
            navigation?.openWorkspace(w);
          })
        }
        onSelectConversation={open}
        onTogglePin={(id, on) => act(id, on ? "pin" : "unpin")}
        onReorderPinned={(ids) => void run(() => client.rpc(order, { ids }))}
        onRenameConversation={(id, title) => void run(() => client.rpc(change, { action: "rename", id, title }))}
        onArchiveConversation={(id) => act(id, "archive")}
        onRestoreConversation={open}
        onLinkProject={(id) => showLinks(rows.find((r) => r.id === id))}
        onOpenFiles={(id) => show(rows.find((r) => r.id === id))}
        onConnectConversation={(id) => openScreen({ screenId: CONNECT_SCREEN, params: { agentId: id } })}
        onCleanupEmptyWorkspaces={() =>
          void run(async () => {
            for (const w of catalog?.empty ?? []) await client.rpc(change, { action: "empty", id: w.id });
          })
        }
      />
    </View>
  );
}
function Browser({
  row,
  client,
  theme,
  back,
  alert,
  clean,
}: {
  row: Row;
  client: Client;
  theme: Props["theme"];
  back: () => void;
  alert: (e: unknown) => void;
  clean: () => void;
}) {
  const [data, set] = useState<Listing>();
  const [selected, select] = useState<string | null>(null);
  const [preview, display] = useState<{ text: string; truncated: boolean }>();
  const id = row.id;
  useEffect(() => {
    client.rpc(files, { id }).then(set, alert);
  }, [client, id, alert]);
  useEffect(() => {
    let live = true;
    display(undefined);
    if (selected)
      client.rpc(readFile, { id, name: selected }).then((p) => {
        if (live) display(p);
      }, alert);
    return () => {
      live = false;
    };
  }, [selected, id, client, alert]);
  return (
    <FilesView
      theme={theme}
      conversationTitle={row.title}
      workspacePath={data?.root}
      files={(data?.files ?? []).map((f) => ({
        id: f.name,
        name: f.name.split("/").pop()!,
        relativePath: f.name,
        fullPath: f.path,
        category: f.name.startsWith("outputs/") ? "output" : "work",
        sizeBytes: f.size,
        previewText: selected === f.name ? preview?.text : undefined,
        isPreviewTruncated: preview?.truncated,
        isLoadingPreview: selected === f.name && !preview,
      }))}
      selectedFileId={selected}
      onSelectFile={select}
      onCopyPath={(p) => void copyText(p).catch(alert)}
      onOpenFolder={() => void client.rpc(reveal, { id }).catch(alert)}
      onBack={back}
      onClean={(s) => {
        if (s === "work" && data?.managed) {
          clean();
          back();
        }
      }}
      managed={!!data?.managed}
    />
  );
}
