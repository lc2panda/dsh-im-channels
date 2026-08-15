/**
 * 消息构造工具函数
 */

import type { UserMessage } from '@deepseek-ai/dsh-session'
import { randomBytes } from 'crypto'

/** 生成 MessageId */
export function generateMessageId(): string {
  return `msg_${Date.now()}_${randomBytes(8).toString('hex')}`
}

/** 创建用户消息 */
export function createUserMessage(text: string, source?: { form: string; summary?: string }): UserMessage {
  return {
    id: generateMessageId() as any, // MessageId 是 branded type
    role: 'user',
    content: [
      {
        type: 'text',
        text,
      },
    ],
    source: source || {
      kind: 'user' as const,
    },
  } as UserMessage
}

/** 创建带通知的用户消息 */
export function createNoticeUserMessage(text: string, summary: string): UserMessage {
  return {
    id: generateMessageId() as any,
    role: 'user',
    content: [
      {
        type: 'text',
        text,
      },
    ],
    source: {
      kind: 'user' as const,
      form: 'notice' as const,
      summary: summary.slice(0, 120), // 限制长度
    },
  } as UserMessage
}
