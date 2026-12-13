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
test("tailnet: exact owner, host, origin and WebSocket endpoint", () => {
  const host = "example.ts.net:17674", owner = "test@example.org";
  const req = (patch, ws = false, url = ws ? "/ws" : "/", method = "GET") =>
    allowed({ url, method, headers: { host, "tailscale-user-login": owner,
      upgrade: "websocket", origin: "http://" + host, ...patch } }, host, owner, ws);
  assert.ok(req({}, true));
  assert.ok(req({ origin: undefined }));
  for (const patch of [{ host: "external.invalid" }, { origin: "null" },
    { origin: "http://external.invalid" }, { "sec-fetch-site": "cross-site" },
    { "tailscale-user-login": "other" }, { "tailscale-user-login": undefined }]) {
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
  const backend = http.createServer((req, res) => res.end(JSON.stringify(req.headers)));
  await listen(backend);
  t.after(() => backend.close());
  const host = "example.ts.net:17674", owner = "test@example.org";
  const gate = gateway(backend.address().port, host, owner);
  await listen(gate.server);
  t.after(() => gate.close());
  const get = (headers) => new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port: gate.server.address().port, headers: { host, ...headers } },
      (response) => {
        let data = "";
        response.on("data", (chunk) => data += chunk);
        response.on("end", () => resolve([response.statusCode, data]));
      }).on("error", reject);
  });
  assert.equal((await get({}))[0], 403);
  const [code, json] = await get({ "tailscale-user-login": owner, origin: "http://" + host });
  assert.equal(code, 200);
  const h = JSON.parse(json);
  assert.equal(h["tailscale-user-login"], undefined);
  assert.equal(h.host, host);
  assert.equal(h.origin, "http://" + host);
});
after(() => fs.rmSync(sandbox, { recursive: true, force: true }));
const build = require("esbuild").buildSync({
  entryPoints: [path.resolve(__dirname, "plugin/server/engine.ts")],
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
test("partial results wait for siblings and a busy member gets the next message", async () => {
  let r = start();
  await pump(api, [r], r);
  assert.equal(r.used, 3);
  message(r, 1, "correction");
  await pump(api, [r], r);
  assert.equal(r.used, 3);
  receive(r, 1, "first");
  await pump(api, [r], r);
  assert.equal(r.used, 4);
  receive(r, 2, "second");
  await pump(api, [r], r);
  assert(!r.waiting[0]);
  receive(r, 1, "third");
  await pump(api, [r], r);
  assert(r.waiting[0]);
  assert.equal(r.used, 5);
  assert.equal(load("test")[0].used, 5);
  assert.deepEqual(load("unrelated"), []);
});
test("budget, manual pause and wrong workspace block sends", async () => {
  let r = start();
  r.limit = 2;
  await pump(api, [r], r);
  assert.equal(r.status, "已暂停");
  assert.equal(r.used, 1);
  r = start();
  pause(r, "pause");
  await pump(api, [r], r);
  assert.equal(r.used, 1);
  assert.deepEqual(r.waiting, {});
  r = start();
  r.workspaceId = "other";
  await pump(api, [r], r);
  assert.equal(r.status, "已暂停");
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
    if (!sent) assert.equal(r.status, "已暂停");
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
