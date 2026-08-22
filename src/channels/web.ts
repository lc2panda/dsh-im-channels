// Input: Web 通道配置（WebChannelConfig）+ dsh Context
// Output: 实现 ImChannel 的 Web 通道（WebSocket + HTTP 服务器 + 静态页/附件伺服 + 历史/会话 API + GUI 门禁代理）
// Pos: 第二个 IM 通道实现（与 WeChat 并列）；浏览器通过 ws://host:port/ws 接入；guiProxy 模式下作为 GUI 的带 Token 门禁网关
import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http'
import { createServer as createHttpsServer } from 'node:https'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer, WebSocket } from 'ws'
import type { Context } from '@deepseek-ai/cordis'
import type { Session } from '@deepseek-ai/dsh-session'
import type { ImAttachment, ImChannel, ImMessage, ImSendContent } from '../types.js'

export interface WebChannelConfig {
  /** 监听端口，默认 3081 */
  port?: number
  /** 监听地址，默认 127.0.0.1（本地）或 0.0.0.0（所有网卡） */
  host?: string
  /** 认证 token（缺省自动生成并在启动日志打印） */
  token?: string
  /** 文件上传大小限制（字节），默认 50MB */
  maxUploadSize?: number
  /** 是否启用 HTTPS（需提供证书） */
  enableHttps?: boolean
  /** TLS 证书路径 */
  certPath?: string
  /** TLS 私钥路径 */
  keyPath?: string
  /** 是否信任反向代理（X-Forwarded-For 头） */
  trustProxy?: boolean
  /** CORS 允许来源，默认 '*' */
  corsOrigin?: string
  /** 附件保存目录（相对进程 cwd），默认 .im-attachments */
  attachmentsDir?: string
  /**
   * GUI 门户模式：配置目标（如 http://127.0.0.1:3080）后，其余 HTTP/WS 请求经
   * token 门禁校验反向代理到该 GUI；无 token 的页面导航返回门禁输入页。留空关闭。
   * 注意：不要在 dsh web 进程内指向自身端口（自环），供独立网关进程使用。
   */
  guiProxy?: string
}

/** 本文件所在目录（ESM：无 __dirname，用 import.meta.url 推导；兼容 tsx 源码态与 dist 编译态） */
const MODULE_DIR = dirname(fileURLToPath(import.meta.url))

/** web-client.html 解析：优先同目录（dist/channels），回退源码 src/channels（tsx 直跑场景） */
async function resolveStaticAsset(name: string): Promise<Buffer> {
  const candidates = [
    join(MODULE_DIR, name),
    join(MODULE_DIR, `../../src/channels/${name}`),
  ]
  for (const p of candidates) {
    try {
      return await readFile(p)
    } catch {
      // 尝试下一个候选路径
    }
  }
  throw new Error(`[im/web] 静态资源未找到: ${name}（已尝试：${candidates.join(', ')}）`)
}

/** 会话列表桥接能力：与 Bridge.listChats 同源，保证 /chat bind 序号与本列表索引一致 */
export interface WebChannelBridgeApi {
  listChats(channel: ImChannel, userId: string): Promise<
    Array<{ index: number; id: string; title: string; events: number; live: boolean; bound: boolean }>
  >
}

