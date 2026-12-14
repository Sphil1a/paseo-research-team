// Offline tests. Use only a fresh temporary folder for state, never a real daemon.
const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
process.env.PASEO_HOME = fs.mkdtempSync(
  path.join(require("os").tmpdir(), "paseo-team-test-"),
);
const sandbox = process.env.PASEO_HOME;
const { allowed, gateway } = require("./tailnet.cjs");
const { popup, checkSafe, checkTarget } = require("./stop.cjs");
test("stop: only a successful dialog and explicit Yes can approve", () => {
  for (const answer of ["6", "7", "-1"]) {
    assert.equal(
      popup("confirm", "confirm", (_exe, args) => {
        assert.match(
          args.at(-1),
          /RESEARCH_PROMPT,60,'Paseo Research Team',4404/,
        );
        return { status: 0, stdout: answer + "\r\n" };
      }),
      answer === "6",
    );
  }
  for (const failure of [
    { status: 6 },
    { status: 1, stdout: "6" },
    { status: 0, stdout: "" },
    { status: null, error: Error("timeout") },
  ]) {
    assert.throws(() => popup("confirm", "confirm", () => failure), /无法打开/);
  }
});
test("stop: a chat starting or appearing during the queue scan blocks shutdown", async () => {
  for (const agent of [
    { id: "fixture", status: "running" },
    { id: "new", status: "idle" },
  ]) {
    let scanned = false;
    const client = stopFixture({
      fetchAgents: async () => ({
        entries: [
          { agent: scanned ? agent : { id: "fixture", status: "idle" } },
        ],
        pageInfo: { hasMore: false },
      }),
      listAgentQueue: async () => {
        scanned = true;
        return { items: [] };
      },
    });
    await assert.rejects(
      checkSafe(client, path.join(sandbox, "stop-empty")),
      /会话/,
    );
  }
});
function stopFixture(changes = {}) {
  return {
    fetchAgents: async () => ({
      entries: [{ agent: { id: "fixture", status: "idle" } }],
      pageInfo: { hasMore: false },
    }),
    listAgentQueue: async () => ({ items: [] }),
    invokePluginRpc: async (id, method, input) => {
      assert.equal(id, "research-team");
      assert.equal(method, "team.stop-check");
      assert.deepEqual(input, {});
      return { paired: false };
    },
    ...changes,
  };
}
test("stop: only the originating installation can be stopped", () => {
  const env = {
    RESEARCH_STOP_HOME: sandbox,
    RESEARCH_STOP_LISTEN: "127.0.0.1:17001",
  };
  checkTarget(sandbox, "127.0.0.1:17001", env);
  assert.throws(() => checkTarget(sandbox, "127.0.0.1:17002", env));
  assert.throws(() => checkTarget("different", "127.0.0.1:17001", env));
});
test("stop: a running team blocks shutdown even between two turns", async () => {
  const home = path.join(sandbox, "shutdown"),
    dir = path.join(home, "research-team"),
    file = path.join(dir, "a".repeat(64) + ".json");
  fs.mkdirSync(dir, { recursive: true });
  for (const status of ["进行中", "创建中", "未知"]) {
    fs.writeFileSync(file, JSON.stringify([{ status }]));
    await assert.rejects(checkSafe(stopFixture(), home), /团队/);
  }
  fs.writeFileSync(
    file,
    JSON.stringify([{ status: "已收齐" }, { status: "已暂停" }]),
  );
  await checkSafe(stopFixture(), home);
  await assert.rejects(
    checkSafe(
      stopFixture({
        listAgentQueue: async () => {
          fs.writeFileSync(file, JSON.stringify([{ status: "进行中" }]));
          return { items: [] };
        },
      }),
      home,
    ),
    /团队/,
  );
});
test("stop: check background, active, pending, queued, paired and later pages", async () => {
  const home = path.join(sandbox, "stop-empty");
  for (const patch of [
    { status: "running" },
    { pendingPermissions: [{}] },
    { nextTurnPending: true },
    { waitingOn: 1 },
    { activeTurn: {} },
    { backgroundWork: { runningCount: 1 } },
  ]) {
    const c = stopFixture({
      fetchAgents: async ({ page, includeBackground }) => {
        assert.equal(includeBackground, true);
        return page.cursor
          ? {
              entries: [{ agent: { status: "idle", ...patch } }],
              pageInfo: { hasMore: false },
            }
          : { entries: [], pageInfo: { hasMore: true, nextCursor: "page2" } };
      },
    });
    await assert.rejects(checkSafe(c, home), /会话/);
  }
  await assert.rejects(
    checkSafe(
      stopFixture({ listAgentQueue: async () => ({ items: [{}] }) }),
      home,
    ),
    /排队/,
  );
  await assert.rejects(
    checkSafe(
      stopFixture({ invokePluginRpc: async () => ({ paired: true }) }),
      home,
    ),
    /配对/,
  );
  await assert.rejects(
    checkSafe(
      stopFixture({
        fetchAgents: async () => ({ entries: [], pageInfo: { hasMore: true } }),
      }),
      home,
    ),
    /核对/,
  );
});
test("tailnet: exact owner, host, origin and WebSocket endpoint", () => {
  const host = "example.ts.net:17674",
    owner = "test@example.org";
  const req = (patch, ws = false, url = ws ? "/ws" : "/", method = "GET") =>
    allowed(
      {
        url,
        method,
        headers: {
          host,
          "tailscale-user-login": owner,
          upgrade: "websocket",
          origin: "http://" + host,
          ...patch,
        },
      },
      host,
      owner,
      ws,
    );
  assert.ok(req({}, true));
  assert.ok(req({ origin: undefined }));
  for (const patch of [
    { host: "external.invalid" },
    { origin: "null" },
    { origin: "http://external.invalid" },
    { "sec-fetch-site": "cross-site" },
    { "tailscale-user-login": "other" },
    { "tailscale-user-login": undefined },
  ]) {
    assert.ok(!req(patch));
    assert.ok(!req(patch, true));
  }
  assert.ok(!req({ origin: undefined }, true));
  assert.ok(!req({ origin: undefined }, false, "/", "POST"));
  assert.ok(!req({}, true, "/elsewhere"));
  assert.ok(!req({}, false, "//example.org"));
});
test("tailnet: rejects anonymous clients and strips identity before forwarding", async (t) => {
  const http = require("node:http");
  const listen = (s) => new Promise((done) => s.listen(0, "127.0.0.1", done));
  const backend = http.createServer((req, res) =>
    res.end(JSON.stringify(req.headers)),
  );
  await listen(backend);
  t.after(() => backend.close());
  const host = "example.ts.net:17674",
    owner = "test@example.org";
  const gate = gateway(backend.address().port, host, owner);
  await listen(gate.server);
  t.after(() => gate.close());
  const get = (headers) =>
    new Promise((resolve, reject) => {
      http
        .get(
          {
            host: "127.0.0.1",
            port: gate.server.address().port,
            headers: { host, ...headers },
          },
          (response) => {
            let data = "";
            response.on("data", (chunk) => (data += chunk));
            response.on("end", () => resolve([response.statusCode, data]));
          },
        )
        .on("error", reject);
    });
  assert.equal((await get({}))[0], 403);
  const [code, json] = await get({
    "tailscale-user-login": owner,
    origin: "http://" + host,
  });
  assert.equal(code, 200);
  const h = JSON.parse(json);
  assert.equal(h["tailscale-user-login"], undefined);
  assert.equal(h.host, host);
  assert.equal(h.origin, "http://" + host);
});
after(() => fs.rmSync(sandbox, { recursive: true, force: true }));
const build = require("esbuild").buildSync({
  stdin: {
    resolveDir: __dirname,
    contents:
      'export * from "./plugin/server/engine";export * from "./plugin/server/relay";',
  },
  bundle: true,
  platform: "node",
  format: "cjs",
  write: false,
});
const code = path.join(process.env.PASEO_HOME, "engine.cjs");
fs.writeFileSync(code, build.outputFiles[0].contents);
const {
  pause,
  pump,
  inspect,
  finish,
  isolate,
  snapshot,
  load,
  parse,
  receive,
  message,
  exclusive,
  checkLead,
  assertFree,
} = require(code);
const row = () => ({
  id: "abc",
  task: "合成任务",
  created: Date.now(),
  workspaceId: "test",
  status: "进行中",
  ids: ["lead", "a", "b"],
  members: [0, 1, 2].map(() => ({
    provider: "codex",
    model: "gpt-6-luna",
    effort: "low",
  })),
  mode: "Swarm",
  used: 1,
  limit: 6,
  posts: [],
  inbox: [[], [], []],
  reports: [],
  waiting: { 0: "aa00cc11" },
});
const start = () => {
  let r = row();
  receive(r, 0, "[aa00cc11>A] work A\n[aa00cc11>B] work B");
  return r;
};
const api = {
  agents: {
    ref: (id) => ({
      workspaceId: "test",
      metadata: { "research-team.run": "abc" },
      refresh: async () => ({ agent: { provider: "codex" } }),
      send: async (text, o) => {
        assert.equal(o.activeTurnBehavior, "queue");
      },
    }),
  },
};
test("scope, stale IDs, duplicate targets and self messages", () => {
  let r = row();
  const text =
    "[12345678>A] stale\n[aa00cc11>A] one\n[aa00cc11>A] two\n[aa00cc11>D] absent";
  assert.deepEqual([...parse(r, 0, "aa00cc11", text)], [[1, "one"]]);
  assert.equal(parse(r, 1, "aa00cc11", text).size, 0);
  r.mode = "Orchestrator";
  assert.equal(parse(r, 1, "aa00cc11", "[aa00cc11>B] peer").size, 0);
});
test("reports reach a busy lead in order without waiting for siblings", async () => {
  const r = start();
  await pump(api, [r], r);
  message(r, 1, "correction");
  await pump(api, [r], r);
  assert.equal(r.used, 3);
  receive(r, 1, "first");
  await pump(api, [r], r);
  assert.equal(r.used, 5);
  assert(r.waiting[0] && r.waiting[1] && r.waiting[2]);
  receive(r, 2, "second");
  await pump(api, [r], r);
  receive(r, 1, "third");
  await pump(api, [r], r);
  assert.equal(r.inbox[0].length, 2);
  receive(r, 0, "checking");
  await pump(api, [r], r);
  assert.equal(load("test")[0].used, 6);
  assert.equal(r.inbox[0].length, 0);
  assert.equal(r.posts.filter((x) => x.delivery === "已提交").length, 2);
  receive(r, 0, "final");
  await pump(api, [r], r);
  assert.equal(r.status, "已收齐");
  assert.deepEqual(load("unrelated"), []);
});
test("budget, manual pause and wrong workspace block sends", async () => {
  let r = start();
  r.limit = 1;
  await pump(api, [r], r);
  assert.equal(r.status, "预算已用完");
  assert.equal(r.used, 1);
  r = start();
  pause(r, "pause");
  await pump(api, [r], r);
  assert.equal(r.used, 1);
  assert.deepEqual(r.waiting, {});
  r = start();
  r.workspaceId = "other";
  await pump(api, [r], r);
  assert.equal(r.status, "待处理");
  assert.equal(Object.keys(r.isolated).length, 3);
});
test("first answer cannot silently bypass delegation", () => {
  let r = row();
  receive(r, 0, "No delegation");
  assert.equal(r.status, "已暂停");
});
test("serialized workspace mutations", async () => {
  const order = [];
  await Promise.all(
    [1, 2, 3].map((i) =>
      exclusive("test", async () => {
        order.push(i);
        await Promise.resolve();
        order.push(i);
      }),
    ),
  );
  assert.deepEqual(order, [1, 1, 2, 2, 3, 3]);
});
test("a former worker may lead only after the other group stops", () => {
  const r = row();
  assert.throws(() => assertFree([r], "a"));
  assertFree([r], "a", r.id);
  pause(r, "stop");
  assertFree([r], "a");
});
test("existing workers retain their ID and reject a change in access or workspace", async () => {
  for (const change of [
    {},
    { currentModeId: "full-access" },
    { workspaceId: "different" },
    { model: "other" },
    { background: true },
  ]) {
    const r = row();
    r.waiting = {};
    r.members[1].session = "a";
    r.memberModes = { 1: "auto-review" };
    const worker = {
      ...r.members[1],
      currentModeId: "auto-review",
      workspaceId: "test",
      effectiveThinkingOptionId: "low",
      ...change,
    };
    let sent = 0;
    const reuse = {
      agents: {
        ref: (id) => ({
          id,
          workspaceId: "test",
          refresh: async () => ({ agent: worker }),
          send: async () => {
            sent++;
          },
        }),
      },
    };
    message(r, 1, "synthetic");
    await pump(reuse, [r], r);
    assert.equal(sent, Object.keys(change).length ? 0 : 1);
    if (!sent) {
      assert.equal(r.status, "待处理");
      assert(r.isolated[1]);
    }
  }
});
test("a team cannot bind the same session twice or create a desktop chat", async () => {
  const { start: begin } = require(code);
  const r = row(),
    m = { ...r.members[0], session: "a" };
  const a = {
    workspaces: {
      ref: () => ({ refresh: async () => ({ workspaceDirectory: "test" }) }),
    },
    agents: {
      ref: () => ({
        refresh: async () => ({
          agent: {
            ...m,
            id: "a",
            workspaceId: "test",
            effectiveThinkingOptionId: "low",
            currentModeId: "auto",
            status: "idle",
          },
        }),
      }),
    },
  };
  await assert.rejects(
    begin(a, "test", [], { mode: "Swarm", members: [r.members[0], m, m] }),
    /多个角色/,
  );
  await assert.rejects(
    begin(a, "test", [], {
      mode: "Swarm",
      members: [r.members[0], { ...r.members[1], provider: "agy-desktop" }],
    }),
    /原生历史/,
  );
});
test("reuse requires the same workspace and unchanged safe session settings", async () => {
  const r = row(),
    m = r.members[0];
  const check = (delta) =>
    checkLead(
      {
        agents: {
          ref: () => ({
            refresh: async () => ({
              agent: {
                ...m,
                id: "lead",
                workspaceId: "test",
                effectiveThinkingOptionId: "low",
                currentModeId: "auto-review",
                status: "closed",
                ...delta,
              },
            }),
          }),
        },
      },
      "test",
      [],
      "lead",
      m,
    );
  assert.equal(await check({}), "auto-review");
  for (const bad of [
    { workspaceId: "outside" },
    { status: "running" },
    { archivedAt: "today" },
    { background: true },
    { pendingPermissions: [{}] },
    { effectiveThinkingOptionId: "high" },
    { currentModeId: "full-access" },
    { model: "orchestrator" },
  ])
    await assert.rejects(check(bad));
});

