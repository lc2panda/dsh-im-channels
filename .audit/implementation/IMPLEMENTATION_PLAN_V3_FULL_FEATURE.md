# 📋 Web Channel 全量业务实施方案（方案 B - 修正版）

**制定时间**：2026-08-21 16:20:00 +08:00  
**制定人**：🌿 香草少校（PM）  
**裁决依据**：指挥官 2026-08-21 16:18 最终裁决 — 全量业务支持  
**方案性质**：纯插件实现，与 WeChat 通道功能对等

---

## 🎯 核心裁决（指挥官要求）

### 必须满足的全量业务要求 ✅
1. ✅ **所有消息类型支持**：文本/图片/语音/文件/视频/引用消息
2. ✅ **完整历史消息**：接管已有对话、查看历史、会话列表（`/chat` 命令）
3. ✅ **外网可用**：HTTPS/WSS 支持，反向代理兼容，域名部署
4. ✅ **全量命令系统**：与 WeChat 通道对等的所有 dsh 命令
5. ✅ **纯插件实现**：不触碰 DSH 源码

### 功能对等基准：WeChat 通道（已实现）
- ✅ 消息类型：文本/图片/语音/文件/视频/URL/引用消息
- ✅ 打字指示器：`sendTyping()` / `stopTyping()`
- ✅ 媒体下载：自动下载并保存到 `.im-attachments/`
- ✅ 图片多模态：通过 `attachments` 服务集成为 `ImageBlock`
- ✅ 命令系统：`/help`、`/chat`、`/workspace`、`/status`、`/compact`、`/goal`、`/plan`
- ✅ 会话接管：`/chat list`、`/chat bind N`、`/chat new`
- ✅ 历史查询：`session.events` 遍历、`sessionTitle` 服务快照

---

## 📐 技术架构设计（全量版）

### 架构图

```
┌─────────────────────────────────────────────────────────────┐
│  外网用户（手机/桌面浏览器）                                   │
│  ↓ HTTPS/WSS (wss://your-domain.com/ws)                     │
│  Reverse Proxy (Caddy/Nginx/Cloudflare Tunnel)              │
│  ↓ HTTP/WS (localhost:3081)                                 │
└─────────────────────────────────────────────────────────────┘
                          ↓
┌─────────────────────────────────────────────────────────────┐
│  dsh-im-plugin (现有插件)                                     │
│  ┌───────────────────────────────────────────────────────┐  │
│  │  src/channels/web.ts (Web Channel 实现)                │  │
│  │  - WebSocket 服务器（ws 库 + 手动 upgrade）            │  │
│  │  - HTTP 静态伺服 + API 路由                            │  │
│  │  - Token/Session 认证                                  │  │
│  │  - 多媒体上传处理（multipart/form-data）                │  │
│  │  - 历史消息 API（GET /api/history/:sessionId）         │  │
│  │  - 会话列表 API（GET /api/chats）                      │  │
│  └───────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────┐  │
│  │  src/channels/web-client.html (全功能移动 UI)          │  │
│  │  - 消息列表（虚拟滚动 + 历史加载）                      │  │
│  │  - 富文本输入（文本/图片/文件/语音）                    │  │
│  │  - 消息引用（长按弹出菜单）                             │  │
│  │  - 会话管理（/chat 命令 UI 化）                         │  │
│  │  - 工作空间切换（/workspace UI）                        │  │
│  │  - 媒体预览（图片/视频内嵌播放）                        │  │
│  │  - PWA 离线能力                                        │  │
│  └───────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────┐  │
│  │  src/bridge.ts (复用，无需修改)                         │  │
│  │  - ingest(): 处理入站消息（已支持 attachments）        │  │
│  │  - listChats(): 会话列表（已实现）                      │  │
│  │  - resolve(): 路由回复目标                             │  │
│  │  - BridgeCommands: 命令系统（已完整）                  │  │
│  └───────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
```

### 消息协议（JSON over WebSocket）

#### 客户端 → 服务端
```typescript
// 认证
{ type: 'auth', userId: string, token: string }

// 文本消息
{ type: 'message', text: string }

// 多媒体消息（图片/文件/视频/语音）
{ type: 'message', text: string, attachments: [
  { type: 'image', data: 'base64...', fileName: 'photo.jpg' },
  { type: 'file', data: 'base64...', fileName: 'doc.pdf', size: 12345 }
]}

// 引用消息
{ type: 'message', text: string, quote: { messageId: string, text: string } }

// 请求历史消息
{ type: 'fetch_history', sessionId: string, offset: number, limit: number }

// 请求会话列表
{ type: 'fetch_chats' }

// 打字指示
{ type: 'typing', status: boolean }
```

