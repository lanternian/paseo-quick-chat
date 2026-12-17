import { useProjects, useSettings, type PluginClientContext, type PluginScreenProps } from "@getpaseo/plugin/client";
import { copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useState, useRef, useCallback } from "react";
import { Text, View } from "react-native";
import {
  chatProject,
  listChats,
  listLinkedChats,
  order,
  reveal,
  change,
  files,
  readFile,
  type Catalog,
  type LinkedChat,
  type ViewPrefs,
  type Row,
  type Listing,
} from "../shared/rpc";
import { preferences } from "../shared/preferences";
import { clearReturnState, conversationNavigation, openConversationTarget, returnState } from "./conversation-navigation";
import { createLinkedChatLookups, linkedChatsPanel, type LinkedChatLookups, type LinkedChatStatus } from "./linked-chat-lookups";
import { SearchOrder } from "./search-order";
import { useHistorySearch, isSearchable } from "./history/use-search";
import { useIndexStatus } from "./history/use-index-status";
import { HistoryScreen } from "./history/history-screen";
import { ContentFrameSurface } from "./content-frame";
import { ConversationTabs, type ConversationView } from "./conversation-tabs";
import { createTabFocusCoordinator, type TabFocusCoordinator } from "./conversation-tab-focus";
import { Center } from "./conversation-center";
import { FilesView, type ConversationFilter, type ConversationItem } from "./design";
import { Button, describe } from "./ui";
import { ARCHIVE_SCREEN, CONNECT_SCREEN } from "./screens";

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
// The project update can arrive after the RPC on a host's first launch. Only
// navigate once the selected host has published the matching native project ref.
function useNewChat(client: Client, hostId: string, auto = false) {
  const projects = useProjects({ hosts: [hostId] });
  const [opening, setOpening] = useState(auto);
  const [target, setTarget] = useState<string>();
  const [error, setError] = useState("");
  const project = projects.find((p) => p.id === target);
  useEffect(() => {
    if (!opening) return;
    let active = true;
    setError("");
    setTarget(undefined);
    client.rpc(chatProject, {}).then(
      ({ projectId }) => {
        if (active) setTarget(projectId);
      },
      (e) => {
        if (!active) return;
        setError(describe(e));
        setOpening(false);
      }
    );
    return () => { active = false; };
  }, [opening, client, hostId]);

  useEffect(() => {
    if (!opening || !target) return;
    if (!project) {
      const timer = setTimeout(() => {
        setError("Quick chats project is not available on this host. Try again.");
        setTarget(undefined);
        setOpening(false);
      }, 10000);
      return () => clearTimeout(timer);
    }
    setTarget(undefined);
    setOpening(false);
    try {
      client.paseo.projects.ref(project).open();
    } catch (e) {
      setError(describe(e));
    }
  }, [opening, client, project, target]);
  return { launch: () => setOpening(true), opening: !!opening, error };
}

