// Input: 已构建的 dist/channels/web.js（createWebChannel）+ mock Context / mock BridgeApi
// Output: Web Channel 冒烟测试结果（HTTP/认证/WS 双向/上传/历史/会话/静态资源/并发隔离/WSS）
// Pos: TEST-01/02/05(TLS层) 的可复现组件级证据脚本
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createWebChannel } from '../../dist/channels/web.js'

const TOKEN = 'smoke-test-token'
const PORT = 3091
const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok })
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`)
}

/** mock Context：一个含 user/message + assistant/message + tool/call 的假会话 */
const mockCtx = {
  sessions: {
    get: (id) => String(id) === 'web:test:ws' ? {
      id,
      events: [
        { type: 'user/message', data: { content: [{ type: 'text', text: '你好 DSH' }] } },
        { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '收到，这是回复' }] } } },
        { type: 'tool/call', data: {} },
      ],
    } : undefined,
    list: () => [{
      id: 'web:test:ws',
      events: [{ type: 'user/message', data: { content: [{ type: 'text', text: '你好 DSH 这是首条消息用于标题' }] } }],
    }],
  },
  agents: { get: () => undefined },
}

/** mock BridgeApi：验证 /api/chats 与 /chat bind 序号同源（index 直通） */
const mockBridgeApi = {
  listChats: async () => [
    { index: 7, id: 'web:test:ws', title: '桥接列表会话A', events: 3, live: true, bound: true },
    { index: 9, id: 'web:test:other', title: '桥接列表会话B', events: 1, live: false, bound: false },
  ],
}

const channel = createWebChannel({ port: PORT, host: '127.0.0.1', token: TOKEN }, mockCtx, mockBridgeApi)

/** 入站收集（多客户端隔离验证用） */
const inbound = []
channel.onMessage((msg) => inbound.push(msg))

await channel.start()
const base = `http://127.0.0.1:${PORT}`
const { WebSocket } = await import('ws')

