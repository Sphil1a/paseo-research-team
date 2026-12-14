import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const key = "research-team.run";
export const names = ["主管", "A", "B", "C", "D"];
export const vendors = {
  codex: "Codex",
  antigravity: "Antigravity",
  claude: "Claude Code",
  "agy-desktop": "Antigravity 桌面",
};
const provider = z.enum(["codex", "antigravity", "claude", "agy-desktop"]);
export const newProviders = ["codex", "antigravity", "claude"] as const;
export type Provider = z.infer<typeof provider>;
const pick = z.object({
  session: z.string().uuid().optional(),
  provider,
  model: z.string().min(1),
  effort: z.string(),
  role: z.string().max(48),
});
const setup = z.object({
  leadId: z.string().min(1).max(160).optional(),
  mode: z.enum(["Orchestrator", "Swarm"]),
  members: z.array(pick).min(2).max(5),
  task: z.string().trim().min(1).max(12000),
  limit: z.number().int().min(3).max(30),
});
export type PickModel = z.infer<typeof pick>;
export type Setup = z.infer<typeof setup>;
const workspaceId = z.string().min(1).max(180);
const runId = z.string().uuid();
export const requestStop = defineRpc({
  name: "team.request-stop",
  input: z.object({}).strict(),
  output: z.object({ message: z.string() }),
});
export const stopCheck = defineRpc({
  name: "team.stop-check",
  input: z.object({}).strict(),
  output: z.object({ paired: z.boolean() }),
});
export const command = defineRpc({
  name: "team.action",
  input: z.discriminatedUnion("op", [
    z.object({
      op: z.literal("shortcut"),
      workspaceId,
      source: z.string().min(1).max(160),
      mode: z.enum(["Orchestrator", "Swarm"]),
      text: z.string().max(12000),
    }),
    z.object({ op: z.literal("start"), workspaceId, setup }),
    z.object({
      op: z.literal("get"),
      workspaceId,
      runId: runId.optional(),
      source: z.string().max(160).optional(),
    }),
    z.object({
      op: z.literal("pause"),
      workspaceId,
      runId,
      interruptedSetup: z.literal(true).optional(),
    }),
    z.object({
      op: z.literal("detach"),
      workspaceId,
      runId,
      to: z.number().int().min(0).max(4),
      started: z.number().int(),
    }),
    z.object({
      op: z.literal("send"),
      workspaceId,
      runId,
      to: z.number().int().min(-1).max(4),
      text: z.string().trim().min(1).max(12000),
    }),
  ]),
  output: z.object({ body: z.string() }),
});
export type Post = {
  from: string;
  to: string;
  text: string;
  at: number;
  delivery?: "待发送" | "已提交" | "已送达" | "已回复" | "待核对" | "已停止";
};
export type Run = Setup & {
  memberModes?: Record<number, string>;
  leadMode?: string;
  id: string;
  workspaceId: string;
  ids: string[];
  status: string;
  posts: Post[];
  used: number;
  waiting: Record<string, string>;
  activity?: Record<number, { started: number; label: string }>;
  isolated?: Record<number, string>;
  decision?: Record<number, string>;
  created: number;
};
export type Snapshot = { runs: { id: string; title: string }[]; run?: Run };
export const modeId = (p: Provider) => (p === "codex" ? "auto" : "default");
export type Model = {
  id: string;
  label: string;
  levels: string[];
  defaultLevel: string;
};
export function options(
  models: {
    id: string;
    label: string;
    isSelectable?: boolean;
    thinkingOptions?: { id: string }[];
    defaultThinkingOptionId?: string;
    legacy?: boolean;
  }[],
) {
  return models
    .filter(
      (m) =>
        m.isSelectable !== false &&
        !m.id.toLowerCase().includes("orchestrator"),
    )
    .map((m) => ({
      id: m.id,
      label: m.label,
      levels: m.thinkingOptions?.map((o) => o.id) ?? [],
      defaultLevel: m.defaultThinkingOptionId ?? "",
    }));
}
