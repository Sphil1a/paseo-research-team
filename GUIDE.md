# Paseo Research Team 使用指南

[项目首页与快速开始](README.md) · [会话与协作](#会话与协作) · [客户端配置](#客户端配置) · [主管技能](#主管技能) · [私网访问](#私网访问) · [常见问题](#常见问题)

本文中的命令均在 Windows PowerShell 中执行，当前目录为包含 `Start.cmd` 的项目根目录。

## 会话与协作

### 从已有对话组队

希望沿用之前的设计讨论、调研过程或审查意见时，可以将对应会话分配给主管或成员。

| 对话来源 | 操作 |
| --- | --- |
| 当前打开的 Paseo 会话 | 点击输入框上方的 **协作**，核对面板中的 **原会话主管** |
| 工作区中的其他会话 | **已有对话 → Paseo 对话 → 设为主管** |
| 指定某条对话担任成员 A | **为 A 选已有对话 → 选为执行者** |
| Codex、Claude Code 或 Antigravity 的历史会话 | 先在 **已有对话 → 原生历史** 接入，再分配角色 |

沿用的会话需属于同一工作区，处于空闲或已关闭状态，没有待审批操作，也没有被其他未完成的团队占用。每个角色使用不同的会话。沿用时保留原来的模型、思考强度和权限。若原会话含有不宜向其他服务披露的内容，请新建会话。

**接入原生历史**时，按标题、目录或会话 ID 搜索。检查客户端和项目路径，等原客户端停止任务并释放会话，再点 **接入原会话 → 原端已停，确认接入**。接入会加载原项目的配置和工具，后续消息写入原会话。已接入的 Claude Code 会话可从 **Paseo 对话** 查找。

### 从聊天输入框发起协作

单独发送 `/o` 打开 Orchestrator，发送 `/w` 打开 Swarm。两者都以当前对话为主管，普通消息仍留在单聊中。

命令后可加空格和任务，例如 `/o 检查上次修改是否覆盖空输入`。同一主管最近的同模式团队如果已收齐，且至少还剩 3 次发送，**带任务的命令可能直接发给原团队**。要更换成员或确认资料范围，先单独输入命令。

### 分工、验收与返工

任务描述中写清楚可用资料、分工、输出位置和验收标准。以下示例假设工作区已有可公开的 `sample.csv` 和可写的 `review` 目录。

> 仅使用 sample.csv。A 按 valid=1 的条件计算 score 均值，将样本数和公式写入 review/A.md。B 独立检查缺失值和重复记录对结果的影响，写入 review/B.md。主管读取两份文件，核对样本数。如果两人使用了不同的缺失值规则，请原成员按统一规则复算，最后把结论和仍有争议的地方写入 review/FINAL.md。

- **追加指令**　在 **发给** 一栏选择主管或指定成员。Swarm 还可选择 **全部成员**。忙碌中的会话会排队接收。直接发到单聊的消息不会自动回传给团队。
- **查看原件**　点击 **打开 A** 等按钮进入成员对话，核查具体操作和审批。单条回传正文超过 16,000 个字符会被截断。文件内容不会自动附在消息中，需由主管用获准的工具打开。
- **暂停和恢复**　**暂停接力** 会停止后续转发并清空待转内容。已经开始的工作仍可能继续，需要中断时在对应单聊中操作。核对已完成的部分后，填写新要求并选择 **恢复并发送**。
- **重开团队**　进入原工作区的 **团队协作 → 组队记录**，选择相应记录。发送次数耗尽后可以重新组队。

发送上限有 6、12、24 次。以两名成员各收到一次派工为例，首次交给主管用 1 次，发给 A 和 B 用 2 次，收齐后交回主管用 1 次，共 4 次。找一名成员返工并再次交回通常还需 2 次。成员互问和人工补充也会占用次数。

## 客户端配置

默认从 PATH 查找 `codex`、`claude` 和 `agy`。若自动识别正常，可以跳过本节。

更改配置前先等任务结束并运行 `node launch.cjs --stop`。在 `Start.cmd` 旁创建或编辑 `settings.local.json`，保存后重新启动。在 PowerShell 中可用以下命令查看已安装客户端的路径。

```powershell
Get-Command codex, claude, agy -ErrorAction SilentlyContinue | Select-Object Name, Source
```

| 字段 | 作用 |
| --- | --- |
| `codex`、`claude`、`agy` | 可执行文件的绝对路径，不带参数。省略时自动查找，设为 `false` 禁用 |
| `port` | 本地工作台端口，默认 `17673` |
| `home` | 工作台数据目录，默认 `%LOCALAPPDATA%\PaseoResearchTeam\home`。自定义时填写本机绝对路径 |
| `desktop` | 允许 Antigravity CLI 接入桌面端历史，默认关闭 |
| `tailnet` | 启用下文的 Tailscale 私网入口，默认关闭 |

例如，只启用自动识别到的 Claude Code，可以这样配置。

```json
{
  "codex": false,
  "agy": false
}
```

工作台会管理所选数据目录内的插件和 CLI 配置。首次自定义 `home` 请使用独立空目录。团队记录以明文保存在其中的 `research-team` 目录。配置、授权文件、工作台数据和日志都应留在本地。

### Antigravity 桌面历史

启用 `desktop` 需要指定支持 `agy acp --app-data-dir antigravity` 的 `agy` 可执行文件路径。这会允许官方 CLI 访问桌面数据目录。启用后仍需逐条确认接入。该入口只接续已有桌面会话，固定使用 Hydrogen Low 和默认审批。普通 Antigravity CLI 会话独立使用。

## 主管技能

团队面板会自动提供本轮派工规则，无需安装额外技能。可选的 [paseo-team-lead](skills/paseo-team-lead/SKILL.md) 为主管提供选模、规划发送次数、查证和返工指引。

使用默认 Codex 技能目录时，运行以下命令。

```powershell
$dest = Join-Path $HOME '.codex/skills/paseo-team-lead'
if (Test-Path $dest) { throw '同名 Skill 已存在，请先核对' }
New-Item -ItemType Directory -Path $dest | Out-Null
Copy-Item -LiteralPath .\skills\paseo-team-lead\SKILL.md -Destination $dest
```

在新的 Codex 对话里输入“用 $paseo-team-lead 为一次代码审查设计分工”。普通对话可以用于规划，正式派工从团队面板发起。其他支持自定义指令的客户端也可引用该文件。

## 私网访问

默认仅允许本机访问。可选的 [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) 入口让同一账号下的电脑或手机通过浏览器操作主机上的工作台。只需在主机安装 AI 客户端。

**权限范围**　同账号且私网策略允许访问的设备可操作完整工作台，包括会话、终端和文件。主机上的本地进程仍可直接访问 Paseo。仅在可信个人设备上启用。

1. 在主机和访问设备上安装 [Tailscale](https://tailscale.com/docs/how-to/quickstart)，登录同一账号并开启 MagicDNS。主机使用 Windows 默认安装位置。带标签的节点缺少个人登录身份，不适用。
2. 等任务结束，运行 `node launch.cjs --stop`。用 `tailscale serve status` 查看现有规则。确认私网端口 17674 和主机回环端口 37674 空闲，不要覆盖其他服务。
3. 在主机设置一次私网转发。

   ```powershell
   tailscale serve --bg --http=17674 http://127.0.0.1:37674
   tailscale serve status
   ```

4. 在 `settings.local.json` 中加入 `"tailnet": true`，保留其他设置。若尚无此文件，可创建并写入 `{"tailnet":true}`。
5. 双击 **Start.cmd**，等待显示私网地址和“团队协作已就绪”。在访问设备上打开并收藏输出的完整地址，保留 `http://`、域名和端口。首次加载时核对主机和插件名称。

私网流量通过 Tailscale 加密。此入口使用 HTTP，浏览器可能标记为“不安全”，语音或剪贴板功能可能受限。不要使用第三方 HTTP 代理、Funnel、公网隧道，也不要把转发目标改成 Paseo 的本地端口，否则可能绕过身份检查。

[后台转发规则](https://tailscale.com/docs/reference/tailscale-cli/serve)会保留。主机重启后等 Tailscale 上线，再启动工作台。关闭入口时执行 `tailscale serve --http=17674 off`，移除 `tailnet` 设置并重启工作台。停用期间不要将转发端口留给其他应用。

## 常见问题

| 现象 | 检查方法 |
| --- | --- |
| 找不到团队协作 | 打开项目里的工作区，从对话标签同一排的 **＋** 进入。确认浏览器已允许该插件。运行 `node launch.cjs --check` 检查当前实例 |
| 没有可选模型 | 先在同一 Windows 账号下确认 CLI 路径和登录状态，再重启工作台并点 **重试**。参见[模型指南](MODELS.md) |
| 原会话正在占用 | 等原任务结束并让客户端释放会话。切换标签可能无法释放 Codex 会话，必要时保存其他工作再退出原客户端。不要删除锁或让两端同时写入。桌面客户端与 Paseo 未共享实时进度 |
| 团队一直显示待回复 | 打开对应成员对话，检查待审批操作、工具错误和最后一条回复。核实结果后再决定是否暂停、补发，避免重复工作 |
| 本地端口冲突 | 首次新建独立实例时，选择其他 `port` 和新的空 `home`。旧记录仍在原数据目录中 |
| 私网入口打不开 | 先确认本地可用，再检查 Tailscale 账号、MagicDNS、转发状态和启动窗口输出。使用打印的完整域名，不用 IP 替代。修复后重启工作台 |

### 停止与更新

等任务结束后运行 `node launch.cjs --stop`。备份数据目录和 `settings.local.json`。通过 Git 安装的副本可执行 `git pull --ff-only`，再运行 `.\Start.cmd`。

依赖损坏时，在停止工作台后运行 `npm ci --ignore-scripts --no-audit --no-fund`。启动问题可查看数据目录中的 `daemon.log`。开发者可以运行 `npm test` 做离线检查，测试不会调用模型。