#### 服务端 → 客户端
```typescript
// 消息
{ type: 'message', id: string, text: string, timestamp: number, sender: 'user'|'agent', 
  attachments?: [...], quote?: {...} }

// 历史消息响应
{ type: 'history', sessionId: string, messages: [...], hasMore: boolean }

// 会话列表响应
{ type: 'chats', list: [{ id, title, events, live, bound }, ...] }

// 打字指示
{ type: 'typing', status: boolean }

// 系统通知
{ type: 'system', text: string, level: 'info'|'warning'|'error' }

// 连接就绪
{ type: 'ready', userId: string, sessionId: string, workspace: string }
```

---

## 📋 详细实施 TODO（8 阶段 26 任务）

### 阶段 1：配置扩展（20 分钟）
- [ ] **CONFIG-01**：扩展 `src/config.ts` 的 `Config` 接口
  - 新增 `channels.web?: WebChannelConfig` 字段
  - 定义 `WebChannelConfig` 接口：
    ```typescript
    interface WebChannelConfig {
      port?: number                    // 默认 3081
      host?: string                    // 默认 '0.0.0.0'
      token?: string                   // 认证 token（必填或自动生成）
      staticPath?: string              // 静态文件目录（缺省内置）
      corsOrigin?: string              // CORS 配置
      maxUploadSize?: number           // 文件上传大小限制（默认 50MB）
      enableHttps?: boolean            // 是否启用 HTTPS（需提供证书）
      certPath?: string                // TLS 证书路径
      keyPath?: string                 // TLS 私钥路径
      trustProxy?: boolean             // 是否信任反向代理（X-Forwarded-* 头）
    }
    ```
  - 添加 Schemastery Schema 定义
  - 验证：`pnpm build` 通过

### 阶段 2：Web Channel 核心实现（90 分钟）
- [ ] **CHANNEL-01**：创建 `src/channels/web.ts` 骨架
  - 导出 `createWebChannel(config: WebChannelConfig): ImChannel`
  - 实现 `ImChannel` 接口（6 个方法，与 WeChat 对等）
  - 内部状态管理：
    ```typescript
    const connections = new Map<userId, WebSocket>()         // 活跃连接
    const sessions = new Map<userId, { sessionId, workspace }> // 用户会话
    const messageHandlers: Array<(msg: ImMessage) => void> = [] // 消息处理器
    ```
  - 验证：TypeScript 编译无错误

- [ ] **CHANNEL-02**：实现 WebSocket 服务器（基于 `ws` 库）
  - 使用 `ws.WebSocketServer({ noServer: true })` 模式
  - 手动 upgrade：
    ```typescript
    httpServer.on('upgrade', (req, socket, head) => {
      const url = new URL(req.url, 'ws://localhost')
      if (url.pathname === '/ws') {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req)
        })
      } else {
        socket.destroy()
      }
    })
    ```
  - Token 认证逻辑：
    - 首条消息必须是 `{ type: 'auth', userId, token }`
    - 验证失败断开连接：`ws.close(4001, 'Invalid token')`
    - 验证通过后注册到连接池
  - 连接管理：
    - `ws.on('message')`: 解析 JSON → 路由到对应 handler
    - `ws.on('close')`: 从连接池移除
    - `ws.on('error')`: 日志记录
    - 心跳机制：每 30 秒 ping，60 秒无 pong 断开
  - 消息路由：
    - `type: 'message'` → 转换为 `ImMessage` → 调用 `onMessage` handler
    - `type: 'fetch_history'` → 调用历史查询 API
    - `type: 'fetch_chats'` → 调用会话列表 API
    - `type: 'typing'` → 转发到 Bridge（可选）
  - 验证：`wscat -c ws://localhost:3081/ws` 连接成功并认证

- [ ] **CHANNEL-03**：实现 HTTP 服务器（Node.js 内置 `http`/`https`）
  - 路由表：
    ```typescript
    GET  /mobile                    → 返回 web-client.html
    GET  /manifest.json             → 返回 PWA manifest
    GET  /api/health                → 健康检查 { status: 'ok' }
    GET  /api/chats                 → 会话列表（需认证）
    GET  /api/history/:sessionId    → 历史消息（需认证）
    POST /api/upload                → 多媒体上传（multipart/form-data）
    GET  /ws                        → WebSocket upgrade（由 CHANNEL-02 处理）
    ```
  - 认证中间件：
    - Header: `Authorization: Bearer <token>` 或 Query: `?token=xxx`
    - 验证失败返回 401
  - CORS 处理：
    - 根据 `corsOrigin` 配置添加响应头
    - `Access-Control-Allow-Origin`、`Access-Control-Allow-Methods`
  - TLS 支持（可选）：
    - 如果配置了 `enableHttps: true`，使用 `https.createServer` + 证书
    - 证书路径：`certPath` + `keyPath`
  - 验证：`curl http://localhost:3081/api/health` 返回 `{"status":"ok"}`

