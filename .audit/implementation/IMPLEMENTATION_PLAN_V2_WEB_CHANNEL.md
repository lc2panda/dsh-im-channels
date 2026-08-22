# 📋 Web Channel 纯插件路线实施方案（方案 B）

**制定时间**：2026-08-21 16:12:00 +08:00  
**制定人**：🌿 香草少校（PM）  
**裁决依据**：指挥官 2026-08-21 16:02 最终裁决 — 方案 B  
**方案性质**：纯插件实现（不触碰 DSH 源码），Web Channel 自带独立移动端聊天界面

---

## 🎯 核心决策确认（指挥官裁决）

### 1. 方案路线 ✅
**裁决**：**B. 修正方案为纯插件路线**  
- Web Channel 插件自带独立的移动端聊天界面
- WebSocket 双向实时通信
- 与 DSH 官方 GUI 并行运行
- 完全不触碰 `@deepseek-ai/dsh-*` 源码

### 2. 架构定位 ✅
- Web Channel 是 `dsh-im-plugin` 的第二个通道实现（与 WeChat 并列）
- 复用现有 `ImChannel` 接口与 `Bridge` 核心
- 配置统一在 `channels.web` 字段
- 遵循 `dsh-design-plugin` 技能的全部规范

### 3. 技术栈确认 ✅
- **服务端**：`ws` 库（已在 node_modules，无需新增依赖）
- **客户端**：单文件 HTML + Vanilla JavaScript（Mobile-First）
- **通信协议**：WebSocket（双向实时）
- **认证**：Token 验证（配置文件或动态生成）

---

## 📐 技术架构设计

### 架构图（核心组件）

```
┌──────────────────────────────────────────────────────┐
│  dsh-im-plugin (现有插件)                              │
│  ┌────────────────────────────────────────────────┐  │
│  │  src/index.ts (apply 入口)                      │  │
│  │  - 加载配置 channels.web                        │  │
│  │  - 创建 Web Channel 实例                        │  │
│  │  - 注入 Bridge 核心（复用）                      │  │
│  └────────────────────────────────────────────────┘  │
│  ┌────────────────────────────────────────────────┐  │
│  │  src/channels/web.ts (新增)                     │  │
│  │  - 实现 ImChannel 接口                          │  │
│  │  - WebSocket 服务器（ws.WebSocketServer）       │  │
│  │  - 静态 HTML 伺服（单文件 mobile.html）         │  │
│  │  - Token 认证中间件                             │  │
│  │  - 消息序列化/反序列化（JSON Protocol）         │  │
│  └────────────────────────────────────────────────┘  │
│  ┌────────────────────────────────────────────────┐  │
│  │  src/channels/web-client.html (新增)            │  │
│  │  - Mobile-First 单页聊天 UI                     │  │
│  │  - WebSocket 客户端（原生 WebSocket API）       │  │
│  │  - Safe Area Insets 适配（iOS）                 │  │
│  │  - PWA Manifest（可选离线能力）                 │  │
│  └────────────────────────────────────────────────┘  │
│  ┌────────────────────────────────────────────────┐  │
│  │  src/bridge.ts (复用，无需修改)                 │  │
│  │  - ingest(): 处理入站消息                       │  │
│  │  - resolve(): 路由回复目标                      │  │
│  │  - 多 workspace 支持                            │  │
│  └────────────────────────────────────────────────┘  │
│  ┌────────────────────────────────────────────────┐  │
│  │  src/config.ts (扩展)                           │  │
│  │  - 新增 channels.web?: WebChannelConfig        │  │
│  │  - port/token/staticPath 等配置                │  │
│  └────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────┘

用户手机浏览器 (http://192.168.x.x:3081/mobile)
       ↓ WebSocket (wss://192.168.x.x:3081/ws)
   Web Channel (src/channels/web.ts)
       ↓ ImMessage
   Bridge.ingest() (复用)
       ↓ agent.followup()
   DSH Agent (现有)
       ↓ session/append (事件)
   Bridge → Web Channel.send()
       ↓ WebSocket (JSON)
用户手机浏览器（实时显示）
```

---

## 📋 详细实施 TODO（7 阶段 18 任务）

