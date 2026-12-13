import { useState, useEffect, useRef } from "react";
import { View, Text, Pressable } from "react-native";
import { TextInput } from "@getpaseo/plugin/client/ui";
import {
  useRpc,
  type PluginWorkspacePanelProps,
} from "@getpaseo/plugin/client";
import { native, preview, type Result, type NativeRow } from "../shared/native";
import { vendors } from "../shared/team";
export function NativeList({
  workspaceId,
  theme,
  show,
}: {
  workspaceId: string;
  theme: PluginWorkspacePanelProps["theme"];
  show: (id: string, ws: string, notice: string) => void;
}) {
  const rpc = useRpc(native);
  const excerpt = useRpc(preview),
    [sample, setSample] = useState({ id: "", body: "" });
  async function read(id: string) {
    if (sample.id === id) {
      setSample({ id: "", body: "" });
      return;
    }
    setSample({ id, body: "正在读取本机索引…" });
    try {
      const { body } = await excerpt({ id });
      setSample({ id, body });
    } catch {
      setSample({ id, body: "无法读取索引，请打开原客户端" });
    }
  }
  const [data, set] = useState<Result>({ rows: [], warnings: [] }),
    [busy, working] = useState(true),
    [error, fail] = useState(""),
    [q, query] = useState(""),
    [filter, select] = useState(""),
    [all, toggle] = useState(true),
    [count, more] = useState(6),
    [focus, pick] = useState("");
  const lock = useRef(false);
  async function request(r?: NativeRow) {
    if (lock.current) return;
    lock.current = true;
    working(true);
    fail("");
    pick("");
    try {
      const res: Result = JSON.parse(
        (
          await rpc({
            workspaceId,
            ...(r
              ? { join: { id: r.id, provider: r.provider, stamp: r.updated } }
              : {}),
          })
        ).body,
      );
      if (res.linked)
        show(res.linked.id, res.linked.workspace, res.linked.notice);
      else set(res);
    } catch (e) {
      fail(
        (r
          ? "接入未完成。先刷新检查是否已接入，未发送消息。"
          : "无法加载索引。") + String(e).slice(0, 280),
      );
    } finally {
      working(false);
      lock.current = false;
    }
  }
  useEffect(() => {
    void request();
  }, [workspaceId]);
  const c = theme.colors,
    row = {
      flexDirection: "row",
      alignItems: "center",
      flexWrap: "wrap",
      gap: 6,
    } as const,
    muted = { fontSize: 12, color: c.foregroundMuted, lineHeight: 18 };
  function b(text: string, fn: () => void, on = false) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={text}
        disabled={busy}
        key={text}
        onPress={fn}
        style={{
          paddingHorizontal: 10,
          paddingVertical: 7,
          borderRadius: 8,
          backgroundColor: on ? "#186958" : c.surface1,
          borderWidth: 1,
          borderColor: on ? "#186958" : c.border,
          opacity: busy ? 0.6 : 1,
        }}
      >
        <Text
          style={{
            fontWeight: "600",
            fontSize: 12,
            color: on ? "white" : c.foreground,
          }}
        >
          {text}
        </Text>
      </Pressable>
    );
  }
  const rows = data.rows.filter(
    (r) =>
      (!filter ||
        filter ===
          (r.origin === "Antigravity 桌面" ? "agy-desktop" : r.provider)) &&
      (all || r.here) &&
      [r.title, r.origin, r.id, r.cwd, r.model]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  return (
    <View style={{ gap: 10 }}>
      <View style={row}>
        {b(
          "全部目录",
          () => {
            toggle(true);
            more(6);
          },
          all,
        )}
        {b(
          "当前目录",
          () => {
            toggle(false);
            more(6);
          },
          !all,
        )}
        {b("刷新原生历史", () => void request())}
      </View>
      <View style={row}>
        {b(
          "全部来源",
          () => {
            select("");
            more(6);
          },
          !filter,
        )}
        {Object.entries(vendors).map(([k, v]) =>
          b(
            k === "antigravity" ? "Antigravity CLI" : v,
            () => {
              select(k);
              more(6);
            },
            filter === k,
          ),
        )}
      </View>
      <TextInput
        value={q}
        placeholder={"搜索 " + rows.length + " 条原生历史 · 标题、目录、ID"}
        placeholderTextColor={c.foregroundMuted}
        onChangeText={(v) => {
          query(v);
          more(6);
          pick("");
        }}
        style={{
          borderWidth: 1,
          borderColor: c.border,
          borderRadius: 9,
          padding: 9,
          fontSize: 13,
          color: c.foreground,
        }}
      />
      <Text style={muted}>
        接入会在原目录恢复同一会话，之后的发言会进入原历史。Claude Code
        这里只列未接入记录，已接入的请看 Paseo 对话。
      </Text>
      {!!busy && <Text style={muted}>正在连接本机，请稍候…</Text>}
      {!!error && (
        <Text selectable style={{ color: "#cf6944" }}>
          {error}
        </Text>
      )}
      {data.warnings.map((w) => (
        <Text style={muted} key={w}>
          {w}
        </Text>
      ))}
      {rows.slice(0, count).map((r) => {
        const k = r.provider + r.id;
        return (
          <View
            key={k}
            style={{
              gap: 6,
              paddingVertical: 8,
              borderTopWidth: 1,
              borderColor: c.border,
            }}
          >
            <Text
              selectable
              numberOfLines={2}
              style={{ color: c.foreground, fontWeight: "600", fontSize: 14 }}
            >
              {r.title}
            </Text>
            <Text style={muted}>
              {r.origin} · {new Date(r.updated).toLocaleString()} ·{" "}
              {r.id.slice(0, 8)} {r.model} {r.effort}
            </Text>
            <Text selectable style={muted}>
              {r.cwd || "未识别目录"}
              {r.note ? " · " + r.note : ""}
            </Text>
            <View style={row}>
              {r.agent ? (
                b("已接入 · 打开", () =>
                  show(r.agent!, r.workspace!, "已定位原会话"),
                )
              ) : r.blocked ? (
                <Text style={muted}>{r.blocked}</Text>
              ) : (
                b(
                  focus === k ? "取消" : "接入原会话",
                  () => pick(focus === k ? "" : k),
                  focus === k,
                )
              )}
            </View>
            {r.origin === "Antigravity 桌面" && (
              <View style={row}>
                {b(
                  sample.id === r.id ? "收起摘录" : "查看摘录",
                  () => void read(r.id),
                )}
              </View>
            )}
            {sample.id === r.id && (
              <View style={{ gap: 6 }}>
                <Text style={muted}>
                  最近的本机搜索索引摘录，可能截断或缺失，不按轮次配对。未发送给模型。
                </Text>
                <Text selectable style={{ color: c.foreground, fontSize: 13 }}>
                  {sample.body}
                </Text>
              </View>
            )}
            {focus === k && !r.agent && !r.blocked && (
              <View style={{ gap: 8 }}>
                <Text style={{ ...muted, color: c.foreground }}>
                  请先停止原客户端的任务，避免两端同时写入。仅接入可信项目，恢复可能加载该项目的工具和配置。
                  {r.here ? "接入当前工作区。" : "将在原目录打开或创建工作区。"}
                  {r.provider === "antigravity"
                    ? "使用 Hydrogen Low 与默认审批。"
                    : r.provider === "claude"
                      ? "缺少模型时使用 Haiku 5.5 Low。"
                      : "模型由 Codex 恢复，权限可能与原端不同，请在首次发言前核对。"}
                  {r.origin === "Antigravity 桌面"
                    ? "仅确认这条会话，允许官方 agy 访问桌面数据目录。"
                    : ""}
                  确认后只接入，不发任务。
                </Text>
                <View style={row}>
                  {b("原端已停，确认接入", () => void request(r), true)}
                </View>
              </View>
            )}
          </View>
        );
      })}
      {rows.length > count && (
        <View style={row}>{b("更多原生对话", () => more(count + 12))}</View>
      )}
    </View>
  );
}