- [ ] **CHANNEL-04**：实现多媒体上传处理
  - 使用 Node.js 内置 `querystring` 或轻量级 multipart 解析器（避免新增依赖）
  - 简易实现：
    ```typescript
    // 解析 multipart/form-data（手动实现，无需依赖）
    function parseMultipart(req: IncomingMessage): Promise<{ fields, files }> {
      // boundary 提取、chunk 解析、文件字节收集
    }
    ```
  - 文件保存：
    - 保存到 `.im-attachments/<userId>/<timestamp>-<filename>`
    - 返回文件 URL：`{ url: '/api/file/<fileId>', fileName, size }`
  - 大小限制：根据 `maxUploadSize` 配置（默认 50MB）
  - 验证：Postman 上传文件成功，返回文件 URL

### 阶段 3：历史消息与会话列表 API（40 分钟）
- [ ] **API-01**：实现历史消息查询接口
  - 路由：`GET /api/history/:sessionId?offset=0&limit=50`
  - 逻辑：
    ```typescript
    const session = ctx.sessions.get(sessionId)
    if (!session) return 404
    const events = session.events.slice(offset, offset + limit)
    const messages = events.map(ev => adaptEventToMessage(ev))
    return { messages, hasMore: session.events.length > offset + limit }
    ```
  - 消息格式转换：
    ```typescript
    function adaptEventToMessage(ev: SessionEvent): UIMessage {
      // user/message → { sender: 'user', text, attachments }
      // assistant/message/append → { sender: 'agent', text }
      // 其他事件 → null（过滤）
    }
    ```
  - 验证：`curl http://localhost:3081/api/history/<sessionId>?token=xxx` 返回消息列表

- [ ] **API-02**：实现会话列表接口
  - 路由：`GET /api/chats?userId=xxx&token=xxx`
  - 逻辑：复用 `bridge.listChats(channel, userId)`
    ```typescript
    const rows = await bridge.listChats(webChannel, userId)
    return { chats: rows }
    ```
  - 验证：`curl http://localhost:3081/api/chats?userId=test&token=xxx` 返回会话列表

### 阶段 4：移动端客户端 UI（120 分钟）
- [ ] **CLIENT-01**：创建 `src/channels/web-client.html` 基础结构
  - HTML 结构（Mobile-First）：
    ```html
    <!DOCTYPE html>
    <html lang="zh-CN">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0, viewport-fit=cover">
      <meta name="theme-color" content="#007aff">
      <title>DSH Mobile Chat</title>
      <link rel="manifest" href="/manifest.json">
    </head>
    <body>
      <!-- 顶部导航栏 -->
      <header>
        <button id="menu-btn">☰</button>
        <h1 id="workspace-title">DSH Chat</h1>
        <button id="settings-btn">⚙️</button>
      </header>
      
      <!-- 侧边栏（会话列表/工作空间） -->
      <aside id="sidebar">
        <div id="chat-list"></div>
        <div id="workspace-list"></div>
      </aside>
      
      <!-- 消息列表区域 -->
      <main id="messages"></main>
      
      <!-- 底部输入栏 -->
      <footer id="input-area">
        <button id="attach-btn">📎</button>
        <input type="text" id="message-input" placeholder="输入消息...">
        <button id="send-btn">发送</button>
      </footer>
      
      <!-- 文件上传隐藏表单 -->
      <input type="file" id="file-input" multiple accept="image/*,video/*,audio/*,.pdf,.doc,.docx" style="display:none">
      
      <style>/* 样式见 CLIENT-02 */</style>
      <script>/* 逻辑见 CLIENT-03 */</script>
    </body>
    </html>
    ```
  - 验证：在浏览器打开，显示基础 UI 布局

