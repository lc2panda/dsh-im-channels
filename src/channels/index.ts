/**
 * dsh-im-channels - 统一的 IM 频道插件
 * 
 * 支持微信和飞书双频道，共享核心架构
 */

import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import type { UserMessage } from '@deepseek-ai/dsh-session'
import { existsSync } from 'fs'

import type {
  UserSession,
  InboundMessage,
} from '../types/index.js'

import { createNoticeUserMessage } from '../shared/message-utils.js'
import { setupRPCHandlers } from '../host/rpc-handlers.js'

import { WechatChannel } from './wechat-channel.js'
import { FeishuChannel } from './feishu-channel.js'

export const name = 'dsh-im-channels'

/** 频道类型 */
export type ChannelType = 'wechat' | 'feishu'

/** 插件配置 */
export interface Config {
  /** 启用的频道列表 */
  channels: Array<{
    /** 频道类型 */
    type: ChannelType
    /** 频道是否启用 */
    enabled: boolean
    /** 频道配置 */
    config: ChannelConfig
  }>
  /** 全局配置 */
  global?: {
    /** 最大并发用户数（所有频道共享） */
    maxConcurrentUsers?: number
    /** 用户空闲超时（毫秒） */
    userIdleTimeoutMs?: number
  }
}

/** 单个频道配置 */
export interface ChannelConfig {
  /** 状态存储目录 */
  stateDir: string
  /** DM 访问策略 */
  dmPolicy?: 'pairing' | 'allowlist' | 'disabled'
  /** 消息分块上限 */
  textChunkLimit?: number
  /** 频道特定配置（微信/飞书） */
  [key: string]: any
}

export const Config: Schema<Config> = Schema.object({
  channels: Schema.array(
    Schema.object({
      type: Schema.union(['wechat', 'feishu'] as const).required(),
      enabled: Schema.boolean().default(true),
      config: Schema.object({
        stateDir: Schema.string().required(),
        dmPolicy: Schema.union(['pairing', 'allowlist', 'disabled'] as const).default('pairing'),
        textChunkLimit: Schema.number().default(2000),
        // 飞书特定
        domain: Schema.union(['feishu', 'lark'] as const).default('feishu'),
      }).description('频道配置'),
    })
  ).default([]),
  global: Schema.object({
    maxConcurrentUsers: Schema.number().default(20),
    userIdleTimeoutMs: Schema.number().default(86400000),
  }).description('全局配置'),
})

/** 服务依赖 */
export const inject = ['tools', 'agents', 'sessions'] as const

/** 扩展上下文 */
interface IMContext extends Context {
  tools: any
  agents: any
  sessions: any
}

/** 频道接口 */
export interface IChannel {
  readonly type: ChannelType
  start(): Promise<void>
  stop(): Promise<void>
  sendMessage(userId: string, text: string, extra?: any): Promise<void>
  downloadAttachment(attachmentId: string): Promise<Buffer>
}

/** 统一的用户会话管理器 */
class UserSessionManager {
  private sessions = new Map<string, UserSession>()
  
  constructor(
    private ctx: IMContext,
    private maxUsers: number,
    private idleTimeout: number
  ) {}

  /** 获取或创建用户会话 */
  async getOrCreate(channelType: ChannelType, userId: string): Promise<UserSession> {
    const key = `${channelType}:${userId}`
    
    this.cleanup()
    
    let session = this.sessions.get(key)
    
    if (!session) {
      if (this.sessions.size >= this.maxUsers) {
        throw new Error(`达到最大并发用户数 (${this.maxUsers})`)
      }

      // dsh 官方 API：agents.create({ sessionId }) 一步创建会话+agent，返回 handle（handle.agent 才是 Agent）
      const rawId = `${channelType}-${userId}-${Date.now()}`
      const sessionId = rawId.replace(/[^a-zA-Z0-9._-]/g, '-')
      const handle = await this.ctx.agents.create({ sessionId })
      const agent = handle.agent

      session = {
        sessionId,
        userId,
        agent,
        lastActivityAt: Date.now(),
      }

      this.sessions.set(key, session)
      this.ctx.logger('im-channels').info(`创建会话: ${channelType}/${userId} → ${sessionId}`)
    } else {
      session.lastActivityAt = Date.now()
    }

    return session
  }

  /** 清理空闲会话 */
  cleanup() {
    const now = Date.now()
    for (const [key, session] of this.sessions.entries()) {
      if (now - session.lastActivityAt > this.idleTimeout) {
        this.ctx.logger('im-channels').info(`清理空闲会话: ${key}`)
        this.sessions.delete(key)
      }
    }
  }

  /** 获取所有活跃会话 */
  getAll(): UserSession[] {
    return Array.from(this.sessions.values())
  }

  /** 清空所有会话 */
  clear() {
    this.sessions.clear()
  }
}

