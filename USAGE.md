# dsh-im-plugin 使用手册

> 在 **微信里**输入 `/帮助` 或 `/help` 可随时回看本手册的关键内容（bot 内嵌版本）。
> 本文件是同内容的项目文档副本（markdown 原格式，与微信端一致——微信原生渲染 markdown）。

## 一、如何使用

`dsh web` 已加载本插件后：

1. 手机微信里打开与 bot 的 chat（已扫码配对过的朋友会话）。
2. 直接发消息即可——文字、图片、语音、文件、视频、引用朋友圈，全部可以。
3. 原样回包：**回复内容会在 turn 完整完成后一次性发回**，微信原生渲染 markdown。
4. 大家可能看到的「输入中」气泡只支持企业微信平台，个人微信不显示是正常行为。

## 二、媒体输入

| 你发什么 | dsh-im-plugin 做什么 |
|---------|----------------------|
| 图片 | rc.8 起：经 dsh `attachments` 服务入库后以**真 ImageBlock** 进入消息（多模态模型直接看图），同时仍下载到 `.im-attachments/` 供文件工具读取。看图需在 `agent.model` 配置 vision 能力路由 |
| 语音 | 有转写文本直接转文字；无转写就下载（自动 SILK 转 WAV）保存 |
| 文件 | 下载保存到 workspace，附文件名将路径交给 agent 读 |
| 视频 | 同上 |
| 引用 | 在消息前加 `[引用 xxx: …]` 前缀给模型看上下文 |
| 多文件 / 多图 | 目前每次消息只下载**首个**附件；其余也会在前缀你文字里说明"共 N 件，取了第一个" |

## 三、dsh 命令（与 GUI 完全一致）

| 命令 | 作用 |
|------|------|
| `/compact` | 压缩当前会话上下文（释放 window） |
| `/goal` | 设定新目标并立即开始工作 |
| `/plan` | 进入/退出计划模式 |
| `/status` | 查看当前工作空间、预设、模型、是否接管了某个对话 |
| `/workspace` | 列出**全部**工作空间（编号、标题、路径、各自多少会话、当前激活✅） |
| `/workspace use <序号\|标题\|路径首字母>` | 切换激活工作空间（自动解除接管） |
| `/workspace add <绝对路径> [标题]` | 把指定目录注册为一个新工作空间 |
| `/chat` | 列出当前工作空间下**可接管**的会话（含事件数、是否 live） |
| `/chat bind <序号\|前缀\|标题>` | **接管**某个对话（GUI/web 里创建的也可） |
| `/chat new`（或 `/chat unbind`） | 解除接管，下一条消息回到独立 IM 会话 |
| `/help` 或 `/帮助` | 显示本手册的内嵌精简版 |

## 四、接管已有对话

> WeChat 的「无缝接管任意对话」。

**默认行为**：接一个全新会话时，会把消息发到**独立 IM 会话**（`wechat:<你的id>:<workspace>`），与你的 web 端工作区分开但同在一个 dsh 环境里。

**要接管任意已有对话**（比如 web 端正在跑的会话）：

1. `/chat` —— 先看现在工作空间下有哪些会话（已剔除归档）。**列表展示的是 web 端同一份会话命名**——由 `sessionTitle` 服务读 `session/title` 事件快照（手动重命名后的名字、fallback 首条用户消息、或 LLM 自动生成的标题）。未命中快照时回退到首条用户消息预览，再无则「未命名对话 · 尾号」。
2. `/chat bind 2` —— 接管编号 2 的那个。**绑定前会先验证可达**，失败立即告知原因，不会出现“绑了但没响应”。
3. 接下来你发的每条消息，**下一条消息就接手到这个会话里**，与 web 端看到的**是同一份上下文**。
4. `/chat new` —— 解除接管，同时**强制开全新独立 IM 对话**（新的 sessionId，旧的保留不动）。
5. 切 workspace：`/workspace use 3` —— 切换时会**自动解除**旧接管，保证不串工作区。

## 五、长回复与排版

- 单条出厂上限 `4000` 字符（可配 `maxReplyLength`），超出会**按段落切成多条**连续发。
- 极端巨长的结果（>1.2 万字符）也会附一份 `reply.txt` 文件。
- 回复的原始 markdown 会保留（微信原生支持渲染）; 如果你在某个环境不渲染 markdown（例如把 bot 转到企业微信），开 `stripMarkdown: true`。

## 六、常见问题排查

| 现象 | 原因｜做法 |
|------|-----------|
| 包报错 `PresetMountError ... dsh-system-prompt` | 是你自己的 `vanilla` 预设 yaml 把 `dsh-system-prompt`（服务主包）当提示词注入器用了——这是 hosting 架构限制：preset 里 service row 必须进 `isolate` realm+只能提交一次。已改为把内容合到 `persona.config.text`。 |
| 发消息没回复 | 看 console：`PresetMountError` 已解决后重试; 若报 `model not found`/`429` 说明模型服务额度或路由问题，改 `agent.provider` / `agent.model`。 |
| /chat 找不到会话 | 确保你已经在当前**激活 workspace** 里；`/workspace use <标题>` 先切到有会话的那个再 `/chat`。 |
| 定义的预设无效果 | `agent.preset: ` 留空使用默认预设（通常就是 vanilla）；预设内容长（vanilla persona 已经是一大段身份+规范+guidance）。 |
| 文件发送报错 | 老版本同样动因；本轮重造后直接用 `/chat bind` 接管已有会话再发，或新头。 |
| 工作空间归类「未分组（Ungrouped）」 | 在搭载过程已解决：`ensureAgent` 会 `workspace.attachSession(sessionId)`。 |
| **打字机流式期望** | **已不再支持**：iLink 协议无编辑/追加端点，为免多次发消息刷屏，统一整轮一次性发回。需要增量体验将来用「多业务卡片」类解决方案再议。 |

## 七、配置一览（`~/.dsh/profiles/web/cordis.patch.yml` 中的 `dsh-im-plugin:` 节）

```yaml
dsh-im-plugin:
  agent:                       # IM 消息驱动的 agent 参数
    preset: ""                 # 预设 id；空 = 使用 dsh 默认 preset（当前 ~./.dsh/.agent-presets/vanilla）
    provider: ""               # 留空 = 跟随 dsh 的模型默认选择
    model: ""
    maxTokens: 0               # 0 = 不限制
  workspace:
    dir: ~/.dsh/mobile-workspace  # 默认 mobile 工作空间根
    title: mobile
  channels:
    wechat:
      storageDir: ~/.wechatbot
      logLevel: info
      downloadMedia: true
  maxReplyLength: 4000
  stripMarkdown: false         # 微信原生渲染 md，默认关闭剥皮
  typingIndicator: true
  inboundMedia: true
```

## 八、渠道扩展说明

想加钉钉、QQ、飞书等别的通道，只需实现 `src/types.ts` 里的 `ImChannel` 接口并注册进 `config.channels.xxx`——其余逻辑（预设、命令、多工作空间、接管）都会自动继承。

## 九、Bug 与排错

启动后打开 `dsh web` 服务里 index 7005 的 console：

- `[im/wechat] 登录成功，开始接收消息` —— Ready
- `[im/wechat] 入站处理失败：` —— 见上面表
- `PresetMountError` —— 用户预设存在架构问题，不是信息组装的错

祝使用顺畅。🌿
