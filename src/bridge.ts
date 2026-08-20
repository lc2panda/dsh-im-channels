// Input: 通道无关消息（ImMessage）+ dsh session/event 事件流 + Config
// Output: agent.followup() 入站 + 命令执行 + 多 workspace 路由 + 接管已有对话 + 聚合缓冲
// Pos: 微信/钉钉/QQ … 各通道共用的桥接核心，通道无关
import { mkdir, realpath, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { installModelSelection, type Agent } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-agent-default-model'
import type {} from '@deepseek-ai/dsh-agent-presets'
import type {} from '@deepseek-ai/dsh-commands'
import type {} from '@deepseek-ai/dsh-workspace'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionId, type Session } from '@deepseek-ai/dsh-session'
import type { Config } from './config.js'
import type { ImChannel, ImMessage } from './types.js'

/** 通道:用户 复合键 */
function ukeyOf(channel: string, userId: string): string {
  return `${channel}:${userId}`
}
/** 确定性派生：通道 + 用户 + workspace 路径 + 新会话索引 → sessionId（多 workspace 隔离并发，nonce 区分“开新”） */
function sessionIdOf(channel: string, userId: string, workspacePath: string, nonce?: number): ReturnType<typeof SessionId> {
  return SessionId(nonce ? `${channel}:${userId}:${workspacePath}@n${nonce}` : `${channel}:${userId}:${workspacePath}`)
}

/** 会话 → 回复路由目标 */
export interface SessionTarget {
  userId: string
  channel: ImChannel
  /** 所属 workspace 标题（用于 UI 提示） */
  workspaceTitle?: string
}

/** 每会话的回复聚合缓冲 */
export interface ReplyBuffer {
  text: string
}

/** /chat 列表一览条目 */
export interface ChatRow {
  index: number
  id: string
  /** 会话名字（与 web 端一致：sessionTitle 服务的 session/title 快照；无则 fallback） */
  title: string
  /** 会话事件总数 */
  events: number
  /** 该 agent 是否当前 live */
  live: boolean
  /** 是否当前绑定 */
  bound: boolean
}

export interface Bridge {
  /** 收到一条 IM 消息：命令则执行，否则 followup 到绑定或按 workspace 派生的 session */
  ingest(msg: ImMessage, channel: ImChannel): Promise<void>
  /** 会话到回复目标的解析（供事件订阅路由） */
  resolve(session: Session): SessionTarget | undefined
  /** 会话的回复缓冲（chunk 聚合） */
  bufferOf(sessionId: string): ReplyBuffer
  /** 完成一个轮次：取出剩余聚合文本并清缓冲 */
  settle(sessionId: string): string
}

