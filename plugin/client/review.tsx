import { useEffect, useState, useRef } from "react";
import { View, Text, Pressable } from "react-native";
import {
  useRpc,
  type PluginWorkspacePanelProps,
} from "@getpaseo/plugin/client";
import { TextInput } from "@getpaseo/plugin/client/ui";
import { review } from "../shared/review";
import { names, type Run } from "../shared/team";

type Props = {
  run: Run;
  theme: PluginWorkspacePanelProps<{}>["theme"];
  refresh: () => void;
};
export function WebReview({ run, theme, refresh }: Props) {
  const rpc = useRpc(review),
    c = theme.colors;
  const [lease, setLease] = useState<{
    pin?: string;
    id?: string;
    phase?: string;
    expires?: number;
  }>({});
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [dispatch, setDispatch] = useState(false),
    [to, target] = useState(0),
    [approved, approve] = useState(false);
  const [text, edit] = useState(""),
    [revision, revise] = useState("");
  const seq = useRef(0);
  const summary =
    run.posts.findLast((x) => x.from === "主管" && x.to === "用户")?.text ?? "";
  const share = dispatch || !!to;
  const ready = run.status === "已收齐";
  const scope = { workspaceId: run.workspaceId, runId: run.id };
  async function act(op: "open" | "cancel" | "status") {
    const id = ++seq.current;
    if (op !== "status") setBusy(true);
    setError("");
    try {
      const state = await rpc(
        op === "open"
          ? {
              ...scope,
              op,
              kind: dispatch ? "dispatch" : "review",
              text,
              to,
              revision: to ? revision : "",
              shareNext: share && approved,
            }
          : op === "status"
            ? { ...scope, op }
            : { ...scope, op, id: lease.id! },
      );
      if (seq.current !== id) return;
      setLease(state);
      if (op === "open" || (state.id && !lease.id)) setOpen(true);
      if (lease.id && !state.id) {
        refresh();
        approve(false);
        target(0);
        setDispatch(false);
        edit("");
        revise("");
        setOpen(false);
      } else if (lease.phase !== state.phase) refresh();
    } catch (e) {
      if (seq.current === id) setError(String(e));
    } finally {
      if (op !== "status") setBusy(false);
    }
  }
  useEffect(() => {
    void act("status");
    return () => {
      seq.current++;
    };
  }, []);
  useEffect(() => {
    if (!lease.id || busy) return;
    const t = setInterval(() => void act("status"), 2500);
    return () => clearInterval(t);
  }, [lease.id, lease.phase, busy]);
  const line = {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
    alignItems: "center",
  } as const;
  const hint = { color: c.foregroundMuted, fontSize: 12, lineHeight: 19 };
  const field = {
    borderColor: c.border,
    borderWidth: 1,
    borderRadius: 8,
    color: c.foreground,
    padding: 10,
    minHeight: 68,
  };
  function btn(
    label: string,
    click: () => void,
    active = false,
    disabled = false,
  ) {
    return (
      <Pressable
        key={label}
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={click}
        disabled={disabled || busy}
        style={{
          opacity: disabled || busy ? 0.45 : 1,
          backgroundColor: active ? "#166654" : c.surface0,
          borderRadius: 8,
          padding: 9,
          borderColor: c.border,
          borderWidth: 1,
        }}
      >
        <Text style={{ fontSize: 13, color: active ? "white" : c.foreground }}>
          {label}
        </Text>
      </Pressable>
    );
  }
  return (
    <View
      style={{
        gap: 10,
        padding: 12,
        borderRadius: 12,
        borderColor: c.border,
        borderWidth: 1,
        backgroundColor: c.surface1,
      }}
    >
      <View style={line}>
        {btn(
          open ? "收起网页审查" : "Gemini 网页审查",
          () => {
            if (!open && !lease.id) {
              edit(summary.length <= 12000 ? summary : "");
              approve(false);
              target(0);
              setDispatch(false);
              void act("status");
            }
            setOpen(!open);
          },
          open,
          !ready && !lease.id && !open,
        )}
        <Text style={hint}>
          {lease.phase ?? (ready ? "可选 · 仅本机 Chrome" : "团队收齐后可用")}
        </Text>
      </View>
      {!!error && (
        <Text selectable style={{ color: c.foreground }}>
          {error}
        </Text>
      )}
      {open &&
        (lease.id ? (
          <View style={{ gap: 8 }}>
            {lease.pin ? (
              <>
                <Text
                  selectable
                  style={{
                    fontSize: 22,
                    fontWeight: "700",
                    color: c.foreground,
                  }}
                >
                  配对码　{lease.pin}
                </Text>
                <Text style={hint}>
                  同一台电脑打开 Gemini 空白新对话，选好模型和强度。点击扩展
                  Paseo · Gemini Review，输入配对码，核对内容后开始。
                </Text>
              </>
            ) : (
              <Text style={hint}>
                保持 Gemini
                对话打开。结果写入下方协作记录。手动追加任务会中止本次交接。
              </Text>
            )}
            <View style={line}>
              {btn("结束配对", () => void act("cancel"))}
              <Text style={hint}>
                {new Date(lease.expires!).toLocaleTimeString()}{" "}
                到期，已发出的消息无法撤回。
              </Text>
            </View>
          </View>
        ) : ready ? (
          <View style={{ gap: 10 }}>
            <View style={line}>
              {btn(
                "审查报告",
                () => {
                  setDispatch(false);
                  approve(false);
                  edit(summary.length <= 12000 ? summary : "");
                },
                !dispatch,
              )}
              {btn(
                "限定派工",
                () => {
                  setDispatch(true);
                  approve(false);
                  edit("");
                },
                dispatch,
              )}
            </View>
            <Text style={hint}>
              {dispatch
                ? "网页确认后将下方新任务交给本组主管。只填写可共享的任务。"
                : "预览发给 Google 的正文，可删改脱敏或粘贴其他摘要。不会读取附件。"}
            </Text>
            <TextInput
              multiline
              value={text}
              onChangeText={(v) => {
                edit(v);
                approve(false);
              }}
              style={[field, { minHeight: 110 }]}
              placeholderTextColor={c.foregroundMuted}
              placeholder={
                dispatch
                  ? "新任务和验收要求"
                  : "粘贴可共享的报告，最多 12000 字"
              }
            />
            <View style={line}>
              <Text style={hint}>可选返工</Text>
              {btn(
                "不允许",
                () => {
                  target(0);
                  approve(false);
                },
                !to,
              )}
              {run.members.slice(1).map((_, i) =>
                btn(
                  "仅 " + names[i + 1] + " 一次",
                  () => {
                    target(i + 1);
                    approve(false);
                  },
                  to === i + 1,
                ),
              )}
            </View>
            {!!to && (
              <TextInput
                multiline
                value={revision}
                onChangeText={(v) => {
                  revise(v);
                  approve(false);
                }}
                style={field}
                placeholder="预先写好返工要求，也会发给 Google，最多 4000 字"
                placeholderTextColor={c.foregroundMuted}
              />
            )}
            {share && (
              <>
                <Text style={hint}>
                  将沿用本组模型、权限和剩余额度。主管汇总可能引用原对话或文件。仅限可外发项目，网页意见不会作为命令执行。
                </Text>
                {btn(
                  (approved ? "✓ 已允许" : "允许") +
                    "自动向 Google 发送后续主管汇总（最多 " +
                    (dispatch && to ? 2 : 1) +
                    " 份）",
                  () => approve(!approved),
                  approved,
                )}
              </>
            )}
            <View style={line}>
              {btn(
                "生成一次性配对码",
                () => void act("open"),
                true,
                !text.trim() ||
                  text.length > 12000 ||
                  (!!to && (!revision.trim() || revision.length > 4000)) ||
                  (share && !approved),
              )}
              <Text style={hint}>{text.length}/12000 · 配对码 5 分钟有效</Text>
            </View>
            <Text style={hint}>
              首次使用请在 Chrome 扩展管理页加载项目中的 gemini
              文件夹。配对后限时 30 分钟。
            </Text>
          </View>
        ) : null)}
    </View>
  );
}
