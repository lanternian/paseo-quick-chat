import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { ROW_TITLE_LINE_HEIGHT, ROW_TITLE_OFFSET } from "../content-layout";
import type { AgentMatch, AgentSummary, Snippet } from "../../shared/history/contracts";
import { type ColorScheme, agentStatusColor } from "../../shared/history/colors";
import {
  AGENT_STATUS_LABELS,
  type HistoryWorkspace,
  METADATA_FIELD_LABELS,
  SNIPPET_ROLE_LABELS,
  agentLabel,
  conversationNeedsPreview,
  formatTimeAgo,
  parseTime,
  projectLabel,
  providerLabel,
  workspaceLabel,
} from "../../shared/history/model";

interface ConversationRowProps {
  row: HistoryWorkspace;
  /** Transcript hits keyed by agent id; `null` when no transcript search has answered. */
  matches: ReadonlyMap<string, AgentMatch> | null;
  theme: PluginTheme;
  scheme: ColorScheme;
  nowMs: number;
  onOpen?: (agentId: string, preview: boolean) => void;
}

function describeTimeAgo(timeAgo: string): string {
  return timeAgo === "now" ? "just now" : timeAgo ? `${timeAgo} ago` : "at an unknown time";
}

export function ConversationRow({ row, matches, theme, ...props }: ConversationRowProps) {
  const styles = useMemo(() => createStyles(theme), [theme]);
  const agent = row.agents[0];
  if (!agent) return null;
  const preview = conversationNeedsPreview(row, agent);
  return (
    <AgentRow {...props} theme={theme} styles={styles} agent={agent} preview={preview}
      match={matches?.get(agent.id) ?? null}
      project={row.project ? projectLabel(row.project) : row.synthetic ? undefined : row.workspace.projectId ? workspaceLabel(row.workspace) : "No project"} />
  );
}