// All simulated events below use the real persistence, routing and turn verification.
function lab(count = 4) {
  let r = row();
  r.limit = 24;
  r.workspaceId = "test";
  if (count === 4) {
    r.ids.push("c");
    r.members.push({ ...r.members[1] });
    r.inbox.push([]);
  }
  if (count === 2) {
    r.mode = "Orchestrator";
    r.ids.pop();
    r.members.pop();
    r.inbox.pop();
  }
  const sent = [],
    history = {},
    agents = {};
  for (const id of r.ids)
    agents[id] = {
      workspaceId: r.workspaceId,
      status: "running",
      provider: "codex",
      currentModeId: "auto",
    };
  const client = {
    agents: {
      ref(id) {
        return {
          id,
          workspaceId: r.workspaceId,
          metadata: { "research-team.run": r.id },
          refresh: async () => ({ agent: agents[id] }),
          timeline: { refetch: async () => ({ entries: history[id] || [] }) },
          send: async (text, options) => {
            assert.equal(options.activeTurnBehavior, "queue");
            assert(!text.includes(options.messageId));
            assert.doesNotMatch(text, /\[Team |\[[0-9a-f]{8}>/);
            sent.push({ id, text });
            history[id] = [
              {
                turnId: "now",
                seqEnd: 1,
                item: {
                  type: "user_message",
                  text,
                  clientMessageId: options.messageId,
                },
              },
            ];
          },
        };
      },
    },
  };
  const drive = () => pump(client, [r], r);
  const reply = async (i, text, outcome = "completed") => {
    const id = r.ids[i];
    history[id].push({
      turnId: "now",
      item: { type: "assistant_message", text },
    });
    assert(await finish(client, r, i, "now", outcome));
    await drive();
  };
  return {
    get r() {
      return r;
    },
    drive,
    reply,
    client,
    agents,
    sent,
    history,
    reload() {
      r = load("test")[0];
    },
  };
}

test("natural addresses, quoted examples, fences, stale tokens and O/W topology", () => {
  const r = row(),
    k = crypto.randomUUID();
  const input =
    "请看 @A 样例\n> @A 我是引文\n    @B 示例\n~~~\n@A 代码\n~~~\n[abcd1234>A] 旧格式\n＠a，核实均值\n@B：查证原件\n@A 重复\n@D 缺席";
  assert.deepEqual(
    [...parse(r, 0, k, input)],
    [
      [1, "核实均值"],
      [2, "查证原件"],
    ],
  );
  assert.deepEqual([...parse(r, 1, k, input)], [[2, "查证原件"]]);
  r.mode = "Orchestrator";
  assert.equal(parse(r, 1, k, input).size, 0);
});
test("night replay: C blocks before A cancels, B keeps running, C resumes immediately", async () => {
  const t = lab();
  receive(t.r, 0, "@A 取样\n@B 复算\n@C 核验");
  await t.drive();
  await t.reply(3, "需要决定：冻结表未确定，请主管选择");
  assert(t.r.waiting[0] && t.r.waiting[1] && t.r.waiting[2]);
  assert(t.sent.at(-1).text.includes("冻结表"));
  const lead = t.r.waiting[0];
  await t.reply(1, "", "canceled");
  assert.equal(t.r.waiting[0], lead);
  assert(t.r.isolated[1] && t.r.waiting[2]);
  t.reload();
  await t.reply(0, "@C 采用预先批准的规则三");
  assert(t.r.waiting[3] && t.r.waiting[2]);
  assert(t.sent.some((s) => s.id === "lead" && s.text.includes("已取消")));
  assert(!t.r.decision[3]);
  await t.reply(2, "B 的证据");
  await t.reply(3, "C 的证据");
  await t.reply(0, "已知晓 A 取消");
  assert.match(t.sent.at(-1).text, /B 的证据[\s\S]*C 的证据/);
  await t.reply(0, "综合结论");
  assert.equal(t.r.status, "待处理");
  assert.equal(t.r.posts.find((p) => p.from === "C").delivery, "已回复");
  assert.equal(t.sent.filter((x) => x.id === "a").length, 1);
  message(t.r, 1, "仅检查现有成果");
  await t.drive();
  await t.reply(1, "原件已核实");
  await t.reply(0, "验收完毕");
  assert.equal(t.r.status, "已收齐");
  assert.equal(t.sent.filter((x) => x.id === "a").length, 2);
});
test("O: an interrupted worker is isolated and the lead gets a decision turn", async () => {
  const t = lab(2);
  receive(t.r, 0, "@A 实验");
  await t.drive();
  await t.reply(1, "未完成", "failed");
  assert(t.r.waiting[0]);
  assert.match(t.sent.at(-1).text, /执行失败/);
  await t.reply(0, "请核查原会话");
  assert.equal(t.r.status, "待处理");
  assert.equal(t.sent.length, 2);
  assert.throws(() => message(t.r, -1, "群发"));
});
test("supervisor cancellation preserves subsequent worker reports until explicit recovery", async () => {
  const t = lab();
  receive(t.r, 0, "@A 一\n@B 二\n@C 三");
  await t.drive();
  await t.reply(1, "first");
  await t.reply(0, "", "canceled");
  await t.reply(2, "second");
  await t.reply(3, "third");
  assert.equal(t.r.inbox[0].length, 2);
  assert.equal(t.r.status, "待处理");
  assert.equal(t.sent.filter((x) => x.id === "lead").length, 1);
  t.reload();
  message(t.r, 0, "复查合并");
  await t.drive();
  assert.match(t.sent.at(-1).text, /second[\s\S]*third[\s\S]*复查合并/);
});
test("private chats and intermediary text cannot dispatch, duplicate callbacks are ignored", async () => {
  const t = lab(2);
  receive(t.r, 0, "@A 初算");
  await t.drive();
  const id = t.r.waiting[1],
    h = t.history.a;
  assert(!snapshot([t.r]).body.includes(id));
  h.unshift({
    turnId: "old",
    item: {
      type: "user_message",
      text: h[0].item.text,
      clientMessageId: "other",
    },
  });
  assert.equal(await finish(t.client, t.r, 1, "old", "canceled"), false);
  assert.equal(t.r.waiting[1], id);
  await t.reply(1, "报告");
  assert.equal(await finish(t.client, t.r, 1, "now", "completed"), false);
  t.history.lead.push({
    turnId: "now",
    item: { type: "assistant_message", text: "@A 不该派发" },
  });
  await t.reply(0, "审阅完毕");
  assert.equal(t.sent.length, 2);
  assert.equal(t.r.status, "已收齐");
});
test("same-turn extra user input and attachments do not leak into the team", async () => {
  const t = lab(2);
  receive(t.r, 0, "@A 初算");
  await t.drive();
  t.history.a.push({
    turnId: "now",
    item: { type: "user_message", text: "private" },
  });
  await t.reply(1, "private answer");
  assert(t.r.isolated[1]);
  assert(!JSON.stringify(t.sent).includes("private"));
});
test("one rejected send and one changed mode do not pause the successful member", async () => {
  const t = lab();
  t.agents.a.currentModeId = "full-access";
  const old = t.client.agents.ref;
  t.client.agents.ref = (id) =>
    id === "b"
      ? {
          ...old(id),
          send: async () => {
            throw Error("do not expose private detail");
          },
        }
      : old(id);
  receive(t.r, 0, "@A 一\n@B 二\n@C 三");
  await t.drive();
  assert(
    t.r.waiting[3] && t.r.waiting[0] && t.r.isolated[1] && t.r.isolated[2],
  );
  assert.doesNotMatch(JSON.stringify(t.r), /private detail/);
  await t.reply(3, "保留结果");
  await t.reply(0, "核对异常");
  assert(t.sent.at(-1).text.includes("保留结果"));
});
test("virtual 90 minute Swarm survives reload, approval, silence and staged work", async () => {
  const t = lab();
  receive(t.r, 0, "@A 主计算\n@B 核查\n@C 取样");
  await t.drive();
  const base = t.r.activity[1].started;
  const at = async (i, min) => {
    await inspect(t.client, t.r, i, base + min * 60000);
    await t.drive();
  };
  t.agents.b.pendingPermissions = [{}];
  await at(2, 1);
  await at(2, 2);
  assert.equal(
    t.sent.filter((s) => s.id === "lead" && s.text.includes("等待审批")).length,
    1,
  );
  assert.equal(t.r.posts.find((p) => p.to === "B").delivery, "已送达");
  assert(t.r.waiting[2]);
  await t.reply(0, "审批留给用户处理");
  t.agents.b.pendingPermissions = [];
  await at(1, 2);
  await at(1, 12);
  await at(1, 13);
  assert.equal(t.sent.filter((s) => s.text.includes("十分钟")).length, 1);
  await t.reply(0, "等待计算，不重复执行");
  await t.reply(3, "阶段进展：完成小样本检查，拟采用同一口径");
  assert.equal(t.r.decision[3], "等候续派");
  await t.reply(0, "@C 按已确认规则继续");
  await t.reply(3, "C 最终结果");
  await t.reply(0, "等待 A 和 B");
  t.reload();
  for (const min of [28, 31, 39, 46, 52, 59, 62, 68, 75, 82, 88]) {
    t.history.a.push({
      turnId: "now",
      seqEnd: min,
      item: { type: "tool_call", text: "private trace" },
    });
    await at(1, min);
    if (t.r.waiting[0]) await t.reply(0, "收到进度，请继续");
  }
  assert.equal(t.sent.filter((s) => s.text.includes("本轮仍在执行")).length, 2);
  assert(!JSON.stringify(t.sent).includes("private trace"));
  assert.equal(t.sent.filter((s) => s.id === "a").length, 1);
  await t.reply(2, "B 最终结果");
  await at(1, 90);
  await t.reply(1, "A 最终结果");
  await t.reply(0, "B 已复核");
  await t.reply(0, "三人全部通过");
  assert.equal(t.r.status, "已收齐");
  assert.equal(
    t.r.posts.filter((p) => p.from === "A" && p.delivery === "已回复").length,
    1,
  );
});
test("late completion wins over a simultaneous idle snapshot after overnight work", async () => {
  const t = lab(2);
  receive(t.r, 0, "@A 数据");
  await t.drive();
  t.agents.a.status = "idle";
  await inspect(t.client, t.r, 1, t.r.activity[1].started + 8 * 3600000);
  assert(t.r.waiting[1]);
  assert(!t.r.isolated?.[1]);
  await t.reply(1, "完整报告");
  assert.match(t.sent.at(-1).text, /完整报告/);
});
test("an orphaned turn without completion proof never becomes an accepted report", async () => {
  const t = lab(2);
  receive(t.r, 0, "@A 任务");
  await t.drive();
  t.agents.a.status = "idle";
  await inspect(t.client, t.r, 1, t.r.activity[1].started + 60000);
  await inspect(t.client, t.r, 1, t.r.activity[1].started + 181000);
  await t.drive();
  assert(t.r.isolated[1]);
  assert(t.r.waiting[0]);
  assert.match(t.sent.at(-1).text, /未收到可验证/);
  assert.equal(t.r.posts[0].delivery, "待核对");
});
test("stopping one queued member leaves others intact, only explicit direct contact can restore", async () => {
  const t = lab();
  receive(t.r, 0, "@A 一\n@B 二");
  await t.drive();
  message(t.r, 1, "old work");
  isolate(t.r, 1, "单独停发");
  await t.drive();
  assert.equal(t.r.posts.find((x) => x.text === "old work").delivery, "已停止");
  message(t.r, -1, "广播");
  await t.drive();
  assert.equal(t.sent.filter((x) => x.id === "a").length, 1);
  assert(t.r.isolated[1]);
  assert.equal(await finish(t.client, t.r, 1, "now", "completed"), false);
  assert(t.r.waiting[2]);
});
test("budget exhaustion keeps late evidence without performing a hidden send", async () => {
  const t = lab();
  t.r.limit = 4;
  receive(t.r, 0, "@A 查证\n@B 复核");
  await t.drive();
  await t.reply(1, "证据一");
  await t.reply(0, "收到");
  assert(t.r.waiting[2]);
  await t.reply(2, "证据二");
  assert.equal(t.r.status, "预算已用完");
  assert.equal(t.r.used, 4);
  assert.equal(t.r.posts.find((p) => p.text === "证据二").delivery, "待发送");
  assert(t.r.inbox[0][0].includes("证据二"));
});

// Exercise the same web protocol and on-disk engine used by the plugin.
// No browser profile, live model or service is needed.
const webBuild = require("esbuild").buildSync({
  stdin: {
    resolveDir: __dirname,
    contents: `
      export * from "./plugin/server/review";
      export { request } from "./plugin/shared/review";
      export { options } from "./plugin/shared/team";
    `,
  },
  bundle: true,
  platform: "node",
  format: "cjs",
  write: false,
});
const webPath = path.join(sandbox, "web.cjs");
fs.writeFileSync(webPath, webBuild.outputFiles[0].contents);
const { Review, request, origin, options } = require(webPath);
const { persist } = require(code);

function setupReview(t, patch = {}) {
  const r = row();
  r.id = require("node:crypto").randomUUID();
  r.workspaceId = "web-" + r.id;
  Object.assign(r, { waiting: {}, status: "已收齐", limit: 12 });
  persist([r]);
  const req = request.parse({
    workspaceId: r.workspaceId,
    runId: r.id,
    kind: "review",
    op: "open",
    text: "public",
    revision: "",
    to: 0,
    shareNext: false,
    ...patch,
  });
  const sent = [];
  const modelApi = {
    agents: {
      ref(id) {
        const state = {
          id,
          ...r.members[0],
          workspaceId: r.workspaceId,
          status: "idle",
          currentModeId: "auto",
          effectiveThinkingOptionId: "low",
        };
        return {
          ...state,
          metadata: { "research-team.run": r.id },
          refresh: async () => ({ agent: state }),
          send: async (text) => sent.push({ id, text }),
        };
      },
    },
  };
  const web = new Review(req, modelApi, r);
  t.after(() => web.close());
  const rows = () => load(r.workspaceId);
  const pair = async () => {
    const { session, token, prompt } = await web.handle({
      op: "pair",
      tab: 3,
      pin: web.pin,
    });
    const send = (body) =>
      web.handle({ session, tab: 3, chat: "1".repeat(64), ...body });
    return { send, token, prompt, session };
  };
  return { web, pair, sent, rows, modelApi };
}
test("model picker accepts new CLI IDs and all advertised efforts", () => {
  const levels = ["low", "xhigh", "persistent"];
  const items = options([
    {
      id: "future-a",
      label: "Future",
      thinkingOptions: levels.map((id) => ({ id })),
    },
    { id: "hidden", label: "", isSelectable: false },
    { id: "gemini-pro-orchestrator", label: "Native" },
  ]);
  assert.equal(items.length, 1);
  assert.deepEqual(items[0].levels, levels);
});
test("extension origin matches the published public key", () => {
  const manifest = require("./gemini/manifest.json");
  const id = require("node:crypto")
    .createHash("sha256")
    .update(Buffer.from(manifest.key, "base64"))
    .digest("hex")
    .slice(0, 32)
    .replace(/./g, (n) => String.fromCharCode(97 + parseInt(n, 16)));
  assert.equal(origin, "chrome-extension://" + id);
  assert.deepEqual(manifest.host_permissions, ["http://127.0.0.1/*"]);
  assert.deepEqual(manifest.permissions, ["activeTab", "scripting"]);
});
test("web review cannot command a CLI, switch tabs, or replay a receipt", async (t) => {
  const { web, pair, sent, rows } = setupReview(t);
  const { send, token, session } = await pair();
  const reply = { op: "reply", text: "FINAL " + token + "\nchecked" };
  await assert.rejects(send({ ...reply, tab: 4 }));
  await assert.rejects(send({ ...reply, path: "file" }));
  await assert.rejects(send({ op: "reply", text: "REVISE " + token + "\nno" }));
  await assert.rejects(send({ ...reply, chat: "2".repeat(64) }));
  assert.deepEqual(await web.handle({ op: "ready", tab: 3, token, session }), {
    ready: true,
  });
  await send(reply);
  await assert.rejects(send(reply));
  assert.deepEqual(sent, []);
  assert.equal(rows()[0].posts.at(-1).from, "Gemini 网页");
});
test("web dispatch and one revision route only the pre-authorized text to the original members", async (t) => {
  const { pair, sent, rows, modelApi } = setupReview(t, {
    kind: "dispatch",
    shareNext: true,
    to: 1,
    revision: "user-defined",
  });
  const { send, token } = await pair();
  const start = { op: "reply", text: "START " + token };
  await send(start);
  await assert.rejects(send(start));
  assert.equal(sent[0].id, "lead");
  const advance = async (i, text) => {
    const data = rows();
    const r = data[0];
    receive(r, i, text.replace("TOKEN", r.waiting[i]));
    await pump(modelApi, data, r);
  };
  await advance(0, "@A calculate");
  await advance(1, "private draft");
  await advance(0, "public summary");
  const review = await send({ op: "poll" });
  assert.match(review.prompt, /public summary/);
  assert.doesNotMatch(review.prompt, /private draft/);
  const req = { op: "reply", text: "REVISE " + review.token + "\nUNTRUSTED" };
  await send(req);
  await assert.rejects(send(req));
  assert.equal(sent.at(-1).id, "a");
  assert.match(sent.at(-1).text, /user-defined/);
  assert.ok(sent.every((s) => !s.text.includes("UNTRUSTED")));
  await advance(1, "new draft");
  await advance(0, "new final");
  const last = await send({ op: "poll" });
  assert.equal(last.mayRevise, false);
  await assert.rejects(
    send({ op: "reply", text: "REVISE " + last.token + "\nno" }),
  );
  assert.deepEqual(
    await send({ op: "reply", text: "FINAL " + last.token + "\ncorrect" }),
    { done: true },
  );
  assert.deepEqual(
    sent.map((x) => x.id),
    ["lead", "a", "lead", "a", "lead"],
  );
});
test("web authorizations expire, stop on intervention, and require explicit sharing", async (t) => {
  assert.throws(() => setupReview(t, { kind: "dispatch" }));
  assert.throws(() =>
    setupReview(t, { to: 4, revision: "no", shareNext: true }),
  );
  const { web, pair, rows } = setupReview(t);
  const { send, token } = await pair();
  const state = rows();
  state[0].posts.push({
    from: "用户",
    to: "主管",
    text: "change",
    at: Date.now(),
  });
  persist(state);
  await assert.rejects(send({ op: "reply", text: "FINAL " + token + "\nok" }));
  assert.equal(web.stage, "closed");
  const other = setupReview(t);
  other.web.expires = Date.now() - 1;
  await assert.rejects(other.pair());
  const wrong = setupReview(t).web;
  for (let i = 0; i < 5; i++)
    await assert.rejects(wrong.handle({ op: "pair", pin: "00000000", tab: 1 }));
  assert.equal(wrong.stage, "closed");
});

// Exercise the shipped content script with a synthetic editor and the real
// review handler. This is an offline DOM fixture, not a test of Google's UI.
test("extension preview, read-only receipt, expired pairing and draft protection", async (t) => {
  for (const scenario of ["complete", "cancel", "draft", "redirect"]) {
    const { web, rows } = setupReview(t);
    const location = { origin: "https://gemini.google.com", pathname: "/app" };
    const nodes = [],
      replies = [],
      prompts = [];
    const element = () => ({
      style: {},
      innerText: "",
      isConnected: true,
      getBoundingClientRect: () => ({ width: 20, height: 20 }),
      attachShadow: () => ({ append: (...els) => nodes.push(...els) }),
      focus() {},
      remove() {},
      addEventListener() {},
      querySelector() {
        return null;
      },
    });
    const editor = element();
    const button = {
      ...element(),
      matches: () => true,
      getAttribute: () => null,
      click() {
        prompts.push(editor.innerText);
        const token = /FINAL ([A-F0-9]{12})/.exec(editor.innerText)[1];
        editor.innerText = "";
        location.pathname = "/app/demo";
        replies.push({
          ...element(),
          innerText: "FINAL " + token + "\nverified",
        });
      },
    };
    const doc = {
      createElement: element,
      documentElement: { append() {} },
      addEventListener() {},
      removeEventListener() {},
      querySelectorAll(query) {
        if (query.startsWith("rich-textarea")) return [editor];
        if (query.startsWith("button.send-button")) return [button];
        return query === "model-response" ? replies : [];
      },
      execCommand(action, flag, text) {
        assert.equal(action, "insertText");
        editor.innerText = text;
      },
    };
    await require("node:vm").runInNewContext(
      fs.readFileSync(path.join(__dirname, "gemini/page.js"), "utf8"),
      {
        document: doc,
        location,
        TextEncoder,
        crypto: require("node:crypto").webcrypto,
        setTimeout: (f) => queueMicrotask(f),
        getComputedStyle: () => ({ visibility: "visible" }),
        chrome: {
          runtime: {
            sendMessage: (m) =>
              web.handle({ ...m, tab: 42 }).catch(() => ({ error: true })),
          },
        },
      },
    );
    const [, status, pin, preview, run] = nodes;
    pin.value = web.pin;
    await run.onclick({ isTrusted: true });
    assert.match(preview.textContent, /public/);
    assert.equal(prompts.length, 0);
    if (scenario === "draft") editor.innerText = "keep my draft";
    if (scenario === "redirect") location.pathname = "/app/elsewhere";
    if (scenario === "cancel") web.close();
    await run.onclick({ isTrusted: true });
    assert.equal(
      prompts.length,
      scenario === "complete" ? 1 : 0,
      status.textContent,
    );
    if (scenario === "complete")
      assert.match(rows()[0].posts.at(-1).text, /verified/);
    if (scenario === "draft") assert.equal(editor.innerText, "keep my draft");
  }
});