/** 创建 Web 通道（WebSocket + HTTP 服务器；ctx 用于历史查询，bridgeApi 用于会话列表） */
export function createWebChannel(config: WebChannelConfig, ctx: Context, bridgeApi?: WebChannelBridgeApi): ImChannel {
  const port = config.port ?? 3081
  const host = config.host ?? '127.0.0.1'
  const token = config.token || generateToken()
  const corsOrigin = config.corsOrigin ?? '*'
  const maxUploadSize = config.maxUploadSize ?? 50 * 1024 * 1024
  const attachmentsDir = config.attachmentsDir || '.im-attachments'
  /** GUI 门禁代理目标（如 http://127.0.0.1:3080）；空 = 关闭门户模式 */
  const guiProxy = config.guiProxy?.trim().replace(/\/+$/, '') || ''

  /** 连接池：userId → WebSocket（重复接入顶替旧连接） */
  const connections = new Map<string, WebSocket>()
  let messageHandler: ((msg: ImMessage) => void) | null = null
  let httpServer: ReturnType<typeof createServer> | ReturnType<typeof createHttpsServer> | undefined
  /** 心跳定时器 disposer */
  let heartbeatTimer: ReturnType<typeof setInterval> | undefined

  const wss = new WebSocketServer({ noServer: true })

  /** 心跳：30s 一轮 ping，两轮无 pong 判死断开（计划 PERF-01 承诺项） */
  function startHeartbeat() {
    heartbeatTimer = setInterval(() => {
      for (const [userId, ws] of connections) {
        if ((ws as any).__dead) {
          connections.delete(userId)
          ws.terminate()
          continue
        }
        ;(ws as any).__dead = true
        ws.ping()
      }
    }, 30_000)
  }

  wss.on('connection', (ws: WebSocket, userId: string) => {
    console.log(`[im/web] 用户 ${userId} 已连接（当前 ${connections.size + 1} 个连接）`)
    // 同一 userId 旧连接顶替（单设备语义）
    const old = connections.get(userId)
    if (old && old.readyState === WebSocket.OPEN) old.close(4003, 'Replaced by new connection')
    connections.set(userId, ws)
    ;(ws as any).__dead = false
    ws.on('pong', () => { (ws as any).__dead = false })

    void (async () => {
      try {
        ws.send(JSON.stringify({ type: 'ready', userId, timestamp: Date.now() }))
      } catch { /* 连接刚开不应失败 */ }
    })()

    ws.on('message', (data: Buffer) => {
      let msg: any
      try {
        msg = JSON.parse(data.toString())
      } catch {
        ws.send(JSON.stringify({ type: 'error', message: '消息格式错误（非 JSON）' }))
        return
      }
      void handleWsMessage(ws, userId, msg).catch((err) => {
        console.error('[im/web] 入站消息处理失败:', err)
        try { ws.send(JSON.stringify({ type: 'error', message: '消息处理失败' })) } catch { /* ignore */ }
      })
    })

    ws.on('close', () => {
      console.log(`[im/web] 用户 ${userId} 已断开`)
      if (connections.get(userId) === ws) connections.delete(userId)
    })

    ws.on('error', (err) => console.error('[im/web] WebSocket 错误:', err))
  })

  /** WS 消息路由：仅接受已认证连接的 message/typing 帧 */
  async function handleWsMessage(ws: WebSocket, userId: string, msg: any) {
    switch (msg.type) {
      case 'message': {
        if (!messageHandler) {
          console.warn('[im/web] 收到消息但 handler 未注册')
          break
        }
        const text = typeof msg.text === 'string' ? msg.text : ''
        console.log(`[im/web] 入站消息: ${userId} → ${text.slice(0, 30) || '(媒体)'}`)
        const attachments = await resolveInboundAttachments(msg.attachments)
        if (!text.trim() && attachments.length === 0) {
          ws.send(JSON.stringify({ type: 'error', message: '空消息（无文本也无附件）' }))
          return
        }
        const quote = adaptQuote(msg.quote)
        const kind: ImMessage['kind'] =
          attachments.find((a) => a.type === 'image') ? 'image'
          : attachments.find((a) => a.type === 'voice') ? 'voice'
          : attachments.find((a) => a.type === 'video') ? 'video'
          : attachments.length ? 'file' : 'text'
        const imMsg: ImMessage = {
          userId,
          text: text || '[媒体消息]',
          attachments: attachments.length ? attachments : undefined,
          quote,
          kind,
        }
        messageHandler(imMsg)
        break
      }
      case 'typing':
        // 客户端打字状态暂无下游消费，忽略
        break
      default:
        console.log(`[im/web] 未知消息类型: ${msg.type}`)
    }
  }

  /** 把客户端上报的附件描述（url 引用）落为真 Buffer 附件（Bridge 媒体链路要求 data 字节） */
  async function resolveInboundAttachments(list: any): Promise<ImAttachment[]> {
    if (!Array.isArray(list)) return []
    const out: ImAttachment[] = []
    for (const item of list.slice(0, 10)) {
      if (!item || typeof item !== 'object') continue
      const type: ImAttachment['type'] = ['image', 'file', 'video', 'voice'].includes(item.type) ? item.type : 'file'
      if (typeof item.url === 'string' && item.url.startsWith('/attachments/')) {
        try {
          const data = await readAttachmentFile(item.url)
          out.push({
            type,
            data,
            fileName: sanitizeName(item.fileName) || item.url.split('/').pop(),
            size: data.length,
          })
          continue
        } catch (err) {
          console.warn('[im/web] 附件读取失败:', item.url, (err as Error).message)
          continue
        }
      }
      // 兼容小体积 base64 直传
      if (typeof item.dataBase64 === 'string') {
        try {
          const data = Buffer.from(item.dataBase64, 'base64')
          out.push({ type, data, fileName: sanitizeName(item.fileName), size: data.length })
        } catch { /* 非法 base64 忽略 */ }
      }
    }
    return out
  }

  function adaptQuote(q: any): ImMessage['quote'] {
    if (!q || typeof q !== 'object') return undefined
    const text = typeof q.text === 'string' ? q.text : ''
    const title = typeof q.title === 'string' ? q.title : undefined
    return text || title ? { text, title, type: 'quote' } : undefined
  }

  // ---------- HTTP ----------

  async function handleRequest(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url || '/', `http://${req.headers.host}`)
    res.setHeader('Access-Control-Allow-Origin', corsOrigin)
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
    if (req.method === 'OPTIONS') { res.writeHead(200); res.end(); return }

    try {
      // 静态页（无需认证）。guiProxy 门户模式下 `/` 让位给 GUI 代理，IM 页固定走 /mobile
      if (req.method === 'GET' && url.pathname === '/mobile') {
        const html = await resolveStaticAsset('web-client.html')
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(html)
        return
      }
      // Service Worker / PWA 图标（无需认证）
      if (req.method === 'GET' && url.pathname === '/sw.js') {
        res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Service-Worker-Allowed': '/' })
        res.end(await resolveStaticAsset('sw.js'))
        return
      }
      if (req.method === 'GET' && (url.pathname === '/icon-192.png' || url.pathname === '/icon-512.png')) {
        const file = url.pathname.slice(1)
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' })
        res.end(await resolveStaticAsset(file))
        return
      }
      // PWA manifest（无需认证）
      if (req.method === 'GET' && url.pathname === '/manifest.json') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          name: 'DSH Mobile Chat',
          short_name: 'DSH',
          start_url: '/mobile',
          display: 'standalone',
          orientation: 'portrait',
          background_color: '#ffffff',
          theme_color: '#007aff',
          icons: [
            { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
          ],
        }))
        return
      }
      // 健康检查（无需认证）
      if (req.method === 'GET' && url.pathname === '/api/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ status: 'ok', connections: connections.size }))
        return
      }

      const isOwnApi =
        (req.method === 'POST' && url.pathname === '/api/upload') ||
        (req.method === 'GET' && url.pathname.startsWith('/attachments/')) ||
        (req.method === 'GET' && url.pathname.startsWith('/api/history/')) ||
        (req.method === 'GET' && url.pathname === '/api/chats') ||
        (req.method === 'POST' && url.pathname === '/api/mobile-probe')

      // GUI 门户模式：非通道自有路径一律经门禁反代到本地 GUI（裁决：公网入口必须 Token 保护）
      if (guiProxy && !isOwnApi) {
        if (!httpAuthed(req, url)) {
          // 页面导航 → 门禁输入页；数据类请求 → 401 JSON
          const accept = req.headers.accept || ''
          if (req.method === 'GET' && accept.includes('text/html')) {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
            res.end(gatePageHtml())
            return
          }
          res.writeHead(401, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: 'Unauthorized' }))
          return
        }
        proxyToGui(req, res)
        return
      }

      // 移动端 DOM 探针回传（适配迭代数据源）
      if (req.method === 'POST' && url.pathname === '/api/mobile-probe') {
        const chunks: Buffer[] = []
        for await (const c of req) chunks.push(c as Buffer)
        try {
          console.log('[im/web][mobile-probe]', Buffer.concat(chunks).toString().slice(0, 2000))
        } catch { /* 忽略非法体 */ }
        res.writeHead(204)
        res.end()
        return
      }

      // 以下为通道自有 API，需要认证
      if (!httpAuthed(req, url)) {
        res.writeHead(401, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'Unauthorized' }))
        return
      }
      if (req.method === 'POST' && url.pathname === '/api/upload') {
        await handleUpload(req, res)
        return
      }
      if (req.method === 'GET' && url.pathname.startsWith('/attachments/')) {
        await serveAttachment(url, res)
        return
      }
      if (req.method === 'GET' && url.pathname.startsWith('/api/history/')) {
        await handleHistory(res, url)
        return
      }
      if (req.method === 'GET' && url.pathname === '/api/chats') {
        await handleChats(res, url)
        return
      }
      res.writeHead(404, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'Not Found' }))
    } catch (err) {
      console.error('[im/web] HTTP 处理失败:', err)
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'Internal Error' }))
      } else {
        res.destroy()
      }
    }
  }

  /** HTTP 认证：Authorization: Bearer <token> / ?token= / Cookie dsh_gate=<token>（门禁页写入） */
  function httpAuthed(req: IncomingMessage, url: URL): boolean {
    const header = req.headers.authorization
    const bearer = header?.startsWith('Bearer ') ? header.slice(7) : undefined
    const query = url.searchParams.get('token') ?? undefined
    const cookie = /(?:^|;\s*)dsh_gate=([^\s;]+)/.exec(req.headers.cookie || '')?.[1]
    const presented = bearer ?? query ?? cookie
    return Boolean(presented) && presented === token
  }

  /** POST /api/upload：multipart/form-data 单文件上传 → 存附件目录 → 返回可访问 URL */
  async function handleUpload(req: IncomingMessage, res: ServerResponse) {
    const contentType = req.headers['content-type'] || ''
    const boundary = extractBoundary(contentType)
    if (!contentType.includes('multipart/form-data') || !boundary) {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'Invalid Content-Type（需 multipart/form-data）' }))
      return
    }

    const chunks: Buffer[] = []
    let totalSize = 0
    for await (const chunk of req) {
      totalSize += chunk.length
      if (totalSize > maxUploadSize) {
        res.writeHead(413, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: `文件超过大小限制 ${Math.floor(maxUploadSize / 1024 / 1024)}MB` }))
        req.destroy()
        return
      }
      chunks.push(chunk as Buffer)
    }

    const parts = parseMultipart(Buffer.concat(chunks), boundary)
    const filePart = parts.find((p) => p.filename)
    if (!filePart?.filename) {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: '未找到文件字段' }))
      return
    }

    const userIdField = parts.find((p) => p.name === 'userId')?.data.toString() || ''
    const safeUserId = sanitizeSegment(userIdField) || 'unknown'
    const safeName = sanitizeName(filePart.filename) || `upload-${Date.now()}`
    const storedName = `${Date.now()}-${safeName}`
    const userDir = join(process.cwd(), attachmentsDir, safeUserId)
    await mkdir(userDir, { recursive: true })
    await writeFile(join(userDir, storedName), filePart.data)

    console.log(`[im/web] 附件已保存: ${safeUserId}/${storedName}（${filePart.data.length} 字节，来自 ${realIpOf(req)}）`)
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({
      url: `/attachments/${safeUserId}/${storedName}`,
      fileName: safeName,
      size: filePart.data.length,
    }))
  }

  /** GET /attachments/<userId>/<name>：伺服已上传附件（路径穿越防护 + 扩展名推断 Content-Type） */
  async function serveAttachment(url: URL, res: ServerResponse) {
    const rel = url.pathname.replace(/^\/attachments\//, '')
    const parts = rel.split('/').map((s) => sanitizeSegment(decodeURIComponent(s)))
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'Bad attachment path' }))
      return
    }
    const [userIdSeg, nameSeg] = parts
    const attachmentsRoot = normalize(join(process.cwd(), attachmentsDir))
    const filePath = join(attachmentsRoot, userIdSeg, nameSeg)
    if (!normalize(filePath).startsWith(attachmentsRoot)) {
      res.writeHead(403, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'Forbidden' }))
      return
    }
    try {
      const data = await readFile(filePath)
      res.writeHead(200, { 'Content-Type': contentTypeByName(filePath) })
      res.end(data)
    } catch {
      res.writeHead(404, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'Not Found' }))
    }
  }

  async function readAttachmentFile(urlPath: string): Promise<Buffer> {
    const parts = urlPath.replace(/^\/attachments\//, '').split('/').map((s) => sanitizeSegment(decodeURIComponent(s)))
    if (parts.length !== 2 || !parts[0] || !parts[1]) throw new Error('bad path')
    return readFile(join(process.cwd(), attachmentsDir, parts[0], parts[1]))
  }

  /** GET /api/history/:sessionId?offset&limit：session 事件 → UI 消息（事件类型以 .d.ts 为准） */
  async function handleHistory(res: ServerResponse, url: URL) {
    const sessionIdStr = decodeURIComponent(url.pathname.split('/').pop() || '')
    if (!sessionIdStr) {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'Missing sessionId' }))
      return
    }
    const offset = Math.max(0, parseInt(url.searchParams.get('offset') || '0', 10) || 0)
    const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit') || '50', 10) || 50))

    const session: Session | undefined = ctx.sessions.get(sessionIdStr as never)
    if (!session) {
      res.writeHead(404, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'Session not found' }))
      return
    }

    const events = session.events
    const window_ = events.slice(Math.max(0, events.length - offset - limit), events.length - offset)
    const messages = window_.flatMap((ev) => {
      const e = ev as unknown as { type: string; data?: any }
      if (e.type === 'user/message') {
        const text = textOfBlocks(e.data?.content)
        return text ? [{ sender: 'user', text }] : []
      }
      if (e.type === 'assistant/message') {
        const text = textOfBlocks(e.data?.message?.content)
        return text ? [{ sender: 'agent', text }] : []
      }
      return []
    }).reverse() // UI 惯例：旧→新

    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ messages, total: events.length, hasMore: offset + limit < events.length }))
  }

  /** GET /api/chats?userId=：会话列表（优先 bridge.listChats 保证 /chat bind 序号一致；否则回退 web 前缀过滤） */
  async function handleChats(res: ServerResponse, url: URL) {
    const userId = sanitizeSegment(url.searchParams.get('userId') || '')
    if (!userId) {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'Missing userId' }))
      return
    }

    let chats: Array<{ index: number; id: string; title: string; events: number; live: boolean; bound: boolean }>
    if (bridgeApi) {
      // 与 IM 命令系统同源的列表：/chat bind <index> 直接可用
      chats = await bridgeApi.listChats(selfChannel, userId)
    } else {
      const prefix = `web:${userId}:`
      chats = ctx.sessions.list()
        .filter((s) => String(s.id).startsWith(prefix))
        .map((s, index) => ({
          index: index + 1,
          id: String(s.id),
          title: titleOf(s),
          events: s.events.length,
          live: Boolean(ctx.agents?.get?.(s.id)),
          bound: false,
        }))
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ chats }))
  }

  /** 会话标题：sessionTitle 快照优先，fallback 首条用户消息前 40 字 */
  function titleOf(session: Session): string {
    const svc = (ctx as { sessionTitle?: { get(s: Session): { title: string } | undefined } }).sessionTitle
    const snap = svc?.get(session)?.title?.trim()
    if (snap) return snap.slice(0, 40)
    for (const ev of session.events as unknown as Array<{ type: string; data?: any }>) {
      if (ev.type !== 'user/message') continue
      const text = textOfBlocks(ev.data?.content)
      if (text.trim()) return text.trim().slice(0, 40)
    }
    return 'IM 对话'
  }

  // ---------- 生命周期 ----------

  async function start() {
    if (config.enableHttps && config.certPath && config.keyPath) {
      const [cert, key] = await Promise.all([readFile(config.certPath), readFile(config.keyPath)])
      httpServer = createHttpsServer({ cert, key }, handleRequest)
      console.log('[im/web] HTTPS 模式启动')
    } else {
      httpServer = createServer(handleRequest)
      console.log('[im/web] HTTP 模式启动')
    }

    // WS upgrade：/ws = IM 通道（首帧 auth）；其余路径在 guiProxy 模式下经门禁代理到 GUI
    httpServer.on('upgrade', (req, socket, head) => {
      const url = new URL(req.url || '/', `http://${req.headers.host}`)
      if (url.pathname !== '/ws') {
        // GUI 门户：token 门禁通过则透传升级（GUI 实时通信），否则拒绝
        if (guiProxy && httpAuthed(req, url)) {
          proxyWsUpgrade(req, socket, head)
          return
        }
        console.warn(`[im/web] WS 升级被拒（${url.pathname}，来自 ${realIpOf(req)}）`)
        socket.destroy()
        return
      }
      const urlToken = url.searchParams.get('token')
      if (urlToken && urlToken !== token) {
        console.warn(`[im/web] upgrade token 校验失败（来自 ${realIpOf(req)}）`)
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n')
        socket.destroy()
        return
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        const timer = setTimeout(() => ws.close(4001, 'Authentication timeout'), 5_000)
        const onFirst = (data: Buffer) => {
          clearTimeout(timer)
          ws.off('message', onFirst)
          try {
            const msg = JSON.parse(data.toString())
            if (msg?.type === 'auth' && typeof msg.userId === 'string' && sanitizeSegment(msg.userId) && msg.token === token) {
              wss.emit('connection', ws, sanitizeSegment(msg.userId))
              return
            }
            console.warn('[im/web] auth 首帧校验失败')
            ws.close(4001, 'Invalid auth')
          } catch {
            ws.close(4002, 'Invalid message')
          }
        }
        ws.on('message', onFirst)
        ws.once('close', () => clearTimeout(timer))
      })
    })

    await new Promise<void>((resolve, reject) => {
      httpServer!.once('error', reject)
      httpServer!.listen(port, host, () => resolve())
    })
    startHeartbeat()

    const displayHost = host === '0.0.0.0' ? '<本机IP>' : host
    console.log(`[im/web] 监听 ${host}:${port}`)
    console.log(`[im/web] 页面: http://${displayHost}:${port}/mobile`)
    console.log(`[im/web] Token: ${token}${config.token ? '' : '（自动生成，建议在 cordis.yml 固化）'}`)
  }

  function stop() {
    if (heartbeatTimer) clearInterval(heartbeatTimer)
    heartbeatTimer = undefined
    for (const ws of connections.values()) {
      try { ws.close(1001, 'Server stopping') } catch { /* ignore */ }
    }
    connections.clear()
    wss.close()
    httpServer?.close()
    console.log('[im/web] 服务器已停止')
  }

  // ---------- ImChannel 出站 ----------

  /** 自引用：供 bridgeApi.listChats(channel, userId) 使用（先建对象再返回） */
  const selfChannel: ImChannel = {
    name: 'web',

    start,
    stop,

    onMessage(handler) {
      messageHandler = handler
    },

    async send(userId, content) {
      const ws = connections.get(userId)
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        console.warn(`[im/web] 用户 ${userId} 未在线，丢弃出站消息`)
        return
      }

      let caption = ''
      let attachment: Record<string, unknown> | undefined
      console.log(`[im/web] 出站到 ${userId}: ${typeof content === 'string' ? content.slice(0, 40) : Object.keys(content as object).join(',')}`)

      if (typeof content === 'string') {
        caption = content
      } else if ('text' in content && content.text !== undefined) {
        caption = content.text
      } else if ('image' in content && content.image) {
        attachment = await storeOutboundBuffer(userId, content.image, 'png', 'image')
        caption = content.caption || '[图片]'
      } else if ('video' in content && content.video) {
        attachment = await storeOutboundBuffer(userId, content.video, 'mp4', 'video')
        caption = content.caption || '[视频]'
      } else if ('file' in content && content.file) {
        const ext = content.fileName?.split('.').pop() || 'bin'
        attachment = await storeOutboundBuffer(userId, content.file, ext, 'file', content.fileName)
        caption = content.caption || `[文件：${content.fileName ?? 'unnamed'}]`
      } else if ('url' in content && content.url) {
        attachment = { type: 'file', url: content.url, fileName: content.fileName }
        caption = content.caption || content.url
      }

      ws.send(JSON.stringify({
        type: 'message',
        sender: 'agent',
        text: caption,
        attachment,
        timestamp: Date.now(),
      }))
    },

    async sendTyping(userId) {
      const ws = connections.get(userId)
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'typing', status: true }))
    },

    async stopTyping(userId) {
      const ws = connections.get(userId)
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'typing', status: false }))
    },
  }

  /** 出站二进制落盘为附件并生成下载 URL */
  async function storeOutboundBuffer(
    userId: string,
    data: Buffer,
    ext: string,
    type: 'image' | 'video' | 'file',
    fileName?: string,
  ): Promise<Record<string, unknown>> {
    const safeUserId = sanitizeSegment(userId) || 'unknown'
    const name = `${Date.now()}-${sanitizeName(fileName) || `outbound.${ext}`}`
    const userDir = join(process.cwd(), attachmentsDir, safeUserId)
    await mkdir(userDir, { recursive: true })
    await writeFile(join(userDir, name), data)
    return { type, url: `/attachments/${safeUserId}/${name}`, fileName: fileName || name, size: data.length }
  }

  function realIpOf(req: IncomingMessage): string {
    if (config.trustProxy) {
      const fwd = req.headers['x-forwarded-for']
      if (typeof fwd === 'string') return fwd.split(',')[0].trim()
    }
    return req.socket.remoteAddress || 'unknown'
  }

  /** 不可变静态资源内存缓存（带 rev/哈希的 assets 与 plugin bundles），LRU 上限 64MB */
  const staticCache = new Map<string, { body: Buffer; type: string; at: number }>()
  const STATIC_CACHE_LIMIT = 64 * 1024 * 1024
  const isCacheableStatic = (p: string) => p.startsWith('/assets/') || p.startsWith('/plugins/')

  return selfChannel

  function proxyToGui(req: IncomingMessage, res: ServerResponse): void {
    const target = new URL(guiProxy)
    const headers: Record<string, string | string[]> = { ...req.headers, host: target.host }
    // trust fence 对策：外域 Origin/Referer 会 403，统一改写为 GUI 自身源
    const localOrigin = `http://${target.host}`
    if (headers.origin) headers.origin = localOrigin
    if (headers.referer) headers.referer = localOrigin + '/'
    if (config.trustProxy) {
      const ip = realIpOf(req)
      headers['x-forwarded-for'] = req.headers['x-forwarded-for']
        ? `${req.headers['x-forwarded-for']}, ${ip}`
        : ip
      headers['x-forwarded-proto'] = 'https'
    }

    // 静态资源：命中缓存直出（秒回且不受上游抖动影响）
    if (req.method === 'GET' && isCacheableStatic(req.url || '')) {
      const hit = staticCache.get(req.url!)
      if (hit) {
        hit.at = Date.now()
        res.writeHead(200, { 'Content-Type': hit.type, 'Cache-Control': 'public, max-age=86400' })
        res.end(hit.body)
        return
      }
    }
    const cacheable = req.method === 'GET' && isCacheableStatic(req.url || '')

    const up = httpRequest(
      { host: target.hostname, port: target.port || 80, path: req.url, method: req.method, headers },
      (pres) => {
        // 可缓存的 200 响应：收集后同时写缓存与客户端（大资源上限内）
        if (cacheable && pres.statusCode === 200) {
          const chunks: Buffer[] = []
          let size = 0
          pres.on('data', (c: Buffer) => {
            size += c.length
            if (size <= STATIC_CACHE_LIMIT) chunks.push(c)
          })
          pres.on('end', () => {
            if (size <= STATIC_CACHE_LIMIT) {
              const body = Buffer.concat(chunks)
              if (staticCache.size > 32) {
                const oldest = [...staticCache.entries()].sort((a, b) => a[1].at - b[1].at)[0]
                if (oldest) staticCache.delete(oldest[0])
              }
              staticCache.set(req.url!, {
                body,
                type: (pres.headers['content-type'] as string) || 'application/octet-stream',
                at: Date.now(),
              })
            }
            const type = pres.headers['content-type'] || 'application/octet-stream'
            res.writeHead(200, { 'Content-Type': type, 'Content-Length': size })
            res.end(Buffer.concat(chunks))
          })
          pres.on('error', () => res.destroy())
          return
        }
        // GUI 页面响应：注入移动端适配层（窄屏抽屉化 + 安全区 + DOM 探针）
        const ctype = String(pres.headers['content-type'] || '')
        if (req.method === 'GET' && ctype.includes('text/html')) {
          const chunks: Buffer[] = []
          pres.on('data', (c: Buffer) => chunks.push(c as Buffer))
          pres.on('end', () => {
            let html = Buffer.concat(chunks).toString('utf-8')
            const injection = mobileAdapterHtml()
            html = html.includes('</head>')
              ? html.replace('</head>', injection + '\n</head>')
              : html + injection
            const out = Buffer.from(html)
            res.writeHead(pres.statusCode || 200, {
              ...pres.headers,
              'content-length': String(out.length),
            })
            res.end(out)
          })
          pres.on('error', () => res.destroy())
          return
        }
        res.writeHead(pres.statusCode || 502, pres.headers)
        pres.pipe(res)
      },
    )
    up.on('error', (err) => {
      console.error('[im/web] GUI 代理失败:', err.message)
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'GUI upstream unavailable' }))
      } else res.destroy()
    })
    req.pipe(up)
  }

  /** WS 反向代理到 GUI：101 握手头回写 + 双向管道（GUI 实时通信原样透传） */
  function proxyWsUpgrade(req: IncomingMessage, socket: import('node:stream').Duplex, head: Buffer): void {
    const target = new URL(guiProxy)
    const up = httpRequest({
      host: target.hostname,
      port: target.port || 80,
      path: req.url,
      method: req.method,
      headers: { ...req.headers, host: target.host },
    })
    up.on('upgrade', (pres, psock, phead) => {
      let headText = `HTTP/1.1 ${pres.statusCode} ${pres.statusMessage}\r\n`
      for (const [k, v] of Object.entries(pres.headers)) headText += `${k}: ${v}\r\n`
      socket.write(headText + '\r\n')
      if (head.length) psock.write(head)
      if (phead.length) socket.write(phead)
      psock.pipe(socket)
      socket.pipe(psock)
      const closeBoth = () => { socket.destroy(); psock.destroy() }
      socket.on('error', closeBoth)
      psock.on('error', closeBoth)
      socket.on('close', closeBoth)
      psock.on('close', closeBoth)
    })
    up.on('response', (pres) => {
      // 目标拒绝升级：原样回传非 101 响应
      let headText = `HTTP/1.1 ${pres.statusCode} ${pres.statusMessage}\r\n`
      for (const [k, v] of Object.entries(pres.headers)) headText += `${k}: ${v}\r\n`
      socket.write(headText + '\r\n')
      socket.destroy()
      pres.destroy()
    })
    up.on('error', (err) => {
      console.error('[im/web] GUI WS 代理失败:', err.message)
      socket.destroy()
    })
    up.end()
  }
}