function AgentRow({
  agent,
  project,
  match,
  preview,
  theme,
  scheme,
  nowMs,
  onOpen,
  styles,
}: {
  agent: AgentSummary;
  project?: string;
  match: AgentMatch | null;
  preview: boolean;
  theme: PluginTheme;
  scheme: ColorScheme;
  nowMs: number;
  onOpen?: (agentId: string, preview: boolean) => void;
  styles: CardStyles;
}) {
  const [hovered, setHovered] = useState(false);
  const title = agentLabel(agent);
  const statusColor = agentStatusColor(agent.status, theme, scheme);
  const timeAgo = formatTimeAgo(parseTime(agent.lastActivityAt) || parseTime(agent.createdAt), nowMs);
  const detail: { icon: string; text: string; color?: string }[] = [
    { icon: "Bot", text: providerLabel(agent.provider) },
  ];
  if (project) detail.unshift({ icon: "FolderGit2", text: project });
  if (agent.model) detail.push({ icon: "Cpu", text: agent.model });
  detail.push({ icon: "Activity", text: AGENT_STATUS_LABELS[agent.status], color: statusColor });

  const body = (
    <>
      <View style={styles.agentMain}>
        <View style={styles.agentGlyph}>
          {agent.status === "running" || agent.status === "initializing" ? (
            <ActivityIndicator size="small" color={statusColor} />
          ) : (
            <Icon name="Bot" size={14} color={statusColor} />
          )}
        </View>
        <Text style={styles.agentTitle} numberOfLines={1} ellipsizeMode="tail">
          {title}
        </Text>
        {agent.archivedAt ? <Badge text="archived" theme={theme} styles={styles} /> : null}
        {timeAgo ? (
          <Text style={styles.time} numberOfLines={1}>
            {timeAgo}
          </Text>
        ) : null}
      </View>
      <View style={styles.agentDetail}>
        {detail.map((item) => (
          <MetaItem
            key={item.icon}
            icon={item.icon}
            text={item.text}
            color={item.color ?? theme.colors.foregroundMuted}
            styles={styles}
          />
        ))}
      </View>
    </>
  );

  return (
    <View style={styles.agentRow}>
      {onOpen ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open agent ${title}, ${providerLabel(agent.provider)}${agent.archivedAt ? ", archived" : ""}, last active ${describeTimeAgo(timeAgo)}`}
          onHoverIn={() => setHovered(true)}
          onHoverOut={() => setHovered(false)}
          onPress={() => onOpen(agent.id, preview)}
          style={({ pressed }) => [
            styles.agentPress,
            hovered ? styles.agentHovered : null,
            pressed ? styles.headPressed : null,
          ]}
        >
          {body}
        </Pressable>
      ) : (
        <View style={styles.agentPress}>{body}</View>
      )}

      {match ? (
        <View style={styles.snippets}>
          {match.metadataHit ? (
            <Text style={styles.metadataHit} numberOfLines={1}>
              {describeMetadataHit(match.metadataFields ?? [])}
            </Text>
          ) : null}
          {match.snippets.map((snippet, index) => (
            <SnippetLine key={`${snippet.file}:${snippet.lineNumber}:${index}`} snippet={snippet} styles={styles} />
          ))}
          {match.truncated ? (
            <Text style={styles.more} numberOfLines={1}>
              {match.hitCount > match.snippets.length
                ? `+ ${match.hitCount - match.snippets.length} more matching lines`
                : "+ more matching lines"}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function describeMetadataHit(fields: readonly string[]): string {
  const labels = fields.map((field) => METADATA_FIELD_LABELS[field] ?? field);
  return labels.length > 0 ? `matches ${labels.join(", ")}` : "matches the agent's details";
}

function SnippetLine({ snippet, styles }: { snippet: Snippet; styles: CardStyles }) {
  return (
    <View style={styles.snippet}>
      <Text style={styles.snippetRole} numberOfLines={1}>
        {SNIPPET_ROLE_LABELS[snippet.role]}
      </Text>
      <Text style={styles.snippetText} numberOfLines={2} selectable>
        {snippet.before}
        {snippet.match ? <Text style={styles.snippetMatch}>{snippet.match}</Text> : null}
        {snippet.after}
        {snippet.clipped ? " (line cut)" : ""}
      </Text>
    </View>
  );
}

/** A 12px glyph and a short muted text, the unit every meta line is built from. */
function MetaItem({
  icon,
  text,
  color,
  styles,
}: {
  icon: string;
  text: string;
  color: string;
  styles: CardStyles;
}) {
  return (
    <View style={styles.metaItem}>
      <Icon name={icon} size={12} color={color} />
      <Text style={[styles.metaText, { color }]} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

function Badge({ text, theme, styles }: { text: string; theme: PluginTheme; styles: CardStyles }) {
  return (
    <View style={styles.badge}>
      <Icon name="Archive" size={10} color={theme.colors.statusWarning} />
      <Text style={styles.badgeText} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

type CardStyles = ReturnType<typeof createStyles>;

function createStyles(theme: PluginTheme) {
  return StyleSheet.create({
    headPressed: { opacity: 0.85 },
    time: { color: theme.colors.foregroundMuted, fontSize: 12 },
    metaItem: { flexDirection: "row", alignItems: "center", gap: 4, maxWidth: "100%" },
    metaText: { color: theme.colors.foregroundMuted, fontSize: 12, flexShrink: 1 },
    badge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 6,
      paddingVertical: 1,
      borderRadius: 6,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.statusWarning,
    },
    badgeText: { color: theme.colors.statusWarning, fontSize: 11 },
    agentRow: { borderRadius: 8, overflow: "hidden" },
    agentPress: { paddingHorizontal: 6, paddingVertical: ROW_TITLE_OFFSET, gap: 2, borderRadius: 8 },
    agentHovered: { backgroundColor: theme.colors.surface2 },
    agentMain: { flexDirection: "row", alignItems: "center", gap: 8 },
    agentGlyph: { width: 18, height: 18, alignItems: "center", justifyContent: "center" },
    agentTitle: {
      flex: 1,
      color: theme.colors.foreground,
      fontSize: 13,
      lineHeight: ROW_TITLE_LINE_HEIGHT,
      fontWeight: "600",
    },
    agentDetail: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      columnGap: 10,
      rowGap: 2,
      paddingLeft: 26,
    },

    snippets: { paddingLeft: 32, paddingRight: 8, paddingBottom: 8, gap: 4 },
    snippet: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
    snippetRole: {
      width: 46,
      color: theme.colors.foregroundMuted,
      fontSize: 10,
      fontWeight: "700",
      letterSpacing: 0.4,
      textTransform: "uppercase",
      paddingTop: 2,
    },
    snippetText: { flex: 1, color: theme.colors.foregroundMuted, fontSize: 12, lineHeight: 17 },
    snippetMatch: { color: theme.colors.foreground, fontWeight: "700" },
    more: { color: theme.colors.foregroundMuted, fontSize: 11, paddingLeft: 54 },
    metadataHit: { color: theme.colors.foregroundMuted, fontSize: 11, fontStyle: "italic" },
    unsearchable: {
      color: theme.colors.foregroundMuted,
      fontSize: 11,
      fontStyle: "italic",
      paddingLeft: 32,
      paddingBottom: 6,
    },
  });
}