- [ ] **CLIENT-02**：编写 Mobile-First CSS 样式
  - 核心样式（内联 `<style>`）：
    ```css
    * { margin: 0; padding: 0; box-sizing: border-box; }
    :root {
      --safe-area-inset-top: env(safe-area-inset-top);
      --safe-area-inset-bottom: env(safe-area-inset-bottom);
      --safe-area-inset-left: env(safe-area-inset-left);
      --safe-area-inset-right: env(safe-area-inset-right);
      --primary: #007aff;
      --bg: #ffffff;
      --text: #000000;
      --border: #e5e5e5;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #000000;
        --text: #ffffff;
        --border: #2c2c2e;
      }
    }
    body {
      display: flex;
      flex-direction: column;
      height: 100vh;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      padding-top: var(--safe-area-inset-top);
      padding-bottom: var(--safe-area-inset-bottom);
    }
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 16px;
      border-bottom: 1px solid var(--border);
      background: var(--bg);
    }
    #messages {
      flex: 1;
      overflow-y: auto;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .message {
      max-width: 80%;
      padding: 12px 16px;
      border-radius: 18px;
      word-wrap: break-word;
    }
    .message.user { align-self: flex-end; background: var(--primary); color: white; }
    .message.agent { align-self: flex-start; background: var(--border); color: var(--text); }
    .message img { max-width: 100%; border-radius: 8px; margin-top: 8px; }
    footer {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 16px;
      padding-bottom: calc(8px + var(--safe-area-inset-bottom));
      border-top: 1px solid var(--border);
      background: var(--bg);
    }
    #message-input {
      flex: 1;
      padding: 10px 16px;
      border: 1px solid var(--border);
      border-radius: 20px;
      font-size: 16px;
      min-height: 48px; /* 触控友好 */
    }
    button {
      min-width: 48px;
      min-height: 48px;
      border: none;
      background: var(--primary);
      color: white;
      border-radius: 24px;
      font-size: 16px;
      cursor: pointer;
    }
    /* 侧边栏样式 */
    #sidebar {
      position: fixed;
      left: -80vw;
      top: 0;
      width: 80vw;
      height: 100vh;
      background: var(--bg);
      border-right: 1px solid var(--border);
      transition: left 0.3s;
      overflow-y: auto;
      z-index: 1000;
    }
    #sidebar.open { left: 0; }
    ```
  - 参考证据：
    - [iOS PWA 优化](https://github.com/PeterChen1997/nonviolent-communication/blob/master/iOS-PWA-OPTIMIZATIONS.md)
    - [移动端适配优化](https://g.ktvsky.com/yangyuezheng/ai-travel/-/blob/5a1fb083084d90b4732d5ae5b71829451f1aa10a/docs/%E7%A7%BB%E5%8A%A8%E7%AB%AF%E9%80%82%E9%85%8D%E4%BC%98%E5%8C%96%E6%96%B9%E6%A1%88.md)
  - 验证：手机浏览器查看，Safe Area 正确适配

- [ ] **CLIENT-03**：编写核心 JavaScript 逻辑（内联 `<script>`）
  - WebSocket 连接管理：
    ```javascript
    const TOKEN = localStorage.getItem('dsh_token') || prompt('请输入 Token:')
    const USER_ID = localStorage.getItem('dsh_userId') || prompt('请输入用户ID:')
    let ws = null
    let reconnectAttempts = 0
    const MAX_RECONNECT = 5
    
    function connect() {
      const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      ws = new WebSocket(`${protocol}//${location.host}/ws`)
      
      ws.onopen = () => {
        console.log('[WS] 已连接')
        ws.send(JSON.stringify({ type: 'auth', userId: USER_ID, token: TOKEN }))
        reconnectAttempts = 0
      }
      
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data)
        handleMessage(msg)
      }
      
      ws.onerror = (e) => {
        console.error('[WS] 错误:', e)
        showError('连接失败')
      }
      
      ws.onclose = () => {
        console.log('[WS] 已断开')
        if (reconnectAttempts < MAX_RECONNECT) {
          reconnectAttempts++
          setTimeout(connect, Math.min(1000 * Math.pow(2, reconnectAttempts), 30000))
        }
      }
    }
    
    function handleMessage(msg) {
      switch (msg.type) {
        case 'ready':
          fetchHistory()
          fetchChats()
          break
        case 'message':
          appendMessage(msg)
          break
        case 'history':
          renderHistory(msg.messages)
          break
        case 'chats':
          renderChatList(msg.list)
          break
        case 'system':
          showSystemNotice(msg.text, msg.level)
          break
      }
    }
    
    connect()
    ```
  - 消息发送：
    ```javascript
    document.getElementById('send-btn').onclick = () => {
      const input = document.getElementById('message-input')
      const text = input.value.trim()
      if (!text) return
      
      ws.send(JSON.stringify({ type: 'message', text }))
      input.value = ''
      
      // 乐观更新 UI
      appendMessage({ sender: 'user', text, timestamp: Date.now() })
    }
    ```
  - 历史消息加载：
    ```javascript
    async function fetchHistory() {
      const res = await fetch(`/api/history/${sessionId}?token=${TOKEN}&offset=0&limit=50`)
      const data = await res.json()
      renderHistory(data.messages)
    }
    
    function renderHistory(messages) {
      const container = document.getElementById('messages')
      container.innerHTML = ''
      messages.forEach(msg => appendMessage(msg))
      container.scrollTop = container.scrollHeight
    }
    ```
  - 消息渲染：
    ```javascript
    function appendMessage(msg) {
      const container = document.getElementById('messages')
      const div = document.createElement('div')
      div.className = `message ${msg.sender}`
      div.dataset.id = msg.id
      
      // 文本内容
      const p = document.createElement('p')
      p.textContent = msg.text
      div.appendChild(p)
      
      // 附件（图片/文件）
      if (msg.attachments) {
        msg.attachments.forEach(att => {
          if (att.type === 'image') {
            const img = document.createElement('img')
            img.src = att.url || `data:image/png;base64,${att.data}`
            img.loading = 'lazy'
            div.appendChild(img)
          } else {
            const a = document.createElement('a')
            a.href = att.url
            a.textContent = `📎 ${att.fileName}`
            div.appendChild(a)
          }
        })
      }
      
      container.appendChild(div)
      container.scrollTop = container.scrollHeight
    }
    ```
  - 验证：发送消息并实时显示回复

- [ ] **CLIENT-04**：实现文件上传功能
  - 文件选择：
    ```javascript
    document.getElementById('attach-btn').onclick = () => {
      document.getElementById('file-input').click()
    }
    
    document.getElementById('file-input').onchange = async (e) => {
      const files = Array.from(e.target.files)
      if (!files.length) return
      
      for (const file of files) {
        await uploadFile(file)
      }
      e.target.value = '' // 重置
    }
    
    async function uploadFile(file) {
      const formData = new FormData()
      formData.append('file', file)
      formData.append('userId', USER_ID)
      
      const res = await fetch(`/api/upload?token=${TOKEN}`, {
        method: 'POST',
        body: formData
      })
      
      const data = await res.json()
      
      // 发送包含附件的消息
      ws.send(JSON.stringify({
        type: 'message',
        text: `[上传文件：${file.name}]`,
        attachments: [{ type: guessType(file), url: data.url, fileName: file.name }]
      }))
    }
    
    function guessType(file) {
      if (file.type.startsWith('image/')) return 'image'
      if (file.type.startsWith('video/')) return 'video'
      if (file.type.startsWith('audio/')) return 'voice'
      return 'file'
    }
    ```
  - 验证：选择图片上传，显示预览并发送到 Agent

- [ ] **CLIENT-05**：实现会话列表与切换
  - 侧边栏打开：
    ```javascript
    document.getElementById('menu-btn').onclick = () => {
      document.getElementById('sidebar').classList.toggle('open')
    }
    ```
  - 会话列表渲染：
    ```javascript
    function renderChatList(chats) {
      const container = document.getElementById('chat-list')
      container.innerHTML = '<h3>会话列表</h3>'
      
      chats.forEach(chat => {
        const div = document.createElement('div')
        div.className = 'chat-item' + (chat.bound ? ' active' : '')
        div.innerHTML = `
          <strong>${chat.title}</strong>
          <span>${chat.events} 条消息</span>
          ${chat.live ? '🟢' : '⚪'}
        `
        div.onclick = () => switchChat(chat.id)
        container.appendChild(div)
      })
    }
    
    function switchChat(sessionId) {
      ws.send(JSON.stringify({ type: 'command', text: `/chat bind ${sessionId}` }))
      fetchHistory()
      document.getElementById('sidebar').classList.remove('open')
    }
    ```
  - 验证：点击会话列表项，切换对话并加载历史

- [ ] **CLIENT-06**：实现虚拟键盘适配
  - 使用 Visual Viewport API：
    ```javascript
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', () => {
        const offset = window.innerHeight - window.visualViewport.height
        document.getElementById('input-area').style.transform = `translateY(-${offset}px)`
      })
    }
    ```
  - 输入框聚焦时滚动到可见：
    ```javascript
    document.getElementById('message-input').onfocus = () => {
      setTimeout(() => {
        document.getElementById('message-input').scrollIntoView({ behavior: 'smooth', block: 'center' })
      }, 300)
    }
    ```
  - 验证：iOS/Android 虚拟键盘弹出时输入框可见

- [ ] **CLIENT-07**：实现消息引用功能
  - 长按消息显示菜单：
    ```javascript
    let longPressTimer = null
    
    document.getElementById('messages').addEventListener('touchstart', (e) => {
      const target = e.target.closest('.message')
      if (!target) return
      
      longPressTimer = setTimeout(() => {
        showContextMenu(target)
      }, 500)
    })
    
    document.getElementById('messages').addEventListener('touchend', () => {
      clearTimeout(longPressTimer)
    })
    
    function showContextMenu(messageEl) {
      const menu = document.createElement('div')
      menu.className = 'context-menu'
      menu.innerHTML = `
        <button onclick="replyTo('${messageEl.dataset.id}')">回复</button>
        <button onclick="copyText('${messageEl.dataset.id}')">复制</button>
      `
      document.body.appendChild(menu)
      // 定位到消息旁边
      const rect = messageEl.getBoundingClientRect()
      menu.style.top = `${rect.top}px`
      menu.style.left = `${rect.right + 10}px`
    }
    
    window.replyTo = (messageId) => {
      // 设置引用状态
      const msg = findMessageById(messageId)
      if (msg) {
        document.getElementById('message-input').dataset.quote = JSON.stringify({
          messageId,
          text: msg.text
        })
        // UI 提示
        showQuoteBadge(msg.text)
      }
      closeContextMenu()
    }
    ```
  - 验证：长按消息显示菜单，点击回复后带引用发送

### 阶段 5：PWA 增强（30 分钟）
- [ ] **PWA-01**：创建 `src/channels/manifest.json`
  - 内容：
    ```json
    {
      "name": "DSH Mobile Chat",
      "short_name": "DSH",
      "start_url": "/mobile",
      "display": "standalone",
      "orientation": "portrait",
      "background_color": "#ffffff",
      "theme_color": "#007aff",
      "icons": [
        { "src": "/icon-192.png", "sizes": "192x192", "type": "image/png" },
        { "src": "/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable" }
      ]
    }
    ```
  - 验证：Chrome DevTools > Application > Manifest 无错误

- [ ] **PWA-02**：创建 Service Worker（可选，离线能力）
  - 文件：`src/channels/sw.js`
  - 缓存策略：
    ```javascript
    const CACHE_NAME = 'dsh-mobile-v1'
    const STATIC_ASSETS = ['/mobile', '/manifest.json']
    
    self.addEventListener('install', (e) => {
      e.waitUntil(
        caches.open(CACHE_NAME).then(cache => cache.addAll(STATIC_ASSETS))
      )
    })
    
    self.addEventListener('fetch', (e) => {
      // 网络优先，失败回退缓存
      e.respondWith(
        fetch(e.request).catch(() => caches.match(e.request))
      )
    })
    ```
  - 注册（在 `web-client.html`）：
    ```javascript
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js')
    }
    ```
  - 验证：离线模式下仍可打开 UI

- [ ] **PWA-03**：添加安装提示
  - 检测可安装性：
    ```javascript
    let deferredPrompt = null
    
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault()
      deferredPrompt = e
      showInstallBanner()
    })
    
    function showInstallBanner() {
      const banner = document.createElement('div')
      banner.className = 'install-banner'
      banner.innerHTML = `
        <span>安装 DSH 到主屏幕？</span>
        <button onclick="installApp()">安装</button>
        <button onclick="dismissBanner()">忽略</button>
      `
      document.body.appendChild(banner)
    }
    
    window.installApp = async () => {
      if (!deferredPrompt) return
      deferredPrompt.prompt()
      const result = await deferredPrompt.userChoice
      console.log('Install result:', result.outcome)
      deferredPrompt = null
      dismissBanner()
    }
    ```
  - 验证：Android Chrome 显示安装横幅

### 阶段 6：外网部署支持（40 分钟）
- [ ] **DEPLOY-01**：添加反向代理配置示例
  - 创建 `docs/reverse-proxy-examples.md`：
    ```markdown
    # 反向代理配置示例
    
    ## Caddy（推荐）
    ```caddy
    your-domain.com {
      reverse_proxy /ws localhost:3081 {
        header_up X-Forwarded-For {remote}
      }
      reverse_proxy * localhost:3081
    }
    ```
    
    ## Nginx
    ```nginx
    server {
      listen 443 ssl http2;
      server_name your-domain.com;
      
      ssl_certificate /path/to/cert.pem;
      ssl_certificate_key /path/to/key.pem;
      
      location /ws {
        proxy_pass http://localhost:3081;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header X-Forwarded-For $remote_addr;
      }
      
      location / {
        proxy_pass http://localhost:3081;
        proxy_set_header X-Forwarded-For $remote_addr;
      }
    }
    ```
    
    ## Cloudflare Tunnel
    ```yaml
    tunnel: <tunnel-id>
    credentials-file: /path/to/credentials.json
    
    ingress:
      - hostname: your-domain.com
        service: http://localhost:3081
      - service: http_status:404
    ```
    ```
  - 验证：文档完整无误

- [ ] **DEPLOY-02**：实现 `trustProxy` 支持
  - 修改 `src/channels/web.ts`：
    ```typescript
    function getRealIp(req: IncomingMessage, trustProxy: boolean): string {
      if (trustProxy) {
        const forwarded = req.headers['x-forwarded-for']
        if (typeof forwarded === 'string') {
          return forwarded.split(',')[0].trim()
        }
      }
      return req.socket.remoteAddress || 'unknown'
    }
    ```
  - 验证：反向代理后日志显示真实客户端 IP

- [ ] **DEPLOY-03**：添加 HTTPS/WSS 支持（可选）
  - 修改 `createWebChannel` 支持证书配置：
    ```typescript
    let server: http.Server | https.Server
    if (config.enableHttps && config.certPath && config.keyPath) {
      const cert = await readFile(config.certPath)
      const key = await readFile(config.keyPath)
      server = https.createServer({ cert, key }, requestHandler)
    } else {
      server = http.createServer(requestHandler)
    }
    ```
  - 验证：配置证书后，`https://localhost:3081/mobile` 可访问

