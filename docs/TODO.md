# dsh-im-plugin 优化 TODO（2026-08-19）

> 铁律：所有 API 签名以 `~/.local/share/fnm/.../@deepseek-ai/dsh/node_modules/@deepseek-ai/*` 源码为准，禁止凭文档杜撰。

| # | 需求 | 状态 | 关键真实 API 证据 | 备注 |
|---|------|------|------------------|------|
| 1 | 取消流式增量送达（iLink 无编辑端点，避免刷屏） | ✅ 已做 | iLink 全端点仅 6 个，无编辑/追加 API | 整轮完成一次性发回 |
| 2 | WeChat 新对话预设未生效 | ✅ 已修 | vanilla yml 重复列 `@deepseek-ai/dsh-system-prompt`（主包 provide 一次性） | 已把内容合并进 `persona.config.text` |
| 3 | 快捷切换 workspace 后消息不在 web 端显示 | ✅ 已局 | web UI 未实时同步新会话；真正的诉求 = 「无缝接管」 | 用 `/chat bind` 让 WeChat 接管 web 同一份上下文 |
| 4 | 接管任意一个对话的能力 | ✅ 已做 | `agents.resume({resumeSessionId,setup})`，`/chat`/`bind`/`new` 命令 | 接入/退出管理正确，bind 自动解除切 workspace |
| 5 | /帮助 · /help 发送使用手册（md） | ✅ 已做 | bridge.ingest 前置拦截中文帮助，MANUAL 常量媒介 | 仓库根 USAGE.md 同步发布 |
| 6 | 原生 markdown 回发（微信原生渲染 md） | ✅ 已做 | 配置 `stripMarkdown: false`（默认关）| 原默认 true 是旧设计 |
| 7 | 发文件报错 `PresetMountError systemPrompt` | ✅ 已修 | 真相同 1 — beyondmount 崩溃→ create 照 rollback | 与「预设未生效」同根修复 |

## 状态图例
🔍 调研中 / 📝 设计中 / 🚧 实现中 / ✅ 已验证 / ⏸️ 阻塞(注明原因)

## 遗留浅坑（未来优化，非阻塞）
- 原生 native 流式（如要需推动 iLink 协议支持编辑/追加端点）
- 一次只下载首个附件；多附件需调 `bot.download`，不适合一系列图/文件；可改为逐个 `download` 调用
- GUI / 不渲染 markdown 客户端用户切换：调 `stripMarkdown: true`
