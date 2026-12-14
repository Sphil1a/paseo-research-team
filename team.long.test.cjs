// Isolated runtime adapter: real plugin RPCs, turn hooks and real 30 s monitor. No CLI.
const path = require("node:path"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const sandbox = fs.mkdtempSync(path.join(__dirname, ".team-simulation-"));
process.env.PASEO_HOME = sandbox;
const entry = path.join(process.env.PASEO_HOME, "app.cjs");
require("esbuild").buildSync({
  entryPoints: ["plugin/index.server.ts"],
  platform: "node",
  bundle: true,
  outfile: entry,
  packages: "external",
});
const { default: contribute } = require(entry),
  hooks = {},
  handlers = {};
const stop = contribute({
  handle: ({ name }, fn) => (handlers[name] = fn),
  addHook: (name, fn) => (hooks[name] = fn),
});
const workspaceId = "synthetic",
  leadId = crypto.randomUUID(),
  sessions = {},
  log = [];
const worker = { model: "test", provider: "codex", effort: "low", role: "" };
const make = (id, metadata) => {
  const agent = {
    id,
    metadata,
    workspaceId,
    provider: "codex",
    model: "test",
    status: "idle",
    currentModeId: "auto",
    effectiveThinkingOptionId: "low",
  };
  return (sessions[id] = {
    ...agent,
    agent,
    entries: [],
    refresh: async () => ({ agent }),
    timeline: { refetch: async () => ({ entries: sessions[id].entries }) },
    send: async (text, opt) => {
      assert.equal(opt.activeTurnBehavior, "queue");
      assert(!text.includes(opt.messageId));
      agent.status = "running";
      const s = sessions[id];
      s.turn = crypto.randomUUID();
      s.entries.push({
        turnId: s.turn,
        seqEnd: s.entries.length + 1,
        timestamp: new Date().toISOString(),
        item: { type: "user_message", clientMessageId: opt.messageId, text },
      });
      log.push({ id, text });
    },
  });
};
make(leadId);
const paseo = {
  agents: { ref: (id) => sessions[id] },
  workspaces: {
    ref: () => ({
      refresh: async () => ({ workspaceDirectory: process.env.PASEO_HOME }),
      agents: {
        create: async ({ metadata }) => make(crypto.randomUUID(), metadata),
      },
    }),
  },
  providers: {
    listModels: async () => ({
      models: [{ id: "test", label: "test", thinkingOptions: [{ id: "low" }] }],
    }),
  },
};
const call = async (body = { op: "get" }) =>
  JSON.parse(
    (await handlers["team.action"]({ workspaceId, ...body }, { paseo })).body,
  ).run;
const finish = async (id, text, kind = "completed") => {
  const s = sessions[id];
  s.agent.status = "idle";
  if (text)
    s.entries.push({
      turnId: s.turn,
      seqEnd: s.entries.length + 1,
      timestamp: new Date().toISOString(),
      item: { type: "assistant_message", text },
    });
  await hooks["agent.turn.after"](
    { agent: s.agent, turnId: s.turn, outcome: { kind } },
    { paseo },
  );
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const r = await call({
    op: "start",
    setup: {
      mode: "Swarm",
      leadId,
      members: Array(4).fill(worker),
      task: "合成延迟试验",
      limit: 18,
    },
  });
  const [lead, a, b, c] = r.ids;
  await assert.rejects(
    call({ op: "pause", runId: r.id, interruptedSetup: true }),
    /状态已变化/,
  );
  await finish(lead, "@A 初算\n@B 长任务\n@C 复核");
  await finish(c, "需要决定：请选择样本。");
  await finish(a, "", "canceled");
  await finish(lead, "@C 取全部有效样本");
  assert(log.at(-2).text.includes("取消"));
  await finish(lead, "已知 A 取消，请继续。");
  sessions[b].agent.pendingPermissions = [{}];
  console.log("waiting without panel", new Date());
  await sleep(33000);
  const first = await call();
  assert(first.waiting[0] && first.waiting[2] && first.waiting[3]);
  assert.equal(first.activity[2].label, "等待审批");
  assert.equal(first.activity[3].label, "执行中");
  assert.equal(first.posts.find((p) => p.to === "B").delivery, "已送达");
  assert(log.at(-1).text.includes("等待审批"));
  console.log("30s: approval relayed; C active");
  await finish(lead, "审批交给用户，不重复派发");
  for (let n = 0; n < 130; n++)
    sessions[c].entries.push({
      turnId: sessions[c].turn,
      seqEnd: n + 3,
      item: { type: "tool_call" },
    });
  await finish(c, "复核通过");
  await finish(lead, "已收到 C，等待 B");
  await sleep(31000);
  assert.equal(
    log.filter((x) => x.id === lead && x.text.includes("等待审批")).length,
    1,
  );
  sessions[b].agent.pendingPermissions = [];
  await finish(b, "计算完毕：15");
  await finish(lead, "核验 C、B，A 已中断。");
  const final = await call();
  assert.equal(final.status, "待处理");
  assert.equal(Object.keys(final.waiting).length, 0);
  assert.equal(final.posts.at(-2).delivery, "已回复");
  // Crash after persisting the first session, before creating the rest.
  const file = path.join(
    sandbox,
    "research-team",
    require("node:crypto")
      .createHash("sha256")
      .update(workspaceId)
      .digest("hex") + ".json",
  );
  const rows = JSON.parse(fs.readFileSync(file, "utf8"));
  const broken = {
    ...rows[0],
    id: crypto.randomUUID(),
    status: "创建中",
    ids: [lead],
    posts: [],
    used: 0,
  };
  fs.writeFileSync(file, JSON.stringify([broken, ...rows]));
  const recovered = await call({
    op: "pause",
    runId: broken.id,
    interruptedSetup: true,
  });
  assert.equal(recovered.status, "已暂停");
  assert.deepEqual(recovered.ids, [lead]);
  assert.deepEqual(await call({ op: "get", runId: final.id }), final);
  console.log(
    "64s: B finished, no duplicate alert, original C returned, A isolated, lead replied",
    final.used,
  );
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    stop();
    fs.rmSync(sandbox, { recursive: true, force: true });
  });