try {
  // ========== HTTP 层 ==========
  const htmlRes = await fetch(`${base}/mobile`)
  const html = await htmlRes.text()
  check('GET /mobile 返回 200', htmlRes.status === 200)
  check('静态页含 WS 客户端/侧边栏/引用/SW 注册', ['new WebSocket', 'sidebar', 'context-menu', 'serviceWorker'].every(k => html.includes(k)))

  const manifest = await (await fetch(`${base}/manifest.json`)).json()
  check('manifest 含 192/512 图标', manifest.icons?.length === 2 && manifest.icons.some(i => i.sizes === '512x512'))

  const swRes = await fetch(`${base}/sw.js`)
  check('GET /sw.js 200 且含缓存策略', swRes.status === 200 && (await swRes.text()).includes('CACHE_NAME'))
  const iconRes = await fetch(`${base}/icon-192.png`)
  check('GET /icon-192.png 200 PNG', iconRes.status === 200 && (await iconRes.arrayBuffer()).byteLength > 500)

  const health = await (await fetch(`${base}/api/health`)).json()
  check('GET /api/health', health.status === 'ok')
  check('API 无 token 401', (await fetch(`${base}/api/chats?userId=test`)).status === 401)

  // 历史消息
  const hist = await (await fetch(`${base}/api/history/${encodeURIComponent('web:test:ws')}?token=${TOKEN}`)).json()
  check('历史返回 2 条（过滤 tool/call，旧→新）', hist.messages?.length === 2 && hist.messages[0].sender === 'agent' && hist.messages[1].sender === 'user')
  check('未知会话 404', (await fetch(`${base}/api/history/nope?token=${TOKEN}`)).status === 404)

  // 会话列表（bridgeApi 同源路径）
  const chats = await (await fetch(`${base}/api/chats?userId=test&token=${TOKEN}`)).json()
  check('会话列表走 bridgeApi（2 条）', chats.chats?.length === 2)
  check('index/bound 与桥接列表一致（bind 序号同源）', chats.chats?.[0]?.index === 7 && chats.chats?.[0]?.bound === true)

  // 上传 → 回读
  const fd = new FormData()
  fd.append('userId', 'test')
  fd.append('file', new Blob([Buffer.from('fake-png-bytes')], { type: 'image/png' }), '测试图片.png')
  const up = await (await fetch(`${base}/api/upload?token=${TOKEN}`, { method: 'POST', body: fd })).json()
  check('文件上传成功', Boolean(up.url), up.url)
  const attRes = await fetch(`${base}${up.url}?token=${TOKEN}`)
  check('附件回读字节一致', attRes.status === 200 && Buffer.from(await attRes.arrayBuffer()).toString() === 'fake-png-bytes')
  check('附件无 token 401', (await fetch(`${base}${up.url}`)).status === 401)

  // ========== WS：多客户端并发（TEST-02 通道级隔离） ==========
  function wsClient(userId) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`)
      const got = []
      const t = setTimeout(() => reject(new Error(`${userId} 超时`)), 8000)
      ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', userId, token: TOKEN })))
      ws.on('message', (d) => {
        const m = JSON.parse(d.toString())
        got.push(m)
        if (m.type === 'ready') { clearTimeout(t); resolve({ ws, got }) }
      })
      ws.on('error', (e) => { clearTimeout(t); reject(e) })
    })
  }

  const userA = await wsClient('test')
  const userB = await wsClient('user-b')
  await new Promise(r => setTimeout(r, 200))
  const health2 = await (await fetch(`${base}/api/health`)).json()
  check('双客户端并发连接（health=2）', health2.connections === 2, `实际 ${health2.connections}`)

  // B 发消息 → handler 收到的 userId 必须是 user-b（路由隔离）
  userB.ws.send(JSON.stringify({ type: 'message', text: '来自B的消息' }))
  await new Promise(r => setTimeout(r, 300))
  check('入站路由隔离（B 的消息 userId=user-b）', inbound.some(m => m.userId === 'user-b' && m.text === '来自B的消息'))

  // 同 userId 重连顶替旧连接
  const userA2 = await wsClient('test')
  await new Promise(r => setTimeout(r, 300))
  check('同 userId 重连顶替（旧连接被关闭）', userA.got.some(m => m.type === 'ready') && health2.connections === 2)

  // 出站定向：send 只到目标用户
  await channel.send('test', '给A的定向消息')
  await new Promise(r => setTimeout(r, 300))
  check('出站定向送达 A（B 未误收）',
    userA2.got.some(m => m.type === 'message' && m.text === '给A的定向消息') &&
    !userB.got.some(m => m.type === 'message' && m.text === '给A的定向消息'))

  // 入站附件 Buffer 回填 + quote
  userA2.ws.send(JSON.stringify({
    type: 'message', text: '看这张图',
    attachments: [{ type: 'image', url: up.url, fileName: '测试图片.png' }],
    quote: { title: '引用测试', text: '被引用内容' },
  }))
  await new Promise(r => setTimeout(r, 300))
  const imgMsg = inbound.find(m => m.userId === 'test' && m.text === '看这张图')
  check('入站附件 url→Buffer 回填', imgMsg?.attachments?.[0]?.data?.toString() === 'fake-png-bytes')
  check('入站 quote/kind 正确', imgMsg?.quote?.title === '引用测试' && imgMsg?.kind === 'image')

  // 出站 file 变体
  await channel.send('test', { file: Buffer.from('file-content'), fileName: 'report.txt', caption: '完整报告' })
  await new Promise(r => setTimeout(r, 300))
  const fileMsg = userA2.got.find(m => m.type === 'message' && m.attachment?.fileName === 'report.txt')
  check('出站 file 变体转附件 URL', Boolean(fileMsg?.attachment?.url))
  if (fileMsg?.attachment?.url) {
    const dl = await fetch(`${base}${fileMsg.attachment.url}?token=${TOKEN}`)
    check('出站文件下载内容一致', dl.status === 200 && Buffer.from(await dl.arrayBuffer()).toString() === 'file-content')
  }

  // 打字指示器
  await channel.sendTyping('test'); await channel.stopTyping('test')
  await new Promise(r => setTimeout(r, 200))
  check('打字指示器送达', userA2.got.filter(m => m.type === 'typing').length === 2)

  // 错误 token 拒绝
  const badWs = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=wrong`)
  const badRejected = await new Promise((resolve) => {
    badWs.on('unexpected-response', (_q, res) => resolve(res.statusCode === 401))
    badWs.on('open', () => { badWs.close(); resolve(false) })
    setTimeout(() => resolve(false), 3000)
  })
  check('错误 token upgrade 401', badRejected)

  userA.ws.close(); userB.ws.close(); userA2.ws.close()

  // ========== WSS（TEST-05 TLS 层，自签证书） ==========
  const certDir = mkdtempSync(join(tmpdir(), 'dsh-web-tls-'))
  const certPath = join(certDir, 'cert.pem')
  const keyPath = join(certDir, 'key.pem')
  try {
    spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-keyout', keyPath, '-out', certPath,
      '-days', '1', '-nodes', '-subj', '/CN=localhost'], { stdio: 'ignore' })
  } catch (err) {
    console.log(`⚠️ openssl 不可用（${err.message?.slice(0, 120)}），跳过 WSS 测试`)
  }
  if (await import('node:fs').then(fs => fs.existsSync(certPath))) {
    const httpsPort = PORT + 2
    const { createWebChannel: _c } = await import('../../dist/channels/web.js')
    const tlsCh = createWebChannel({ port: httpsPort, host: '127.0.0.1', token: TOKEN, enableHttps: true, certPath, keyPath }, mockCtx)
    await tlsCh.start()
    // 子进程验证（NODE_TLS_REJECT_UNAUTHORIZED 仅作用于子进程）
    const script = `
      const { WebSocket } = await import('ws')
      const h = await (await fetch('https://127.0.0.1:${httpsPort}/api/health')).json()
      const ws = new WebSocket('wss://127.0.0.1:${httpsPort}/ws')
      let ready = false
      ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', userId: 'tls', token: '${TOKEN}' })))
      ws.on('message', (d) => { if (JSON.parse(d.toString()).type === 'ready') ready = true })
      await new Promise(r => setTimeout(r, 800))
      console.log(JSON.stringify({ health: h.status === 'ok', wssReady: ready }))
      process.exit(0)`
    // 异步 spawn：execFileSync 会阻塞本进程事件循环，导致 TLS 握手无法 accept（ConnectTimeout 假象）
    const out = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
        env: { ...process.env, NODE_TLS_REJECT_UNAUTHORIZED: '0' },
      })
      let buf = ''
      child.stdout.on('data', (d) => { buf += d })
      child.stderr.on('data', (d) => process.stderr.write(d))
      child.on('exit', (code) => code === 0 ? resolve(buf.trim().split('\n').pop()) : reject(new Error(`子进程退出 ${code}`)))
      setTimeout(() => { child.kill(); reject(new Error('TLS 子进程超时')) }, 15000)
    })
    const tlsResult = JSON.parse(out)
    check('WSS 健康检查（自签证书）', tlsResult.health === true)
    check('WSS 认证+ready（wss:// 全链路）', tlsResult.wssReady === true)
    tlsCh.stop()
  }
} finally {
  channel.stop()
}

const failed = results.filter(r => !r.ok)
console.log(`\n===== 冒烟测试汇总：${results.length - failed.length}/${results.length} 通过 =====`)
if (failed.length > 0) process.exit(1)