export function createBridge(ctx: Context, config: Config): Bridge {
  const targetBySession = new Map<string, SessionTarget>()
  const buffers = new Map<string, ReplyBuffer>()
  /** 每用户当前激活的 workspace 路径（内存态；可用命令切换） */
  const activeWorkspace = new Map<string, string>()
  /** 每用户当前**接管绑定**的会话（`wechat:<uid>` → sessionId）。绑定后消息不再开新会话 */
  const activeBinding = new Map<string, string>()
  /** 每用户「强制新会话」nonce（/chat new 后生效，派生到新 sessionId） */
  const chatNonce = new Map<string, number>()
  /** 每 workspace 路径 → Workspace 实体缓存 */
  const workspaceCache = new Map<string, Promise<import('@deepseek-ai/dsh-workspace').Workspace>>()
  /** ensureAgent 单飞 */
  const inflight = new Map<string, Promise<Agent>>()

  function defaultWorkspaceDir(): string {
    const dir = config.workspace?.dir || '~/.dsh/mobile-workspace'
    // 展开 ~ 为用户主目录
    return dir.startsWith('~') ? join(homedir(), dir.slice(1)) : dir
  }

  function ensureWorkspaceByDir(dir: string, title: string): Promise<import('@deepseek-ai/dsh-workspace').Workspace> {
    let p = workspaceCache.get(dir)
    if (!p) {
      p = (async () => {
        await mkdir(dir, { recursive: true })
        // 🔧 修复：规范化缓存键，确保同一目录只有一个 workspace 实例
        // 原因：DSH 的 workspace.path 使用 fs.realpath 规范化，但 IM 插件使用原始 dir
        // 后果：同一目录产生多个实例，path 不一致，cwd 过滤混乱
        // 参考：RECON_REPORT_BETA.md（Beta 发现的根本原因）
        const canonicalDir = await realpath(dir)
        const cached = workspaceCache.get(canonicalDir)
        if (cached) return cached  // 规范化后发现已存在，直接返回
        
        const workspace = await ctx.workspaceRegistry.create(canonicalDir, title)
        workspaceCache.set(canonicalDir, Promise.resolve(workspace))
        return workspace
      })()
      workspaceCache.set(dir, p)  // 也缓存原始路径，避免重复 realpath
    }
    return p
  }

  function activeDirOf(channel: string, userId: string): string {
    return activeWorkspace.get(ukeyOf(channel, userId)) ?? defaultWorkspaceDir()
  }

  /** 构建 agent 选项（复用 config 配置与默认模型选择） */
  function buildAgentOptions() {
    const selection = ctx.agentDefaultModel?.currentSelection()
    return {
      provider: config.agent?.provider || selection?.provider,
      model: config.agent?.model || selection?.model,
      maxTokens: config.agent?.maxTokens || undefined,
    }
  }

  /** 预设挂载 + 模型选择（create 与 resume 共用的 agent 组装钩子） */
  function makeSetup(presetId: string | undefined) {
    return async (agentCtx: Context) => {
      await ctx.agentPresets.mount(agentCtx, presetId)
      const selection = ctx.agentDefaultModel?.currentSelection()
      installModelSelection(agentCtx, { current: selection, assembled: undefined })
    }
  }

  /**
   * 确保 (channel,userId,activeDir,[nonce]) 的独立 IM 会话 agent 存在。
   * 优先级：live > 持久化 resume（跨重启续上同一对话） > 全新 create（首次/开新）。
   * create 失败（persisted 撞 id 等）回退 resume；resume 也不可行则抛原错。
   */
  async function ensureAgent(channel: ImChannel, userId: string) {
    const dir = activeDirOf(channel.name, userId)
    const nonce = chatNonce.get(ukeyOf(channel.name, userId))
    const sessionId = sessionIdOf(channel.name, userId, dir, nonce)
    const existing = ctx.agents.get(sessionId)
    if (existing) return existing

    const key = String(sessionId)
    let flight = inflight.get(key)
    if (flight) return flight

    flight = (async () => {
      const workspace = await ensureWorkspaceByDir(dir, config.workspace?.title ?? 'mobile')
      const presetId = config.agent?.preset || undefined
      const agentOptions = buildAgentOptions()
      /** 尝试 create（全新会话）；返回 agent 或抛错 */
      const tryCreate = async (sid: ReturnType<typeof SessionId>) => {
        const handle = await ctx.agents.create({
          sessionId: sid,
          meta: { cwd: workspace.path, agentPreset: presetId },
          agentOptions,
          setup: makeSetup(presetId),
        })
        await workspace.attachSession(sid)
        return handle.agent
      }
      /** 尝试 resume（复起旧持久化会话） */
      const tryResume = async (sid: ReturnType<typeof SessionId>) =>
        (await ctx.agents.resume({ resumeSessionId: sid, agentOptions, setup: makeSetup(presetId) })).agent

      let agent: Agent
      try {
        agent = await tryCreate(sessionId)
      } catch {
        // create 失败（最常见：同 id 持久化会话已存在）→ 复起旧会话续用
        try {
          agent = await tryResume(sessionId)
        } catch {
          // resume 也失败（如 rc.6 旧格式会话在 rc.8 无法加载）→ 分配新 nonce 开全新会话，
          // 保证“首次消息永远有响应”；同时记住 nonce，后续消息继续用这个新会话。
          const freshNonce = Date.now()
          chatNonce.set(ukeyOf(channel.name, userId), freshNonce)
          const freshId = sessionIdOf(channel.name, userId, dir, freshNonce)
          agent = await tryCreate(freshId)
          targetBySession.set(String(freshId), { userId, channel, workspaceTitle: workspace.title })
          return agent
        }
      }
      targetBySession.set(String(sessionId), { userId, channel, workspaceTitle: workspace.title })
      return agent
    })()
    inflight.set(key, flight)
    try {
      return await flight
    } finally {
      inflight.delete(key)
    }
  }

  /** 接管一个持久化会话：复用原 sessionId，恢复 agent（必要时重新挂载预设） */
  async function resumeBoundAgent(channel: ImChannel, userId: string, sidStr: string): Promise<Agent> {
    const sid = SessionId(sidStr)
    const live = ctx.agents.get(sid)
    if (live) return live
    const presetId = config.agent?.preset || undefined
    const handle = await ctx.agents.resume({
      resumeSessionId: sid,
      agentOptions: buildAgentOptions(),
      setup: makeSetup(presetId),
    })
    targetBySession.set(String(sid), { userId, channel })
    return handle.agent
  }

  /** 把入站媒体保存进 workspace 附件目录，返回模型可读文本行 */
  async function saveAttachments(msg: ImMessage, dir: string): Promise<string[]> {
    if (!msg.attachments?.length || !config.inboundMedia) return []
    const attachDir = join(dir, '.im-attachments', msg.userId.replace(/[^A-Za-z0-9._-]/g, '_'))
    await mkdir(attachDir, { recursive: true })
    const lines: string[] = []
    let i = 0
    for (const a of msg.attachments) {
      const ext = a.fileName?.split('.').pop() ?? (a.type === 'voice' ? (a.format ?? 'silk') : a.type === 'image' ? 'png' : a.type === 'video' ? 'mp4' : 'bin')
      const name = a.fileName ?? `${a.type}-${Date.now()}-${i}.${ext}`
      const path = join(attachDir, name)
      await writeFile(path, a.data)
      i++
      const label = a.type === 'image' ? '图片' : a.type === 'voice' ? '语音' : a.type === 'video' ? '视频' : '文件'
      const note = a.type === 'image' ? '（若当前模型不支持图像识别，请在 agent.model 中配置多模态模型）' : ''
      lines.push(`[已接收${label}：${name}，保存于 ${path}]${note}`)
    }
    return lines
  }

  /** 组装模型可读文本（文本 + 引用 + 附件说明） */
  function buildText(msg: ImMessage, attachLines: string[]): string {
    const parts: string[] = []
    if (msg.quote && (msg.quote.text || msg.quote.title)) {
      parts.push(`[引用 ${msg.quote.title ?? '上一条'}: ${(msg.quote.text ?? '').slice(0, 200)}]`)
    }
    if (msg.text && !/^\[(image|file|video|voice)\]$/.test(msg.text.trim())) {
      parts.push(msg.text)
    }
    parts.push(...attachLines)
    return parts.join('\n') || '[媒体消息]'
  }

  /** 把入站文本 followup 到指定 agent（含命令优先解析），并维持路由映射 
   * attachDir 缺失时回落至当前激活 workspace（独立会话路径） */
  async function dispatch(agent: Agent, msg: ImMessage, channel: ImChannel, attachDir?: string): Promise<void> {
    const sessionId = String(agent.session.id)
    targetBySession.set(sessionId, { userId: msg.userId, channel })

    const dir = attachDir ?? activeDirOf(channel.name, msg.userId)
    const attachLines = await saveAttachments(msg, dir)
    const text = buildText(msg, attachLines)

    // rc.8：入站图片经 attachments 服务持久化后以真 ImageBlock 进入消息（多模态正道）。
    // 服务缺失或关闭时降级为纯文本路径描述（旧行为）。
    const images = msg.attachments?.filter((a) => a.type === 'image') ?? []
    const imageBlocks: Array<{ type: 'image'; attachment: unknown }> = []
    const attachmentsSvc = (ctx as { attachments?: { saveImages(inputs: ReadonlyArray<{ data: Uint8Array; mediaType: string; name?: string }>): Promise<readonly unknown[]> } }).attachments // inject 已声明 attachments，cast 仅做类型收窄
    if (images.length && config.imageAttachments !== false && attachmentsSvc) {
      try {
        const refs = await attachmentsSvc.saveImages(
          images.map((img) => ({
            data: new Uint8Array(img.data),
            mediaType: sniffImageMime(img.fileName),
            name: img.fileName,
          })),
        )
        for (const ref of refs) imageBlocks.push({ type: 'image', attachment: ref })
      } catch (err) {
        console.warn('[im] 图片入库失败，降级为路径描述：', (err as Error).message)
      }
    }

    // 命令优先（execute 不发给模型）；rc.8 起命令可携带图片（EncodedImageAttachment）
    const cmdResult = await tryCommand(agent, text, images)
    if (cmdResult) {
      await channel.send(msg.userId, cmdResult.text)
      return
    }

    const content: Array<{ type: 'text'; text: string } | { type: 'image'; attachment: unknown }> = [
      { type: 'text', text },
      ...imageBlocks,
    ]
    agent.followup(
      createUserMessage({
        content: content as Parameters<typeof createUserMessage>[0]['content'],
        source: { kind: 'user' },
      }),
    )
  }

  /** 文件名/字节噢探图片 MIME（attachments 服务要求准确 mediaType） */
  function sniffImageMime(fileName?: string): string {
    const ext = fileName?.toLowerCase().split('.').pop()
    if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg'
    if (ext === 'webp') return 'image/webp'
    if (ext === 'gif') return 'image/gif'
    return 'image/png'
  }

  /** 执行一条 slash 命令；返回需回传给 IM 的结果文本；未识别命令返回 undefined（回落普通文本）。
   *  rc.8：随命令携带的图片以 EncodedImageAttachment（base64）传入。 */
  async function tryCommand(
    agent: Agent,
    text: string,
    images: import('./types.js').ImAttachment[] = [],
  ): Promise<{ text: string } | undefined> {
    const stripped = text.trim()
    if (!stripped.startsWith('/')) return undefined
    const commands = ctx.commands
    if (!commands) return undefined
    const cmdName = stripped.slice(1).split(/\s+/)[0].toLowerCase()
    const found = commands.find(agent, cmdName)
    if (!found) return undefined
    const controller = new AbortController()
    const encoded = images.map((img) => ({
      mediaType: sniffImageMime(img.fileName),
      data: img.data.toString('base64'),
      name: img.fileName,
    }))
    try {
      // rc.8 签名：execute(agent, line, images, signal)（rc.8 新增 images 参数）
      const exec = await commands.execute(agent, text, encoded as Parameters<typeof commands.execute>[2], controller.signal)
      if (!exec) return { text: '⚠️ 命令未执行' }
      const r = exec.result as { kind?: string; text?: string }
      const note = r.text ?? (r.kind === 'success' ? `✅ /${cmdName}` : `⚠️ /${cmdName} 出错`)
      return { text: note }
    } catch (err) {
      return { text: `⚠️ 命令执行失败：${(err as Error).message}` }
    }
  }

  // ===== /chat 接管一系列负责（由 index.ts 注册的 dsh 命令转发调用） =====

  /** 剔除已归档的 workspace 会话（archive 不动 workspace 账本，须主动过滤） */
  function liveSessionIdsOf(ws: import('@deepseek-ai/dsh-workspace').Workspace): string[] {
    const archived = new Set(
      ((ctx.workspaceRegistry as { archivedSessionIds?: readonly SessionId[] }).archivedSessionIds ?? []).map(String),
    )
    return ws.sessionIds.map(String).filter((sid) => !archived.has(sid))
  }

  /** 从 Session.events 提取首条 user/message 的可读 preview（无 title 快照时的 fallback） */
  function previewOf(session: Session | undefined, sidStr: string): string {
    if (session && session.events.length > 0) {
      // 遍历所有事件，查找首条用户消息
      for (const ev of session.events) {
        const event = ev as { type?: string; data?: { content?: unknown } }
        
        // 跳过非用户消息事件
        if (event.type !== 'user/message') continue
        
        // 提取消息内容
        const content = event.data?.content
        if (Array.isArray(content)) {
          for (const block of content) {
            const textBlock = block as { type?: string; text?: string }
            if (textBlock.type === 'text' && textBlock.text?.trim()) {
              return textBlock.text.trim().slice(0, 40)
            }
          }
        }
      }
    }
    // 未找到首条消息，使用友好的 fallback
    return `IM 对话`
  }

  /**
   * 会话「名字」：与 web 端一致——`sessionTitle` 服务的 session/title 快照（last-wins），
   * 未生成快照时回退到首条用户消息 preview，再无则「未命名对话 · 尾号」。
   * 服务为 host-plane（web composition 提供），防御式访问保证在其缺失时插件可运行。
   */
  function titleOf(session: Session | undefined, sidStr: string): string {
    const svc = (ctx as { sessionTitle?: { get(s: Session): { title: string } | undefined } }).sessionTitle // inject 已声明 sessionTitle，cast 仅做类型收窄
    if (session && svc) {
      const snap = svc.get(session)
      if (snap?.title?.trim()) return snap.title.trim().slice(0, 40)
    }
    return previewOf(session, sidStr)
  }

  /** 当前 workspace 下的可接管会话列表（已剔除归档，只显示已加载到内存的会话） */
  async function listChats(channel: ImChannel, userId: string): Promise<ChatRow[]> {
    const dir = activeDirOf(channel.name, userId)
    console.log(`[im/listChats] userId: ${userId}, activeDir: ${dir}`)
    const ws = await ensureWorkspaceByDir(dir, config.workspace?.title ?? 'mobile')
    console.log(`[im/listChats] workspace: ${ws.title} (${ws.path}), sessionIds count: ${ws.sessionIds.length}`)
    
    // 由于 DSH workspace.sessionIds 可能关联错乱，改为根据 session.header.cwd 手动过滤
    const allSessions = ctx.sessions.list()
    console.log(`[im/listChats] total sessions in memory: ${allSessions.length}`)
    
    // 过滤出 cwd 匹配当前 workspace 的会话
    const matchingSessions = allSessions.filter(s => {
      const sessionCwd = (s.header as { cwd?: string }).cwd
      return sessionCwd === ws.path
    })
    console.log(`[im/listChats] sessions matching cwd: ${matchingSessions.length}`)
    
    // 剔除已归档
    const archived = new Set(
      ((ctx.workspaceRegistry as { archivedSessionIds?: readonly SessionId[] }).archivedSessionIds ?? []).map(String),
    )
    const liveSessionIds = matchingSessions
      .map(s => String(s.id))
      .filter(sid => !archived.has(sid))
    console.log(`[im/listChats] after removing archived: ${liveSessionIds.length}`)
    
    const bound = activeBinding.get(ukeyOf(channel.name, userId))
    const rows: ChatRow[] = []
    let index = 1
    
    for (const sid of liveSessionIds) {
      const sessionId = sid as SessionId
      const session = ctx.sessions.get(sessionId)
      
      if (!session) {
        console.log(`[im/listChats] skipped (not loaded): ${sid}`)
        continue
      }
      
      const title = titleOf(session, sid)
      console.log(`[im/listChats] added: ${sid} -> ${title}`)
      rows.push({
        index: index++,
        id: sid,
        title,
        events: session.events.length,
        live: Boolean(ctx.agents.get(sessionId)),
        bound: sid === bound,
      })
    }
    
    console.log(`[im/listChats] final rows count: ${rows.length}`)
    return rows
  }

  /** 绑定时先验证接管可达（live 或 resume 成功），不可达不绑定 */
  async function bindChat(channel: ImChannel, userId: string, ref: string): Promise<{ id: string; title: string }> {
    const rows = await listChats(channel, userId)
    const idx = Number.parseInt(ref, 10)
    let row = Number.isInteger(idx) && idx >= 1 && idx <= rows.length ? rows[idx - 1] : undefined
    if (!row) row = rows.find((r) => r.id.startsWith(ref) || r.title.includes(ref))
    if (!row) throw new Error(`找不到会话「${ref}」。/chat 查看当前空间可接管的会话`)
    // 绑定前验证可达性：live 直接过；非 live 尝试 resume 一次，失败即拒绝绑定
    if (!ctx.agents.get(row.id as SessionId)) {
      const presetId = config.agent?.preset || undefined
      try {
        const handle = await ctx.agents.resume({
          resumeSessionId: row.id as SessionId,
          agentOptions: buildAgentOptions(),
          setup: makeSetup(presetId),
        })
        targetBySession.set(row.id, { userId, channel })
      } catch (err) {
        throw new Error(`接管失败：${(err as Error).message}`)
      }
    }
    activeBinding.set(ukeyOf(channel.name, userId), row.id)
    chatNonce.delete(ukeyOf(channel.name, userId)) // bind 显式锁定会话，清除“开新”索引
    return { id: row.id, title: row.title }
  }

  async function unbindChat(channel: ImChannel, userId: string): Promise<boolean> {
    return activeBinding.delete(ukeyOf(channel.name, userId))
  }

  /** 开全新的独立 IM 对话（解绑 + 分配新会话索引；下一条消息开始到全新会话） */
  async function newChat(channel: ImChannel, userId: string): Promise<void> {
    activeBinding.delete(ukeyOf(channel.name, userId))
    chatNonce.set(ukeyOf(channel.name, userId), Date.now())
  }

  function currentBindOf(channel: ImChannel, userId: string): string | undefined {
    return activeBinding.get(ukeyOf(channel.name, userId))
  }

  const bridge: Bridge = {
    resolve: (session) => targetBySession.get(session.id),

    bufferOf(sessionId) {
      let b = buffers.get(sessionId)
      if (!b) {
        b = { text: '' }
        buffers.set(sessionId, b)
      }
      return b
    },

    settle(sessionId) {
      const out = buffers.get(sessionId)?.text ?? ''
      buffers.delete(sessionId)
      return out
    },

    async ingest(msg, channel) {
      // 内置手册优先：/帮助 与 /help 均发回使用手册（不走 dsh 命令解析，保留 /help 命名空间给未来内建）
      if (/^\/(帮助|help)\s*$/i.test(msg.text.trim())) {
        await channel.send(msg.userId, MANUAL)
        return
      }

      // 接管模式：消息发往被绑定的会话（不负责复用本插件自己创建的会话）
      const bound = currentBindOf(channel, msg.userId)
      if (bound) {
        try {
          const agent = await resumeBoundAgent(channel, msg.userId, bound)
          // 接管模式下，附件保存到被接管会话自己的 workspace 目录（数据归属一致）
          const cwdForAttach = (agent.session.header as { cwd?: string }).cwd
          await dispatch(agent, msg, channel, cwdForAttach)
          return
        } catch (err) {
          // 绑定失效（session 删除等）→ 清除绑定，回退独立会话
          activeBinding.delete(ukeyOf(channel.name, msg.userId))
          await channel.send(msg.userId, `⚠️ 接管的会话不可用，已自动回退到独立 IM 会话。（${(err as Error).message}）`)
        }
      }

      // 默认：按当前激活 workspace 派生独立 IM 会话（create→resume→新 nonce 三级回退）
      try {
        const agent = await ensureAgent(channel, msg.userId)
        await dispatch(agent, msg, channel)
      } catch (err) {
        // 兜底：错误必须让用户看得见，不能只写控制台（否则表现为“无响应”）
        console.error(`[im/${channel.name}] 消息处理失败：`, err)
        await channel.send(msg.userId, `⚠️ 消息处理失败：${(err as Error).message}`).catch(() => {})
        throw err
      }
    },
  }

  // ---- 命令路由辅助（供 index.ts 的命令使用） ----
  Object.assign(bridge, {
    listWorkspaces: async (channel: ImChannel, userId: string) => {
      const activeDir = activeDirOf(channel.name, userId)
      const all = ctx.workspaceRegistry.list()
      const archived = new Set((ctx.workspaceRegistry as { archivedSessionIds?: readonly SessionId[] }).archivedSessionIds?.map(String) ?? [])
      return all.map((w, i) => ({
        index: i + 1, id: w.id, title: w.title, path: w.path,
        // 剔除已归档会话后的实时计数
        sessions: w.sessionIds.filter((sid) => !archived.has(String(sid))).length,
        active: w.path === activeDir,
      }))
    },
    useWorkspace: async (channel: ImChannel, userId: string, ref: string) => {
      const all = ctx.workspaceRegistry.list()
      const idx = Number.parseInt(ref, 10)
      let target = Number.isInteger(idx) && idx >= 1 && idx <= all.length ? all[idx - 1] : undefined
      if (!target) target = all.find((w) => w.title === ref || w.path === ref || w.path.startsWith(ref))
      if (!target) return undefined
      activeWorkspace.set(ukeyOf(channel.name, userId), target.path)
      activeBinding.delete(ukeyOf(channel.name, userId)) // 切空间时解绑旧绑定，避免串工作区
      return target
    },
    addWorkspace: async (dir: string, title: string) =>
      ensureWorkspaceByDir(dir, title || dir.split('/').filter(Boolean).pop() || 'workspace'),
    activeWorkspaceOf: async (channel: ImChannel, userId: string) =>
      ensureWorkspaceByDir(activeDirOf(channel.name, userId), config.workspace?.title ?? 'mobile'),
    listChats,
    bindChat,
    unbindChat,
    newChat,
    currentBindOf,
    /** workspace 实时（剔除归档）会话数 */
    liveSessionIdsOf,
  })

  return bridge as Bridge & BridgeCommands
}