/** 插件主函数 */
export function apply(ctx: IMContext, config: Config) {
  const logger = ctx.logger('im-channels')
  
  // 全局会话管理器
  const sessionManager = new UserSessionManager(
    ctx,
    config.global?.maxConcurrentUsers ?? 20,
    config.global?.userIdleTimeoutMs ?? 86400000
  )

  // 已启动的频道实例
  const activeChannels = new Map<ChannelType, IChannel>()

  // 消息处理器：将消息注入到用户的 Agent
  async function handleInboundMessage(channelType: ChannelType, message: InboundMessage) {
    try {
      const session = await sessionManager.getOrCreate(channelType, message.userId)

      // 构造 UserMessage (使用正确的接口)
      const userMessage: UserMessage = createNoticeUserMessage(
        message.text,
        `${channelType} message from ${message.userId}`
      )

      // 注入消息（触发新 turn；官方语义：followup = next-turn + wake）
      session.agent.followup(userMessage)

      // 更新频道特定状态
      if (channelType === 'wechat' && message.contextToken) {
        session.contextToken = message.contextToken
      } else if (channelType === 'feishu' && message.chatId) {
        session.chatId = message.chatId
      }

      logger.info(`消息已注入: ${channelType}/${message.userId}`)
    } catch (error: any) {
      logger.error(`消息注入失败: ${error.message}`)
    }
  }

  // 启动所有启用的频道
  for (const channelConf of config.channels) {
    if (!channelConf.enabled) {
      logger.info(`频道已禁用: ${channelConf.type}`)
      continue
    }

    try {
      // 检查凭据文件是否存在
      const credsPath = `${channelConf.config.stateDir}/credentials.json`
      
      if (!existsSync(credsPath)) {
        logger.warn(`${channelConf.type} 凭据不存在: ${credsPath}`)
        logger.info(`请运行配置工具完成首次设置:`)
        
        if (channelConf.type === 'wechat') {
          logger.info(`  微信扫码登录: node lib/shared/wechat-login.js ${channelConf.config.stateDir}`)
        } else if (channelConf.type === 'feishu') {
          logger.info(`  飞书凭据配置: node lib/shared/feishu-login.js ${channelConf.config.stateDir}`)
        }
        
        logger.error(`跳过启动 ${channelConf.type} 频道，请先完成配置`)
        continue
      }

      let channel: IChannel

      if (channelConf.type === 'wechat') {
        channel = new WechatChannel(ctx, channelConf.config, (msg) =>
          handleInboundMessage('wechat', msg)
        )
      } else if (channelConf.type === 'feishu') {
        channel = new FeishuChannel(ctx, channelConf.config, (msg) =>
          handleInboundMessage('feishu', msg)
        )
      } else {
        logger.warn(`未知频道类型: ${channelConf.type}`)
        continue
      }

      activeChannels.set(channelConf.type, channel)

      // 启动频道（使用 ctx.effect 管理生命周期）
      ctx.effect(async () => {
        await channel.start()
        logger.info(`频道已启动: ${channelConf.type}`)

        return async () => {
          await channel.stop()
          logger.info(`频道已停止: ${channelConf.type}`)
        }
      })
    } catch (error: any) {
      logger.error(`频道启动失败 (${channelConf.type}): ${error.message}`)
    }
  }

  // 注册统一的工具
  
  // 微信回复工具
  if (activeChannels.has('wechat')) {
    ctx.tools.register({
      name: 'wechat_reply',
      description: '发送微信消息',
      parameters: {
        type: 'object',
        properties: {
          user_id: { type: 'string', description: '用户 ID' },
          text: { type: 'string', description: '消息文本' },
          files: { 
            type: 'array', 
            items: { type: 'string' }, 
            description: '附件路径',
            default: []
          },
        },
        required: ['user_id', 'text'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            success: { type: 'boolean' }
          },
          required: ['success'],
          additionalProperties: false,
        },
        render: (result: any) => `消息已发送到微信用户 ${result.success ? '✓' : '✗'}`
      },
      async execute(args: any) {
        const channel = activeChannels.get('wechat')
        if (!channel) throw new Error('微信频道未启动')
        
        await channel.sendMessage(args.user_id, args.text, { files: args.files })
        return { success: true }
      },
    })
  }

  // 飞书回复工具
  if (activeChannels.has('feishu')) {
    ctx.tools.register({
      name: 'feishu_reply',
      description: '发送飞书消息',
      parameters: {
        type: 'object',
        properties: {
          user_id: { type: 'string', description: '用户 ID' },
          chat_id: { type: 'string', description: '会话 ID' },
          text: { type: 'string', description: '消息文本' },
          files: { 
            type: 'array', 
            items: { type: 'string' }, 
            description: '附件路径',
            default: []
          },
        },
        required: ['user_id', 'chat_id', 'text'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            success: { type: 'boolean' }
          },
          required: ['success'],
          additionalProperties: false,
        },
        render: (result: any) => `消息已发送到飞书用户 ${result.success ? '✓' : '✗'}`
      },
      async execute(args: any) {
        const channel = activeChannels.get('feishu')
        if (!channel) throw new Error('飞书频道未启动')
        
        await channel.sendMessage(args.user_id, args.text, {
          chat_id: args.chat_id,
          files: args.files,
        })
        return { success: true }
      },
    })
  }

  // 设置 RPC 处理器（供 Client 调用）
  const harness = ctx.get('harness')
  if (harness) {
    setupRPCHandlers(ctx, harness, config)
  } else {
    logger.warn('harness 服务不可用，RPC 处理器未注册')
  }

  // 定期清理空闲会话
  const cleanupInterval = setInterval(() => sessionManager.cleanup(), 60000)

  ctx.effect(() => {
    return () => {
      clearInterval(cleanupInterval)
      sessionManager.clear()
      activeChannels.clear()
      logger.info('IM 频道插件已卸载')
    }
  })

  logger.info(`IM 频道插件已加载，启用频道: ${Array.from(activeChannels.keys()).join(', ')}`)
}