export function Launcher({ client, host, theme }: Props) {
  const { launch, opening, error } = useNewChat(client, host.id, true);
  return (
    <View style={{ padding: 16, gap: 8 }}>
      {error ? <Text style={{ color: theme.colors.statusDanger }}>{error}</Text> : null}
      <Button theme={theme} disabled={opening} label={opening ? "Opening…" : "New quick chat"} onPress={launch} />
    </View>
  );
}
export function Hub(props: Props & { feed: Feed }) {
  const { theme, host, client, navigation, openScreen, feed, params, layout } = props;
  // A tab change must not push another plugin screen onto Paseo's back stack.
  const initialView = params.view === "sessions" || params.view === "workspaces" ? "sessions" : "chats";
  const [saved] = useState(() => returnState(host.id, initialView));
  useEffect(() => clearReturnState(host.id, initialView), [host.id, initialView]);
  const [scope, changeView] = useState<ConversationView>(saved.scope);
  const [tabFocus] = useState(createTabFocusCoordinator);
  useEffect(() => () => tabFocus.clear(), [tabFocus]);
  const draft = useNewChat(client, host.id);
  const prefs = useSettings(preferences),
    toast = useToast();
  const [catalog, set] = useState<Catalog>();
  const [relevance, setRelevance] = useState(saved.relevance);
  const searchOrder = <SearchOrder theme={theme} relevance={relevance} onChange={setRelevance} />;
  const [search, query] = useState(saved.search);
  const term = scope === "chats" ? search.trim() : "";
  const index = useIndexStatus(host.id, isSearchable(term));
  const messages = useHistorySearch(host.id, {
    query: term,
    quickChats: true,
    agentIds: catalog?.rows.map(row => row.id) ?? [],
    indexVersion: index.data?.lastRunAt,
  });
  const [filter, filterBy] = useState<ConversationFilter>(saved.filter);
  const [folder, show] = useState<Row>();
  const [linked, setLinked] = useState<Record<string, LinkedChat[]>>({});
  const [linkedStatus, setLinkedStatus] = useState<Record<string, LinkedChatStatus>>({});
  const [linkedError, setLinkedError] = useState<Record<string, string>>({});
  const [linksId, setLinksId] = useState<string>();
  const [err, error] = useState("");
  const [busy, lock] = useState(false);
  const inflight = useRef(false);
  const notifications = useRef(toast);
  notifications.current = toast;
  const alert = useCallback((e: unknown) => notifications.current.show(describe(e), { variant: "error" }), []);
  const linkedLookups = useRef<LinkedChatLookups | undefined>(undefined);
  linkedLookups.current ??= createLinkedChatLookups(
    id => client.rpc(listLinkedChats, { id }),
    (id, targets) => {
      setLinked(previous => ({ ...previous, [id]: targets }));
      setLinkedStatus(previous => ({ ...previous, [id]: "ready" }));
      setLinkedError(previous => {
        if (!(id in previous)) return previous;
        const next = { ...previous };
        delete next[id];
        return next;
      });
    },
    (id, failure) => {
      setLinkedStatus(previous => ({ ...previous, [id]: "error" }));
      setLinkedError(previous => ({ ...previous, [id]: describe(failure) }));
      alert(failure);
    }
  );
  const requestLinked = (id: string) => {
    setLinkedStatus(previous => ({ ...previous, [id]: "loading" }));
    setLinkedError(previous => {
      if (!(id in previous)) return previous;
      const next = { ...previous };
      delete next[id];
      return next;
    });
    void linkedLookups.current?.request(id);
  };
  useEffect(() => () => linkedLookups.current?.invalidate(), []);
  useEffect(() => {
    if (scope !== "chats") return;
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
  }, [feed, scope]);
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
  const act = (id: string, action: "archive" | "pin" | "unpin" | "clean") =>
    void run(() => client.rpc(change, { action, id }));
  const { open, restoreAndOpen } = conversationNavigation(
    host.id, initialView, { ...saved, scope, search, filter, relevance },
    target => navigation?.openAgent(target),
    id => client.rpc(change, { action: "restore", id }),
    agentId => openScreen({ screenId: ARCHIVE_SCREEN, params: { agentId } }),
  );
  const view = catalog?.view ?? { sort: "updated" };
  const setView = (v: Partial<ViewPrefs>) =>
    void run(() => client.rpc(change, { action: "view", view: { ...view, ...v } }));
  const rows = catalog?.rows ?? [],
    pins = catalog?.pins ?? [];
  const items: ConversationItem[] = rows.map((r) => ({
    id: r.id,
    title: r.title,
    match: messages.matches?.get(r.id),
    provider: r.provider + " · " + r.status,
    status: r.archived ? "archived" : attention(r) ? "attention" : r.status === "Done" ? "done" : "active",
    pinned: pins.includes(r.id),
    pinOrder: pins.indexOf(r.id),
    lastActivityAt: r.updated,
    lastPromptAt: r.prompt || r.created,
    createdAt: r.created,
    linked: !!linked[r.id]?.length,
  }));
  return (
    <ContentFrameSurface hostCompact={layout.compact} style={{ backgroundColor: theme.colors.surface0 }}>
      {(frame) => {
        const tabs = (
          <ConversationTabs
            theme={theme}
            view={scope}
            onChange={changeView}
            panelWidth={frame.width}
            focusCoordinator={tabFocus}
          />
        );
        if (scope === "sessions") {
          return (
            <HistoryScreen
              {...props}
              frame={frame}
              onOpen={navigation ? open : undefined}
              position={saved.sessions}
              relevance={relevance}
              searchOrder={searchOrder}
              tabs={tabs}
            />
          );
        }
        if (folder) {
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
        }
        return (
          <View style={{ flex: 1, backgroundColor: theme.colors.surface0 }}>
            {draft.error ? <Text style={{ color: theme.colors.statusDanger }}>{draft.error}</Text> : null}
            {err ? (
              <Text style={{ color: theme.colors.statusDanger }} onPress={feed.refresh}>
                {err} · Retry
              </Text>
            ) : null}
            {linksId ? (() => {
              const panel = linkedChatsPanel({
                status: linkedStatus[linksId] ?? "idle",
                links: linked[linksId] ?? [],
                error: linkedError[linksId],
              });
              return (
                <View style={{ padding: 10, gap: 6 }}>
                  {panel.kind === "loading" ? (
                    <Text style={{ color: theme.colors.foregroundMuted }}>Loading linked chats…</Text>
                  ) : null}
                  {panel.kind === "error" ? (
                    <>
                      <Text style={{ color: theme.colors.statusDanger }}>{panel.error}</Text>
                      <Button theme={theme} label="Retry" onPress={() => requestLinked(linksId)} />
                    </>
                  ) : null}
                  {panel.kind === "ready" && panel.links.length === 0 ? (
                    <Text style={{ color: theme.colors.foregroundMuted }}>No linked chats.</Text>
                  ) : null}
                  {panel.kind === "ready"
                    ? panel.links.map((link) => (
                        <Button
                          theme={theme}
                          key={link.id}
                          label={
                            link.archived
                              ? `${link.title} (archived)`
                              : link.workspaceArchived
                              ? `${link.title} (archived workspace)`
                              : link.title
                          }
                          onPress={() => {
                            setLinksId(undefined);
                            openConversationTarget(open, link);
                          }}
                        />
                      ))
                    : null}
                  <Button theme={theme} label="Close" onPress={() => setLinksId(undefined)} />
                </View>
              );
            })() : null}
            <Center
              tabs={tabs}
              compact={layout.compact}
              frame={frame}
              position={saved.chats}
              relevance={relevance}
              searchOrder={searchOrder}
              theme={theme}
              conversations={items}
              pinsFirst={prefs.status !== "ready" || prefs.values.pinsFirst}
              filter={filter}
              sort={view.sort === "updated" ? "activity" : view.sort}
              searchQuery={search}
              onSubmitSearch={messages.flush}
              searching={messages.waiting}
              searchNotice={messages.error ? "Some message sources could not be searched."
                : messages.waiting ? "Searching messages…"
                : isSearchable(term) && messages.capped ? "Message search limited to 2,000 chats."
                : messages.result?.outputTruncated ? "Some message matches were omitted."
                : messages.result?.unsearchableAgents.length ? "Some chats have no readable message history."
                : undefined}
              emptyWorkspaceCount={catalog?.empty.length}
              isLoading={!catalog && !err}
              isCleaningUp={busy}
              onFilterChange={next => { saved.chats.y = 0; filterBy(next); }}
              onSortChange={(sort) => setView({ sort: sort === "activity" ? "updated" : sort })}
              onSearchChange={next => { saved.chats.y = 0; query(next); }}
              onCreateNew={draft.launch}
              onSelectConversation={id =>
                openConversationTarget(open, rows.find(row => row.id === id) ?? { id, archived: false })
              }
              onTogglePin={(id, on) => act(id, on ? "pin" : "unpin")}
              onReorderPinned={(ids) => void run(() => client.rpc(order, { ids }))}
              onRenameConversation={(id, title) => void run(() => client.rpc(change, { action: "rename", id, title }))}
              onArchiveConversation={(id) => act(id, "archive")}
              onRestoreConversation={id => {
                const row = rows.find(row => row.id === id);
                void run(() => restoreAndOpen(id, row?.workspaceArchived));
              }}
              onMenuOpen={(id) => requestLinked(id)}
              onLinkProject={(id) => {
                setLinksId(id);
                if (!(id in linkedStatus)) requestLinked(id);
              }}
              onOpenFiles={(id) => show(rows.find((r) => r.id === id))}
              onConnectConversation={(id, reconnect) =>
                openScreen({
                  screenId: CONNECT_SCREEN,
                  params: { agentId: id, ...(reconnect ? { reconnect: "1" } : {}) },
                })
              }
              onCleanupEmptyWorkspaces={() =>
                void run(async () => {
                  for (const w of catalog?.empty ?? []) await client.rpc(change, { action: "empty", id: w.id });
                })
              }
            />
          </View>
        );
      }}
    </ContentFrameSurface>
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
