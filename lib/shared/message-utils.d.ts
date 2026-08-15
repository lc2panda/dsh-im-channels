/**
 * 消息构造工具函数
 */
import type { UserMessage } from '@deepseek-ai/dsh-session';
/** 生成 MessageId */
export declare function generateMessageId(): string;
/** 创建用户消息 */
export declare function createUserMessage(text: string, source?: {
    form: string;
    summary?: string;
}): UserMessage;
/** 创建带通知的用户消息 */
export declare function createNoticeUserMessage(text: string, summary: string): UserMessage;
//# sourceMappingURL=message-utils.d.ts.map