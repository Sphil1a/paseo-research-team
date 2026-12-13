import { useState } from "react";
import { View, Text, Pressable } from "react-native";
import { AgentChat, TextInput } from "@getpaseo/plugin/client/ui";
import {
  usePaseo,
  type PluginWorkspacePanelProps,
} from "@getpaseo/plugin/client";
import { vendors, type Provider, type PickModel } from "../shared/team";

export type Chat = PickModel & {
  id: string;
  workspace: string;
  place: string;
  title: string;
  status: string;
  mode: string;
  updated: string;
};
export async function directory(api: ReturnType<typeof usePaseo>) {
  const rows: Chat[] = [];
  let cursor: string | undefined;
  const seen = new Set<string>();
  do {
    const res = await api.agents.list({
      includeBackground: false,
      order: "updated_at",
      page: { limit: 100, cursor },
    });
    for (const { agent: a, project: p } of res.entries) {
      if (
        !a.workspaceId ||
        a.archivedAt ||
        a.background ||
        !Object.hasOwn(vendors, a.provider) ||
        seen.has(a.id)
      )
        continue;
      seen.add(a.id);
      rows.push({
        id: a.id,
        workspace: a.workspaceId,
        place: p.workspaceName || p.projectName || a.workspaceId,
        title: a.title || "未命名对话",
        provider: a.provider as Provider,
        status: a.status,
        model: a.model ?? "",
        effort: a.effectiveThinkingOptionId ?? a.thinkingOptionId ?? "",
        role: "",
        mode: a.currentModeId ?? "",
        updated: a.updatedAt,
      });
    }
    const next = res.pageInfo.nextCursor;
    if (!res.pageInfo.hasMore || !next || next === cursor) break;
    cursor = next;
  } while (cursor);
  return rows;
}
export function Directory({
  theme,
  workspaceId,
  items,
  current,
  choose,
  refresh,
  openOther,
  worker,
  focus,
  busy,
}: {
  theme: PluginWorkspacePanelProps["theme"];
  workspaceId: string;
  items: Chat[];
  current?: string;
  choose: (chat: Chat) => void;
  refresh: () => void;
  openOther: (chat: Chat) => void;
  worker: (chat: Chat) => void;
  focus?: string;
  busy: boolean;
}) {
  const [all, setAll] = useState(!!focus),
    [vendor, setVendor] = useState(""),
    [q, setQ] = useState(focus ?? ""),
    [count, setCount] = useState(5),
    [view, setView] = useState(focus ?? "");
  const c = theme.colors,
    row = {
      flexDirection: "row",
      alignItems: "center",
      flexWrap: "wrap",
      gap: 6,
    } as const;
  const muted = { color: c.foregroundMuted, fontSize: 12 },
    active = "#258371";
  const list = items.filter(
    (a) =>
      (all || a.workspace === workspaceId) &&
      (!vendor || vendor === a.provider) &&
      [a.title, a.place, a.model, a.id]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  function button(
    text: string,
    press: () => void,
    on = false,
    disable = false,
  ) {
    return (
      <Pressable
        key={text}
        accessibilityRole="button"
        accessibilityLabel={text}
        disabled={disable || busy}
        onPress={press}
        style={{
          backgroundColor: on ? active : c.surface1,
          borderColor: on ? active : c.border,
          borderWidth: 1,
          borderRadius: 8,
          paddingHorizontal: 10,
          paddingVertical: 6,
          opacity: disable || busy ? 0.5 : 1,
        }}
      >
        <Text
          style={{
            color: on ? "white" : c.foreground,
            fontSize: 12,
            fontWeight: "600",
          }}
        >
          {text}
        </Text>
      </Pressable>
    );
  }
  return (
    <View style={{ gap: 10 }}>
      <View style={row}>
        {button(
          "当前工作区",
          () => {
            setAll(false);
            setCount(5);
          },
          !all,
        )}
        {button(
          "全部工作区",
          () => {
            setAll(true);
            setCount(5);
          },
          all,
        )}
        {button("刷新列表", refresh)}
      </View>
      <View style={row}>
        {button("全部 CLI", () => setVendor(""), !vendor)}
        {Object.entries(vendors).map(([k, v]) =>
          button(
            v,
            () => {
              setCount(5);
              setVendor(k);
            },
            vendor === k,
          ),
        )}
      </View>
      <TextInput
        placeholder={"搜索 " + list.length + " 个对话 · 标题、模型或工作区"}
        value={q}
        onChangeText={(v) => {
          setCount(5);
          setQ(v);
        }}
        placeholderTextColor={c.foregroundMuted}
        style={{
          borderColor: c.border,
          borderWidth: 1,
          borderRadius: 9,
          color: c.foreground,
          fontSize: 13,
          padding: 9,
        }}
      />
      {!list.length && (
        <Text style={muted}>这里没有匹配的对话。可切换到全部工作区。</Text>
      )}
      {list.slice(0, count).map((a) => {
        const here = a.workspace === workspaceId,
          chosen = current === a.id;
        return (
          <View
            key={a.id}
            style={{
              borderLeftColor: chosen ? active : c.border,
              borderLeftWidth: 3,
              paddingLeft: 9,
              gap: 6,
              paddingVertical: 5,
            }}
          >
            <View style={row}>
              <View style={{ flex: 1, minWidth: 180, gap: 4 }}>
                <Text
                  selectable
                  numberOfLines={2}
                  style={{
                    color: c.foreground,
                    fontSize: 14,
                    fontWeight: "600",
                  }}
                >
                  {a.title}
                </Text>
                <Text style={muted}>
                  {vendors[a.provider]} · {a.model || "默认"} {a.effort} ·{" "}
                  {a.status === "idle"
                    ? "空闲"
                    : a.status === "closed"
                      ? "历史"
                      : a.status}
                </Text>
                <Text style={muted}>
                  {a.place} · {new Date(a.updated).toLocaleString()} ·{" "}
                  {a.id.slice(0, 6)}
                </Text>
              </View>
              {button(
                view === a.id ? "收起" : "查看",
                () => setView(view === a.id ? "" : a.id),
                view === a.id,
              )}
              {here
                ? button(
                    chosen ? "沿用主管" : "设为主管",
                    () => choose(a),
                    chosen,
                    !a.model,
                  )
                : button("去原工作区", () => openOther(a))}
              {here && button("选为执行者", () => worker(a), false, !a.model)}
              {here && button("打开原对话", () => openOther(a))}
            </View>
            {view === a.id && (
              <View
                style={{
                  height: 410,
                  borderWidth: 1,
                  borderRadius: 10,
                  borderColor: c.border,
                  overflow: "hidden",
                }}
              >
                <AgentChat key={a.id} agentId={a.id} composer={false} />
              </View>
            )}
          </View>
        );
      })}
      {list.length > count && (
        <View style={row}>
          {button("更多对话", () => setCount(count + 10))}
        </View>
      )}
    </View>
  );
}
