// Input: Web 通道配置（WebChannelConfig）+ dsh Context
// Output: 实现 ImChannel 的 Web 通道（WebSocket + HTTP 服务器 + 静态页/附件伺服 + 历史/会话 API + GUI 门禁代理[keepAlive 连接池 + 响应头先行 flush + HTML 注入移动端适配 v3 状态联动层]）
// Pos: 第二个 IM 通道实现（与 WeChat 并列）；浏览器通过 ws://host:port/ws 接入；guiProxy 模式下作为 GUI 的带 Token 门禁网关
import { createServer, request as httpRequest, Agent } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
/** 本文件所在目录（ESM：无 __dirname，用 import.meta.url 推导；兼容 tsx 源码态与 dist 编译态） */
const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
/**
 * GUI 门禁代理复用连接池：keepAlive 短路每次 RPC 的 TCP 握手/TFO 冷启动，显著缩短弱网 TTFB。
 * 顶层单例（跨通道实例复用无妨）；stop() 时统一 destroy()。
 */
const guiAgent = new Agent({ keepAlive: true, keepAliveMsecs: 30_000, maxSockets: 16 });
/** web-client.html 解析：优先同目录（dist/channels），回退源码 src/channels（tsx 直跑场景） */
async function resolveStaticAsset(name) {
    const candidates = [
        join(MODULE_DIR, name),
        join(MODULE_DIR, `../../src/channels/${name}`),
    ];
    for (const p of candidates) {
        try {
            return await readFile(p);
        }
        catch {
            // 尝试下一个候选路径
        }
    }
    throw new Error(`[im/web] 静态资源未找到: ${name}（已尝试：${candidates.join(', ')}）`);
}
/** 创建 Web 通道（WebSocket + HTTP 服务器；ctx 用于历史查询，bridgeApi 用于会话列表） */
export function createWebChannel(config, ctx, bridgeApi) {
    const port = config.port ?? 3081;
    const host = config.host ?? '127.0.0.1';
    const token = config.token || generateToken();
    const corsOrigin = config.corsOrigin ?? '*';
    const maxUploadSize = config.maxUploadSize ?? 50 * 1024 * 1024;
    const attachmentsDir = config.attachmentsDir || '.im-attachments';
    /** GUI 门禁代理目标（如 http://127.0.0.1:3080）；空 = 关闭门户模式 */
    const guiProxy = config.guiProxy?.trim().replace(/\/+$/, '') || '';
    /** 连接池：userId → WebSocket（重复接入顶替旧连接） */
    const connections = new Map();
    let messageHandler = null;
    let httpServer;
    /** 心跳定时器 disposer */
    let heartbeatTimer;
    const wss = new WebSocketServer({ noServer: true });
    /** 心跳：30s 一轮 ping，两轮无 pong 判死断开（计划 PERF-01 承诺项） */
    function startHeartbeat() {
        heartbeatTimer = setInterval(() => {
            for (const [userId, ws] of connections) {
                if (ws.__dead) {
                    connections.delete(userId);
                    ws.terminate();
                    continue;
                }
                ;
                ws.__dead = true;
                ws.ping();
            }
        }, 30_000);
    }
    wss.on('connection', (ws, userId) => {
        console.log(`[im/web] 用户 ${userId} 已连接（当前 ${connections.size + 1} 个连接）`);
        // 同一 userId 旧连接顶替（单设备语义）
        const old = connections.get(userId);
        if (old && old.readyState === WebSocket.OPEN)
            old.close(4003, 'Replaced by new connection');
        connections.set(userId, ws);
        ws.__dead = false;
        ws.on('pong', () => { ws.__dead = false; });
        void (async () => {
            try {
                ws.send(JSON.stringify({ type: 'ready', userId, timestamp: Date.now() }));
            }
            catch { /* 连接刚开不应失败 */ }
        })();
        ws.on('message', (data) => {
            let msg;
            try {
                msg = JSON.parse(data.toString());
            }
            catch {
                ws.send(JSON.stringify({ type: 'error', message: '消息格式错误（非 JSON）' }));
                return;
            }
            void handleWsMessage(ws, userId, msg).catch((err) => {
                console.error('[im/web] 入站消息处理失败:', err);
                try {
                    ws.send(JSON.stringify({ type: 'error', message: '消息处理失败' }));
                }
                catch { /* ignore */ }
            });
        });
        ws.on('close', () => {
            console.log(`[im/web] 用户 ${userId} 已断开`);
            if (connections.get(userId) === ws)
                connections.delete(userId);
        });
        ws.on('error', (err) => console.error('[im/web] WebSocket 错误:', err));
    });
    /** WS 消息路由：仅接受已认证连接的 message/typing 帧 */
    async function handleWsMessage(ws, userId, msg) {
        switch (msg.type) {
            case 'message': {
                if (!messageHandler) {
                    console.warn('[im/web] 收到消息但 handler 未注册');
                    break;
                }
                const text = typeof msg.text === 'string' ? msg.text : '';
                console.log(`[im/web] 入站消息: ${userId} → ${text.slice(0, 30) || '(媒体)'}`);
                const attachments = await resolveInboundAttachments(msg.attachments);
                if (!text.trim() && attachments.length === 0) {
                    ws.send(JSON.stringify({ type: 'error', message: '空消息（无文本也无附件）' }));
                    return;
                }
                const quote = adaptQuote(msg.quote);
                const kind = attachments.find((a) => a.type === 'image') ? 'image'
                    : attachments.find((a) => a.type === 'voice') ? 'voice'
                        : attachments.find((a) => a.type === 'video') ? 'video'
                            : attachments.length ? 'file' : 'text';
                const imMsg = {
                    userId,
                    text: text || '[媒体消息]',
                    attachments: attachments.length ? attachments : undefined,
                    quote,
                    kind,
                };
                messageHandler(imMsg);
                break;
            }
            case 'typing':
                // 客户端打字状态暂无下游消费，忽略
                break;
            default:
                console.log(`[im/web] 未知消息类型: ${msg.type}`);
        }
    }
    /** 把客户端上报的附件描述（url 引用）落为真 Buffer 附件（Bridge 媒体链路要求 data 字节） */
    async function resolveInboundAttachments(list) {
        if (!Array.isArray(list))
            return [];
        const out = [];
        for (const item of list.slice(0, 10)) {
            if (!item || typeof item !== 'object')
                continue;
            const type = ['image', 'file', 'video', 'voice'].includes(item.type) ? item.type : 'file';
            if (typeof item.url === 'string' && item.url.startsWith('/attachments/')) {
                try {
                    const data = await readAttachmentFile(item.url);
                    out.push({
                        type,
                        data,
                        fileName: sanitizeName(item.fileName) || item.url.split('/').pop(),
                        size: data.length,
                    });
                    continue;
                }
                catch (err) {
                    console.warn('[im/web] 附件读取失败:', item.url, err.message);
                    continue;
                }
            }
            // 兼容小体积 base64 直传
            if (typeof item.dataBase64 === 'string') {
                try {
                    const data = Buffer.from(item.dataBase64, 'base64');
                    out.push({ type, data, fileName: sanitizeName(item.fileName), size: data.length });
                }
                catch { /* 非法 base64 忽略 */ }
            }
        }
        return out;
    }
    function adaptQuote(q) {
        if (!q || typeof q !== 'object')
            return undefined;
        const text = typeof q.text === 'string' ? q.text : '';
        const title = typeof q.title === 'string' ? q.title : undefined;
        return text || title ? { text, title, type: 'quote' } : undefined;
    }
    // ---------- HTTP ----------
    async function handleRequest(req, res) {
        const url = new URL(req.url || '/', `http://${req.headers.host}`);
        res.setHeader('Access-Control-Allow-Origin', corsOrigin);
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        if (req.method === 'OPTIONS') {
            res.writeHead(200);
            res.end();
            return;
        }
        try {
            // 健康检查（无需认证）
            if (req.method === 'GET' && url.pathname === '/api/health') {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ status: 'ok', connections: connections.size }));
                return;
            }
            const isOwnApi = (req.method === 'POST' && url.pathname === '/api/upload') ||
                (req.method === 'GET' && url.pathname.startsWith('/attachments/')) ||
                (req.method === 'GET' && url.pathname.startsWith('/api/history/')) ||
                (req.method === 'GET' && url.pathname === '/api/chats') ||
                (req.method === 'POST' && url.pathname === '/api/mobile-probe');
            // GUI 门户模式：非通道自有路径一律经门禁反代到本地 GUI（裁决：公网入口必须 Token 保护）
            if (guiProxy && !isOwnApi) {
                if (!httpAuthed(req, url)) {
                    // 页面导航 → 门禁输入页；数据类请求 → 401 JSON
                    const accept = req.headers.accept || '';
                    if (req.method === 'GET' && accept.includes('text/html')) {
                        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
                        res.end(gatePageHtml());
                        return;
                    }
                    res.writeHead(401, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: 'Unauthorized' }));
                    return;
                }
                proxyToGui(req, res);
                return;
            }
            // ---- 以下为非门户模式（dsh 进程内嵌 web channel）的自有路由 ----
            // （guiProxy 门户分支统一收敛至下方 isOwnApi 豁免版；此处曾残留一个无豁免的全量代理
            //   分支，会把自有 API（upload/chats/history）提前劫持给 GUI——批次5 排障已根除）
            if (req.method === 'GET' && (url.pathname === '/mobile' || url.pathname === '/')) {
                const html = await resolveStaticAsset('web-client.html');
                res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
                res.end(html);
                return;
            }
            if (req.method === 'GET' && url.pathname === '/sw.js') {
                res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Service-Worker-Allowed': '/' });
                res.end(await resolveStaticAsset('sw.js'));
                return;
            }
            if (req.method === 'GET' && (url.pathname === '/icon-192.png' || url.pathname === '/icon-512.png')) {
                const file = url.pathname.slice(1);
                res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
                res.end(await resolveStaticAsset(file));
                return;
            }
            if (req.method === 'GET' && url.pathname === '/manifest.json') {
                res.writeHead(200, { 'Content-Type': 'application/json' });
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
                }));
                return;
            }
            // 移动端 DOM 探针回传（适配迭代数据源）
            if (req.method === 'POST' && url.pathname === '/api/mobile-probe') {
                const chunks = [];
                for await (const c of req)
                    chunks.push(c);
                try {
                    console.log('[im/web][mobile-probe]', Buffer.concat(chunks).toString().slice(0, 2000));
                }
                catch { /* 忽略非法体 */ }
                res.writeHead(204);
                res.end();
                return;
            }
            // 以下为通道自有 API，需要认证
            if (!httpAuthed(req, url)) {
                res.writeHead(401, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Unauthorized' }));
                return;
            }
            if (req.method === 'POST' && url.pathname === '/api/upload') {
                await handleUpload(req, res);
                return;
            }
            if (req.method === 'GET' && url.pathname.startsWith('/attachments/')) {
                await serveAttachment(url, res);
                return;
            }
            if (req.method === 'GET' && url.pathname.startsWith('/api/history/')) {
                await handleHistory(res, url);
                return;
            }
            if (req.method === 'GET' && url.pathname === '/api/chats') {
                await handleChats(res, url);
                return;
            }
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Not Found' }));
        }
        catch (err) {
            console.error('[im/web] HTTP 处理失败:', err);
            if (!res.headersSent) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Internal Error' }));
            }
            else {
                res.destroy();
            }
        }
    }
    /** HTTP 认证：Authorization: Bearer <token> / ?token= / Cookie dsh_gate=<token>（门禁页写入） */
    function httpAuthed(req, url) {
        const header = req.headers.authorization;
        const bearer = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
        const query = url.searchParams.get('token') ?? undefined;
        const cookie = /(?:^|;\s*)dsh_gate=([^\s;]+)/.exec(req.headers.cookie || '')?.[1];
        const presented = bearer ?? query ?? cookie;
        return Boolean(presented) && presented === token;
    }
    /** POST /api/upload：multipart/form-data 单文件上传 → 存附件目录 → 返回可访问 URL 与服务器绝对路径 */
    async function handleUpload(req, res) {
        const contentType = req.headers['content-type'] || '';
        const boundary = extractBoundary(contentType);
        if (!contentType.includes('multipart/form-data') || !boundary) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Invalid Content-Type（需 multipart/form-data）' }));
            return;
        }
        const chunks = [];
        let totalSize = 0;
        for await (const chunk of req) {
            totalSize += chunk.length;
            if (totalSize > maxUploadSize) {
                res.writeHead(413, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: `文件超过大小限制 ${Math.floor(maxUploadSize / 1024 / 1024)}MB` }));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        }
        const parts = parseMultipart(Buffer.concat(chunks), boundary);
        const filePart = parts.find((p) => p.filename);
        if (!filePart?.filename) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: '未找到文件字段' }));
            return;
        }
        const userIdField = parts.find((p) => p.name === 'userId')?.data.toString() || '';
        const safeUserId = sanitizeSegment(userIdField) || 'unknown';
        const safeName = sanitizeName(filePart.filename) || `upload-${Date.now()}`;
        const storedName = `${Date.now()}-${safeName}`;
        const userDir = join(process.cwd(), attachmentsDir, safeUserId);
        await mkdir(userDir, { recursive: true });
        await writeFile(join(userDir, storedName), filePart.data);
        console.log(`[im/web] 附件已保存: ${safeUserId}/${storedName}（${filePart.data.length} 字节，来自 ${realIpOf(req)}）`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
            url: `/attachments/${safeUserId}/${storedName}`,
            fileName: safeName,
            size: filePart.data.length,
            // v2（Psi 任务书 C 项）：GUI 客户端把服务器绝对路径写进草稿，供 agent 按路径直接读取附件
            path: join(userDir, storedName),
        }));
    }
    /** GET /attachments/<userId>/<name>：伺服已上传附件（路径穿越防护 + 扩展名推断 Content-Type） */
    async function serveAttachment(url, res) {
        const rel = url.pathname.replace(/^\/attachments\//, '');
        const parts = rel.split('/').map((s) => sanitizeSegment(decodeURIComponent(s)));
        if (parts.length !== 2 || !parts[0] || !parts[1]) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Bad attachment path' }));
            return;
        }
        const [userIdSeg, nameSeg] = parts;
        const attachmentsRoot = normalize(join(process.cwd(), attachmentsDir));
        const filePath = join(attachmentsRoot, userIdSeg, nameSeg);
        if (!normalize(filePath).startsWith(attachmentsRoot)) {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Forbidden' }));
            return;
        }
        try {
            const data = await readFile(filePath);
            res.writeHead(200, { 'Content-Type': contentTypeByName(filePath) });
            res.end(data);
        }
        catch {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Not Found' }));
        }
    }
    async function readAttachmentFile(urlPath) {
        const parts = urlPath.replace(/^\/attachments\//, '').split('/').map((s) => sanitizeSegment(decodeURIComponent(s)));
        if (parts.length !== 2 || !parts[0] || !parts[1])
            throw new Error('bad path');
        return readFile(join(process.cwd(), attachmentsDir, parts[0], parts[1]));
    }
    /** GET /api/history/:sessionId?offset&limit：session 事件 → UI 消息（事件类型以 .d.ts 为准） */
    async function handleHistory(res, url) {
        const sessionIdStr = decodeURIComponent(url.pathname.split('/').pop() || '');
        if (!sessionIdStr) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Missing sessionId' }));
            return;
        }
        const offset = Math.max(0, parseInt(url.searchParams.get('offset') || '0', 10) || 0);
        const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit') || '50', 10) || 50));
        const session = ctx.sessions.get(sessionIdStr);
        if (!session) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Session not found' }));
            return;
        }
        const events = session.events;
        const window_ = events.slice(Math.max(0, events.length - offset - limit), events.length - offset);
        const messages = window_.flatMap((ev) => {
            const e = ev;
            if (e.type === 'user/message') {
                const text = textOfBlocks(e.data?.content);
                return text ? [{ sender: 'user', text }] : [];
            }
            if (e.type === 'assistant/message') {
                const text = textOfBlocks(e.data?.message?.content);
                return text ? [{ sender: 'agent', text }] : [];
            }
            return [];
        }).reverse(); // UI 惯例：旧→新
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ messages, total: events.length, hasMore: offset + limit < events.length }));
    }
    /** GET /api/chats?userId=：会话列表（优先 bridge.listChats 保证 /chat bind 序号一致；否则回退 web 前缀过滤） */
    async function handleChats(res, url) {
        const userId = sanitizeSegment(url.searchParams.get('userId') || '');
        if (!userId) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Missing userId' }));
            return;
        }
        let chats;
        if (bridgeApi) {
            // 与 IM 命令系统同源的列表：/chat bind <index> 直接可用
            chats = await bridgeApi.listChats(selfChannel, userId);
        }
        else {
            const prefix = `web:${userId}:`;
            chats = ctx.sessions.list()
                .filter((s) => String(s.id).startsWith(prefix))
                .map((s, index) => ({
                index: index + 1,
                id: String(s.id),
                title: titleOf(s),
                events: s.events.length,
                live: Boolean(ctx.agents?.get?.(s.id)),
                bound: false,
            }));
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ chats }));
    }
    /** 会话标题：sessionTitle 快照优先，fallback 首条用户消息前 40 字 */
    function titleOf(session) {
        const svc = ctx.sessionTitle;
        const snap = svc?.get(session)?.title?.trim();
        if (snap)
            return snap.slice(0, 40);
        for (const ev of session.events) {
            if (ev.type !== 'user/message')
                continue;
            const text = textOfBlocks(ev.data?.content);
            if (text.trim())
                return text.trim().slice(0, 40);
        }
        return 'IM 对话';
    }
    // ---------- 生命周期 ----------
    async function start() {
        if (config.enableHttps && config.certPath && config.keyPath) {
            const [cert, key] = await Promise.all([readFile(config.certPath), readFile(config.keyPath)]);
            httpServer = createHttpsServer({ cert, key }, handleRequest);
            console.log('[im/web] HTTPS 模式启动');
        }
        else {
            httpServer = createServer(handleRequest);
            console.log('[im/web] HTTP 模式启动');
        }
        // WS upgrade：/ws = IM 通道（首帧 auth）；其余路径在 guiProxy 模式下经门禁代理到 GUI
        httpServer.on('upgrade', (req, socket, head) => {
            const url = new URL(req.url || '/', `http://${req.headers.host}`);
            if (url.pathname !== '/ws') {
                // GUI 门户：token 门禁通过则透传升级（GUI 实时通信），否则拒绝
                if (guiProxy && httpAuthed(req, url)) {
                    proxyWsUpgrade(req, socket, head);
                    return;
                }
                console.warn(`[im/web] WS 升级被拒（${url.pathname}，来自 ${realIpOf(req)}）`);
                socket.destroy();
                return;
            }
            const urlToken = url.searchParams.get('token');
            if (urlToken && urlToken !== token) {
                console.warn(`[im/web] upgrade token 校验失败（来自 ${realIpOf(req)}）`);
                socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
                socket.destroy();
                return;
            }
            wss.handleUpgrade(req, socket, head, (ws) => {
                const timer = setTimeout(() => ws.close(4001, 'Authentication timeout'), 5_000);
                const onFirst = (data) => {
                    clearTimeout(timer);
                    ws.off('message', onFirst);
                    try {
                        const msg = JSON.parse(data.toString());
                        if (msg?.type === 'auth' && typeof msg.userId === 'string' && sanitizeSegment(msg.userId) && msg.token === token) {
                            wss.emit('connection', ws, sanitizeSegment(msg.userId));
                            return;
                        }
                        console.warn('[im/web] auth 首帧校验失败');
                        ws.close(4001, 'Invalid auth');
                    }
                    catch {
                        ws.close(4002, 'Invalid message');
                    }
                };
                ws.on('message', onFirst);
                ws.once('close', () => clearTimeout(timer));
            });
        });
        await new Promise((resolve, reject) => {
            httpServer.once('error', reject);
            httpServer.listen(port, host, () => resolve());
        });
        startHeartbeat();
        const displayHost = host === '0.0.0.0' ? '<本机IP>' : host;
        console.log(`[im/web] 监听 ${host}:${port}`);
        console.log(`[im/web] 页面: http://${displayHost}:${port}/mobile`);
        console.log(`[im/web] Token: ${token}${config.token ? '' : '（自动生成，建议在 cordis.yml 固化）'}`);
    }
    function stop() {
        if (heartbeatTimer)
            clearInterval(heartbeatTimer);
        heartbeatTimer = undefined;
        for (const ws of connections.values()) {
            try {
                ws.close(1001, 'Server stopping');
            }
            catch { /* ignore */ }
        }
        connections.clear();
        wss.close();
        httpServer?.close();
        guiAgent.destroy();
        console.log('[im/web] 服务器已停止');
    }
    // ---------- ImChannel 出站 ----------
    /** 自引用：供 bridgeApi.listChats(channel, userId) 使用（先建对象再返回） */
    const selfChannel = {
        name: 'web',
        start,
        stop,
        onMessage(handler) {
            messageHandler = handler;
        },
        async send(userId, content) {
            const ws = connections.get(userId);
            if (!ws || ws.readyState !== WebSocket.OPEN) {
                console.warn(`[im/web] 用户 ${userId} 未在线，丢弃出站消息`);
                return;
            }
            let caption = '';
            let attachment;
            console.log(`[im/web] 出站到 ${userId}: ${typeof content === 'string' ? content.slice(0, 40) : Object.keys(content).join(',')}`);
            if (typeof content === 'string') {
                caption = content;
            }
            else if ('text' in content && content.text !== undefined) {
                caption = content.text;
            }
            else if ('image' in content && content.image) {
                attachment = await storeOutboundBuffer(userId, content.image, 'png', 'image');
                caption = content.caption || '[图片]';
            }
            else if ('video' in content && content.video) {
                attachment = await storeOutboundBuffer(userId, content.video, 'mp4', 'video');
                caption = content.caption || '[视频]';
            }
            else if ('file' in content && content.file) {
                const ext = content.fileName?.split('.').pop() || 'bin';
                attachment = await storeOutboundBuffer(userId, content.file, ext, 'file', content.fileName);
                caption = content.caption || `[文件：${content.fileName ?? 'unnamed'}]`;
            }
            else if ('url' in content && content.url) {
                attachment = { type: 'file', url: content.url, fileName: content.fileName };
                caption = content.caption || content.url;
            }
            ws.send(JSON.stringify({
                type: 'message',
                sender: 'agent',
                text: caption,
                attachment,
                timestamp: Date.now(),
            }));
        },
        async sendTyping(userId) {
            const ws = connections.get(userId);
            if (ws?.readyState === WebSocket.OPEN)
                ws.send(JSON.stringify({ type: 'typing', status: true }));
        },
        async stopTyping(userId) {
            const ws = connections.get(userId);
            if (ws?.readyState === WebSocket.OPEN)
                ws.send(JSON.stringify({ type: 'typing', status: false }));
        },
    };
    /** 出站二进制落盘为附件并生成下载 URL */
    async function storeOutboundBuffer(userId, data, ext, type, fileName) {
        const safeUserId = sanitizeSegment(userId) || 'unknown';
        const name = `${Date.now()}-${sanitizeName(fileName) || `outbound.${ext}`}`;
        const userDir = join(process.cwd(), attachmentsDir, safeUserId);
        await mkdir(userDir, { recursive: true });
        await writeFile(join(userDir, name), data);
        return { type, url: `/attachments/${safeUserId}/${name}`, fileName: fileName || name, size: data.length };
    }
    function realIpOf(req) {
        if (config.trustProxy) {
            const fwd = req.headers['x-forwarded-for'];
            if (typeof fwd === 'string')
                return fwd.split(',')[0].trim();
        }
        return req.socket.remoteAddress || 'unknown';
    }
    /** 不可变静态资源内存缓存（带 rev/哈希的 assets 与 plugin bundles），LRU 上限 64MB */
    const staticCache = new Map();
    const STATIC_CACHE_LIMIT = 64 * 1024 * 1024;
    const isCacheableStatic = (p) => p.startsWith('/assets/') || p.startsWith('/plugins/');
    return selfChannel;
    function proxyToGui(req, res) {
        const target = new URL(guiProxy);
        const headers = { ...req.headers, host: target.host };
        // trust fence 对策：外域 Origin/Referer 会 403，统一改写为 GUI 自身源
        const localOrigin = `http://${target.host}`;
        if (headers.origin)
            headers.origin = localOrigin;
        if (headers.referer)
            headers.referer = localOrigin + '/';
        if (config.trustProxy) {
            const ip = realIpOf(req);
            headers['x-forwarded-for'] = req.headers['x-forwarded-for']
                ? `${req.headers['x-forwarded-for']}, ${ip}`
                : ip;
            headers['x-forwarded-proto'] = 'https';
        }
        // 静态资源：命中缓存直出（秒回且不受上游抖动影响）
        if (req.method === 'GET' && isCacheableStatic(req.url || '')) {
            const hit = staticCache.get(req.url);
            if (hit) {
                hit.at = Date.now();
                res.writeHead(200, { 'Content-Type': hit.type, 'Cache-Control': 'public, max-age=86400' });
                res.end(hit.body);
                return;
            }
        }
        const cacheable = req.method === 'GET' && isCacheableStatic(req.url || '');
        const up = httpRequest({ host: target.hostname, port: target.port || 80, path: req.url, method: req.method, headers, agent: guiAgent }, (pres) => {
            // 可缓存的 200 响应：收集后同时写缓存与客户端（大资源上限内）
            if (cacheable && pres.statusCode === 200) {
                const chunks = [];
                let size = 0;
                pres.on('data', (c) => {
                    size += c.length;
                    if (size <= STATIC_CACHE_LIMIT)
                        chunks.push(c);
                });
                pres.on('end', () => {
                    if (size <= STATIC_CACHE_LIMIT) {
                        const body = Buffer.concat(chunks);
                        if (staticCache.size > 32) {
                            const oldest = [...staticCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
                            if (oldest)
                                staticCache.delete(oldest[0]);
                        }
                        staticCache.set(req.url, {
                            body,
                            type: pres.headers['content-type'] || 'application/octet-stream',
                            at: Date.now(),
                        });
                    }
                    const type = pres.headers['content-type'] || 'application/octet-stream';
                    res.writeHead(200, { 'Content-Type': type, 'Content-Length': size });
                    res.end(Buffer.concat(chunks));
                });
                pres.on('error', () => res.destroy());
                return;
            }
            // GUI 页面响应：加 no-store 防陈旧 + 注入移动端适配 v3 状态联动层
            // （仅折叠态 [data-sidebar-collapsed] 生效；点浮起按钮后属性消失、CSS 自动失效、原生布局接管）
            const ctype = String(pres.headers['content-type'] || '');
            if (req.method === 'GET' && ctype.includes('text/html')) {
                const chunks = [];
                pres.on('data', (c) => chunks.push(c));
                pres.on('end', () => {
                    const out = Buffer.from(injectMobileAdapter(Buffer.concat(chunks).toString('utf-8')), 'utf-8');
                    res.writeHead(pres.statusCode || 200, {
                        ...pres.headers,
                        'cache-control': 'no-store, must-revalidate',
                        'content-length': String(out.length),
                    });
                    res.end(out);
                });
                pres.on('error', () => res.destroy());
                return;
            }
            // 响应头先行 flush：头字节即刻下发，body 流式跟进——弱网下显著缩短 TTFB，
            // 避免 GUI 前端 30s 硬超时在慢响应上自掐（HTML/静态缓存分支需改写 content-length，保持收集式）
            res.writeHead(pres.statusCode || 502, pres.headers);
            res.flushHeaders();
            pres.pipe(res);
        });
        up.on('error', (err) => {
            console.error('[im/web] GUI 代理失败:', err.message);
            if (!res.headersSent) {
                res.writeHead(502, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'GUI upstream unavailable' }));
            }
            else
                res.destroy();
        });
        req.pipe(up);
    }
    /** WS 反向代理到 GUI：101 握手头回写 + 双向管道（GUI 实时通信原样透传） */
    function proxyWsUpgrade(req, socket, head) {
        const target = new URL(guiProxy);
        // 与 proxyToGui 对齐：改写 host + trust fence 对策。漏掉 Origin/Referer 改写时，
        // 带页面源 Origin 的 WS upgrade 会被 GUI browser-trust fence 403 → events 流必断 → 重试风暴
        const headers = { ...req.headers, host: target.host };
        const localOrigin = `http://${target.host}`;
        if (headers.origin)
            headers.origin = localOrigin;
        if (headers.referer)
            headers.referer = localOrigin + '/';
        if (config.trustProxy) {
            const ip = realIpOf(req);
            headers['x-forwarded-for'] = req.headers['x-forwarded-for']
                ? `${req.headers['x-forwarded-for']}, ${ip}`
                : ip;
            headers['x-forwarded-proto'] = 'https';
        }
        const up = httpRequest({
            host: target.hostname,
            port: target.port || 80,
            path: req.url,
            method: req.method,
            headers,
            agent: guiAgent,
        });
        up.on('upgrade', (pres, psock, phead) => {
            let headText = `HTTP/1.1 ${pres.statusCode} ${pres.statusMessage}\r\n`;
            for (const [k, v] of Object.entries(pres.headers))
                headText += `${k}: ${v}\r\n`;
            socket.write(headText + '\r\n');
            if (head.length)
                psock.write(head);
            if (phead.length)
                socket.write(phead);
            psock.pipe(socket);
            socket.pipe(psock);
            const closeBoth = () => { socket.destroy(); psock.destroy(); };
            socket.on('error', closeBoth);
            psock.on('error', closeBoth);
            socket.on('close', closeBoth);
            psock.on('close', closeBoth);
        });
        up.on('response', (pres) => {
            // 目标拒绝升级：原样回传非 101 响应
            let headText = `HTTP/1.1 ${pres.statusCode} ${pres.statusMessage}\r\n`;
            for (const [k, v] of Object.entries(pres.headers))
                headText += `${k}: ${v}\r\n`;
            socket.write(headText + '\r\n');
            socket.destroy();
            pres.destroy();
        });
        up.on('error', (err) => {
            console.error('[im/web] GUI WS 代理失败:', err.message);
            socket.destroy();
        });
        up.end();
    }
}
// ---------- 纯函数工具 ----------
/** 生成随机 Token（26^24 组合强度足够内网/反代场景） */
function generateToken() {
    const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let out = '';
    for (let i = 0; i < 24; i++)
        out += alphabet[Math.floor(Math.random() * alphabet.length)];
    return out;
}
// ---------- 移动端适配 v3（状态联动版，0.1.1-rc.2 实测挂点） ----------
/** 注入标记：curl 验证锚点 + 幂等防双注 */
const MOBILE_ADAPTER_MARKER = 'dsh-mobile-adapter-v3';
/**
 * 移动端侧栏全折叠适配层（v3 状态联动版）。
 *
 * v2 教训（75ac6fe 摘除）：无条件归零侧栏列 = 与原生状态机对抗，点按钮重渲染后被 CSS 压死。
 * v3 原则：展开态零干预，仅在官方折叠态属性 [data-sidebar-collapsed] 存在时生效；
 * 点击浮起按钮 → React 移除该属性 → 本层 CSS 自动失效 → 原生展开布局接管。
 *
 * 0.1.1-rc.2 磁盘源码实测（dsh-client-ui-layout / -sidebar lib/client.js）：
 * - 根：div.pI_x6G_frame，折叠态带 data-sidebar-collapsed；列宽经内联 style 写入
 *   （computeColumns: 折叠 = 56px rail）→ 归零必须 !important 覆盖内联样式
 * - 列：div.pI_x6G_sidebarCol / _centerCol / _detailsCol
 * - 折叠按钮：button.hHd-Xa_iconButton.hHd-Xa_toggle，位于 _sidebarCol > logoRow 内，
 *   zh aria-label「打开侧边栏」（折叠态）/「收起侧边栏」（展开态）
 * - 窄屏断点：SIDEBAR_AUTO_COLLAPSE = 1024 → 媒体查询对齐 max-width: 1023px
 */
