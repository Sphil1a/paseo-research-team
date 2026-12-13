import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import type { Provider } from "./team";
export const preview = defineRpc({
  name: "team.preview",
  input: z.object({ id: z.string().uuid() }),
  output: z.object({ body: z.string() }),
});
export type NativeRow = {
  id: string;
  provider: Exclude<Provider, "agy-desktop">;
  title: string;
  cwd: string;
  updated: string;
  origin: string;
  note?: string;
  blocked?: string;
  here: boolean;
  agent?: string;
  workspace?: string;
  model: string;
  effort: string;
};
export type Result = {
  rows: NativeRow[];
  warnings: string[];
  linked?: { id: string; workspace: string; notice: string };
};
export const native = defineRpc({
  name: "team.native",
  input: z.object({
    workspaceId: z.string().min(1).max(180),
    join: z
      .object({
        id: z.string().uuid(),
        provider: z.enum(["codex", "claude", "antigravity"]),
        stamp: z.string().max(120),
      })
      .optional(),
  }),
  output: z.object({ body: z.string() }),
});
