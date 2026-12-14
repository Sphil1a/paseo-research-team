// The browser can request a prompt, never supply an answer or a command.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

function popup(text, kind = "info", run = spawnSync) {
  const shell = path.join(
    process.env.SystemRoot,
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
  const confirm = kind === "confirm";
  const secs = confirm ? 60 : kind === "error" ? 15 : 8;
  // MB_SYSTEMMODAL, warning, yes/no, default No. Only IDYES permits a stop.
  const flags = confirm ? 0x1134 : kind === "error" ? 0x1030 : 0x1040;
  const result = run(
    shell,
    [
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-WindowStyle",
      "Hidden",
      "-Command",
      "$ErrorActionPreference='Stop'; $s=New-Object -ComObject WScript.Shell; $answer=$s.Popup($env:RESEARCH_PROMPT," +
        secs +
        ",'Paseo Research Team'," +
        flags +
        "); [Console]::WriteLine([int]$answer); exit 0",
    ],
    {
      env: { ...process.env, RESEARCH_PROMPT: text },
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf8",
      timeout: (secs + 8) * 1000,
    },
  );
  const answer = result.stdout?.trim();
  if (
    result.error ||
    result.status !== 0 ||
    (confirm && !["6", "7", "-1"].includes(answer))
  )
    throw Error("无法打开 Windows 确认窗口，未执行停止。");
  return confirm && answer === "6";
}
function checkTarget(home, listen, env) {
  if (
    (env.RESEARCH_STOP_HOME || env.RESEARCH_STOP_LISTEN) &&
    (env.RESEARCH_STOP_HOME !== home || env.RESEARCH_STOP_LISTEN !== listen)
  )
    throw Error("启动配置已变化。请检查工作台地址，未执行停止。");
}
function checkTeams(home) {
  const dir = path.join(home, "research-team");
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir)) {
    if (!/^[0-9a-f]{64}\.json$/.test(f)) continue;
    const teams = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    if (
      teams.some(
        (r) => !["已暂停", "已收齐", "待处理", "预算已用完"].includes(r.status),
      )
    )
      throw Error(
        "仍有团队正在协作。请在“团队协作”中等它结束或先暂停，再停止 Paseo。",
      );
  }
}
function checkAgent({ agent: a }) {
  if (
    !["idle", "closed", "error"].includes(a.status) ||
    a.activeTurn ||
    a.nextTurnPending ||
    a.pendingPermissions?.length ||
    a.waitingOn > 0 ||
    (a.backgroundWork?.runningCount ?? a.backgroundWork?.count ?? 0) > 0
  )
    throw Error(
      "仍有会话在执行、等待回报或待审批。请先在工作台处理，稍后再停止。",
    );
}
async function checkAgents(client, previous) {
  const seen = new Set();
  const ids = new Set();
  let cursor;
  do {
    const { entries, pageInfo } = await client.fetchAgents({
      includeBackground: true,
      page: { limit: 100, cursor },
    });
    entries.forEach(checkAgent);
    for (const { agent } of entries) {
      if (
        !agent.id ||
        ids.has(agent.id) ||
        (previous && !previous.has(agent.id))
      )
        throw Error("检查期间会话列表已改变，请核对后重试。");
      ids.add(agent.id);
    }
    if (!previous)
      for (let i = 0; i < entries.length; i += 8)
        await Promise.all(
          entries.slice(i, i + 8).map(async ({ agent }) => {
            const queue = await client.listAgentQueue(agent.id);
            if (queue.items.length)
              throw Error("还有排队等待发送的消息，请先处理队列。");
          }),
        );
    if (!pageInfo.hasMore) break;
    cursor = pageInfo.nextCursor;
    if (!cursor || seen.has(cursor))
      throw Error("无法核对全部会话，请稍后重试。");
    seen.add(cursor);
  } while (cursor);
  if (previous && ids.size !== previous.size)
    throw Error("检查期间会话列表已改变，请核对后重试。");
  return ids;
}
async function checkSafe(client, home) {
  checkTeams(home);
  const ids = await checkAgents(client);
  const result = await client.invokePluginRpc(
    "research-team",
    "team.stop-check",
    {},
  );
  if (result?.paired !== false)
    throw Error("请先结束 Gemini 网页配对，再停止工作台。");
  // Checking queues may take several seconds. Re-read turn state just before returning.
  await checkAgents(client, ids);
  checkTeams(home);
}
module.exports = { popup, checkSafe, checkTarget };
