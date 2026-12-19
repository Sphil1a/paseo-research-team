import type { PluginServerContext } from "@getpaseo/plugin/server";
import { review } from "./shared/review";
import { Review } from "./server/review";
import { command, requestStop, stopCheck } from "./shared/team";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { native, preview } from "./shared/native";
import { host, nativeAction, previewDesktop } from "./server/native";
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
  isolate,
  checkLead,
  assertFree,
} from "./server/engine";

import { finish, watcher } from "./server/relay";

export default function contribute(server: PluginServerContext) {
  installDesktop(server);
  const monitor = watcher();
  let lease: Review | undefined;
  const paired = () =>
    !!lease && lease.stage !== "closed" && Date.now() < lease.expires;
  server.handle(stopCheck, () => ({ paired: paired() }));
  // A browser may only request the native prompt. It cannot answer it.
  let prompting = false,
    retryAt = 0;
  server.handle(requestStop, async () => {
    if (paired())
      return { message: "请先结束 Gemini 网页配对，再停止工作台。" };
    if (prompting || Date.now() < retryAt)
      return {
        message:
          "已请求确认，请在运行 Paseo 的电脑上查看。若已取消，请稍后重试。",
      };
    const { home, config, plugin } = host();
    const root = dirname(plugin);
    prompting = true;
    retryAt = Date.now() + 10000;
    try {
      const helper = spawn(
        join(root, "node_modules", "node-win-x64", "bin", "node.exe"),
        [join(root, "launch.cjs"), "--stop-ui"],
        {
          cwd: root,
          windowsHide: true,
          detached: true,
          stdio: "ignore",
          env: {
            ...process.env,
            RESEARCH_STOP_HOME: home,
            RESEARCH_STOP_LISTEN: config.listen,
          },
        },
      );
      helper.once("exit", () => {
        prompting = false;
      });
      await new Promise<void>((ok, fail) => {
        helper.once("spawn", ok);
        helper.once("error", fail);
      });
      helper.unref();
      return {
        message:
          "已请求主机确认停止 " +
          config.listen +
          "。60 秒内未确认会取消。页面可能保留旧记录，请以主机的停止提示为准。",
      };
    } catch {
      prompting = false;
      return { message: "未能打开确认窗口。请在主机上双击 Stop.cmd。" };
    }
  });
  server.handle(review, async (input, { paseo }) =>
    exclusive(input.workspaceId, async () => {
      if (lease && (lease.stage === "closed" || Date.now() >= lease.expires)) {
        lease.close();
        lease = undefined;
      }
      if (input.op === "open") {
        monitor.track(input.workspaceId, paseo);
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
    monitor.track(ws, paseo);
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
          r.limit - r.used < 2 * r.members.length - 1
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
      if (input.op === "detach") {
        if (
          r.status !== "进行中" ||
          !r.waiting[input.to] ||
          r.activity?.[input.to]?.started !== input.started
        )
          throw Error("该回合已经改变，请刷新后核对。");
        isolate(r, input.to, "已由用户停止转交");
        await pump(paseo, rows, r);
      } else if (input.op === "pause") {
        if (input.interruptedSetup && r.status !== "创建中")
          throw Error("组队状态已变化，请刷新后核对。");
        pause(
          r,
          input.interruptedSetup
            ? "已结束未完成的组队。已创建的会话保留，请重新组队。"
            : "已停止接力，已发出的回合仍可在原会话查看。",
        );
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
      const i = r.ids.indexOf(e.agent.id);
      monitor.track(ws, paseo);
      try {
        if (!(await finish(paseo, r, i, e.turnId, e.outcome.kind))) return;
      } catch {
        // An unrelated turn may have just ended. No unverified forwarding.
        console.warn("无法核实本轮来源，保留原消息等待进度检查。");
        return;
      }
      await pump(paseo, rows, r);
    });
  });
  return () => {
    monitor.close();
    lease?.close();
  };
}
