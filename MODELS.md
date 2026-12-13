# 团队协作选模速查

本仓库附带的是一份脱敏样例，生成于 2026-12-13 12:29:27 UTC。Paseo 返回的可选目录可能有缓存，不能证明账户有额度或调用成功。优先查看本机最新表和目标工作区面板。

先选通道，再选模型 ID 和同一行列出的强度。可从低强度做提取或试跑，复杂推理、复核再按任务提高。不同提供方的同名强度并不等价。同一 Claude 模型走 Claude Code 或 Antigravity 时，强度和额度可能不同。

团队新成员有 `low` 时优先选它，其次用提供方默认或第一项。沿用旧会话时核对原有设置。未列出强度时不要自行添加。旧版仅表示目录标记。表中“团队”指技术上可选，不代表已授权传送材料。

## Codex · `codex`

以下 8 项来自 CLI 0.172.0。在同一台电脑用桌面端附带的 CLI 0.177.4 另做一次隔离查询，还列出了 `gpt-6.3-astra`，强度为 `low`、`medium`、`high`、`xhigh`、`max`、`ultra`、`persistent`，返回的默认值为 `low`。这只证明该次查询返回了这些选项。若本机面板没有这项，请核对实际使用的 CLI、账号和最新本地表。

| 模型 ID | 可选范围 | 可选思考强度 | 提供方默认 | 团队初选 |
| --- | --- | --- | --- | --- |
| `gpt-6.2-sol` | 单聊、团队 | `low` · `medium` · `high` · `xhigh` · `max` · `ultra` | `low` | `low` |
| `gpt-6.2-astra` | 单聊、团队 | `low` · `medium` · `high` · `xhigh` · `max` · `ultra` | `low` | `low` |
| `gpt-6.1-terra` | 单聊、团队 | `low` · `medium` · `high` · `xhigh` · `max` · `ultra` | `low` | `low` |
| `gpt-6.1-sol` | 单聊、团队 | `low` · `medium` · `high` · `xhigh` · `max` · `ultra` | `low` | `low` |
| `gpt-6-astra` | 单聊、团队 | `low` · `medium` · `high` · `xhigh` · `max` · `ultra` | `low` | `low` |
| `gpt-6-sol` | 单聊、团队 | `low` · `medium` · `high` · `xhigh` · `max` · `ultra` | `low` | `low` |
| `gpt-6-luna` | 单聊、团队 | `low` · `medium` · `high` · `xhigh` · `max` | `low` | `low` |
| `gpt-5.6-luna` | 单聊、团队 | `low` · `medium` · `high` · `xhigh` · `max` | `low` | `low` |

## Claude Code · `claude`

| 模型 ID | 可选范围 | 可选思考强度 | 提供方默认 | 团队初选 |
| --- | --- | --- | --- | --- |
| `claude-opus-5-5` | 单聊、团队 | `low` · `medium` · `high` · `xhigh` · `max` | `medium` | `low` |
| `claude-opus-5` | 单聊、团队 · 旧版 | `off` · `low` · `medium` · `high` · `xhigh` · `max` | `high` | `low` |
| `claude-fable-5-2` | 单聊、团队 | `low` · `medium` · `high` · `xhigh` · `max` | `medium` | `low` |
| `claude-fable-5-1` | 单聊、团队 · 旧版 | `low` · `medium` · `high` · `xhigh` · `max` | `high` | `low` |
| `claude-fable-5` | 单聊、团队 · 旧版 | `low` · `medium` · `high` · `xhigh` · `max` | `high` | `low` |
| `claude-opus-4-8[1m]` | 单聊、团队 · 旧版 | `off` · `low` · `medium` · `high` · `xhigh` · `max` | `high` | `low` |
| `claude-opus-4-8` | 单聊、团队 · 旧版 | `off` · `low` · `medium` · `high` · `xhigh` · `max` | `high` | `low` |
| `claude-sonnet-5-5` | 单聊、团队 | `low` · `medium` · `high` · `xhigh` · `max` | `medium` | `low` |
| `claude-sonnet-5` | 单聊、团队 · 旧版 | `off` · `low` · `medium` · `high` · `xhigh` · `max` | `high` | `low` |
| `claude-sonnet-5[1m]` | 单聊、团队 · 旧版 | `off` · `low` · `medium` · `high` · `xhigh` · `max` | `high` | `low` |
| `claude-opus-4-7[1m]` | 单聊、团队 · 旧版 | `off` · `low` · `medium` · `high` · `xhigh` · `max` | `high` | `low` |
| `claude-opus-4-7` | 单聊、团队 · 旧版 | `off` · `low` · `medium` · `high` · `xhigh` · `max` | `high` | `low` |
| `claude-opus-4-6[1m]` | 单聊、团队 · 旧版 | `off` · `low` · `medium` · `high` · `max` | `high` | `low` |
| `claude-opus-4-6` | 单聊、团队 · 旧版 | `off` · `low` · `medium` · `high` · `max` | `high` | `low` |
| `claude-sonnet-4-6[1m]` | 单聊、团队 · 旧版 | `off` · `low` · `medium` · `high` · `max` | `high` | `low` |
| `claude-sonnet-4-6` | 单聊、团队 · 旧版 | `off` · `low` · `medium` · `high` · `max` | `high` | `low` |
| `claude-haiku-5-5` | 单聊、团队 | `off` · `low` · `medium` · `high` · `xhigh` · `max` | `medium` | `low` |
| `claude-haiku-4-5` | 单聊、团队 · 旧版 | 未列出 | 未声明 | 自动 |

## Antigravity CLI · `antigravity`

| 模型 ID | 可选范围 | 可选思考强度 | 提供方默认 | 团队初选 |
| --- | --- | --- | --- | --- |
| `gemini-4-neon` | 单聊、团队 | `low` · `medium` · `high` · `xhigh` | `high` | `low` |
| `gemini-4-carbon` | 单聊、团队 | `low` · `medium` · `high` | `high` | `low` |
| `gemini-4-hydrogen` | 单聊、团队 | `low` · `medium` · `high` · `xhigh` | `high` | `low` |
| `gemini-pro-orchestrator-neon` | 仅单聊 | 未列出 | 未声明 | — |
| `gemini-pro-orchestrator` | 仅单聊 | 未列出 | 未声明 | — |
| `gemini-pro-orchestrator-argon` | 仅单聊 | 未列出 | 未声明 | — |
| `claude-opus-5-5` | 单聊、团队 | `low` · `medium` · `high` | `medium` | `low` |
| `claude-sonnet-5-5` | 单聊、团队 | `low` · `medium` · `high` | `medium` | `low` |

## Antigravity 桌面接续 · `agy-desktop`

这是插件限定的入口，需另行启用并逐条确认。仅接续原桌面会话，可作主管或执行者。固定 `gemini-4-hydrogen`、`low`、默认审批，不开放新建。Antigravity 自带 Orchestrator 保留在单聊中。