function mobileAdapterHtml() {
    return `<!-- ${MOBILE_ADAPTER_MARKER}: 仅折叠态生效；展开态零干预（v3 状态联动） -->
<style id="${MOBILE_ADAPTER_MARKER}">
@media (max-width: 1023px) {
  /* 折叠态：官方 56px rail 轨道归零（!important 压过 frame 内联 gridTemplateColumns） */
  div[class*='_frame'][data-sidebar-collapsed] {
    grid-template-columns: 0px minmax(0, 1fr) 0px !important;
  }
  /* 折叠态：rail 列几何归零 + 视觉隐藏（visibility 可被子元素显式恢复） */
  div[class*='_frame'][data-sidebar-collapsed] > div[class*='_sidebarCol'] {
    width: 0 !important;
    min-width: 0 !important;
    max-width: 0 !important;
    border: none !important;
    padding: 0 !important;
    overflow: hidden !important;
    visibility: hidden !important;
  }
  /* 折叠态：原生折叠按钮脱离隐藏列，fixed 浮起左上角（fixed 的包含块是视口，
     不受零宽列 overflow:hidden 裁剪；visibility 显式恢复防父级连累）。
     选择器全部收口在 _sidebarCol 内，避免误浮起界面其他 toggle 按钮 */
  div[class*='_frame'][data-sidebar-collapsed] > div[class*='_sidebarCol'] button[class*='_toggle'],
  div[class*='_frame'][data-sidebar-collapsed] > div[class*='_sidebarCol'] button[aria-label*='侧边栏'],
  div[class*='_frame'][data-sidebar-collapsed] > div[class*='_sidebarCol'] button[aria-label*='sidebar' i] {
    position: fixed !important;
    visibility: visible !important;
    top: max(10px, env(safe-area-inset-top)) !important;
    left: max(10px, env(safe-area-inset-left)) !important;
    z-index: 99990 !important;
    pointer-events: auto !important;
    width: 36px !important;
    height: 36px !important;
    min-width: 36px !important;
    padding: 0 !important;
    display: inline-flex !important;
    align-items: center !important;
    justify-content: center !important;
    background: rgba(127, 127, 127, 0.14) !important;
    color: inherit !important;
    border: 1px solid rgba(128, 128, 128, 0.35) !important;
    border-radius: 12px !important;
    -webkit-backdrop-filter: blur(8px);
    backdrop-filter: blur(8px);
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.12);
  }
  /* 按钮配色跟随官方 UI 明暗（指挥官实测反馈：勿恒为暗色） */
  @media (prefers-color-scheme: light) {
    div[class*='_frame'][data-sidebar-collapsed] button[class*='_toggle'],
    div[class*='_frame'][data-sidebar-collapsed] button[aria-label*='侧边栏'],
    div[class*='_frame'][data-sidebar-collapsed] button[aria-label*='sidebar' i] {
      background: rgba(255, 255, 255, 0.88) !important;
      color: #0f1115 !important;
    }
  }
  @media (prefers-color-scheme: dark) {
    div[class*='_frame'][data-sidebar-collapsed] button[class*='_toggle'],
    div[class*='_frame'][data-sidebar-collapsed] button[aria-label*='侧边栏'],
    div[class*='_frame'][data-sidebar-collapsed] button[aria-label*='sidebar' i] {
      background: rgba(28, 28, 30, 0.88) !important;
      color: #f9fafb !important;
    }
  }
  /* 窄屏隐藏 Session log 导出按钮，顶部空间让给标题区（指挥官裁决） */
  @media (max-width: 1023px) {
    button[class*='sessionLogButton' i], [class*='sessionLogButton' i] {
      display: none !important;
    }
  }
}
</style>`;
}
/** 把适配层注入 HTML：优先 </head> 前；异常无 head 页面兜底前置。幂等。 */
function injectMobileAdapter(html) {
    if (html.includes(MOBILE_ADAPTER_MARKER))
        return html;
    const adapter = mobileAdapterHtml();
    if (/<\/head>/i.test(html))
        return html.replace(/<\/head>/i, () => `${adapter}\n</head>`);
    return `${adapter}\n${html}`;
}
/** 门禁输入页：输入 Token → 写 Cookie → 回到目标页（无任何外部依赖） */
/** 官方 DeepSeek 鲸鱼标识（源: dsh-web-frontend dist/favicon.svg，含暗色自适应） */
const DSH_WHALE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="50.000000" height="50.000000" viewBox="0 0 50 50" fill="none">
	<style>
		@media (prefers-color-scheme: dark) {
			path { fill: #fff; }
		}
	</style>
	<path id="path" d="M48.8354 10.0479C48.3232 9.79199 48.1025 10.2798 47.8032 10.5278C47.7007 10.6079 47.6143 10.7119 47.5273 10.8076C46.7793 11.624 45.9048 12.1597 44.7622 12.0957C43.0923 12 41.666 12.5356 40.4058 13.8398C40.1377 12.2319 39.2476 11.272 37.8926 10.6558C37.1836 10.3359 36.4668 10.0156 35.9702 9.31982C35.6235 8.82373 35.5293 8.27197 35.356 7.72754C35.2456 7.3999 35.1353 7.06396 34.7651 7.00781C34.3633 6.94385 34.2056 7.2876 34.0479 7.57568C33.418 8.75195 33.1733 10.0479 33.1973 11.3599C33.2524 14.312 34.4736 16.6641 36.8999 18.3359C37.1758 18.5278 37.2466 18.7197 37.1597 19C36.9946 19.5757 36.7974 20.1357 36.624 20.7119C36.5137 21.0801 36.3486 21.1597 35.9624 21C34.6309 20.4321 33.481 19.5918 32.4644 18.5757C30.7393 16.8721 29.1792 14.9917 27.2334 13.52C26.7764 13.1758 26.3193 12.856 25.8467 12.5518C23.8618 10.584 26.1069 8.96777 26.627 8.77588C27.1704 8.57568 26.8159 7.8877 25.0591 7.896C23.3022 7.90381 21.6953 8.50391 19.647 9.30371C19.3477 9.42383 19.0322 9.51172 18.7095 9.58398C16.8501 9.22363 14.9199 9.14355 12.9033 9.37598C9.10596 9.80762 6.07275 11.6396 3.84326 14.7681C1.16455 18.5278 0.53418 22.7998 1.30664 27.2559C2.11768 31.9521 4.46582 35.8398 8.07373 38.8799C11.8159 42.0322 16.1255 43.5762 21.041 43.2803C24.0269 43.104 27.3516 42.6963 31.1016 39.4561C32.0469 39.936 33.0396 40.1279 34.686 40.272C35.9546 40.3921 37.1758 40.208 38.1211 40.0078C39.6021 39.688 39.4995 38.2881 38.9639 38.0322C34.623 35.9678 35.5762 36.8081 34.71 36.1279C36.9155 33.4639 40.2402 30.6958 41.54 21.728C41.6426 21.0161 41.5557 20.5679 41.54 19.9917C41.5322 19.6396 41.6108 19.5039 42.0049 19.4639C43.0923 19.3359 44.1479 19.0317 45.1167 18.4878C47.9292 16.9199 49.064 14.3438 49.3315 11.2559C49.3711 10.7837 49.3237 10.2959 48.8354 10.0479ZM24.3262 37.8398C20.1196 34.4639 18.0791 33.3521 17.2358 33.3999C16.4482 33.4482 16.5898 34.3682 16.7632 34.9678C16.9443 35.5601 17.1812 35.9683 17.5117 36.4878C17.7402 36.832 17.8979 37.3442 17.2832 37.728C15.9282 38.584 13.5728 37.4399 13.4624 37.3838C10.7207 35.7358 8.42822 33.5601 6.81348 30.584C5.25342 27.7197 4.34766 24.6479 4.19775 21.3677C4.1582 20.5757 4.38672 20.2959 5.15869 20.1519C6.17529 19.96 7.22314 19.9199 8.23926 20.0718C12.5327 20.7119 16.1885 22.6719 19.2529 25.7759C21.002 27.5439 22.3252 29.6558 23.6885 31.7202C25.1377 33.9121 26.6978 36 28.6831 37.7119C29.3843 38.312 29.9434 38.7681 30.479 39.104C28.8643 39.2881 26.1699 39.3281 24.3262 37.8398ZM26.3433 24.6001C26.3433 24.248 26.6191 23.9678 26.9658 23.9678C27.0444 23.9678 27.1152 23.9839 27.1782 24.0078C27.2651 24.04 27.3438 24.0879 27.4067 24.1602C27.5171 24.272 27.5801 24.4321 27.5801 24.6001C27.5801 24.9521 27.3042 25.2319 26.9575 25.2319C26.6108 25.2319 26.3433 24.9521 26.3433 24.6001ZM32.6064 27.8799C32.2046 28.0479 31.8027 28.1919 31.4165 28.208C30.8179 28.2397 30.1641 27.9922 29.8096 27.688C29.2583 27.2158 28.8643 26.9521 28.6987 26.1279C28.6279 25.7759 28.6675 25.2319 28.7305 24.9199C28.8721 24.248 28.7144 23.8159 28.2495 23.4238C27.8716 23.104 27.3911 23.0161 26.8633 23.0161C26.666 23.0161 26.4849 22.9277 26.3511 22.856C26.1304 22.7441 25.9492 22.4639 26.1226 22.1201C26.1777 22.0078 26.4458 21.7358 26.5088 21.688C27.2256 21.272 28.0527 21.4077 28.8169 21.7197C29.5259 22.0161 30.0615 22.5601 30.834 23.3281C31.6216 24.2559 31.7632 24.5117 32.2124 25.208C32.5669 25.752 32.8901 26.312 33.1104 26.9521C33.2446 27.3521 33.0713 27.6802 32.6064 27.8799Z" fill="#000" fill-opacity="1.000000" fill-rule="nonzero"/>
</svg>`;
function gatePageHtml() {
    return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>DeepSeek Harness</title>
<style>
:root { color-scheme: light dark; }
@media (prefers-color-scheme: light) {
  :root { --bg:#f7f7f8; --card:#ffffff; --line:#e4e6eb; --t1:#0f1115; --t2:#61666b; --btn-bg:#0f1115; --btn-t:#ffffff; --field:#ffffff; }
}
@media (prefers-color-scheme: dark) {
  :root { --bg:#0d0d0f; --card:#151517; --line:#2c2c2e; --t1:#f9fafb; --t2:#cfd3d6; --btn-bg:#f9fafb; --btn-t:#0f1115; --field:#0a0a0c; }
}
body{display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;
font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
background:var(--bg);color:var(--t1)}
.card{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:40px 32px 34px;
width:min(86vw,340px);text-align:center;box-shadow:0 12px 40px rgba(0,0,0,.08)}
.logo svg{width:76px;height:76px;display:block;margin:0 auto 18px}
h1{font-size:19px;font-weight:650;letter-spacing:.2px;margin:0 0 4px;color:var(--t1)}
.sub{font-size:13px;color:var(--t2);margin:0 0 26px}
input{width:100%;box-sizing:border-box;padding:12px 14px;border-radius:12px;font-size:16px;
border:1px solid var(--line);background:var(--field);color:var(--t1);text-align:center;outline:none;transition:border-color .15s}
input:focus{border-color:var(--t1)}
button{width:100%;margin-top:14px;padding:13px;border:none;border-radius:12px;font-size:15px;
font-weight:600;background:var(--btn-bg);color:var(--btn-t);cursor:pointer;transition:opacity .15s}
button:active{opacity:.75}
.err{color:#ff453a;font-size:13px;min-height:18px;margin-top:10px}
</style></head><body><div class="card">
<div class="logo">${DSH_WHALE_SVG}</div>
<h1>DeepSeek Harness</h1>
<p class="sub">移动端</p>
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
</script></body></html>`;
}
function extractBoundary(contentType) {
    const match = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/);
    if (!match)
        return null;
    return (match[1] || match[2]).trim();
}
/** 手动解析 multipart/form-data（无新增依赖；处理 CRLF 与终止 boundary） */
function parseMultipart(body, boundary) {
    const parts = [];
    const delim = Buffer.from(`--${boundary}`);
    let pos = body.indexOf(delim);
    if (pos === -1)
        return parts;
    pos += delim.length;
    while (pos < body.length) {
        // 终止 boundary：--boundary--
        if (body[pos] === 0x2d && body[pos + 1] === 0x2d)
            break;
        // 跳过 boundary 行尾 CRLF
        if (body[pos] === 0x0d && body[pos + 1] === 0x0a)
            pos += 2;
        const next = body.indexOf(delim, pos);
        if (next === -1)
            break;
        // part 内容终点：下一个 boundary 前的 CRLF
        let end = next;
        if (end > 0 && body[end - 1] === 0x0a)
            end--;
        if (end > 0 && body[end - 1] === 0x0d)
            end--;
        const partData = body.subarray(pos, end);
        const headerEnd = partData.indexOf(Buffer.from('\r\n\r\n'));
        if (headerEnd !== -1) {
            const headerText = partData.subarray(0, headerEnd).toString();
            const part = { data: partData.subarray(headerEnd + 4) };
            const nameMatch = headerText.match(/name="([^"]*)"/);
            if (nameMatch)
                part.name = nameMatch[1];
            const fileMatch = headerText.match(/filename="([^"]*)"/);
            if (fileMatch)
                part.filename = fileMatch[1];
            const ctMatch = headerText.match(/content-type:\s*([^\r\n]+)/i);
            if (ctMatch)
                part.contentType = ctMatch[1].trim();
            parts.push(part);
        }
        pos = next + delim.length;
    }
    return parts;
}
/** 文件名消毒：去路径成分与控制字符，保留中文与常用符号 */
function sanitizeName(name) {
    if (typeof name !== 'string' || !name.trim())
        return undefined;
    const base = name.split(/[\\/]/).pop() || '';
    const cleaned = base.replace(/[\u0000-\u001f<>:"|?*]/g, '_').trim();
    return cleaned.slice(0, 120) || undefined;
}
/** 路径段消毒：允许字母数字-_. 与中文（保留扩展名点号），显式拒绝相对路径段，防目录穿越 */
function sanitizeSegment(seg) {
    if (typeof seg !== 'string')
        return undefined;
    const cleaned = seg.replace(/[^\w.\u4e00-\u9fa5-]/g, '').trim();
    if (!cleaned || cleaned === '.' || cleaned === '..')
        return undefined;
    return cleaned;
}
function contentTypeByName(path) {
    const ext = path.split('.').pop()?.toLowerCase() || '';
    const map = {
        png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
        mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
        mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg',
        pdf: 'application/pdf', txt: 'text/plain; charset=utf-8', json: 'application/json',
        doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    };
    return map[ext] || 'application/octet-stream';
}
/** 从 ContentBlock[] 提取纯文本（与 dsh-llm TextBlock 对齐） */
function textOfBlocks(blocks) {
    if (!Array.isArray(blocks))
        return '';
    return blocks
        .filter((b) => !!b && typeof b === 'object')
        .filter((b) => b.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('');
}
//# sourceMappingURL=web.js.map