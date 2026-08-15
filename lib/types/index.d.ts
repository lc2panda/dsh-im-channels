/**
 * 共享类型定义
 */
import type { Agent } from '@deepseek-ai/dsh-agent';
/** 频道凭据基础接口 */
export interface Credentials {
    [key: string]: unknown;
}
/** 微信凭据 */
export interface WechatCredentials extends Credentials {
    token: string;
    baseUrl: string;
    userId?: string;
    accountId?: string;
}
/** 飞书凭据 */
export interface FeishuCredentials extends Credentials {
    appId: string;
    appSecret: string;
    domain: 'feishu' | 'lark';
}
/** 访问控制策略 */
export type DmPolicy = 'pairing' | 'allowlist' | 'disabled';
/** 访问控制配置 */
export interface AccessControl {
    dmPolicy: DmPolicy;
    allowFrom: string[];
    pending: Record<string, PendingEntry>;
    ackText?: string;
    textChunkLimit?: number;
}
/** 待审批配对请求 */
export interface PendingEntry {
    senderId: string;
    createdAt: number;
    expiresAt: number;
    replies: number;
}
/** 用户会话映射 */
export interface UserSession {
    sessionId: string;
    userId: string;
    agent: Agent;
    lastActivityAt: number;
    contextToken?: string;
    chatId?: string;
}
/** 频道插件配置基础接口 */
export interface BaseChannelConfig {
    /** 状态存储目录 */
    stateDir: string;
    /** 最大并发用户数 */
    maxConcurrentUsers?: number;
    /** 用户空闲超时 (毫秒) */
    userIdleTimeoutMs?: number;
    /** DM 访问策略 */
    dmPolicy?: DmPolicy;
    /** 消息分块上限 */
    textChunkLimit?: number;
}
/** 附件下载信息 */
export interface AttachmentInfo {
    id: string;
    filename: string;
    mimeType?: string;
    size?: number;
    url?: string;
    encryptKey?: string;
}
/** 消息内容类型 */
export type MessageContentType = 'text' | 'image' | 'file' | 'audio' | 'video';
/** 入站消息 */
export interface InboundMessage {
    userId: string;
    text: string;
    timestamp: number;
    messageId?: string;
    contentType: MessageContentType;
    attachments?: AttachmentInfo[];
    contextToken?: string;
    chatId?: string;
    extra?: Record<string, unknown>;
}
/** 出站消息 */
export interface OutboundMessage {
    userId: string;
    text: string;
    files?: Array<{
        path: string;
        name?: string;
    }>;
    contextToken?: string;
    chatId?: string;
}
/** 频道事件 */
export interface ChannelEvents {
    'channel:message': (message: InboundMessage) => void;
    'channel:user-active': (userId: string) => void;
    'channel:user-idle': (userId: string) => void;
    'channel:error': (error: Error, context?: string) => void;
}
//# sourceMappingURL=index.d.ts.map