### 阶段 1：配置扩展（15 分钟）
- [ ] **CONFIG-01**：扩展 `src/config.ts` 的 `Config` 接口
  - 新增 `channels.web?: WebChannelConfig` 字段
  - 定义 `WebChannelConfig` 接口：
    - `port?: number`（默认 3081）
    - `host?: string`（默认 '0.0.0.0'）
    - `token?: string`（认证 token，缺省则自动生成）
    - `staticPath?: string`（静态文件目录，缺省内置 HTML）
    - `corsOrigin?: string`（CORS 配置）
  - 添加 Schemastery Schema 定义
  - 验证：`pnpm build` 通过

### 阶段 2：Web Channel 核心实现（60 分钟）
- [ ] **CHANNEL-01**：创建 `src/channels/web.ts` 骨架
  - 导出 `createWebChannel(config: WebChannelConfig): ImChannel`
  - 实现 `ImChannel` 接口：
    - `name: 'web'`
    - `start()`: 启动 WebSocket 服务器 + HTTP 静态伺服
    - `stop()`: 关闭服务器
    - `onMessage(handler)`: 注册消息处理器
    - `send(userId, content)`: 发送消息到 WebSocket 客户端
  - 内部状态管理：`Map<userId, WebSocket>` 连接池
  - 验证：TypeScript 编译无错误

- [ ] **CHANNEL-02**：实现 WebSocket 服务器（基于 `ws` 库）
  - 使用 `ws.WebSocketServer({ noServer: true })` 模式
  - 手动 upgrade：`server.on('upgrade', (req, socket, head) => { ... })`
  - Token 认证逻辑：
    - URL 参数：`ws://host:port/ws?token=xxx`
    - 验证失败返回 401 并断开连接
  - 连接管理：
    - `ws.on('open')`: 注册 userId（从首条消息或 URL 参数）
    - `ws.on('message')`: 解析 JSON → `ImMessage` → 调用 `onMessage` handler
    - `ws.on('close')`: 从连接池移除
    - `ws.on('error')`: 日志记录
  - 消息协议定义（JSON）：
    ```typescript
    // 客户端 → 服务端
    { type: 'auth', userId: string, token: string }
    { type: 'message', text: string, attachments?: [] }
    
    // 服务端 → 客户端
    { type: 'message', text: string, timestamp: number }
    { type: 'typing', status: boolean }
    { type: 'error', message: string }
    ```
  - 验证：手动 `wscat -c ws://localhost:3081/ws?token=xxx` 连接成功

- [ ] **CHANNEL-03**：实现 HTTP 静态文件伺服
  - 使用 Node.js 内置 `http.createServer`
  - 路由：
    - `GET /mobile` → 返回 `web-client.html`
    - `GET /manifest.json` → PWA manifest（可选）
    - `GET /ws` → WebSocket upgrade（由 CHANNEL-02 处理）
  - CORS 头处理（如果配置了 `corsOrigin`）
  - 验证：浏览器访问 `http://localhost:3081/mobile` 返回 HTML

