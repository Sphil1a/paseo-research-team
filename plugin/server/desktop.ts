import {
  readFileSync,
  existsSync,
  mkdirSync,
  writeFileSync,
  realpathSync,
} from "node:fs";
import { join, isAbsolute } from "node:path";
import { runAcpProvider } from "@getpaseo/plugin/server/acp";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import type { ProviderEvent } from "@getpaseo/plugin/server/provider";
export const desktopId = "agy-desktop";
const model = "gemini-4-hydrogen",
  effort = "low",
  mode = "default";
const home = process.env.PASEO_HOME ?? "";
const root = join(home, "research-team", "desktop");
const settings = join(root, "enabled.json");
export function desktopEnabled() {
  return (
    isAbsolute(home) &&
    existsSync(settings) &&
    JSON.parse(readFileSync(settings, "utf8")).enabled === true
  );
}
export function desktopAllowed(id: string) {
  if (!isAbsolute(home) || !existsSync(settings)) return false;
  const access = JSON.parse(readFileSync(settings, "utf8"));
  return (
    access.enabled === true &&
    (access.only === id || access.only === "confirmed")
  );
}
function pathFor(id: string) {
  if (!/^[a-f0-9-]{36}$/i.test(id) || !desktopAllowed(id))
    throw Error("该桌面会话未授权");
  return join(root, id + ".json");
}
export function allowOriginal(id: string, cwd: string) {
  const file = pathFor(id);
  mkdirSync(root, { recursive: true });
  writeFileSync(file, JSON.stringify({ id, cwd: realpathSync(cwd) }), {
    mode: 0o600,
  });
}
export function installDesktop(server: PluginServerContext) {
  if (!desktopEnabled()) return;
  const host = JSON.parse(readFileSync(join(home, "config.json"), "utf8"));
  if (
    host.daemon.relay?.enabled !== false ||
    !/^127\.0\.0\.1:\d+$/.test(host.daemon.listen)
  )
    return;
  const exe = host.agents.providers.antigravity?.command?.[0];
  if (!exe || !isAbsolute(exe) || !existsSync(exe)) return;
  const acp = runAcpProvider({
    id: desktopId,
    label: "Antigravity 桌面 · 仅接续",
    command: [exe, "acp", "--app-data-dir", "antigravity"],
    acpOptions: {
      perModelThinkingOptions: true,
      loadReplayQuietPeriodMs: 350,
      waitForInitialCommands: true,
    },
  });
  server.registerProvider({
    ...acp,
    async connect(request) {
      const bridge = await acp.connect(request);
      const listeners = new Set<(e: ProviderEvent) => void>();
      const emit = (e: ProviderEvent) => listeners.forEach((fn) => fn(e));
      return {
        version: bridge.version,
        capabilities: bridge.capabilities,
        onEvent(fn) {
          listeners.add(fn);
          const stop = bridge.onEvent(fn);
          return () => {
            listeners.delete(fn);
            stop();
          };
        },
        close: () => bridge.close(),
        async send(input) {
          // Avoid session/new probes and bulk history enumeration in the desktop store.
          if (input.type === "catalog") {
            const levels = [{ id: effort, label: "Low" }];
            emit({
              type: "catalog",
              requestId: input.requestId,
              catalog: {
                models: [
                  {
                    id: model,
                    label: "Gemini 4 Hydrogen",
                    thinkingOptions: levels,
                    defaultThinkingOptionId: effort,
                  },
                ],
                defaultModel: model,
                defaultThinkingOption: effort,
                thinkingOptions: levels,
                modes: [{ id: mode, label: "Default", permissionTier: "safe" }],
                defaultMode: mode,
              },
            });
            return;
          }
          if (input.type === "sessions") {
            emit({
              type: "sessions",
              requestId: input.requestId,
              sessions: [],
            });
            return;
          }
          if (input.type === "session.open") {
            const data = input.persistence?.data as
              { sessionId?: string } | undefined;
            const id = data?.sessionId;
            if (!id || !existsSync(pathFor(id)))
              throw Error("桌面入口仅支持从原生历史逐条确认接入");
            const allowed = JSON.parse(readFileSync(pathFor(id), "utf8"));
            if (
              allowed.id !== id ||
              allowed.cwd.toLowerCase() !==
                realpathSync(input.config.cwd).toLowerCase()
            )
              throw Error("桌面会话与目录不匹配");
            return bridge.send({
              ...input,
              config: {
                ...input.config,
                model,
                thinkingOption: effort,
                mode,
                mcpServers: {},
                settings: {},
                providerOptions: {},
              },
            });
          }
          if (input.type === "session.configure") {
            const change = input.changes;
            if (
              (change.model !== undefined && change.model !== model) ||
              (change.mode !== undefined && change.mode !== mode) ||
              (change.thinkingOption !== undefined &&
                change.thinkingOption !== effort) ||
              Object.keys(change.providerOptions ?? {}).length ||
              Object.keys(change.settings ?? {}).length
            )
              throw Error("原生桌面接续仅支持 Hydrogen Low 和默认审批");
          }
          if (
            input.type === "session.archive" ||
            input.type === "session.unarchive" ||
            input.type === "session.revert"
          )
            throw Error("请在原应用管理桌面历史");
          return bridge.send(input);
        },
      };
    },
  });
}