// ---------- 纯函数工具 ----------

/** 生成随机 Token（26^24 组合强度足够内网/反代场景） */
function generateToken(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'
  let out = ''
  for (let i = 0; i < 24; i++) out += alphabet[Math.floor(Math.random() * alphabet.length)]
  return out
}

/** 门禁输入页：输入 Token → 写 Cookie → 回到目标页（无任何外部依赖） */
/** GUI 移动端适配注入层：窄屏抽屉化 CSS + DOM 探针（采集结构回传 /api/mobile-probe 供迭代精准选择器） */
function mobileAdapterHtml(): string {
  return `<style id="dsh-mobile-adapter">
@media (max-width: 900px) {
  /* 触控与安全区基线 */
  html { -webkit-text-size-adjust: 100%; }
  body { padding-left: env(safe-area-inset-left) !important; padding-right: env(safe-area-inset-right) !important; }
  button, [role="button"] { min-height: 40px; }
  /* 弹层/设置页全屏化 */
  [role="dialog"], [class*="modal" i]:not(style), [class*="Modal" i], [class*="drawer-content" i] {
    max-width: 100vw !important; max-height: 100dvh !important;
  }
}
/* 抽屉态：由注入的汉堡按钮控制 */
html.dsh-drawer-open [data-dsh-drawer] {
  transform: translateX(0) !important;
  box-shadow: 8px 0 32px rgba(0,0,0,.35);
}
#dsh-hamburger {
  position: fixed; z-index: 99999;
  top: max(10px, env(safe-area-inset-top)); left: max(10px, env(safe-area-inset-left));
  width: 44px; height: 44px; border-radius: 12px;
  background: rgba(20,20,22,.82); color: #fff; border: 1px solid rgba(255,255,255,.14);
  font-size: 19px; line-height: 42px; text-align: center; cursor: pointer;
  backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
  display: none; user-select: none; -webkit-user-select: none;
}
@media (max-width: 900px) { #dsh-hamburger { display: block; } }
</style>
<script id="dsh-mobile-probe">(function(){
  if (window.__dshMobileProbe) return; window.__dshMobileProbe = 1
  var send = function (payload) {
    try { fetch('/api/mobile-probe', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(payload) }).catch(function(){}) } catch (e) {}
  }
  // DOM 探针：等渲染稳定后采集侧栏/抽屉候选与顶层结构（供服务端迭代精准选择器）
  setTimeout(function () {
    try {
      var pick = function (el) { return { tag: el.tagName, cls: String(el.className).slice(0,120), w: el.offsetWidth, h: el.offsetHeight, fixed: getComputedStyle(el).position === 'fixed' } }
      var candidates = []
      document.querySelectorAll('body *').forEach(function (el) {
        if (candidates.length > 40) return
        var cls = String(el.className || '')
        if (/sidebar|drawer|collapse|panel|nav/i.test(cls) && el.offsetWidth > 80) candidates.push(pick(el))
      })
      var fixedEls = []
      document.querySelectorAll('body > *').forEach(function (el) {
        var s = getComputedStyle(el)
        if ((s.position === 'fixed' || s.position === 'sticky') && fixedEls.length < 15) fixedEls.push({ tag: el.tagName, cls: String(el.className).slice(0,100), pos: s.position, left: el.offsetLeft, top: el.offsetTop, w: el.offsetWidth })
      })
      send({ url: location.pathname, vw: innerWidth, vh: innerHeight,
        topLevels: [].map.call(document.body.children, pick).slice(0, 25),
        drawerCandidates: candidates.slice(0, 12), fixedEls: fixedEls })
    } catch (e) { send({ probeError: String(e) }) }
  }, 2500)

  // 汉堡按钮：窄屏折叠/展开左侧栏（对探针识别出的容器打标记；首版用通用启发式）
  function enhance() {
    if (innerWidth > 900 || document.getElementById('dsh-hamburger')) return
    var btn = document.createElement('div'); btn.id = 'dsh-hamburger'; btn.textContent = '☰'
    btn.addEventListener('click', function () {
      var drawer = document.querySelector('[data-dsh-drawer]')
      if (drawer) document.documentElement.classList.toggle('dsh-drawer-open')
    })
    document.body.appendChild(btn)
    // 启发式找侧栏：视口左侧、宽度 180-420px、高占 70%+ 的元素
    setTimeout(function () {
      if (document.querySelector('[data-dsh-drawer]')) return
      var best = null
      document.querySelectorAll('body *').forEach(function (el) {
        var r = el.getBoundingClientRect()
        if (r.left <= 4 && r.width >= 180 && r.width <= 430 && r.height >= innerHeight * 0.7) {
          if (!best || r.width < best.getBoundingClientRect().width) best = el
        }
      })
      if (best) {
        best.setAttribute('data-dsh-drawer', '')
        best.style.transform = 'translateX(-105%)'
        best.style.transition = 'transform .26s ease'
        best.style.zIndex = '88888'
      }
    }, 800)
  }
  addEventListener('resize', enhance); addEventListener('load', enhance)
  new MutationObserver(enhance).observe(document.documentElement, { childList: true, subtree: true })
})()</script>`
}

