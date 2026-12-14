import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { names } from "../shared/team";
import {
  type State,
  within,
  enqueue,
  exclusive,
  isolate,
  load,
  mark,
  persist,
  pump,
  receive,
} from "./engine";

type API = PluginHandlerContext["paseo"];
const minute = 60_000;
type Item = {
  type: string;
  clientMessageId?: string;
  messageId?: string;
  text?: string;
};
function matches(input: Item, id: string) {
  if (input.type !== "user_message") return false;
  // Compatibility is restricted to an already outstanding pre-0.6 turn.
  if (/^[a-f0-9]{8}$/.test(id))
    return input.text?.startsWith("[Team " + id + "]");
  return (input.clientMessageId ?? input.messageId) === id;
}
export async function finish(
  api: API,
  r: State,
  i: number,
  turn: string | null,
  outcome: string,
) {
  const id = r.waiting[i];
  if (!id || !turn) return false;
  const agent = api.agents.ref(r.ids[i]);
  const page = await within(
    agent.timeline.refetch({ direction: "tail", limit: 80, wholeTurns: true }),
  );
  const items = page.entries
    .filter((x) => x.turnId === turn)
    .map((x) => x.item);
  const users = items.filter((x) => x.type === "user_message");
  if (!users.some((x) => matches(x, id))) return false;
  if (outcome !== "completed")
    isolate(r, i, outcome === "canceled" ? "的回合已取消" : "的回合执行失败");
  else if (users.length !== 1) isolate(r, i, "本轮混入其他输入，未转发");
  else {
    // Never interpret intermediary assistant progress or tool results as dispatch.
    const last = items.findLast((x) => x.type === "assistant_message");
    if (last?.type === "assistant_message" && last.text.trim())
      receive(r, i, last.text.trim());
    else isolate(r, i, "本轮没有最终答复");
  }
  return true;
}

// Observe only the member's own tracked turn. Never forward raw tools, reasoning,
// other chat content, or grant an approval. Failure of a probe is not cancellation.
export async function inspect(api: API, r: State, i: number, now: number) {
  const w = r.watch?.[i],
    a = r.activity?.[i],
    id = r.waiting[i];
  if (!id || !w || !a) return;
  const elapsed = now - a.started;
  let notice = "",
    periodic = false;
  try {
    const h = api.agents.ref(r.ids[i]);
    const snap = (await within(h.refresh(), 4000))?.agent;
    if (!snap || snap.archivedAt || snap.workspaceId !== r.workspaceId) {
      isolate(r, i, "会话不再可用");
      return;
    }
    const tail = (
      await within(
        h.timeline.refetch({ direction: "tail", limit: w.lastEvent ? 1 : 32 }),
        4000,
      )
    ).entries;
    const last = tail.at(-1);
    const confirmed = tail.some((x) => matches(x.item, id));
    if (confirmed) mark(r, i, "已送达");
    const stamp = last
      ? String(last.seqEnd) + "/" + String(last.timestamp)
      : "";
    if (stamp && stamp !== w.lastEvent) {
      w.lastEvent = stamp;
      w.changed = now;
    }
    const idle = ["idle", "closed", "error"].includes(snap.status);
    // A normal long turn can become idle just before its after-hook acquires
    // the workspace lock. Measure continuous idle time, not age of the job.
    if (!idle || snap.pendingPermissions?.length) delete w.idleSince;
    else w.idleSince ??= now;
    if (snap.pendingPermissions?.length) {
      a.label = "等待审批";
      notice = "正在等待审批。请用户查看原会话，不能代批。";
    } else if (w.idleSince !== undefined && now - w.idleSince >= 2 * minute) {
      // No completion signal after restart: don't infer a successful turn from idle or replay it.
      isolate(r, i, "会话已停，未收到可验证的结束通知");
      return;
    } else if (now - w.changed >= 10 * minute) {
      a.label = "十分钟无新记录";
      notice =
        "已有十分钟没有新记录，可能仍在计算。请判断是否需要人工核对，不要重复派工。";
    } else {
      a.label = idle ? "等待接收" : "执行中";
      if (
        now >= w.next &&
        i &&
        !r.waiting[0] &&
        r.limit - r.used > Object.keys(r.waiting).length + 2
      ) {
        periodic = true;
        notice =
          "本轮仍在执行，已过约 " +
          Math.floor(elapsed / minute) +
          " 分钟。尚无最终答复，请按需调整，无需重复派工。";
        w.next = now + 30 * minute;
      }
    }
  } catch {
    delete w.idleSince;
    a.label = "状态待核对";
    if (elapsed >= 2 * minute)
      notice = "暂时无法核对进度，请查看原会话。不会自动重发。";
  }
  if (notice && notice !== w.notice) {
    if (i) enqueue(r, 0, "系统", names[i] + " " + notice);
    else
      r.posts.push({
        from: "系统",
        to: "用户",
        text: "主管" + notice,
        at: now,
      });
  }
  w.notice = periodic ? "" : notice;
}

// Register a workspace on RPC/hook entry. No polling of unrelated workspaces.
export function watcher() {
  const active = new Map<string, API>();
  let scanning = false,
    closed = false;
  const tick = async () => {
    if (scanning || closed) return;
    scanning = true;
    try {
      for (const [ws, api] of active) {
        try {
          await exclusive(ws, async () => {
            if (closed) return;
            const rows = load(ws);
            const runs = rows.filter(
              (r) => r.status === "进行中" && Object.keys(r.watch ?? {}).length,
            );
            if (!runs.length) active.delete(ws);
            for (const r of runs) {
              const count = r.posts.length;
              await Promise.all(
                Object.keys(r.waiting).map((i) =>
                  inspect(api, r, Number(i), Date.now()),
                ),
              );
              if (closed) return;
              if (count !== r.posts.length) await pump(api, rows, r);
              else persist(rows);
            }
          });
        } catch {
          console.warn("团队进度暂时无法核对，下次重试。");
        }
      }
    } finally {
      scanning = false;
    }
  };
  const timer = setInterval(() => void tick(), 30_000);
  timer.unref?.();
  return {
    track(ws: string, api: API) {
      if (!closed) active.set(ws, api);
    },
    close() {
      closed = true;
      clearInterval(timer);
      active.clear();
    },
  };
}