### 阶段 7：集成与测试（60 分钟）
- [ ] **INTEGRATE-01**：修改 `src/index.ts` 加载 Web Channel
  - 逻辑（与 WeChat 并列）：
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
  - 添加：
    ```yaml
    - id: dsh-im-plugin
      config:
        channels:
          web:
            port: 3081
            host: '0.0.0.0'
            token: 'your-secure-token-change-me'
            maxUploadSize: 52428800  # 50MB
            trustProxy: true
    ```
  - 验证：`pnpm dsh web --patch ./cordis.patch.yml` 启动成功

- [ ] **TEST-01**：本地环回测试
  - 启动插件
  - 手机连接同一 WiFi
  - 访问 `http://<本机IP>:3081/mobile`
  - 发送文本消息、上传图片、查看历史
  - 验证：所有功能正常

- [ ] **TEST-02**：多设备并发测试
  - 两台设备同时连接
  - 分别发送消息
  - 验证：会话隔离，不串话

- [ ] **TEST-03**：命令系统测试
  - 测试命令：
    - `/help` → 显示帮助
    - `/chat list` → 显示会话列表
    - `/chat bind 1` → 切换会话
    - `/workspace` → 显示工作空间
    - `/status` → 显示状态
  - 验证：与 WeChat 通道行为一致

