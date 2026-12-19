import { useEffect, useRef, useState } from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { directory, Directory, type Chat } from "./directory";
import { WebReview } from "./review";
import { NativeList } from "./native";
export const drafts = new Map<string, { source: string; text: string }>();
import { ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import {
  useRpc,
  usePaseo,
  type PluginWorkspacePanelProps,
} from "@getpaseo/plugin/client";
import {
  command,
  requestStop,
  names,
  options,
  vendors,
  newProviders,
  type Run,
  type Provider,
  type Setup,
  type PickModel,
  type Model,
  type Snapshot,
} from "../shared/team";

const row = {
  flexDirection: "row",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 7,
} as const;
const s = StyleSheet.create({
  head: { fontSize: 21, fontWeight: "700" },
  tag: { fontSize: 12, fontWeight: "600" },
  card: { gap: 10, padding: 14, borderRadius: 13, borderWidth: 1 },
  entry: {
    borderWidth: 1,
    borderRadius: 9,
    padding: 10,
    fontSize: 14,
    lineHeight: 21,
  },
  body: {
    padding: 18,
    width: "100%",
    maxWidth: 810,
    alignSelf: "center",
    gap: 14,
  },
  hint: { fontSize: 12, lineHeight: 18 },
});
const preferred: Record<Provider, string> = {
  codex: "gpt-6-luna",
  antigravity: "gemini-4-hydrogen",
  claude: "claude-haiku-5-5",
  "agy-desktop": "gemini-4-hydrogen",
};
type DraftMember = PickModel & { explicitProvider?: boolean };
const slot = (provider: Provider): DraftMember => ({
  provider: provider === "agy-desktop" ? "antigravity" : provider,
  explicitProvider: false,
  model: "",
  effort: "",
  role: "",
});
function choose(m: Model) {
  return {
    model: m.id,
    effort: m.levels.includes("low")
      ? "low"
      : m.levels.includes(m.defaultLevel)
        ? m.defaultLevel
        : m.levels[0] || "",
  };
}
function memberProgress(run: Run, i: number) {
  if (run.isolated?.[i]) return "已单独停发";
  if (run.waiting[i]) {
    const active = run.activity?.[i];
    const secs = active
      ? Math.max(0, Math.floor((Date.now() - active.started) / 1000))
      : 0;
    return (
      (active?.label || "待回复") +
      (secs < 5
        ? ""
        : secs < 60
          ? " · " + secs + " 秒"
          : " · " + Math.floor(secs / 60) + " 分")
    );
  }
  if (run.status === "已暂停") return "已暂停";
  if (run.decision?.[i]) return run.decision[i];
  if (run.posts.some((p) => p.to === names[i] && p.delivery === "待发送"))
    return "待发送";
  if (run.posts.some((p) => p.from === names[i]))
    return i ? "已回报" : run.status === "进行中" ? "等成员回报" : "已回复";
  return i ? "未派工" : "待派工";
}
type Props = PluginWorkspacePanelProps<{
  source?: string;
  shortcut?: string;
  draft?: string;
}>;
export function Panel(props: Props) {
  return <Team key={props.workspaceId} {...props} />;
}
function Team({ workspaceId, theme, navigation, params, revision }: Props) {
  const c = theme.colors,
    api = usePaseo(),
    rpc = useRpc(command),
    askStop = useRpc(requestStop);
  const [stopInfo, setStopInfo] = useState(""),
    [requesting, setRequesting] = useState(false);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => () => clearTimeout(stopTimer.current), []);
  async function stopWorkspace() {
    if (run?.status === "进行中" || run?.status === "创建中") {
      setStopInfo("本组仍在工作，未请求停机。请等任务结束，再停止 Paseo。");
      clearTimeout(stopTimer.current);
      stopTimer.current = setTimeout(() => setStopInfo(""), 5000);
      return;
    }
    setRequesting(true);
    clearTimeout(stopTimer.current);
    try {
      setStopInfo((await askStop({})).message);
    } catch {
      setStopInfo("无法联系工作台，请在主机上双击 Stop.cmd 查看状态。");
    } finally {
      setRequesting(false);
      stopTimer.current = setTimeout(() => setStopInfo(""), 60000);
    }
  }
  const [data, setData] = useState<Snapshot>({ runs: [] }),
    [fresh, setFresh] = useState(false);
  const [mode, setMode] = useState<Setup["mode"]>("Orchestrator");
  const [chats, setChats] = useState<Chat[]>([]),
    [leadId, setLeadId] = useState(""),
    [showList, setShowList] = useState(false),
    [listing, setListing] = useState(false);
  const listSeq = useRef(0);
  const [nativeTab, setNative] = useState(false),
    [focus, setFocus] = useState(""),
    [notice, setNotice] = useState(""),
    [slotIndex, setSlotIndex] = useState(0);
  const lead = chats.find(
    (x) => x.id === leadId && x.workspace === workspaceId,
  );
  async function refreshList() {
    const n = ++listSeq.current;
    setListing(true);
    try {
      const items = await directory(api);
      if (n === listSeq.current) setChats(items);
    } catch (e) {
      if (n === listSeq.current) setError("无法读取已有对话 " + String(e));
    } finally {
      if (n === listSeq.current) setListing(false);
    }
  }
  const [models, setModels] = useState<Partial<Record<Provider, Model[]>>>({});
  const [errors, setErrors] = useState<Partial<Record<Provider, string>>>({});
  const [members, setMembers] = useState<DraftMember[]>([
    slot("codex"),
    slot("antigravity"),
    slot("claude"),
  ]);
  const [expanded, setExpanded] = useState(""),
    [task, setTask] = useState(""),
    [msg, setMsg] = useState(""),
    [to, setTo] = useState(0);
  const [limit, setLimit] = useState(12),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const lock = useRef(false),
    seq = useRef(0),
    loading = useRef(0);
  const run = fresh ? undefined : data.run;
  const color = { color: c.foreground },
    hint = [s.hint, { color: c.foregroundMuted }],
    box = [s.card, { borderColor: c.border, backgroundColor: c.surface1 }];
  const field = [
    s.entry,
    color,
    { backgroundColor: c.surface0, borderColor: c.border },
  ];
  function btn(
    label: string,
    onPress: () => void,
    active = false,
    disabled = false,
    primary = false,
  ) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled, selected: active }}
        key={label}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => ({
          paddingVertical: primary ? 11 : 8,
          paddingHorizontal: primary ? 16 : 11,
          borderRadius: 9,
          borderWidth: 1,
          backgroundColor: primary || active ? "#166654" : c.surface0,
          borderColor: primary ? "#166654" : active ? "#299b83" : c.border,
          opacity: disabled ? 0.45 : pressed ? 0.7 : 1,
        })}
      >
        <Text
          style={{
            fontSize: 13,
            fontWeight: primary || active ? "700" : "500",
            color: primary || active ? "white" : c.foreground,
          }}
        >
          {label}
        </Text>
      </Pressable>
    );
  }
  const load = async (id?: string, source?: string, background = false) => {
    if (lock.current || (background && loading.current)) return;
    const n = ++seq.current;
    loading.current = n;
    try {
      const res = await rpc({ workspaceId, op: "get", runId: id, source });
      if (seq.current === n) {
        const next = JSON.parse(res.body) as Snapshot;
        if (id && next.run?.id !== id)
          throw Error("未找到所选组队记录，请刷新。");
        setData(next);
        return true;
      }
    } catch (e) {
      if (seq.current === n) setError(String(e));
    } finally {
      if (loading.current === n) loading.current = 0;
    }
  };
  async function submit(input: Parameters<typeof rpc>[0]) {
    if (lock.current) return;
    lock.current = true;
    seq.current++;
    setBusy(true);
    setError("");
    try {
      const res = await rpc(input);
      const state = JSON.parse(res.body) as Snapshot;
      setData(state);
      setExpanded("");
      setFresh(false);
      if (input.op !== "detach") {
        setMsg("");
        setTo(0);
      }
      if (input.op === "start") {
        setTask("");
        setShowList(false);
        void refreshList();
      }
    } catch (e) {
      setError(String(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const [scanning, setScanning] = useState(false);
  const [discovery, setDiscovery] = useState("");
  const latest = useRef<Partial<Record<Provider, number>>>({});
  async function catalog(p: Provider) {
    const ticket = (latest.current[p] ?? 0) + 1;
    latest.current[p] = ticket;
    setErrors((old) => ({ ...old, [p]: "" }));
    try {
      const w = api.workspaces.ref(workspaceId);
      await w.refresh();
      const value = await api.providers.listModels(p, {
        cwd: w.directory ?? undefined,
      });
      if (latest.current[p] !== ticket) return;
      const list = options(value.models ?? []);
      if (value.error || !list.length) throw Error(value.error || "没有模型");
      setModels((old) => ({ ...old, [p]: list }));
    } catch (e) {
      if (latest.current[p] === ticket)
        setErrors((old) => ({ ...old, [p]: String(e) }));
    }
  }
  async function rescan() {
    setScanning(true);
    setDiscovery("");
    try {
      const w = api.workspaces.ref(workspaceId);
      await w.refresh();
      await api.providers.refresh({
        providers: [...newProviders],
        cwd: w.directory ?? undefined,
      });
      setDiscovery("已请求重新发现模型 · " + new Date().toLocaleTimeString());
    } catch {
      setDiscovery("CLI 刷新未完成，显示 Paseo 当前目录。");
    } finally {
      await Promise.all(newProviders.map(catalog));
      setScanning(false);
    }
  }
  useEffect(() => {
    for (const p of newProviders) void catalog(p);
  }, [workspaceId]);
  // Only fill unavailable defaults. Never switch a user-selected CLI or session.
  useEffect(() => {
    const fallback = newProviders.find((p) => !errors[p] && models[p]?.length);
    if (!fallback) return;
    const needsDefault = (m: DraftMember) =>
      !m.session && !m.explicitProvider && !m.model && !!errors[m.provider];
    if (members.some(needsDefault))
      setMembers((old) =>
        old.map((m) => (needsDefault(m) ? { ...m, provider: fallback } : m)),
      );
  }, [members, models, errors]);
  useEffect(() => {
    setFresh(!!params.shortcut);
    setLeadId(params.source ?? "");
    setNative(false);
    setFocus("");
    setNotice("");
    setSlotIndex(0);
    setMembers((old) => old.map((m) => (m.session ? slot(m.provider) : m)));
    setShowList(false);
    const draft = drafts.get(params.draft ?? "");
    setTask(draft && params.source === draft.source ? draft.text : "");
    if (params.shortcut)
      setMode(params.shortcut === "w" ? "Swarm" : "Orchestrator");
    void refreshList();
    setTo(0);
    setMsg("");
    setExpanded("");
    setError("");
    setData({ runs: [] });
    void load(undefined, params.source);
  }, [params.source, params.shortcut, params.draft, revision]);
  useEffect(() => {
    if (!run || run.status !== "进行中") return;
    const timer = setInterval(() => void load(run.id, undefined, true), 2000);
    return () => clearInterval(timer);
  }, [run?.id, run?.status]);
  const selected = (mode === "Swarm" ? members : members.slice(0, 2)).map(
    ({ explicitProvider: _explicit, ...m }) => {
      if (m.session) return m;
      const list = models[m.provider] ?? [],
        model = m.model
          ? list.find((x) => x.id === m.model)
          : list.find((x) => x.id === preferred[m.provider]) || list[0];
      return model && m.model !== model.id ? { ...m, ...choose(model) } : m;
    },
  );
  function patch(i: number, v: Partial<DraftMember>) {
    setMembers((old) => old.map((m, j) => (i === j ? { ...m, ...v } : m)));
  }
  function toggle(id: string) {
    setExpanded((old) => (old === id ? "" : id));
  }
  function newGroup(reuse: boolean) {
    if (!run) return;
    setFresh(true);
    setLeadId(reuse ? run.ids[0] : "");
    setMode(run.mode);
    setMembers([slot("codex"), slot("antigravity"), slot("claude")]);
    setTask("");
    setShowList(false);
    setExpanded("");
    setMsg("");
    setTo(0);
    setSlotIndex(0);
    setError("");
    if (reuse) void refreshList();
  }
  function assign(a: Chat, asWorker: boolean) {
    const startNew = !!run;
    const leader = startNew ? run.ids[0] : leadId;
    if (asWorker) {
      const base = startNew
        ? [slot("codex"), slot("antigravity"), slot("claude")]
        : [...members];
      const i = slotIndex || base.findIndex((m, i) => i > 0 && !m.session);
      if (i < 1 || i >= base.length) {
        setNotice("请先在下方选择要替换的执行者");
        return;
      }
      if (
        leader === a.id ||
        base.some((m, j) => m.session === a.id && j !== i)
      ) {
        setNotice("同一会话不能兼任多个角色");
        return;
      }
      base[i] = {
        provider: a.provider,
        model: a.model,
        effort: a.effort,
        role: base[i].role,
        session: a.id,
      };
      setMembers(base);
      setLeadId(leader);
      if (i > 1) setMode("Swarm");
    } else {
      setLeadId(a.id);
      setMembers((old) =>
        old.map((m) =>
          m.session && (startNew || m.session === a.id) ? slot(m.provider) : m,
        ),
      );
    }
    setFresh(true);
    setShowList(false);
    setExpanded("");
    setError("");
    setSlotIndex(0);
    setNotice("");
    setFocus("");
    if (startNew) setTask("");
  }
  function chooseSlot(i: number) {
    setSlotIndex(i);
    setNative(false);
    setFocus("");
    setShowList(true);
    setExpanded("");
    setNotice("");
  }
  const latestPost = run?.posts.at(-1);
  const recipient = to < 0 ? "全部成员" : names[to];
  if (lead)
    selected[0] = {
      provider: lead.provider,
      model: lead.model,
      effort: lead.effort,
      role: "",
    };
  const roster = selected.map((m, i) => {
    if (!i && leadId)
      return (
        <View style={box} key="lead">
          <Text style={[s.tag, color]}>
            原会话主管 ·{" "}
            {lead?.title ?? (listing ? "读取中…" : "请重新选择对话")}
          </Text>
          {lead && (
            <Text style={hint}>
              {vendors[lead.provider]} · {lead.model} {lead.effort} ·{" "}
              {lead.mode}
            </Text>
          )}
          <Text style={hint}>
            保留原上下文和权限。成员只接收分派内容，主管可能在分工中引用旧资料。请确认允许跨服务分享。
          </Text>
          <View style={row}>
            {btn("更换主管", () => chooseSlot(0), false, busy)}
            {btn("改用新主管", () => setLeadId(""), false, busy)}
          </View>
        </View>
      );
    if (m.session) {
      const a = chats.find((x) => x.id === m.session);
      return (
        <View key={i} style={box}>
          <Text style={[s.tag, color]}>
            原会话 {names[i]} · {a?.title ?? "请刷新列表"}
          </Text>
          <Text style={hint}>
            {vendors[m.provider]} · {m.model} {m.effort} · {a?.mode}
          </Text>
          <TextInput
            value={m.role}
            style={[field, { minHeight: 40 }]}
            onChangeText={(role) => patch(i, { role })}
            placeholderTextColor={c.foregroundMuted}
            placeholder="职责，如独立复核"
            maxLength={48}
          />
          <View style={row}>
            {btn("更换 " + names[i], () => chooseSlot(i))}
            {btn("改用新会话 " + names[i], () =>
              patch(i, { ...slot(m.provider), session: undefined }),
            )}
            {mode === "Swarm" &&
              members.length > 2 &&
              btn(
                "移除 " + names[i],
                () => {
                  setMembers(members.filter((_, j) => i !== j));
                  setExpanded("");
                },
                false,
                busy,
              )}
          </View>
        </View>
      );
    }
    const list = models[m.provider] ?? [],
      model = list.find((x) => x.id === m.model),
      bad = errors[m.provider];
    const changed =
      m.model &&
      !bad &&
      models[m.provider] &&
      (!model ||
        (model.levels.length ? !model.levels.includes(m.effort) : !!m.effort));
    return (
      <View key={i} style={box}>
        <View style={row}>
          <Text style={[s.tag, color]}>
            {i === 0
              ? "主管"
              : mode === "Swarm"
                ? "成员 " + names[i]
                : "执行者 A"}
          </Text>
          <TextInput
            style={[color, { minWidth: 80, flex: 1, fontSize: 13, padding: 5 }]}
            placeholderTextColor={c.foregroundMuted}
            placeholder={i === 0 ? "职责（可选）" : "职责，如独立复核"}
            maxLength={48}
            value={m.role}
            onChangeText={(v) => patch(i, { role: v })}
          />
          {mode === "Swarm" &&
            i > 0 &&
            members.length > 2 &&
            btn("移除 " + names[i], () => {
              setMembers(members.filter((_, j) => j !== i));
              setExpanded("");
            })}
          {btn(
            i ? "为 " + names[i] + " 选已有对话" : "选已有主管",
            () => chooseSlot(i),
            false,
            busy,
          )}
        </View>
        <View style={row}>
          {btn(
            vendors[m.provider] + " ▾",
            () => toggle("v" + i),
            expanded === "v" + i,
          )}
          {btn(
            (model?.label ||
              (bad ? "不可用" : changed ? "重新选模型" : "读取中…")) + " ▾",
            () => toggle("m" + i),
            expanded === "m" + i,
            !list.length,
          )}
          {btn(
            m.effort ? "思考强度 · " + m.effort + " ▾" : "思考强度 · 自动",
            () => toggle("e" + i),
            expanded === "e" + i,
            !model?.levels.length,
          )}
        </View>
        {!!changed && (
          <Text style={hint}>原模型或强度已不在目录，请重新选择。</Text>
        )}
        {bad ? (
          <View style={{ gap: 6 }}>
            <Text style={hint}>{bad}</Text>
            <View style={row}>
              {btn("重试", () => void catalog(m.provider))}
            </View>
          </View>
        ) : null}
        {expanded === "v" + i && (
          <View style={row}>
            {newProviders.map((p) =>
              btn(
                vendors[p] + (errors[p] ? " · 不可用" : ""),
                () => {
                  patch(i, {
                    ...slot(p),
                    role: m.role,
                    explicitProvider: true,
                  });
                  setExpanded("");
                },
                p === m.provider,
              ),
            )}
          </View>
        )}
        {expanded === "m" + i && (
          <View style={row}>
            {list.map((x) =>
              btn(
                x.label && x.label !== x.id ? x.label + " · " + x.id : x.id,
                () => {
                  patch(i, choose(x));
                  setExpanded("");
                },
                m.model === x.id,
              ),
            )}
          </View>
        )}
        {expanded === "e" + i && (
          <View style={row}>
            {model?.levels.map((v) =>
              btn(
                v,
                () => {
                  patch(i, { ...m, effort: v });
                  setExpanded("");
                },
                m.effort === v,
              ),
            )}
          </View>
        )}
      </View>
    );
  });
  return (
    <ScrollView
      key={showList ? "directory" : (run?.id ?? "setup")}
      style={{ flex: 1, backgroundColor: c.surface0 }}
      contentContainerStyle={s.body}
    >
      <View style={row}>
        <Text style={[s.head, color, { flex: 1, minWidth: 100 }]}>
          团队协作
        </Text>
        {btn(
          showList ? "收起对话" : "已有对话",
          () => {
            if (!showList) {
              void refreshList();
              setFocus("");
              setNotice("");
              setSlotIndex(0);
            }
            setShowList(!showList);
            setExpanded("");
          },
          showList,
          busy,
        )}
        {data.runs.length > 0 &&
          btn(
            "组队记录 · " + data.runs.length,
            () => {
              setShowList(false);
              toggle("history");
            },
            expanded === "history",
            busy,
          )}
        {!run &&
          showList &&
          btn("新组队", () => setShowList(false), false, busy)}
        {!!run && btn("新组队", () => newGroup(false), false, busy)}
        {btn(
          "停止 Paseo",
          () => void stopWorkspace(),
          false,
          busy || requesting,
        )}
      </View>
      {!!stopInfo && <Text style={hint}>{stopInfo}</Text>}
      {showList && (
        <View style={box}>
          <View style={row}>
            {btn(
              "Paseo 对话",
              () => {
                setNative(false);
                setFocus("");
                setNotice("");
                void refreshList();
              },
              !nativeTab,
            )}
            {btn(
              "原生历史",
              () => {
                setNative(true);
                setNotice("");
              },
              nativeTab,
            )}
          </View>
          {!!slotIndex && (
            <Text style={hint}>
              正在为 {names[slotIndex]} 选对话，接入后点「选为执行者」。
            </Text>
          )}
          {!!notice && (
            <Text selectable style={[s.tag, color]}>
              {notice}
            </Text>
          )}
          {nativeTab ? (
            <NativeList
              workspaceId={workspaceId}
              theme={theme}
              show={(id, ws, n) => {
                setNotice(
                  ws === workspaceId
                    ? n
                    : n + "。请点「去原工作区」，从该对话点协作。",
                );
                setFocus(id);
                setNative(false);
                void refreshList();
              }}
            />
          ) : (
            <Directory
              key={focus}
              focus={focus}
              theme={theme}
              workspaceId={workspaceId}
              items={chats}
              current={run?.ids[0] ?? leadId}
              refresh={() => void refreshList()}
              busy={busy || listing}
              openOther={(a) => navigation?.openAgent({ agentId: a.id })}
              choose={(a) => assign(a, false)}
              worker={(a) => assign(a, true)}
            />
          )}
          {!nativeTab && (
            <Text style={hint}>
              先接入原生历史，再选主管或执行者。其他项目请先去原工作区。缺少模型时请打开原对话选择模型并刷新。
            </Text>
          )}
        </View>
      )}
      {expanded === "history" && (
        <View style={{ gap: 6 }}>
          {data.runs.map((x) => (
            <View key={x.id}>
              {btn(
                x.title,
                async () => {
                  if (!(await load(x.id))) return;
                  setFresh(false);
                  setExpanded("");
                  setMsg("");
                  setTo(0);
                  setError("");
                },
                run?.id === x.id,
                busy,
              )}
            </View>
          ))}
        </View>
      )}
      {!!error && (
        <Text selectable style={{ color: "#d76c50" }}>
          {error}
        </Text>
      )}
      {!run ? (
        <View style={{ gap: 12 }}>
          <View style={row}>
            {(["Orchestrator", "Swarm"] as const).map((v) =>
              btn(
                v === "Orchestrator" ? "O · Orchestrator" : "W · Swarm",
                () => {
                  setMode(v);
                  setExpanded("");
                },
                mode === v,
              ),
            )}
          </View>
          <Text style={hint}>
            {mode === "Swarm"
              ? "成员可定向讨论。遇阻和成果分别交给主管，不用等全员结束。"
              : "一位主管和一位执行者。主管审查结果，按需找原执行者返工。"}
          </Text>
          <View style={row}>
            {btn(
              scanning ? "刷新中…" : "刷新 CLI 模型",
              () => void rescan(),
              false,
              busy || scanning,
            )}
            <Text style={hint}>
              {newProviders
                .map(
                  (p) =>
                    vendors[p] +
                    " " +
                    (errors[p] ? "不可用" : (models[p]?.length ?? "读取中")),
                )
                .join("  ·  ")}
            </Text>
          </View>
          {!!discovery && <Text style={hint}>{discovery}</Text>}
          {newProviders.every((p) => errors[p]) && (
            <Text style={hint}>
              未读取到可用模型。请检查 CLI 是否已安装、登录并在 Paseo
              中启用，再点「重试」。
            </Text>
          )}
          {roster}
          {mode === "Swarm" && members.length < 5 && (
            <View style={row}>
              {btn("＋ 添加成员", () =>
                setMembers([...members, slot("codex")]),
              )}
            </View>
          )}
          <TextInput
            value={task}
            multiline
            onChangeText={setTask}
            placeholderTextColor={c.foregroundMuted}
            style={[...field, { minHeight: 90 }]}
            maxLength={12000}
            placeholder="交给主管的任务、资料范围和验收要求"
          />
          <View style={row}>
            <Text style={hint}>发送上限</Text>
            {[6, 12, 24, 30].map((n) =>
              btn(n + " 次", () => setLimit(n), n === limit),
            )}
          </View>
          <Text style={hint}>
            {selected.every((m, i) => (i ? m.session : leadId))
              ? "全组沿用已有对话。"
              : "新建 " +
                (selected.filter((m) => !m.session).length - (leadId ? 1 : 0)) +
                " 个可见会话，新成员使用各 CLI 默认审批模式。"}
            长任务建议选 24 或 30
            次，阶段汇报也会计次。全组共用当前目录。旧会话的回答可能引用历史内容。消息跨服务传递并消耗额度，只提交可共享资料。
          </Text>
          <View style={row}>
            {btn(
              busy ? "正在组队…" : leadId ? "沿用原会话并开始" : "组队并开始",
              () =>
                void submit({
                  workspaceId,
                  op: "start",
                  setup: {
                    mode,
                    members: selected,
                    limit,
                    task,
                    leadId: leadId || undefined,
                  },
                }),
              false,
              busy ||
                scanning ||
                selected.some((m, i) => {
                  if (i ? m.session : leadId) return false;
                  const x = models[m.provider]?.find((x) => x.id === m.model);
                  return (
                    !!errors[m.provider] ||
                    !x ||
                    (x.levels.length
                      ? !x.levels.includes(m.effort)
                      : !!m.effort)
                  );
                }) ||
                !task.trim() ||
                (!!leadId && !lead) ||
                selected.some(
                  (m, i) =>
                    !m.model ||
                    (m.session
                      ? !chats.some(
                          (x) =>
                            x.id === m.session && x.workspace === workspaceId,
                        )
                      : (!lead || i !== 0) && !models[m.provider]?.length),
                ),
              true,
            )}
          </View>
          <Text style={hint}>
            原对话输入 /o 或 /w
            加任务即可发起双人或群组协作。同模式已收齐且预算充足时复用最近一组，普通发言仍单聊。
          </Text>
        </View>
      ) : (
        <>
          <View style={row}>
            <Text style={[s.tag, color]}>
              {run.mode} · {run.status} · 已发送 {run.used}/{run.limit} 次
            </Text>
            {btn("刷新", () => void load(run.id), false, busy)}
            {run.ids[0] &&
              !["创建中", "进行中"].includes(run.status) &&
              btn("沿用主管新组队", () => newGroup(true), false, busy)}
            {run.status === "创建中" &&
              btn(
                "结束未完成的组队",
                () =>
                  void submit({
                    workspaceId,
                    op: "pause",
                    runId: run.id,
                    interruptedSetup: true,
                  }),
                false,
                busy,
              )}
            {run.status === "进行中" &&
              btn(
                "暂停接力",
                () => void submit({ workspaceId, op: "pause", runId: run.id }),
                false,
                busy,
              )}
          </View>
          <Text selectable numberOfLines={2} style={hint}>
            任务 · {run.task}
          </Text>
          <View style={box}>
            {run.members.map((m, i) => (
              <View key={i} style={row}>
                {btn(
                  "打开 " + names[i],
                  () => navigation?.openAgent({ agentId: run.ids[i] }),
                  false,
                  !navigation || !run.ids[i],
                )}
                <Text selectable style={[color, { fontSize: 13, flex: 1 }]}>
                  {vendors[m.provider]} · {m.model} {m.effort} {m.role}
                </Text>
                <Text style={hint}>{memberProgress(run, i)}</Text>
                {run.waiting[i] &&
                  run.activity?.[i] &&
                  btn(
                    expanded ===
                      "detach" + run.id + i + ":" + run.activity![i].started
                      ? "确认停发 " + names[i]
                      : "单独停发",
                    () => {
                      if (
                        expanded !==
                        "detach" + run.id + i + ":" + run.activity![i].started
                      )
                        return setExpanded(
                          "detach" +
                            run.id +
                            i +
                            ":" +
                            run.activity![i].started,
                        );
                      void submit({
                        workspaceId,
                        runId: run.id,
                        op: "detach",
                        to: i,
                        started: run.activity![i].started,
                      });
                    },
                    expanded ===
                      "detach" + run.id + i + ":" + run.activity![i].started,
                    busy,
                  )}
              </View>
            ))}
          </View>
          {latestPost && (
            <View style={{ gap: 5 }}>
              <View style={row}>
                <Text style={[s.tag, { color: c.foregroundMuted, flex: 1 }]}>
                  最新 · {latestPost.from} → {latestPost.to} ·{" "}
                  {new Date(latestPost.at).toLocaleTimeString()}
                </Text>
                {latestPost.text.length > 90 &&
                  btn(
                    expanded === "latestPost" ? "收起" : "展开全文",
                    () => toggle("latestPost"),
                    expanded === "latestPost",
                  )}
              </View>
              <Text
                selectable
                numberOfLines={expanded === "latestPost" ? undefined : 4}
                style={[color, { fontSize: 14, lineHeight: 21 }]}
              >
                {latestPost.text}
              </Text>
            </View>
          )}
          {Object.entries(run.isolated ?? {}).map(([idx, why]) => (
            <Text style={hint} key={idx}>
              {names[Number(idx)]} · {why}
              。核对原会话后，选中该成员并发送新要求即可恢复。不会重发旧任务。
            </Text>
          ))}
          {run.status === "待处理" && (
            <Text style={hint}>
              本轮仍有中断或待决事项。请核对主管意见和原件后再继续。
            </Text>
          )}
          <View style={{ gap: 8 }}>
            <View style={row}>
              <Text style={hint}>发给</Text>
              {run.members.map((_, i) =>
                btn(names[i], () => setTo(i), to === i, busy),
              )}
              {run.mode === "Swarm" &&
                btn("全部成员", () => setTo(-1), to === -1, busy)}
            </View>
            <TextInput
              multiline
              value={msg}
              onChangeText={setMsg}
              style={[...field, { minHeight: 56 }]}
              placeholderTextColor={c.foregroundMuted}
              maxLength={12000}
              placeholder={
                to === 0
                  ? "给主管追加要求或调整方向"
                  : to === -1
                    ? "发给所有未停发的执行者"
                    : "给原 " +
                      recipient +
                      " 补充要求或安排返工，结果会自动交给主管"
              }
            />
            <View style={row}>
              {btn(
                busy
                  ? "发送中…"
                  : run.status === "已暂停" || run.isolated?.[to]
                    ? "恢复并发给 " + recipient
                    : "发给 " + recipient,
                () =>
                  void submit({
                    op: "send",
                    to,
                    workspaceId,
                    runId: run.id,
                    text: msg,
                  }),
                false,
                busy ||
                  !msg.trim() ||
                  run.used >= run.limit ||
                  run.ids.length !== run.members.length,
                true,
              )}
              <Text style={hint}>
                {run.used >= run.limit
                  ? "已达发送上限，可新组队。"
                  : "忙时自动排队。点选原成员可直接安排返工。"}
              </Text>
            </View>
          </View>
          <WebReview
            key={run.id}
            run={run}
            theme={theme}
            refresh={() => void load(run.id, undefined, true)}
          />
          <Text style={[s.tag, color]}>协作记录 · 最新在前</Text>
          {run.posts
            .slice()
            .reverse()
            .map((p, i) => (
              <View style={box} key={p.at + "-" + i}>
                <Text style={[s.tag, { color: c.foregroundMuted }]}>
                  {p.from} → {p.to} · {new Date(p.at).toLocaleTimeString()}
                  {p.delivery ? " · " + p.delivery : ""}
                </Text>
                <Text
                  selectable
                  style={[color, { fontSize: 14, lineHeight: 22 }]}
                >
                  {p.text}
                </Text>
              </View>
            ))}
        </>
      )}
    </ScrollView>
  );
}
