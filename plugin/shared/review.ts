import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

const scope = {
  workspaceId: z.string().min(1).max(180),
  runId: z.string().uuid(),
};
export const request = z
  .object({
    ...scope,
    op: z.literal("open"),
    kind: z.enum(["review", "dispatch"]),
    text: z.string().trim().min(1).max(12000),
    to: z.number().int().min(0).max(4),
    revision: z.string().trim().max(4000),
    shareNext: z.boolean(),
  })
  .strict()
  .refine(
    (x) =>
      Boolean(x.to) === Boolean(x.revision) &&
      x.shareNext === (x.kind === "dispatch" || !!x.to),
  );
export type Request = z.infer<typeof request>;
export const review = defineRpc({
  name: "team.review",
  input: z.union([
    request,
    z.object({ ...scope, op: z.literal("status") }),
    z.object({ ...scope, op: z.literal("cancel"), id: z.string().uuid() }),
  ]),
  output: z.object({
    id: z.string().optional(),
    pin: z.string().optional(),
    phase: z.string().optional(),
    expires: z.number().optional(),
  }),
});
