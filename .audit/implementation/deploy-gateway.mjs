// Input: dist/channels/web.js（createWebChannel，guiProxy 门禁模式）
// Output: 独立网关进程：Token 门禁 + 反向代理本地 GUI（不依赖 dsh 实例，零状态分叉）
// Pos: 部署入口；cloudflared → 本网关(GATE_PORT, 默认3082) → 生产 GUI(3080)
import { createWebChannel } from '../../dist/channels/web.js'

const PORT = Number(process.env.GATE_PORT || 3082)
const TOKEN = process.env.GATE_TOKEN
const GUI = process.env.GATE_GUI || 'http://127.0.0.1:3080'

if (!TOKEN) {
  console.error('[gateway] 缺少 GATE_TOKEN 环境变量（公网入口必须显式 Token）')
  process.exit(1)
}

/** 网关模式不触碰 agent 状态：ctx 仅占位（代理路径不经过 sessions） */
const stubCtx = {
  sessions: { get: () => undefined, list: () => [] },
  agents: {},
}

const channel = createWebChannel(
  { port: PORT, host: '127.0.0.1', token: TOKEN, guiProxy: GUI, trustProxy: true },
  stubCtx,
)

await channel.start()
console.log(`[gateway] Token 门禁 + GUI 代理网关就绪: :${PORT} → ${GUI}`)

const shutdown = () => { channel.stop(); process.exit(0) }
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
