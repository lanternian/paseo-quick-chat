import type { PluginClientContext, PluginScreenProps } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsSelect, TextInput } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { consumeLaunch, sendFirstMessage } from "./new-chat";
import { openWebDraft } from "./web";
import { Button, describe, useText } from "./ui";

type Props = PluginScreenProps & { client: PluginClientContext };

export function Launcher(props: Props) {
  const { host, params } = props;
  const [showDraft, setShowDraft] = useState(false);
  useEffect(() => {
    if (!consumeLaunch(params.launch) || !openWebDraft(host.id, true)) setShowDraft(true);
  }, [host.id, params.launch]);
  return showDraft ? <Draft {...props} /> : null;
}

function Draft({ host, client, navigation, theme }: Props) {
  const text = useText(theme);
  const [message, setMessage] = useState("");
  const [model, setModel] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const inflight = useRef(false);
  const retry = useRef<{ model: string; message: string; key: string } | null>(null);
  const models = useQuery({
    queryKey: ["quick-chat", "models", host.id],
    queryFn: async () => {
      const { entries } = await client.paseo.providers.waitForReady({ timeoutMs: 20000 });
      return entries.filter(p => p.enabled && p.status === "ready").flatMap(p =>
        (p.models ?? []).map(m => ({
          value: p.provider + "/" + m.id,
          label: (p.label || p.provider) + " · " + (m.label || m.id),
        }))
      );
    },
  });

  async function send() {
    if (inflight.current || !navigation || !model || !message.trim()) return;
    inflight.current = true;
    setSending(true);
    setError("");
    if (retry.current?.model !== model || retry.current.message !== message) {
      retry.current = { model, message, key: "quick-chat." + Date.now() + "." + Math.random().toString(36).slice(2) };
    }
    try {
      const agentId = await sendFirstMessage(client, model, message, retry.current.key);
      navigation.openAgent({ agentId, serverId: host.id, focusHost: true });
      setMessage("");
      retry.current = null;
    } catch (e) {
      setError(describe(e));
    } finally {
      inflight.current = false;
      setSending(false);
    }
  }

  return (
    <View style={{ padding: 16, gap: 12, backgroundColor: theme.colors.surface0 }}>
      <Text style={text.muted}>No project · {host.label}</Text>
      <TextInput
        autoFocus multiline editable={!sending} placeholder="Message" value={message} onChangeText={setMessage}
        style={{ minHeight: 110, maxHeight: 240, padding: 12, borderRadius: 12, textAlignVertical: "top",
          backgroundColor: theme.colors.surface1, color: theme.colors.foreground, fontSize: theme.fontSize?.base ?? 14 }}
      />
      {models.isPending ? <Text style={text.muted}>Loading models…</Text>
        : models.data?.length ? (
          <SettingsCard>
            <SettingsSelect label="Model" value={model} onValueChange={setModel} disabled={sending}
              options={[{ value: "", label: "Choose a model" }, ...models.data]} />
          </SettingsCard>
        ) : (
          <View style={{ gap: 8 }}>
            <Text style={text.danger}>{models.error ? describe(models.error) : "No models available."}</Text>
            <Button theme={theme} label="Retry" onPress={() => void models.refetch()} />
          </View>
        )}
      {error ? <Text style={text.danger}>{error}</Text> : null}
      <Button theme={theme} label={sending ? "Sending…" : "Send"} onPress={() => void send()}
        disabled={!navigation || sending || !model || !message.trim()} />
    </View>
  );
}