function gatePageHtml(): string {
  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>DSH 访问验证</title>
<style>
body{display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;
font-family:-apple-system,BlinkMacSystemFont,sans-serif;background:#0a0a0a;color:#fff}
.card{background:#161618;border:1px solid #2c2c2e;border-radius:16px;padding:32px 28px;
width:min(88vw,360px);text-align:center}
h1{font-size:18px;margin:0 0 6px}.sub{font-size:13px;color:#98989d;margin:0 0 22px}
input{width:100%;box-sizing:border-box;padding:12px 14px;border-radius:10px;font-size:16px;
border:1px solid #3a3a3c;background:#0a0a0a;color:#fff;text-align:center}
input:focus{outline:none;border-color:#007aff}
button{width:100%;margin-top:14px;padding:12px;border:none;border-radius:10px;font-size:15px;
font-weight:600;background:#007aff;color:#fff;cursor:pointer}
.err{color:#ff453a;font-size:13px;min-height:18px;margin-top:10px}
</style></head><body><div class="card">
<h1>🔒 DSH 访问验证</h1><p class="sub">请输入访问令牌以继续</p>
<input id="t" type="password" placeholder="访问令牌" autocomplete="off">
<button onclick="go()">解锁进入</button><div class="err" id="e"></div></div>
<script>
function go(){
  var v=document.getElementById('t').value.trim()
  if(!v){document.getElementById('e').textContent='请输入令牌';return}
  document.cookie='dsh_gate='+encodeURIComponent(v)+';path=/;max-age=604800;SameSite=Lax'
  location.reload()
}
document.getElementById('t').addEventListener('keydown',function(e){if(e.key==='Enter')go()})
</script></body></html>`
}

function extractBoundary(contentType: string): string | null {
  const match = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/)
  if (!match) return null
  return (match[1] || match[2]).trim()
}

interface MultipartPart {
  name?: string
  filename?: string
  contentType?: string
  data: Buffer
}

/** 手动解析 multipart/form-data（无新增依赖；处理 CRLF 与终止 boundary） */
function parseMultipart(body: Buffer, boundary: string): MultipartPart[] {
  const parts: MultipartPart[] = []
  const delim = Buffer.from(`--${boundary}`)
  let pos = body.indexOf(delim)
  if (pos === -1) return parts
  pos += delim.length

  while (pos < body.length) {
    // 终止 boundary：--boundary--
    if (body[pos] === 0x2d && body[pos + 1] === 0x2d) break
    // 跳过 boundary 行尾 CRLF
    if (body[pos] === 0x0d && body[pos + 1] === 0x0a) pos += 2

    const next = body.indexOf(delim, pos)
    if (next === -1) break
    // part 内容终点：下一个 boundary 前的 CRLF
    let end = next
    if (end > 0 && body[end - 1] === 0x0a) end--
    if (end > 0 && body[end - 1] === 0x0d) end--

    const partData = body.subarray(pos, end)
    const headerEnd = partData.indexOf(Buffer.from('\r\n\r\n'))
    if (headerEnd !== -1) {
      const headerText = partData.subarray(0, headerEnd).toString()
      const part: MultipartPart = { data: partData.subarray(headerEnd + 4) }
      const nameMatch = headerText.match(/name="([^"]*)"/)
      if (nameMatch) part.name = nameMatch[1]
      const fileMatch = headerText.match(/filename="([^"]*)"/)
      if (fileMatch) part.filename = fileMatch[1]
      const ctMatch = headerText.match(/content-type:\s*([^\r\n]+)/i)
      if (ctMatch) part.contentType = ctMatch[1].trim()
      parts.push(part)
    }
    pos = next + delim.length
  }
  return parts
}

/** 文件名消毒：去路径成分与控制字符，保留中文与常用符号 */
function sanitizeName(name: unknown): string | undefined {
  if (typeof name !== 'string' || !name.trim()) return undefined
  const base = name.split(/[\\/]/).pop() || ''
  const cleaned = base.replace(/[\u0000-\u001f<>:"|?*]/g, '_').trim()
  return cleaned.slice(0, 120) || undefined
}

/** 路径段消毒：允许字母数字-_. 与中文（保留扩展名点号），显式拒绝相对路径段，防目录穿越 */
function sanitizeSegment(seg: unknown): string | undefined {
  if (typeof seg !== 'string') return undefined
  const cleaned = seg.replace(/[^\w.\u4e00-\u9fa5-]/g, '').trim()
  if (!cleaned || cleaned === '.' || cleaned === '..') return undefined
  return cleaned
}

function contentTypeByName(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() || ''
  const map: Record<string, string> = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
    mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
    mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg',
    pdf: 'application/pdf', txt: 'text/plain; charset=utf-8', json: 'application/json',
    doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  }
  return map[ext] || 'application/octet-stream'
}

/** 从 ContentBlock[] 提取纯文本（与 dsh-llm TextBlock 对齐） */
function textOfBlocks(blocks: unknown): string {
  if (!Array.isArray(blocks)) return ''
  return blocks
    .filter((b): b is { type: string; text?: string } => !!b && typeof b === 'object')
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('')
}
