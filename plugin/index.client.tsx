import type { PluginClientContext } from "@getpaseo/plugin/client";
import { ComposerPill } from "@getpaseo/plugin/client/ui";
import { Panel, drafts } from "./client/panel";
import { command } from "./shared/team";
import { z } from "zod";
export default function contribute(client: PluginClientContext) {
  const panel = client.addWorkspacePanel({
    id: "teams",
    title: "团队协作",
    icon: "Users",
    params: z.object({
      source: z.string().optional(),
      shortcut: z.string().optional(),
      draft: z.string().optional(),
    }),
    locations: ["workspace", "explorer"],
    Component: Panel,
  });
  const action = client.addCommandCenterItem({
    id: "team-open",
    title: "团队协作 · Orchestrator / Swarm",
    context: "workspace",
    icon: "Users",
    onSelect: ({ openPanel }) => openPanel("teams"),
  });
  const pill = client.addComposerPillItem({
    id: "open",
    title: "团队协作",
    Component: ({ workspaceId, agentId }) => (
      <ComposerPill
        title="打开团队协作"
        label="协作"
        icon="Users"
        onPress={() => {
          client
            .workspaceLayout(workspaceId)
            .open({ panelId: "teams", params: { source: agentId } });
        }}
      />
    ),
  });
  const slash = (["o", "w"] as const).map((name) =>
    client.addSlashCommand({
      context: "agent",
      name,
      argumentHint: "[协作任务]",
      description:
        name === "o"
          ? "以当前对话为主管 · 双人协作"
          : "以当前对话为主管 · Swarm 群组",
      async onSubmit({ workspace, agent, args, rpc, workspaceLayout }) {
        const mode = name === "o" ? "Orchestrator" : "Swarm";
        if (args) {
          const result = await rpc(command, {
            op: "shortcut",
            workspaceId: workspace.id,
            source: agent.id,
            mode,
            text: args,
          });
          if (result.body) return;
        }
        const draft =
          Date.now().toString(36) + Math.random().toString(36).slice(2);
        if (args) {
          drafts.set(draft, { source: agent.id, text: args });
          setTimeout(() => drafts.delete(draft), 120000);
        }
        workspaceLayout.open({
          panelId: "teams",
          params: { source: agent.id, shortcut: name, draft },
        });
      },
    }),
  );
  return () => {
    slash.forEach((remove) => remove());
    pill();
    action();
    panel();
  };
}
