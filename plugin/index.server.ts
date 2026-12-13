import type { PluginServerContext } from "@getpaseo/plugin/server";
import { review } from "./shared/review";
import { Review } from "./server/review";
import { command } from "./shared/team";
import { native, preview } from "./shared/native";
import { nativeAction, previewDesktop } from "./server/native";
import { installDesktop } from "./server/desktop";
import {
  exclusive,
  load,
  snapshot,
  persist,
  pause,
  pump,
  start,
  message,
  receive,
  checkLead,
  assertFree,
} from "./server/engine";

export default function contribute(server: PluginServerContext) {
  installDesktop(server);
  let lease: Review | undefined;
  server.handle(review, async (input, { paseo }) =>
    exclusive(input.workspaceId, async () => {
      if (lease && (lease.stage === "closed" || Date.now() >= lease.expires)) {
        lease.close();
        lease = undefined;
      }
      if (input.op === "open") {
        if (lease) throw Error("已有网页审查，请先结束原配对。");
        const r = load(input.workspaceId).find((x) => x.id === input.runId);
        if (!r) throw Error("没有该组");
        const current = new Review(input, paseo, r);
        lease = current;
        await current.listen();
        return current.status();
      }
      if (
        !lease ||
        input.workspaceId !== lease.req.workspaceId ||
        input.runId !== lease.req.runId
      )
        return {};
      if (input.op === "cancel" && input.id === lease.id) {
        lease.close();
        return {};
      }
      return lease.status();
    }),
  );
  server.handle(preview, ({ id }) => previewDesktop(id));
  server.handle(native, async (input, { paseo }) => {
    const current = await paseo.workspaces.ref(input.workspaceId).refresh();
    if (!current?.workspaceDirectory || current.archivingAt)
      throw Error("工作区不可用");
    const run = () => nativeAction(input, current.workspaceDirectory!);
    return input.join ? exclusive("native-import", run) : run();
  });
  server.handle(command, async (input, { paseo }) => {
    const ws = input.workspaceId;
    if (input.op === "get") {
      const rows = load(ws);
      const match = input.source
        ? rows.find((r) => r.ids.includes(input.source!))?.id
        : undefined;
      return snapshot(
        rows,
        input.runId ?? match ?? (input.source ? "new" : undefined),
      );
    }
    return exclusive(ws, async () => {
      const rows = load(ws);
      if (input.op === "start")
        return snapshot(rows, await start(paseo, ws, rows, input.setup));
      if (input.op === "shortcut") {
        const r = rows.find(
          (r) => r.mode === input.mode && r.leadId === input.source,
        );
        if (
          !input.text.trim() ||
          !r ||
          r.status !== "已收齐" ||
          r.limit - r.used < 3
        )
          return { body: "" };
        for (const id of r.ids) assertFree(rows, id, r.id);
        const current = await checkLead(
          paseo,
          ws,
          rows,
          input.source,
          r.members[0],
          r.id,
        );
        if (current !== r.leadMode)
          throw Error("原主管权限已改变，请从协作面板重新组队");
        message(r, 0, input.text);
        await pump(paseo, rows, r);
        if (String(r.status) === "已暂停")
          throw Error("发送异常，请从协作面板查看原组，勿重复发送");
        return { body: r.id };
      }
      const r = rows.find((r) => r.id === input.runId);
      if (!r) throw Error("工作区内找不到该组");
      if (input.op === "pause") {
        pause(r, "已停止接力，已发出的回合仍可在原会话查看。");
        persist(rows);
      } else {
        for (const id of r.ids) assertFree(rows, id, r.id);
        message(r, input.to, input.text);
        await pump(paseo, rows, r);
      }
      return snapshot(rows, r.id);
    });
  });
  server.addHook("agent.turn.after", async (e, { paseo }) => {
    const ws = e.agent.workspaceId;
    if (!ws) return;
    await exclusive(ws, async () => {
      const rows = load(ws),
        r = rows.find((x) => x.waiting[x.ids.indexOf(e.agent.id)]);
      if (!r) return;
      const i = r.ids.indexOf(e.agent.id),
        token = r.waiting[i];
      if (i < 0 || !token) return;
      try {
        const h = paseo.agents.ref(e.agent.id);
        const history = await h.timeline.refetch({
          direction: "tail",
          limit: 80,
          wholeTurns: true,
        });
        const items = history.entries
          .filter((x) => x.turnId === e.turnId)
          .map((x) => x.item);
        const input = items.findLast((x) => x.type === "user_message");
        if (!input?.text.startsWith("[Team " + token + "]")) {
          console.info(
            "turn ignored",
            r.id.slice(0, 6),
            i,
            items.map((x) => x.type).join(","),
          );
          return;
        }
        if (e.outcome.kind !== "completed")
          throw Error("原会话 " + e.outcome.kind);
        const text = items
          .filter((x) => x.type === "assistant_message")
          .map((x) => x.text)
          .join("\n")
          .trim();
        if (!text) throw Error("未取得本轮正文");
        receive(r, i, text);
        await pump(paseo, rows, r);
      } catch (error) {
        pause(r, "已停止自动转发，请核对原会话。" + String(error));
        persist(rows);
      }
    });
  });
  return () => lease?.close();
}
