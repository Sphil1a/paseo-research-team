// Export only the selection fields, never credentials, paths, error text or model metadata.
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const providers = {
  codex: "Codex",
  claude: "Claude Code",
  antigravity: "Antigravity CLI",
};

// IDs can include suffixes such as [1m]. Reject paths, links, free text and Markdown.
const safe = (s) => typeof s === "string" && /^[\w.\[\]+-]{1,120}$/.test(s);
const code = (s) => "`" + s + "`";

async function section(client, provider) {
  const title = "## " + providers[provider] + " · " + code(provider);
  try {
    const reply = await client.listProviderModels(provider);
    if (reply.error || !Array.isArray(reply.models)) throw Error();
    const rows = [];
    let skipped = 0;
    for (const m of reply.models) {
      if (m.isSelectable === false) continue;
      const levels = m.thinkingOptions?.map((o) => o.id) ?? [];
      const def = m.defaultThinkingOptionId;
      if (!safe(m.id) || !levels.every(safe) || (def && !safe(def))) {
        skipped++;
        continue;
      }
      // Match plugin/shared/team.ts and the new-member picker in client/panel.tsx.
      const single = /orchestrator/i.test(m.id);
      const initial = levels.includes("low") ? "low" : def || levels[0];
      const tags = [single ? "仅单聊" : "单聊、团队"];
      if (m.legacy) tags.push("旧版");
      const options = levels.length ? levels.map(code).join(" · ") : "未列出";
      rows.push(
        "| " +
          [
            code(m.id),
            tags.join(" · "),
            options,
            def ? code(def) : "未声明",
            single ? "—" : initial ? code(initial) : "自动",
          ].join(" | ") +
          " |",
      );
    }
    if (!rows.length) throw Error();
    const lines = [
      title,
      "",
      "| 模型 ID | 可选范围 | 可选思考强度 | 提供方默认 | 团队初选 |",
      "| --- | --- | --- | --- | --- |",
      ...rows,
    ];
    if (skipped)
      lines.push("", "有 " + skipped + " 条特殊标识未导出，请查面板。");
    return { count: rows.length, text: lines.join("\n") };
  } catch {
    return {
      count: 0,
      text:
        title +
        "\n\n本次未读到可选模型。请核对 CLI、登录状态和面板目录，再刷新。",
    };
  }
}

async function updateCatalog(client, outputPath) {
  if (!path.isAbsolute(outputPath)) throw Error("模型表需要绝对路径");
  const ids = Object.keys(providers);
  try {
    await client.refreshProvidersSnapshot({ providers: ids });
  } catch {
    console.warn("CLI 刷新未完成，将读取 Paseo 当前可用目录。");
  }
  const sections = await Promise.all(ids.map((id) => section(client, id)));
  const counts = Object.fromEntries(
    ids.map((id, i) => [id, sections[i].count]),
  );
  const failed = ids.filter((id) => counts[id] === 0);
  if (failed.length === ids.length)
    throw Error("三个提供方均未返回可选模型，未写入模型表。");
  const content =
    [
      "# 团队协作选模速查",
      "生成于 " +
        new Date().toISOString().replace(/T/, " ").slice(0, 19) +
        " UTC。Paseo 返回的可选目录可能有缓存，不能证明账户有额度或调用成功。优先查看本机最新表和目标工作区面板。",
      "先选通道，再选模型 ID 和同一行列出的强度。可从低强度做提取或试跑，复杂推理、复核再按任务提高。不同提供方的同名强度并不等价。同一 Claude 模型走 Claude Code 或 Antigravity 时，强度和额度可能不同。",
      "团队新成员有 `low` 时优先选它，其次用提供方默认或第一项。沿用旧会话时核对原有设置。未列出强度时不要自行添加。旧版仅表示目录标记。表中“团队”指技术上可选，不代表已授权传送材料。",
      ...sections.map((s) => s.text),
      "## Antigravity 桌面接续 · `agy-desktop`",
      "这是插件限定的入口，需另行启用并逐条确认。仅接续原桌面会话，可作主管或执行者。固定 `gemini-4-hydrogen`、`low`、默认审批，不开放新建。Antigravity 自带 Orchestrator 保留在单聊中。",
    ].join("\n\n") + "\n";
  const temp = outputPath + "." + randomUUID() + ".tmp";
  await fs.writeFile(temp, content, { flag: "wx", mode: 0o600 });
  try {
    await fs.rename(temp, outputPath);
  } finally {
    await fs.rm(temp, { force: true });
  }
  return { counts, failed };
}

module.exports = { updateCatalog };