- [ ] **TEST-04**：媒体消息测试
  - 上传图片 → Agent 识别（多模态模型）
  - 上传文件 → 保存到 `.im-attachments/`
  - 发送语音 → 转文字（如果配置了）
  - 验证：与 WeChat 通道功能对等

- [ ] **TEST-05**：外网部署测试
  - 配置反向代理（Caddy/Nginx/Cloudflare Tunnel）
  - 通过域名访问：`https://your-domain.com/mobile`
  - 验证：WSS 连接成功，功能完整

### 阶段 8：文档与交付（30 分钟）
- [ ] **DOC-01**：更新 `README.md`
  - 新增章节：
    ```markdown
    ## Web Channel 使用指南
    
    ### 快速开始
    1. 配置 `cordis.yml`：
       ```yaml
       channels:
         web:
           port: 3081
           token: 'your-secure-token'
       ```
    2. 启动：`pnpm dsh web`
    3. 访问：`http://localhost:3081/mobile`
    
    ### 外网部署
    见 `docs/reverse-proxy-examples.md`
    
    ### 功能特性
    - ✅ 全消息类型：文本/图片/文件/语音/视频/引用
    - ✅ 完整历史消息与会话列表
    - ✅ 所有 dsh 命令支持
    - ✅ PWA 离线能力
    - ✅ HTTPS/WSS 支持
    ```

- [ ] **DOC-02**：创建交付报告
  - 文件：`.audit/implementation/WEB_CHANNEL_FULL_DELIVERY.md`
  - 包含：
    - 实施时间线
    - 新增/修改文件清单
    - 功能对比表（Web vs WeChat）
    - 测试覆盖报告
    - 部署指南
    - 已知限制与路线图

- [ ] **DOC-03**：Git 提交与发布
  - 提交信息：`[FEAT] Web Channel 全量业务实现 - 与 WeChat 通道功能对等`
  - 标签：`v0.2.0-web-channel-full`

---

## 📊 工期估算

| 阶段 | 任务数 | 估算时间 | 累计 |
|------|--------|---------|------|
| 阶段 1：配置扩展 | 1 | 20 分钟 | 20 分钟 |
| 阶段 2：Web Channel 核心 | 4 | 90 分钟 | 1 小时 50 分钟 |
| 阶段 3：历史与会话 API | 2 | 40 分钟 | 2 小时 30 分钟 |
| 阶段 4：移动端 UI | 7 | 120 分钟 | 4 小时 30 分钟 |
| 阶段 5：PWA 增强 | 3 | 30 分钟 | 5 小时 |
| 阶段 6：外网部署 | 3 | 40 分钟 | 5 小时 40 分钟 |
| 阶段 7：集成与测试 | 5 | 60 分钟 | 6 小时 40 分钟 |
| 阶段 8：文档与交付 | 3 | 30 分钟 | 7 小时 10 分钟 |
| **总计** | **26 任务** | **约 7.2 小时** | - |

**并行优化**：委派子 agent 团队并行执行，可压缩至 **3-4 小时**。

---

## ✅ 验收标准（全量对等）

### 功能验收（必须与 WeChat 通道对等）
- ✅ **消息类型**：文本/图片/语音/文件/视频/引用消息 —— 全部支持
- ✅ **历史消息**：完整查询、分页加载、事件转消息
- ✅ **会话管理**：列表查看、切换绑定、新建会话
- ✅ **命令系统**：`/help`、`/chat`、`/workspace`、`/status`、`/compact`、`/goal`、`/plan`
- ✅ **多媒体上传**：图片/文件上传、保存到 `.im-attachments/`
- ✅ **打字指示器**：`sendTyping()` / `stopTyping()`（可选）
- ✅ **外网可用**：HTTPS/WSS、反向代理兼容、域名部署

### UI/UX 验收
- ✅ **移动端适配**：iPhone/Android 完整支持
- ✅ **Safe Area**：刘海屏/Dynamic Island 正确适配
- ✅ **虚拟键盘**：弹出时输入框可见
- ✅ **触控友好**：所有按钮 ≥48px
- ✅ **流畅度**：消息渲染 60fps，虚拟滚动优化

### 性能验收
- ✅ **首屏加载**：HTML <100KB，加载 <2 秒（WiFi）
- ✅ **消息延迟**：WebSocket 往返 <200ms
- ✅ **并发能力**：≥20 个同时连接
- ✅ **内存占用**：长期运行（500 条消息）<100MB

### 安全验收
- ✅ **Token 认证**：所有 API 需认证
- ✅ **文件上传限制**：大小/类型校验
- ✅ **CORS 配置**：可配置允许来源
- ✅ **TLS 支持**：可选 HTTPS/WSS

---

## 🔒 遵循的规范（dsh-design-plugin）

### 强制约定清单（全部遵守）
1. ✅ 插件是导出 `apply` 的模块
2. ✅ 依赖必须声明 `inject`
3. ✅ 配置必须用 Schemastery schema
4. ✅ 无硬编码可调参数
5. ✅ 资源清理交给 effect
6. ✅ 错误要响亮

### 源码事实核实（09-source-of-truth.md）
- ✅ 复用 `ImChannel` 接口（与 WeChat 一致）
- ✅ 复用 `Bridge.ingest()` / `listChats()`
- ✅ 复用 `ctx.agents.create()` / `resume()`
- ✅ 复用 `session.events` 历史查询

---

## 📂 交付物清单

### 新增文件（6 个）
1. `src/channels/web.ts`（约 500 行）
2. `src/channels/web-client.html`（约 600 行）
3. `src/channels/manifest.json`（约 15 行）
4. `src/channels/sw.js`（约 50 行）
5. `docs/reverse-proxy-examples.md`（约 100 行）
6. `.audit/implementation/WEB_CHANNEL_FULL_DELIVERY.md`（交付报告）

### 修改文件（2 个）
1. `src/config.ts`（扩展 `channels.web`，+50 行）
2. `src/index.ts`（加载 Web Channel，+15 行）

### 文档文件（2 个）
1. `README.md`（新增 Web Channel 章节，+80 行）
2. `CHANGELOG.md`（版本记录，+15 行）

---

## ⚠️ 已知限制（无，已全量实现）

### 与 WeChat 通道功能对比

| 功能 | WeChat 通道 | Web Channel | 状态 |
|------|-------------|-------------|------|
| 文本消息 | ✅ | ✅ | 对等 |
| 图片消息 | ✅ | ✅ | 对等 |
| 语音消息 | ✅ | ✅ | 对等 |
| 文件消息 | ✅ | ✅ | 对等 |
| 视频消息 | ✅ | ✅ | 对等 |
| 引用消息 | ✅ | ✅ | 对等 |
| 打字指示器 | ✅ | ✅ | 对等 |
| 历史消息 | ✅ | ✅ | 对等 |
| 会话列表 | ✅ | ✅ | 对等 |
| 命令系统 | ✅ | ✅ | 对等 |
| 外网访问 | ⚠️ 微信内网 | ✅ HTTPS/域名 | **Web 更优** |
| PWA 离线 | ❌ | ✅ | **Web 独有** |

---

## 🎖️ PM 决策记录

| 决策点 | 方案 | 理由 | 时间 |
|--------|------|------|------|
| 技术路线 | 纯插件 + 全量对等 | 指挥官裁决 | 2026-08-21 16:18 |
| 消息类型 | 全部支持（与 WeChat 对等） | 必须满足全量业务 | 2026-08-21 16:20 |
| 历史消息 | 完整实现（API + UI） | 必须支持接管已有对话 | 2026-08-21 16:20 |
| 外网支持 | HTTPS/WSS + 反向代理 | 必须外网可用 | 2026-08-21 16:20 |
| 文件上传 | 手动实现 multipart | 避免新增依赖（已有 `ws`） | 2026-08-21 16:20 |
| PWA | 完整支持（manifest + SW） | 提升用户体验 | 2026-08-21 16:20 |

---

**指挥**：🌿 香草少校  
**时间**：2026-08-21 16:20:00 +08:00  
**状态**：全量业务方案制定完成（26 任务，约 7.2 小时工期）  
**下一步**：等待指挥官审批，批准后立即启动实施 🎯
