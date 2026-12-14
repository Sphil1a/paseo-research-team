import { homedir } from "node:os";
import { readFileSync, existsSync, statSync, realpathSync } from "node:fs";
import { join, resolve, normalize, isAbsolute } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { NativeRow, Result } from "../shared/native";
import type { Provider } from "../shared/team";
import {
  allowOriginal,
  desktopAllowed,
  desktopEnabled,
  desktopId,
} from "./desktop";
import { writerInUse, writerWarning } from "./codex-writer";

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const clean = (s: string) => normalize(s.replace(/^\\\\\?\\/, ""));
const local = (s: string) => /^[a-z]:[\\/]/i.test(s);
const same = (a: string, b: string) =>
  !!a && !!b && clean(a).toLowerCase() === clean(b).toLowerCase();
const title = (s?: string) =>
  s?.trim().replace(/\s+/g, " ").slice(0, 110) || "未命名对话";
const key = (p: string, id: string) => p + "/" + id;
const agyHandle = (id: string) =>
  "plugin:" + JSON.stringify({ version: 1, data: { sessionId: id } });
function readIndex(
  path: string,
  sql: string,
  warnings: string[],
  source: string,
  params: string[] = [],
) {
  // Index-only access. Never copy SQLite files or write to native stores.
  const { DatabaseSync } = createRequire(path)("node:sqlite");
  let db;
  try {
    db = new DatabaseSync(path, { readOnly: true });
  } catch {
    db = new DatabaseSync(pathToFileURL(path).href + "?mode=ro&immutable=1", {
      readOnly: true,
    });
    if (existsSync(path + "-wal") && statSync(path + "-wal").size)
      warnings.push(source + " 正在使用索引，可能缺少最新记录。");
  }
  try {
    return db.prepare(sql).all(...params) as Record<string, string>[];
  } finally {
    db.close();
  }
}
function agyDirectory(raw: string) {
  try {
    const uris = JSON.parse(raw);
    if (uris.length !== 1 || !/^file:\/\/\/[A-Z](?::|%3A)\//i.test(uris[0]))
      return "";
    return clean(fileURLToPath(uris[0]));
  } catch {
    return "";
  }
}
async function collect(
  c: DaemonClient,
  dir: string,
  providers: Record<string, { enabled?: boolean }>,
): Promise<Result> {
  const rows: NativeRow[] = [],
    warnings: string[] = [],
    seen = new Set<string>();
  const known = new Map<string, { agent: string; workspace: string }>();
  let cursor: string | undefined;
  do {
    const page = await c.fetchAgents({
      includeBackground: false,
      page: { limit: 100, cursor },
    });
    for (const { agent: a } of page.entries) {
      let sid = a.persistence?.sessionId;
      if (!sid || a.archivedAt || !a.workspaceId) continue;
      if (
        (a.provider === "antigravity" || a.provider === desktopId) &&
        sid.startsWith("plugin:")
      ) {
        try {
          const data = JSON.parse(sid.slice(7)).data;
          sid = data.sessionId ?? data.conversationId;
        } catch {
          continue;
        }
      }
      if (sid)
        known.set(
          key(a.provider === desktopId ? "antigravity" : a.provider, sid),
          { agent: a.id, workspace: a.workspaceId },
        );
    }
    if (
      !page.pageInfo.hasMore ||
      !page.pageInfo.nextCursor ||
      page.pageInfo.nextCursor === cursor
    )
      break;
    cursor = page.pageInfo.nextCursor;
  } while (cursor);
  function add(row: Omit<NativeRow, "here">) {
    const k = key(row.provider, row.id);
    if (!uuid.test(row.id) || seen.has(k)) return;
    seen.add(k);
    if (!local(row.cwd)) row.blocked ||= "无唯一的本地项目目录";
    else if (!existsSync(row.cwd)) row.blocked ||= "原目录不可用";
    rows.push({ ...row, here: same(dir, row.cwd), ...known.get(k) });
  }
  if (
    providers.codex?.enabled !== false &&
    existsSync(join(homedir(), ".codex", "state_5.sqlite"))
  )
    try {
      const records = readIndex(
        join(homedir(), ".codex", "state_5.sqlite"),
        "SELECT id,rollout_path,cwd,title,source,model,reasoning_effort,updated_at FROM threads WHERE archived=0 AND source IN ('vscode','cli','exec','appServer','app_server') AND length(first_user_message)>0",
        warnings,
        "Codex",
      );
      for (const r of records) {
        const file = clean(r.rollout_path);
        const compressed =
          local(file) && !existsSync(file) && existsSync(file + ".zst");
        add({
          id: r.id,
          provider: "codex",
          origin: r.source === "vscode" ? "Codex 桌面 / IDE" : "Codex CLI",
          cwd: clean(r.cwd),
          title: title(r.title),
          updated: new Date(Number(r.updated_at) * 1000).toISOString(),
          model: r.model || "",
          effort: r.reasoning_effort || "",
          note: compressed ? "压缩历史，恢复取决于本机 Codex" : undefined,
          blocked:
            !local(file) || (!compressed && !existsSync(file))
              ? "本地记录不可用"
              : known.has(key("codex", r.id))
                ? undefined
                : writerWarning(r.id),
        });
      }
    } catch {
      warnings.push("Codex 本地索引读取失败");
    }
  if (providers.claude?.enabled !== false)
    try {
      const res = await c.fetchRecentProviderSessions({
        providers: ["claude"],
        limit: 200,
      });
      for (const r of res.entries)
        add({
          provider: "claude",
          id: r.providerHandleId,
          origin: "Claude Code",
          cwd: clean(r.cwd),
          title: title(r.title ?? r.firstPromptPreview ?? ""),
          updated: r.lastActivityAt,
          model: "",
          effort: "",
        });
      if (res.entries.length === 200)
        warnings.push("Claude Code 显示最近 200 条未接入记录");
      if (res.providerErrors?.length)
        warnings.push("Claude Code 列表可能不完整");
    } catch {
      warnings.push("Claude Code 历史接口不可用");
    }
  for (const folder of ["antigravity-cli", "antigravity"]) {
    if (
      providers.antigravity?.enabled === false ||
      (folder === "antigravity" && !desktopEnabled())
    )
      continue;
    const desktop = folder === "antigravity",
      origin = desktop ? "Antigravity 桌面" : "Antigravity CLI";
    try {
      const base = join(homedir(), ".gemini", folder);
      if (!existsSync(join(base, "conversation_summaries.db"))) continue;
      const entries = readIndex(
        join(base, "conversation_summaries.db"),
        "SELECT conversation_id AS id,coalesce(nullif(title,''),substr(preview,1,100)) AS title,workspace_uris,last_modified_time,status,not_fully_idle,killed FROM conversation_summaries WHERE coalesce(parent_conversation_id,'')='' AND step_count>0 AND NOT EXISTS (SELECT 1 FROM conversations_fts f WHERE f.conversation_id=conversation_summaries.conversation_id AND f.archived=1)",
        warnings,
        origin,
      );
      for (const r of entries) {
        if (
          !uuid.test(r.id) ||
          !existsSync(join(base, "conversations", r.id + ".db"))
        )
          continue;
        const cwd = agyDirectory(r.workspace_uris);
        add({
          id: r.id,
          provider: "antigravity",
          origin,
          cwd,
          title: title(r.title),
          updated: r.last_modified_time.replace(" ", "T"),
          model: "",
          effort: "",
          blocked:
            desktop && !desktopAllowed(r.id)
              ? "桌面历史 · 仅索引"
              : Number(r.not_fully_idle) ||
                  r.status !== "CASCADE_RUN_STATUS_IDLE" ||
                  Number(r.killed)
                ? "会话未正常结束"
                : undefined,
        });
      }
    } catch {
      warnings.push(origin + " 索引不可用");
    }
  }
  return {
    rows: rows.sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated)),
    warnings,
  };
}
type Request = {
  workspaceId: string;
  join?: { id: string; provider: Provider; stamp: string };
};
async function attach(c: DaemonClient, row: NativeRow, workspaceId: string) {
  if (
    row.blocked ||
    !local(row.cwd) ||
    !statSync(row.cwd).isDirectory() ||
    !local(realpathSync(row.cwd))
  )
    throw Error(row.blocked || "请检查原目录");
  const p = row.origin === "Antigravity 桌面" ? desktopId : row.provider;
  if (p === desktopId) allowOriginal(row.id, row.cwd);
  const providerHandleId =
    row.provider === "antigravity" ? agyHandle(row.id) : row.id;
  const first = await c
    .importAgent({
      providerId: p,
      providerHandleId,
      cwd: row.cwd,
      ...(row.here ? { workspaceId } : {}),
    })
    .catch((error: unknown) => {
      if (p === "codex" && /already has an active writer/i.test(String(error)))
        throw Error(writerInUse);
      throw error;
    });
  const id = first.id;
  const check = async () => {
    const h = await c.fetchAgentTimeline(id, {
      direction: "tail",
      limit: 80,
      wholeTurns: true,
    });
    const a = h.agent;
    if (
      !a ||
      a.provider !== p ||
      a.persistence?.sessionId !== providerHandleId ||
      !same(a.cwd, row.cwd) ||
      !a.workspaceId ||
      !h.entries.some((e) => e.item.type === "user_message")
    )
      throw Error("原 ID、目录或历史未通过核对，请在原会话检查，未发送消息");
    return a;
  };
  const target = p === "codex" ? "auto" : "default";
  if (p === "antigravity" || first.currentModeId === "full-access")
    await c.setAgentMode(id, target);
  const a = await check();
  if (p === "antigravity" || (p === "claude" && !a.model)) {
    await c.setAgentModel(
      id,
      p === "antigravity" ? "gemini-4-hydrogen" : "claude-haiku-5-5",
    );
    await c.setAgentThinkingOption(id, "low");
  }
  const after = await check();
  if (
    row.provider === "antigravity" &&
    (after.model !== "gemini-4-hydrogen" ||
      after.effectiveThinkingOptionId !== "low")
  )
    throw Error("未能确认 Hydrogen Low，未发出任务");
  if (
    after.currentModeId !== target &&
    !(p === "codex" && after.currentModeId === "auto-review")
  )
    throw Error("导入权限需要手动核对，请先在单聊选择默认权限");
  return {
    id,
    workspace: after.workspaceId!,
    notice:
      "已接入并核对原 ID 和历史 · " +
      (after.model || "请在原对话选择模型") +
      " " +
      (after.effectiveThinkingOptionId || "") +
      " · " +
      after.currentModeId,
  };
}
export function host() {
  const home = process.env.PASEO_HOME;
  if (!home || !isAbsolute(home)) throw Error("缺少本地主机配置");
  const settings = JSON.parse(readFileSync(join(home, "config.json"), "utf8"));
  const config = settings.daemon;
  if (
    !/^127\.0\.0\.1:\d+$/.test(config.listen) ||
    config.relay?.enabled !== false
  )
    throw Error("原生历史只在关闭中继的回环主机可用");
  const plugin = settings.plugins?.["research-team"]?.path;
  if (!plugin || !isAbsolute(plugin)) throw Error("请用仓库启动器加载插件");
  return { home, config, plugin, providers: settings.agents?.providers ?? {} };
}
export function previewDesktop(id: string) {
  host();
  const base = join(homedir(), ".gemini", "antigravity");
  if (
    !uuid.test(id) ||
    !desktopAllowed(id) ||
    !existsSync(join(base, "conversations", id + ".db"))
  )
    throw Error("找不到原生记录");
  const parts = readIndex(
    join(base, "conversation_summaries.db"),
    "SELECT substr(user_body,1,3000) AS prompt,substr(agent_body,1,5000) AS reply FROM conversations_fts WHERE conversation_id=? AND coalesce(archived,0)=0 ORDER BY CAST(chunk_index AS INTEGER) DESC LIMIT 2",
    [],
    "桌面历史",
    [id],
  );
  return {
    body:
      parts
        .reverse()
        .map((r) =>
          [
            r.prompt ? "用户摘录\n" + r.prompt : "",
            r.reply ? "回答摘录\n" + r.reply : "",
          ]
            .filter(Boolean)
            .join("\n\n"),
        )
        .join("\n\n") || "未找到可读的本地索引片段，请在原客户端查看。",
  };
}
export async function nativeAction(input: Request, dir: string) {
  const { home, config, plugin, providers } = host();
  const source = resolve(
    plugin,
    "../node_modules/@getpaseo/client/dist/daemon-client.js",
  );
  const { DaemonClient: Client } = await import(pathToFileURL(source).href);
  const c: DaemonClient = new Client({
    url: "ws://" + config.listen + "/ws",
    clientType: "cli",
    clientId: "research-team-" + crypto.randomUUID(),
    reconnect: { enabled: false },
  });
  try {
    await c.connect();
    if (
      c.getLastServerInfoMessage()?.serverId !==
      readFileSync(join(home, "server-id"), "utf8").trim()
    )
      throw Error("主机 ID 不一致");
    const out = await collect(c, dir, providers);
    const req = input.join;
    if (req) {
      const row = out.rows.find(
        (r) => r.provider === req.provider && r.id === req.id,
      );
      if (!row || row.agent || row.updated !== req.stamp)
        throw Error("记录已变化或已接入，请刷新");
      out.linked = await attach(c, row, input.workspaceId);
      out.rows = [];
    }
    return { body: JSON.stringify(out) };
  } finally {
    await c.close();
  }
}
