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
  await advance(0, "[TOKEN>A] calculate");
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
