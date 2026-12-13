# Paseo Research Team · 团队协作

在 Windows 上用一个面板组织 Codex、Claude Code 和 Antigravity。选一条旧对话当主管，给它配一到四名成员。你在面板说一次任务，主管可以分工、收回报告、要求原成员补做，再给出结论。

**先跑起来**　安装 Node.js 和至少一种已登录的 CLI → 下载仓库 → 双击 **Start.cmd** → 打开一个项目 → 点工作区标签栏的 **＋ → 团队协作**。

[看模型和思考强度](MODELS.md) · [给主管的 Skill](skills/paseo-team-lead/SKILL.md) · [两分钟试跑](#两分钟试跑) · [另一台电脑怎么用](#另一台电脑怎么用)

## 第一次安装

1. 使用 Windows x64，安装 [Node.js](https://nodejs.org/) 24 LTS，保留 npm 和添加到 PATH 的选项。安装后重新打开终端。无需管理员身份运行工作台。
2. 在电脑上安装并登录至少一种 CLI。可选 [Codex](https://developers.openai.com/codex/cli/)、[Claude Code](https://code.claude.com/docs/zh-CN/overview) 和 [Antigravity](https://antigravity.google/)。请用各自的订阅账号完成登录。只有网页账号、没有相应命令行程序时，插件无法代为调用。
3. 在 GitHub 点 **Code → Download ZIP** 并完整解压，或在 PowerShell 运行以下命令。

```powershell
git clone https://github.com/Sphil1a/paseo-research-team.git
Set-Location paseo-research-team
.\Start.cmd
```

4. 初次运行会按锁文件下载 Paseo 0.21.1、Node 24.24.0 和配套依赖。检查列出的程序路径，确认信任仓库代码后输入 `Y` 回车。Paseo 插件以当前用户权限运行。若浏览器另弹出许可，请核对是自己的主机及 **协作 · Research Team (research-team)**。
5. 出现“团队协作已就绪”后浏览器会打开 [本机工作台](http://127.0.0.1:17673/)。保留启动窗口。下次双击会复用正在运行的同一工作台。全新工作台的项目列表可能为空，原生客户端的历史对话需要逐条接入。

### 找不到 CLI 时

在 PowerShell 分别试一下 `codex --version`、`claude --version`、`agy --version`。只需你准备使用的那几种能运行。没配 PATH 时，在 Start.cmd 旁新建 **settings.local.json**，按需写入实际路径，不需要的项可以删掉。示例中 Claude 使用自动查找，Antigravity 桌面历史默认关闭。

```json
{
  "codex": "D:/Tools/codex.exe",
  "agy": "D:/Tools/agy.exe",
  "desktop": false,
  "port": 17673
}
```

- 缺省时查找 PATH，填 `false` 禁用相应通道。Claude Code 的键名为 `claude`。优先选官方 exe，路径不要带额外参数。客户端更新后，版本目录中的 exe 路径可能需要更新。
- 仅当你同意官方 agy 接触桌面数据目录，并已指定支持 `agy acp --app-data-dir antigravity` 的版本时，才把 `desktop` 设为 `true`。接续仍需逐条确认，只支持 Hydrogen Low、默认审批。可改回 `false` 后重启。
- 默认数据目录为 `%LOCALAPPDATA%\PaseoResearchTeam\home`。首次启动前可用 `home` 指定新的本地绝对目录。端口已被占用时请同时选另一个端口和空目录。不要指向其他人的 Paseo 或随意复用已有配置。
- 变更配置前先停止此实例。启动器会管理该专用实例的 CLI 路径和插件位置。请保留本地设置文件，不要提交它。

## 两分钟试跑

1. 在左侧点 **添加 project** 选一个可信的空目录，打开或新建工作区。首次操作如先出现新对话页，选已登录的模型，发送一句“只回复准备好，不用工具”，再进入该对话。
2. 在聊天输入框上方点 **协作**，或者在工作区内、与对话标题同一排的 **＋** 菜单选 **团队协作**。别点浏览器的加号。看见列表时点 **新组队**。
3. 选 **Swarm**，保留主管和 A，再点 **＋ 添加成员** 增加 B。每个位置先选 CLI，再选模型和思考强度。只有一个 CLI 时可给多个角色选同一个模型，使用各自独立的会话。
4. 把下面这一段放进“交给主管的任务、资料范围和验收要求”，发送上限选 **6 次**，点 **组队并开始**。

> 所有人只心算，不联网、不访问文件、不调用工具。主管第一轮同时派工，给 A 算 2、4、9 的平均数，给 B 算这三个数的中位数。两人交回后主管报出两个结果和差值，不再派工。

先看到主管给 A、B 的两条指令，然后看到两份返回和主管的结论。**正确结果为平均数 5，中位数 4，差值 1。** 本机实测使用 Codex Luna Low、Antigravity Hydrogen Low 和 Claude Code Haiku Low，共 4 次发送。一次发送可能包含多次模型调用和工具执行。发送上限不等于费用上限。

## 日常使用

| 你想做什么 | 如何操作 |
| --- | --- |
| 一对一委派或复核 | 选 Orchestrator，主管配 A。Antigravity 原生 Orchestrator 仍在单聊模型中 |
| 分工并行、交叉质疑 | 选 Swarm，主管配 A 到 D，成员可以相互定向提问。讨论显示在团队面板 |
| 让某条现有对话当主管 | 打开那条对话点 **协作**，或点 **已有对话 → Paseo 对话 → 设为主管** |
| 沿用某个执行者 | 在对应位置点 **为 A 选已有对话**，选中后点 **选为执行者**。会话须属于同一工作区且没有其他未完成的组占用 |
| 只给 B 纠错 | 在团队面板选 B，再发补充要求。成员忙碌时排队。也可以选主管或全部成员 |
| 查原始结果或处理审批 | 打开成员单聊和原件。直接在单聊补充不会自动路由回团队 |
| 停下或改方向 | 点 **暂停接力**，如需中断正在执行的工作，再到该成员单聊中停止。先检查现场，确认后再用 **恢复并发送** |
| 重新打开团队 | 从原工作区进入团队面板选择组队记录。已收齐只表示队列空，仍应核对证据和验收标准 |

### 从旧对话接续

在 **已有对话 → 原生历史** 搜索标题、目录或原 ID，核对提供商和目录。原任务停止并释放会话后，点 **接入原会话 → 原端已停，确认接入**。跨项目时先去原工作区。接入会加载原项目的配置和工具，后续消息会写入原会话。首次发言前核对权限、模型和强度。Claude Code 已接入项请在 Paseo 对话找。

Codex 显示“正在占用”时，切换聊天可能仍不释放。等任务结束，安全退出持有它的客户端再刷新。不要删除锁或让两端同时写同一条会话。归档可能连带影响子会话，不建议把它当作日常切换方式。这个版本没有把桌面客户端和 Paseo 接到共享后台，也不保证桌面窗口实时同步。

### 从对话直接开始

- 单独发 `/o` 打开双人模式，`/w` 打开 Swarm。可以接空格和任务。
- 带任务且该原主管最近的同模式组已经收齐、预算至少还剩 3 次时，**可能直接发送给原组**。需要换人或检查资料范围时先单独输入命令。
- 普通聊天保持单聊。团队中只需对主管说明目标、可用资料、输出位置和验收标准，插件会自动提供本轮派工格式。

### 给科研任务的提示词示例

> A 只核查公开样例中的排除条件，将结果写入 review/A.md。B 独立复算，写入 review/B.md，发现主管假设有误请直接指出。主管收到后亲自打开两份文件，检查样本号、公式和单位。缺证据请原成员补齐。通过后写入 review/FINAL.md，列出不确定项。不得把未授权材料转给其他服务。

需要文件时请先确认该文件夹和所选 CLI 的权限。每人分配不同路径。模型可能漏派、漏读，插件不会替你验证文件内容。单次回传正文超过 16000 个字符会截断。遇到待回复不动先看单聊和审批，避免重复发起。

## 给主管安装 Skill

插件本身会自动交代派工规则。额外的 [paseo-team-lead](skills/paseo-team-lead/SKILL.md) 帮助主管提前选模式、规划发送次数、验收原件和要求返工。若使用默认 Codex 技能目录，在仓库根目录运行一次以下命令。遇到同名目录先检查已有版本。

```powershell
$dest = Join-Path $HOME '.codex/skills/paseo-team-lead'
if (Test-Path $dest) { throw '同名 Skill 已存在，请先核对' }
New-Item -ItemType Directory -Path $dest | Out-Null
Copy-Item -LiteralPath .\skills\paseo-team-lead\SKILL.md -Destination $dest
```

在新 Codex 对话里可说“用 $paseo-team-lead 帮我决定这项任务如何组队”。其他客户端可在支持自定义指令时引用 SKILL.md。仅靠技能不会在普通聊天中创建团队。正式派工仍从面板发起。

## 模型目录和思考强度

工作台运行时在仓库目录执行 `npm run models`。本机文件 **MODELS.local.md** 按 Codex、Claude Code、Antigravity 分组。可以让主管读这个文件，或把需要的几行发给它。在其他项目中工作时请明确给文件路径并确认读取权限。公开的 [MODELS.md](MODELS.md) 是样例。目录可能有缓存，实际能否调用以账户和面板为准。团队初选优先 low，可以手工调整。

## 另一台电脑怎么用

**可选，默认关闭。** 只在主机运行工作台。另一台电脑或手机连接同一 Tailscale 个人账号，用浏览器收藏主机输出的地址。远程可以操作完整的工作台，包括会话、终端和文件。请只在你信任的设备上使用。

1. 主机和访问设备安装并登录 [Tailscale](https://tailscale.com/docs/how-to/quickstart)，启用 MagicDNS。主机使用 Windows 默认安装位置，两个设备都要能通过私网策略互访。带标签的节点没有个人登录身份，不适用。
2. 等当前任务完成，在主机仓库目录运行 `node launch.cjs --stop`。执行 `tailscale serve status` 检查已有映射。如果 17674 已在使用，请先解决冲突，不要覆盖已有服务。确保本机 TCP 37674 空闲并留给此程序。
3. 在主机 PowerShell 设置一次私网 HTTP 转发。

```powershell
tailscale serve --bg --http=17674 http://127.0.0.1:37674
tailscale serve status
```

4. 在 `settings.local.json` 中增加 `"tailnet": true`，保留已有路径等字段。若还没有此文件，创建它并写入 `{"tailnet":true}`。双击 **Start.cmd**，等到显示私网地址和“团队协作已就绪”。
5. 在另一台设备打开输出的完整地址，格式如 `http://主机名.私网名.ts.net:17674/`。保留 `http://` 和端口，用全域名，别替换成 IP。第一次看到插件确认时，核对主机和 **协作 · Research Team** 后再允许。打开原工作区即可接着操作。

浏览器可能标注 HTTP 为“不安全”。此方案依赖 Tailscale 私网加密，没有 HTTPS 证书，不经过公网入口。请让浏览器直接访问该私网域名，避免经过第三方 HTTP 代理。语音、剪贴板等需要浏览器安全上下文的功能可能受限。

**访问边界**　Paseo 和身份检查服务只监听本机回环地址。远程入口使用 [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) 提供的登录身份，只接受与主机相同账号及匹配的浏览器来源。同账号下获准互访的设备都有完整操作权限。主机本地进程仍可直连 Paseo。不要启用 Funnel、开放局域网端口或把转发改成直连 Paseo。

**重启与关闭**　[后台转发规则](https://tailscale.com/docs/reference/tailscale-cli/serve)会保留。主机重启后等 Tailscale 上线，再启动工作台。私网检查失败时仍可在本机使用，修复后停止并重新启动。暂停远程访问请执行 `tailscale serve --http=17674 off`。长期不用时也请移除 `tailnet` 配置并重启工作台，避免其他程序复用转发端口。

## 停止、更新和排错

- `node launch.cjs --check` 核对路径或检查运行中的插件。若页面旧，先刷新，再核对端口和当前项目。首次启动可能需要一两分钟。
- 等任务完成后，运行 `node launch.cjs --stop` 停止这份工作台。更新前备份数据目录，再运行 `git pull --ff-only` 和 `.\Start.cmd`。依赖损坏可在停止后执行 `npm ci --ignore-scripts --no-audit --no-fund`。
- 安装失败先检查 npm 网络和磁盘。启动失败看数据目录里的 `daemon.log`。CLI 不可用时要在同一个 Windows 用户下核对登录和命令路径，重新启动工作台。
- 插件只在本机回环地址运行，中继关闭。新配置默认关闭语音下载和额外的 Paseo 编排工具。启动时会清除常用 API 密钥环境变量，但无法控制 CLI 自身保存的计费方式。请确认账号、订阅和额度。
- 工作目录由成员共享，指令和结果可能跨服务传递。插件没有独立文件沙箱。工作台会保存历史，团队记录以明文保存在数据目录的 research-team 下。不要上传该目录、日志、授权文件或未公开研究资料。
- 发布前在仓库运行 `npm test`。测试只检查离线路由和权限逻辑，不会调用模型。仓库不携带 CLI、登录信息、运行目录或实验记录。

## 许可与上游

本仓库的原创插件、启动器、技能和文档采用 [Apache License 2.0](LICENSE)。这是独立社区插件，与 Paseo 官方无隶属关系。

安装时通过 npm 获取 [Paseo](https://github.com/getpaseo/paseo) 0.21.1。Paseo 版权归 Mohamed Boudra 等权利人所有，见[上游许可](https://github.com/getpaseo/paseo/blob/v0.21.1/LICENSE)。各第三方组件保留各自的许可。AI 客户端和订阅需自行准备。