/** bridge 附带的命令路由辅助 */
export interface BridgeCommands {
  listWorkspaces(channel: ImChannel, userId: string): Promise<Array<{ index: number; id: string; title: string; path: string; sessions: number; active: boolean }>>
  useWorkspace(channel: ImChannel, userId: string, ref: string): Promise<import('@deepseek-ai/dsh-workspace').Workspace | undefined>
  addWorkspace(dir: string, title: string): Promise<import('@deepseek-ai/dsh-workspace').Workspace>
  activeWorkspaceOf(channel: ImChannel, userId: string): Promise<import('@deepseek-ai/dsh-workspace').Workspace>
  listChats(channel: ImChannel, userId: string): Promise<ChatRow[]>
  /** 绑定可能抛出接管失败的原因文本 */
  bindChat(channel: ImChannel, userId: string, ref: string): Promise<{ id: string; title: string }>
  unbindChat(channel: ImChannel, userId: string): Promise<boolean>
  newChat(channel: ImChannel, userId: string): Promise<void>
  currentBindOf(channel: ImChannel, userId: string): string | undefined
  liveSessionIdsOf(ws: import('@deepseek-ai/dsh-workspace').Workspace): string[]
}

/** 内置使用手册（与仓库根 USAGE.md 内容一致；微信端发送原文 markdown） */
export const MANUAL = [
  '# 🌿 dsh-im-plugin 使用手册',
  '',
  '> 在微信里直接对话，即可无缝接管你的 dsh。',
  '> 发送 **/help** 或 **/帮助** 随时回看本手册。',
  '',
  '## 一、基础交互',
  '',
  '- 直接发送 **文字 / 图片 / 语音 / 文件 / 视频 / 引用**，即成为 dsh agent 的输入，回复自动发回微信',
  '- 媒体会下载到当前工作空间的 .im-attachments/ 目录供 agent 读取',
  '- 图片识别需多模态模型（在 agent.model 配置 vision 能力路由）',
  '',
  '## 二、dsh 标准命令',
  '',
  '| 命令 | 作用 |',
  '|---|---|',
  '| **/compact** | 压缩会话上下文 |',
  '| **/goal** | 设定任务目标并立即开始 |',
  '| **/plan** | 进入/退出计划模式 |',
  '| **/status** | 查看当前工作空间/预设/模型/接管状态 |',
  '',
  '## 三、工作空间管理',
  '',
  '| 命令 | 作用 |',
  '|---|---|',
  '| **/workspace** | 列出全部工作空间（编号/标题/会话数） |',
  '| **/workspace use 序号或标题** | 切换工作空间（自动解除接管） |',
  '| **/workspace add 路径 标题** | 注册新工作空间 |',
  '',
  '## 四、接管已有对话',
  '',
  '| 命令 | 作用 |',
  '|---|---|',
  '| **/chat** | 列出当前空间可接管会话（与 web 端同名，已剔归档） |',
  '| **/chat bind 序号** | 接管该会话，与 web 端共享同一份上下文 |',
  '| **/chat new** | 解除接管，开启全新对话 |',
  '',
  '**典型场景**：web 端正在跑任务 → 微信发 /chat → /chat bind 2 → 路上继续用微信指挥同一个任务。',
  '',
  '## 五、其他说明',
  '',
  '- 长回复按段落分多条发送，巨长内容自动附 .txt 文件',
  '- 「正在输入」提示仅企业微信平台支持',
  '- 接管的会话失效时会自动回退到独立 IM 会话',
  '',
  '---',
  '*更多细节见仓库根目录 USAGE.md*',
].join('\n')
