// No global installation. All child processes inherit only the current session.
const fs = require("node:fs"),
  path = require("node:path"),
  cp = require("node:child_process"),
  net = require("node:net");
const { pathToFileURL } = require("node:url");
const root = __dirname,
  at = (...x) => path.join(root, ...x),
  args = process.argv.slice(2);
const has = (x) => args.includes(x);
const uiStop = has("--stop-ui"),
  stopping = uiStop || has("--stop");
const { popup, checkSafe, checkTarget } = require("./stop.cjs");
const read = (f) =>
  JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, ""));
const save = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".new-" + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  fs.renameSync(tmp, file);
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const plugin = at("plugin"),
  node = at("node_modules", "node-win-x64", "bin", "node.exe");
const cli = at("node_modules", "@getpaseo", "cli", "bin", "paseo");
function bootstrap() {
  if (
    process.platform !== "win32" ||
    process.arch !== "x64" ||
    Number(process.versions.node.split(".")[0]) < 22
  )
    throw Error("需要 Windows x64 和 Node.js 22 或更高版本，推荐 Node 24。");
  if (path.resolve(process.execPath).toLowerCase() === node.toLowerCase())
    return false;
  const required = read(at("package.json")).dependencies;
  if (
    !fs.existsSync(node) ||
    !fs.existsSync(cli) ||
    Object.entries(required).some(([k, v]) => {
      const f = at("node_modules", k, "package.json");
      return !fs.existsSync(f) || read(f).version !== v;
    })
  ) {
    if (stopping) throw Error("缺少工作台依赖，请检查安装目录。");
    console.log("首次安装固定版本的依赖，请保留此窗口…");
    const npm = cp.spawnSync(
      "cmd.exe",
      [
        "/d",
        "/c",
        "npm.cmd ci --ignore-scripts --no-audit --no-fund --prefer-offline",
      ],
      { cwd: root, stdio: "inherit", windowsHide: true },
    );
    if (npm.status !== 0)
      throw Error(
        "依赖安装失败，请检查 npm 和网络。修复后再次运行 Start.cmd。",
      );
  }
  const child = cp.spawn(node, [__filename, ...args], {
    cwd: root,
    stdio: "inherit",
    windowsHide: true,
  });
  child.on("error", (e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
  child.on("exit", (code, signal) => {
    process.exitCode = code ?? (signal ? "1" : 0);
  });
  return true;
}
// Resolve the currently installed package on every boot. Never keep a versioned
// WindowsApps path after a desktop upgrade or execute paths from a workspace.
function desktopCodex() {
  const shell = path.join(
    process.env.SystemRoot,
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
  const result = cp.spawnSync(
    shell,
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "(Get-AppxPackage -Name OpenAI.Codex | Where-Object { $_.PackageFamilyName -eq 'OpenAI.Codex_2p2nqsd0c76g0' } | Select-Object -First 1).InstallLocation",
    ],
    { encoding: "utf8", windowsHide: true, timeout: 10000 },
  );
  const base = result.stdout?.trim();
  if (
    !base ||
    !path.isAbsolute(base) ||
    !/^OpenAI\.Codex_[\d.]+_x64__2p2nqsd0c76g0$/i.test(path.basename(base))
  )
    throw Error(
      "找不到 Codex 桌面安装包。请确认安装，或在 settings.local.json 指定 codex.exe 路径。",
    );
  return path.join(base, "app", "resources", "codex.exe");
}
function command(name, manual) {
  if (name === "codex" && manual === "desktop") manual = desktopCodex();
  if (manual === false) return null;
  if (manual !== undefined) {
    if (
      typeof manual !== "string" ||
      !path.isAbsolute(manual) ||
      !fs.existsSync(manual) ||
      !fs.statSync(manual).isFile()
    )
      throw Error(name + " 路径失效，请更新 settings.local.json。");
    return manual;
  }
  for (const dir of process.env.PATH.split(";")) {
    const d = dir.trim().replace(/^"|"$/g, "");
    if (!path.isAbsolute(d) || d.startsWith("\\\\")) continue;
    for (const ext of [".exe", ".cmd"]) {
      const file = path.join(d, name + ext);
      if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
    }
  }
  return null;
}
function listening(port) {
  return new Promise((res) => {
    const s = net.createConnection({ port, host: "127.0.0.1" });
    const end = (x) => {
      s.destroy();
      res(x);
    };
    s.on("connect", () => end(true));
    s.on("error", () => end(false));
    s.setTimeout(1200, () => end(true));
  });
}
function browser(url) {
  if (!has("--no-browser"))
    cp.spawn("rundll32.exe", ["url.dll,FileProtocolHandler", url], {
      windowsHide: true,
      stdio: "ignore",
      detached: true,
    }).unref();
}
async function ask() {
  const line = require("node:readline/promises").createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    return /^y(es)?$/i.test(
      (
        await line.question(
          "插件以当前用户权限运行，可读工作目录与本地会话索引。仅在信任此仓库时输入 Y 启用，其他键退出。 [y/N] ",
        )
      ).trim(),
    );
  } finally {
    line.close();
  }
}
async function main() {
  if (bootstrap()) return;
  if (
    args.some(
      (a) =>
        ![
          "--no-browser",
          "--check",
          "--models",
          "--stop",
          "--stop-ui",
          "--accept-plugin",
        ].includes(a),
    )
  )
    throw Error("不支持的参数。请看 README.md。");
  const file = at("settings.local.json");
  const opt = fs.existsSync(file) ? read(file) : {};
  const home =
    opt.home ??
    path.join(process.env.LOCALAPPDATA, "PaseoResearchTeam", "home");
  if (!path.isAbsolute(home) || home.startsWith("\\\\"))
    throw Error("home 必须是本机绝对路径。");
  const cfg = path.join(home, "config.json"),
    port = opt.port ?? 17673;
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw Error("端口范围 1024–65535。");
  const listen = "127.0.0.1:" + port,
    url = "http://" + listen + "/";
  const lock = path.join(home, "paseo.pid");
  if (stopping) checkTarget(home, listen, process.env);
  if (opt.tailnet === true && port === 37674)
    throw Error("37674 留给私网入口，请另选工作台端口。");
  const env = process.env;
  for (const key of Object.keys(env))
    if (
      /^(PASEO_|CODEX_)/i.test(key) ||
      /^(OPENAI_API_KEY|OPENAI_BASE_URL|ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|ANTHROPIC_BASE_URL|GEMINI_API_KEY|GOOGLE_API_KEY|GOOGLE_GENAI_USE_VERTEXAI|GOOGLE_CLOUD_PROJECT|GOOGLE_CLOUD_LOCATION|GOOGLE_APPLICATION_CREDENTIALS)$/i.test(
        key,
      )
    )
      delete env[key];
  Object.assign(env, {
    PASEO_HOME: home,
    PASEO_LISTEN: listen,
    PASEO_RELAY_ENABLED: "false",
    DO_NOT_TRACK: "1",
    PASEO_TELEMETRY_DISABLED: "1",
  });
  const config = fs.existsSync(cfg) ? read(cfg) : null;
  const idFile = path.join(home, "server-id");
  const { DaemonClient } = await import(
    pathToFileURL(
      at("node_modules", "@getpaseo", "client", "dist", "daemon-client.js"),
    ).href
  );
  async function connect() {
    if (!fs.existsSync(idFile)) throw Error("找不到本机主机 ID");
    const c = new DaemonClient({
      url: "ws://" + listen + "/ws",
      clientType: "cli",
      clientId: "research-team-launch-" + require("node:crypto").randomUUID(),
      reconnect: { enabled: false },
    });
    try {
      await c.connect();
      if (
        c.getLastServerInfoMessage()?.serverId !==
        fs.readFileSync(idFile, "utf8").trim()
      )
        throw Error("端口属于另一个工作台，请修改 port");
      const p = (await c.listPlugins()).find((p) => p.id === "research-team");
      if (!p || p.status !== "running" || path.resolve(p.path) !== plugin)
        throw Error("本目录插件未运行，请检查配置和插件日志");
      return c;
    } catch (e) {
      await c.close();
      throw e;
    }
  }
  console.log("工作台数据", home);
  if (await listening(port)) {
    if (
      !config ||
      config.daemon?.listen !== listen ||
      config.daemon.relay?.enabled !== false
    )
      throw Error("端口已被占用，请在 settings.local.json 另设 port。");
    const owner = stopping ? read(lock).pid : undefined;
    if (
      uiStop &&
      !popup(
        "确定停止 Paseo（" +
          listen +
          "）吗？\n\n此工作台的所有页面都会断开。其他工作台不受影响。会话历史保留，分支不会合并。\n\n如非本人操作，请选“否”。60 秒后自动取消。",
        "confirm",
      )
    )
      return;
    const c = await connect();
    try {
      console.log("工作台已运行", url);
      if (stopping) {
        await checkSafe(c, home);
        await c.close();
        if (!Number.isInteger(owner) || owner <= 0 || read(lock).pid !== owner)
          throw Error("工作台进程已变化，请重新检查。");
        const stopped = cp.spawnSync(node, [cli, "daemon", "stop"], {
          cwd: home,
          env,
          stdio: "inherit",
          windowsHide: true,
        });
        if (stopped.status !== 0)
          throw Error("未能确认停止，请查看工作台日志。");
        for (
          let i = 0;
          i < 50 && (fs.existsSync(lock) || (await listening(port)));
          i++
        )
          await pause(200);
        if (fs.existsSync(lock) || (await listening(port)))
          throw Error("尚未确认后台退出，请稍后再查看状态。");
        if (uiStop) popup("Paseo（" + listen + "）已停止。历史会话已保留。");
      } else if (has("--models")) {
        const output = at("MODELS.local.md");
        const result = await require("./catalog.cjs").updateCatalog(c, output);
        console.log(output, result);
      } else if (!has("--check")) browser(url);
    } finally {
      await c.close();
    }
    return;
  }
  if (stopping) {
    if (fs.existsSync(lock))
      throw Error("工作台端口未连接，但仍有进程记录。请稍后重试。");
    if (uiStop) popup("Paseo 当前未运行，无需再次停止。");
    console.log("工作台未运行。");
    return;
  }
  if (has("--models")) throw Error("先打开 Start.cmd，保持窗口运行。");
  if (
    config &&
    (config.daemon?.listen !== listen ||
      config.daemon?.relay?.enabled !== false ||
      !config.plugins?.["research-team"] ||
      Object.keys(config.plugins).length !== 1)
  )
    throw Error(
      "数据目录不是匹配的独立团队工作台。请核对 home 和 port，未覆盖。",
    );
  const paths = {
    codex: command("codex", opt.codex),
    claude: command("claude", opt.claude),
    antigravity: command("agy", opt.agy),
  };
  for (const [k, v] of Object.entries(paths)) console.log(k, v || "未启用");
  if (!Object.values(paths).some(Boolean))
    throw Error(
      "没有找到 CLI，请安装并登录至少一种，或设置 settings.local.json。",
    );
  const desktop = path.join(home, "research-team", "desktop", "enabled.json");
  if (opt.desktop === true && !paths.antigravity)
    throw Error("桌面接续需要 agy.exe");
  const data = config ?? {
    daemon: { listen, relay: { enabled: false }, tools: { enabled: false } },
    agents: { providers: {} },
    features: {
      dictation: { enabled: false },
      voiceMode: { enabled: false },
      webUi: { enabled: true },
    },
    plugins: {},
  };
  if (
    config &&
    (!config.pluginsEnabled || config.plugins["research-team"].enabled !== true)
  )
    throw Error("该插件已停用，启动器不会自动重新授权。");
  const change = data.plugins["research-team"]?.path !== plugin;
  data.pluginsEnabled = true;
  data.plugins["research-team"] = {
    source: "directory",
    path: plugin,
    enabled: true,
  };
  for (const [k, v] of Object.entries(paths)) {
    const old = data.agents.providers[k] ?? {};
    data.agents.providers[k] = v
      ? {
          ...old,
          enabled: true,
          command: k === "antigravity" ? [v, "acp"] : [v],
        }
      : { ...old, enabled: false };
  }
  for (const k of ["copilot", "opencode", "pi"])
    data.agents.providers[k] = { enabled: false };
  if (has("--check")) {
    console.log("路径检查通过，工作台未启动。");
    return;
  }
  if ((change || !config) && !has("--accept-plugin") && !(await ask())) return;
  if (config && change)
    fs.copyFileSync(
      cfg,
      cfg + ".backup-" + Date.now(),
      fs.constants.COPYFILE_EXCL,
    );
  save(cfg, data);
  if (opt.desktop === true) save(desktop, { enabled: true, only: "confirmed" });
  else if (fs.existsSync(desktop)) save(desktop, { enabled: false });
  let remote;
  if (opt.tailnet === true) {
    try {
      remote = require("./tailnet.cjs").target();
      env.PASEO_HOSTNAMES = remote.dns;
    } catch (err) {
      console.error("私网入口未启动，本机仍可用。", err.message);
    }
  }
  console.log(
    "正在启动",
    url,
    "。结束时请在团队协作面板点“停止 Paseo”，或双击 Stop.cmd。",
  );
  const child = cp.spawn(node, [cli, "daemon", "run"], {
    cwd: home,
    env,
    stdio: ["ignore", "ignore", "pipe"],
    windowsHide: true,
  });
  let exited = false,
    tail = "",
    gate;
  child.stderr.on("data", (d) => {
    tail = (tail + d).slice(-800);
  });
  child.once("exit", (code) => {
    exited = true;
    gate?.close();
    if (code) {
      console.error("服务结束", code, tail);
      process.exitCode = 1;
    }
  });
  process.once("SIGINT", () => {
    if (!exited) child.kill();
  });
  let last;
  for (let i = 0; i < 180 && !exited; i++) {
    await pause(500);
    if (!(await listening(port))) continue;
    try {
      const c = await connect();
      await c.close();
      if (remote && !exited) {
        try {
          gate = await require("./tailnet.cjs").start(port, remote);
          if (exited) gate.close();
        } catch (err) {
          console.error("私网入口未启动，本机仍可用。", err.message);
        }
      }
      console.log("团队协作已就绪", url, "。请保留此窗口。");
      browser(url);
      return;
    } catch (e) {
      last = e;
    }
  }
  if (!exited) child.kill();
  throw Error(
    (last?.message ?? "启动失败") + "，请检查 " + path.join(home, "daemon.log"),
  );
}
main().catch((e) => {
  console.error(e.message);
  if (uiStop) {
    try {
      popup("未能确认停止 Paseo。\n\n" + e.message, "error");
    } catch {}
  }
  process.exitCode = 1;
});
