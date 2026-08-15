# dsh-im-channels

DeepSeek Harness（dsh）统一 IM 频道插件，支持**微信（iLink 客服机器人）**与**飞书/Lark** 双频道，带 Web UI 配置。

> ⚠️ 本仓库为社区修复版：上游 npm 包 `@lc2panda/dsh-im-channels` 存在多处与真实 dsh API / iLink 协议不兼容的问题（详见 [issue #1](https://github.com/lc2panda/dsh-im-channels/issues/1)），本分支已修复并经实测。

## 功能

- **微信**：基于腾讯官方 iLink ClawBot 协议（`ilinkai.weixin.qq.com`），长轮询收消息，支持文本/文件，扫码登录
- **飞书**：基于 `@larksuiteoapi/node-sdk` WebSocket 长连接（免公网 URL），支持文本/文件
- 每个聊天用户独立 dsh 会话（`agents.create({ sessionId })` + `followup` 注入）
- 访问控制：`pairing` / `allowlist` / `disabled`（读取 `stateDir/access.json`）
- 空闲会话自动清理、文本自动分块、`wechat_reply` / `feishu_reply` 工具

## 安装

```sh
dsh plugin --profile web add @lc2panda/dsh-im-channels
```

在 `~/.dsh/profiles/web/cordis.patch.yml` 中挂载：

```yaml
- insert:
    - id: im-channels
      name: '@lc2panda/dsh-im-channels'
      config:
        channels:
          - type: wechat
            enabled: true
            config:
              stateDir: 'C:\Users\<you>\.dsh\channels\wechat'
              dmPolicy: pairing
          - type: feishu
            enabled: true
            config:
              stateDir: 'C:\Users\<you>\.dsh\channels\feishu'
              dmPolicy: pairing
```

重启 `dsh web`。

## 凭据配置

### 微信（iLink ClawBot）

⚠️ 上游 `wechat-login.js` 在 Windows 上入口判断失效且端点错误，请用下列真实 iLink 端点自行登录（或参考 `lib/shared/wechat-login.js` 修复版思路）：

1. `GET https://ilinkai.weixin.qq.com/ilink/bot/get_bot_qrcode?bot_type=3` → `{ qrcode, qrcode_img_content }`
2. 手机微信打开 `qrcode_img_content` 链接扫码确认
3. `GET https://ilinkai.weixin.qq.com/ilink/bot/get_qrcode_status?qrcode=<qrcode>` 轮询直到 `{ status: "confirmed", bot_token, baseurl }`
4. 写入 `stateDir/credentials.json`：

```json
{ "token": "<bot_token>", "baseUrl": "https://ilinkai.weixin.qq.com", "loginTime": "..." }
```

### 飞书

1. [open.feishu.cn/app](https://open.feishu.cn/app/) 创建企业自建应用，开启 `im:message`、`im:message.group_msg`、`im:message.p2p_msg` 权限
2. 事件订阅选择**长连接（WebSocket）**模式，订阅 `im.message.receive_v1`，发布版本
3. 写入 `stateDir/credentials.json`：

```json
{ "appId": "cli_xxx", "appSecret": "xxx", "domain": "feishu" }
```

## 本分支修复内容（对照 issue #1）

| 问题 | 修复 |
|---|---|
| 登录端点错误（`getloginurl` 404）/ Windows 入口失效 | 改用真实 `get_bot_qrcode` / `get_qrcode_status` |
| 发送格式不符（无 `msg` 包裹、无 `text_item`） | 按官方协议修正，实测返回 message_id |
| 收信文本提取为空 | 读取 `item_list[].text_item.text` |
| `sessions.create({id})` / `agents.create({session})` / `send(msg,'step')` | 改为 `agents.create({ sessionId })` + `handle.agent` + `agent.followup(msg)` |

## 已知限制

- `pairing` 模式无管理端配对命令（需手动编辑 `access.json` 的 `allowFrom`）
- 配置中的 `dmPolicy` 字段仅作默认值，运行时以 `access.json` 为准