### 阶段 3：移动端客户端 UI（90 分钟）
- [ ] **CLIENT-01**：创建 `src/channels/web-client.html` 单文件应用
  - HTML 结构：
    - `<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0, viewport-fit=cover">`
    - 顶部导航栏（标题 + 状态指示）
    - 消息列表区域（`<div id="messages">`，虚拟滚动占位）
    - 底部输入栏（`<input>` + 发送按钮）
    - Safe Area Insets 适配（CSS `padding: env(safe-area-inset-*)）`
  - CSS 样式（内联 `<style>`）：
    - Mobile-First 设计（默认 320px 宽度）
    - Flexbox 布局（垂直占满视口）
    - 触控目标 ≥48px（按钮、输入框）
    - Dark Mode 支持（`@media (prefers-color-scheme: dark)`）
    - 参考证据：
      - [GitHub iOS PWA 优化实践](https://github.com/PeterChen1997/nonviolent-communication/blob/master/iOS-PWA-OPTIMIZATIONS.md)
      - [移动端适配优化方案](https://g.ktvsky.com/yangyuezheng/ai-travel/-/blob/5a1fb083084d90b4732d5ae5b71829451f1aa10a/docs/%E7%A7%BB%E5%8A%A8%E7%AB%AF%E9%80%82%E9%85%8D%E4%BC%98%E5%8C%96%E6%96%B9%E6%A1%88.md)
  - JavaScript 逻辑（内联 `<script>`）：
    - WebSocket 连接管理：
      ```javascript
      const ws = new WebSocket(`ws://${location.host}/ws?token=${TOKEN}`)
      ws.onopen = () => { ws.send(JSON.stringify({ type: 'auth', userId: USER_ID, token: TOKEN })) }
      ws.onmessage = (e) => { const msg = JSON.parse(e.data); appendMessage(msg) }
      ws.onerror = (e) => { showError('连接失败') }
      ws.onclose = () => { showError('连接断开，尝试重连...'); reconnect() }
      ```
    - 自动重连机制（指数退避，最多 5 次）
    - 消息渲染：追加到 `#messages`，自动滚动到底部
    - 输入框事件：`Enter` 发送，`Shift+Enter` 换行
  - 验证：手机浏览器访问，输入消息后 WebSocket 发送成功

- [ ] **CLIENT-02**：优化交互体验
  - 虚拟键盘处理：
    - 监听 `visualViewport` API：`window.visualViewport.addEventListener('resize', adjustLayout)`
    - 键盘弹出时输入框保持可见（`scrollIntoView({ behavior: 'smooth' })`）
  - 触控手势：
    - 长按消息显示复制菜单（`contextmenu` 事件）
    - 下拉刷新历史消息（`touchstart` + `touchmove` 判断滑动方向）
  - 打字指示器：
    - 用户输入时发送 `{ type: 'typing', status: true }`
    - 停止输入 2 秒后发送 `{ type: 'typing', status: false }`
  - 离线提示：WebSocket 断开时顶部显示红色横幅
  - 验证：iPhone Safari + Android Chrome 实测流畅

- [ ] **CLIENT-03**：PWA 增强（可选）
  - 创建 `src/channels/manifest.json`：
    ```json
    {
      "name": "DSH Mobile Chat",
      "short_name": "DSH Chat",
      "start_url": "/mobile",
      "display": "standalone",
      "background_color": "#ffffff",
      "theme_color": "#007aff",
      "icons": [
        { "src": "/icon-192.png", "sizes": "192x192", "type": "image/png" },
        { "src": "/icon-512.png", "sizes": "512x512", "type": "image/png" }
      ]
    }
    ```
  - HTML 添加 `<link rel="manifest" href="/manifest.json">`
  - Service Worker（可选）：缓存静态资源，离线加载 UI
  - 验证：Chrome DevTools > Application > Manifest 校验通过

### 阶段 4：集成到插件入口（30 分钟）
- [ ] **INTEGRATE-01**：修改 `src/index.ts` 加载 Web Channel
  - 读取 `config.channels?.web` 配置
  - 如果配置存在且不为空，调用 `createWebChannel(config.channels.web)`
  - 将 Web Channel 实例注入 Bridge（与 WeChat 并列）：
    ```typescript
    if (config.channels?.web) {
      const webChannel = createWebChannel(config.channels.web)
      await webChannel.start()
      ctx.effect(() => webChannel.stop())
      webChannel.onMessage((msg) => bridge.ingest(msg, webChannel))
    }
    ```
  - 验证：`pnpm build` 编译通过

- [ ] **INTEGRATE-02**：更新 `cordis.patch.yml` 示例配置
  - 添加 Web Channel 配置示例：
    ```yaml
    - id: dsh-im-plugin
      name: './src/index.ts'
      config:
        channels:
          web:
            port: 3081
            host: '0.0.0.0'
            token: 'your-secure-token-here'
    ```
  - 验证：`pnpm dsh web --patch ./cordis.patch.yml` 启动无报错

### 阶段 5：端到端测试（40 分钟）
- [ ] **TEST-01**：本地环回测试
  - 启动插件：`pnpm dsh web --patch ./cordis.patch.yml`
  - 手机连接同一 WiFi，访问 `http://<本机IP>:3081/mobile`
  - 发送消息："Hello DSH"
  - 验证：DSH Agent 收到消息并回复，手机浏览器实时显示回复
  - 检查日志：`[im/web] 收到消息` + `[im/web] 发送回复`

- [ ] **TEST-02**：多设备并发测试
  - 两台手机同时连接（不同 userId）
  - 分别发送消息
  - 验证：各自收到对应 Agent 回复，不串话
  - 检查 Bridge 日志：两个独立 session

- [ ] **TEST-03**：异常场景测试
  - 测试项：
    - Token 错误 → 连接被拒绝（401）
    - 网络中断 → 自动重连成功
    - 服务端重启 → 客户端重连后恢复会话
    - 超长消息 → 正确分段发送
  - 验证：所有异常场景优雅降级，无崩溃

- [ ] **TEST-04**：设备兼容性测试
  - 测试设备：
    - ✅ iPhone 12/13/14（Safari）
    - ✅ Android 12+（Chrome）
    - ✅ iPad（Safari）
  - 验证项：
    - Safe Area 正确适配（刘海屏无遮挡）
    - 虚拟键盘弹出不遮挡输入框
    - 触控目标可准确点击
    - 消息列表滚动流畅

### 阶段 6：性能优化（30 分钟）
- [ ] **PERF-01**：WebSocket 连接池优化
  - 实现心跳机制（ping/pong）：
    - 服务端每 30 秒发送 ping
    - 客户端 60 秒无 pong 则断开
  - 连接限流：单 IP 最多 5 个并发连接
  - 内存泄漏检查：断开连接时清理所有监听器

- [ ] **PERF-02**：消息传输优化
  - 启用 WebSocket 压缩（`perMessageDeflate: true`）
  - 大消息分片（>10KB 自动拆分）
  - 消息队列：服务端回复过快时客户端缓冲显示

- [ ] **PERF-03**：客户端渲染优化
  - 虚拟滚动：消息列表 >100 条时仅渲染可视区域
  - 图片懒加载：`<img loading="lazy">`
  - CSS Containment：`.message { contain: layout style paint; }`

### 阶段 7：文档与交付（30 分钟）
- [ ] **DOC-01**：更新 `README.md`
  - 新增 "Web Channel 使用指南" 章节：
    - 配置示例
    - 访问地址：`http://<IP>:3081/mobile`
    - Token 生成方式
    - 安全注意事项（内网使用、Token 保密）
  - 新增 "移动端 UI 截图"（待拍摄）

- [ ] **DOC-02**：创建 `.audit/implementation/WEB_CHANNEL_DELIVERY.md` 交付报告
  - 包含：
    - 实施时间线
    - 新增文件清单（3 个文件）
    - 修改文件清单（2 个文件）
    - 测试覆盖报告
    - 已知限制（如 iOS Safari 15 以下不支持）
    - 下一步优化方向

- [ ] **DOC-03**：Git 提交与版本发布
  - 提交信息：`[FEAT] Web Channel 纯插件实现 - 独立移动端聊天界面 + WebSocket 双向通信`
  - 标签：`v0.2.0-web-channel`
  - 推送到远程仓库

---

## 📊 工期估算

| 阶段 | 任务数 | 估算时间 | 累计 |
|------|--------|---------|------|
| 阶段 1：配置扩展 | 1 | 15 分钟 | 15 分钟 |
| 阶段 2：Web Channel 核心 | 3 | 60 分钟 | 1 小时 15 分钟 |
| 阶段 3：移动端客户端 UI | 3 | 90 分钟 | 2 小时 45 分钟 |
| 阶段 4：集成到插件入口 | 2 | 30 分钟 | 3 小时 15 分钟 |
| 阶段 5：端到端测试 | 4 | 40 分钟 | 3 小时 55 分钟 |
| 阶段 6：性能优化 | 3 | 30 分钟 | 4 小时 25 分钟 |
| 阶段 7：文档与交付 | 3 | 30 分钟 | 4 小时 55 分钟 |
| **总计** | **18 任务** | **约 5 小时** | - |

---

## ✅ 验收标准

### 功能验收（必须全部通过）
- ✅ **启动成功**：`pnpm dsh web --patch` 后 Web Channel 正常启动，日志显示监听端口
- ✅ **连接建立**：手机浏览器访问 `http://<IP>:3081/mobile`，WebSocket 连接成功
- ✅ **消息收发**：手机发送 "Hello"，DSH Agent 回复，手机实时显示
- ✅ **多用户隔离**：两台设备同时使用，各自独立会话，不串话
- ✅ **Token 认证**：错误 token 连接被拒绝，正确 token 通过

### UI/UX 验收（必须全部通过）
- ✅ **移动端适配**：iPhone/Android 显示正常，无横向滚动条
- ✅ **Safe Area**：刘海屏/Dynamic Island 不遮挡内容
- ✅ **虚拟键盘**：键盘弹出时输入框可见，不被遮挡
- ✅ **触控友好**：所有按钮 ≥48px，无误触
- ✅ **流畅度**：消息渲染无卡顿，滚动 60fps

### 性能验收（必须满足）
- ✅ **首屏加载**：HTML 文件 <50KB，加载 <1 秒（WiFi）
- ✅ **消息延迟**：发送到显示 <200ms（本地网络）
- ✅ **内存占用**：客户端长期运行（100 条消息）<50MB
- ✅ **并发能力**：支持 ≥10 个同时连接（实测验证）

### 兼容性验收（必须覆盖）
- ✅ **iOS Safari 14+**：完整功能可用
- ✅ **Android Chrome 90+**：完整功能可用
- ✅ **iPad Safari**：横屏/竖屏均适配
- ✅ **桌面浏览器**：Chrome/Safari/Firefox 兼容（虽非主场景）

---

## 🔒 遵循的规范（dsh-design-plugin）

### 强制约定清单（全部遵守）
1. ✅ **插件是导出 `apply` 的模块**：`src/index.ts` 导出 `apply(ctx, config)`
2. ✅ **依赖必须声明 `inject`**：`export const inject = ['agents', 'sessions', 'workspaceRegistry', 'agentDefaultModel']`
3. ✅ **配置必须用 Schemastery schema**：`Config` 接口 + `Config` schema
4. ✅ **无硬编码可调参数**：端口/token/host 均可在 `cordis.yml` 配置
5. ✅ **资源清理交给 effect**：`ctx.effect(() => webChannel.stop())`
6. ✅ **事件命名用 `namespace/action`**：（本插件未自定义事件）
7. ✅ **错误要响亮**：Token 验证失败立即断开并记录日志

### 源码事实核实（09-source-of-truth.md）
- ✅ **Agent 创建**：使用 `ctx.agents.create({ sessionId, meta: { cwd }, agentOptions, setup })`（已在 `bridge.ts` 实现）
- ✅ **SessionId 是函数**：`SessionId('web:' + userId)`
- ✅ **ImChannel 接口**：复用 `src/types.ts` 定义，与 WeChat 通道并列

---

## 📂 交付物清单

### 新增文件（3 个）
1. `src/channels/web.ts`（约 300 行，WebSocket 服务器 + HTTP 伺服）
2. `src/channels/web-client.html`（约 400 行，单文件移动 UI）
3. `src/channels/manifest.json`（约 15 行，PWA manifest）

### 修改文件（2 个）
1. `src/config.ts`（扩展 `channels.web` 配置字段，+30 行）
2. `src/index.ts`（加载 Web Channel 实例，+15 行）

### 文档文件（3 个）
1. `README.md`（新增 Web Channel 使用指南章节，+50 行）
2. `.audit/implementation/WEB_CHANNEL_DELIVERY.md`（交付报告）
3. `CHANGELOG.md`（版本记录，+10 行）

---

## ⚠️ 风险与限制

### 已知限制
1. **iOS Safari 14 以下不支持**：WebSocket 兼容性限制
2. **仅内网使用**：未实现 HTTPS/WSS（外网需反向代理）
3. **无多媒体上传**：首版仅支持文本消息（图片/文件上传待后续版本）
4. **无历史消息分页**：首次打开仅显示新消息（历史查询待实现）

### 安全注意事项
1. **Token 明文传输**：需配置反向代理启用 TLS（推荐 Caddy/Nginx）
2. **内网穿透风险**：禁止直接暴露到公网（使用 Cloudflare Tunnel 或 Tailscale）
3. **CSRF 防护**：Token 验证机制已覆盖基础安全

### 下一步优化方向
1. **多媒体支持**：图片/文件上传（复用 `ImAttachment` 接口）
2. **历史消息**：集成 `ctx.sessions.get()` 读取历史
3. **HTTPS/WSS**：内置 TLS 证书支持（Let's Encrypt）
4. **推送通知**：集成 Web Push API（需 Service Worker）

---

## 🎖️ PM 决策记录

| 决策点 | 方案 | 理由 | 时间 |
|--------|------|------|------|
| 技术路线 | 方案 B（纯插件） | 指挥官裁决 + 不触碰 DSH 源码铁律 | 2026-08-21 16:02 |
| WebSocket 库 | `ws`（已有依赖） | node_modules 已存在，无需新增依赖 | 2026-08-21 16:10 |
| 客户端技术栈 | 单文件 HTML + Vanilla JS | 零打包依赖，加载快，维护简单 | 2026-08-21 16:12 |
| 认证方式 | Token（URL 参数） | 简单有效，适合内网场景 | 2026-08-21 16:12 |
| 复用 ImChannel | 是 | 与 WeChat 通道架构一致，代码复用率高 | 2026-08-21 16:12 |

---

**指挥**：🌿 香草少校  
**时间**：2026-08-21 16:12:00 +08:00  
**状态**：方案制定完成（18 任务，约 5 小时工期）  
**下一步**：等待指挥官审批，批准后立即启动实施 🎯
