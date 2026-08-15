/**
 * 消息构造工具函数
 */
import { randomBytes } from 'crypto';
/** 生成 MessageId */
export function generateMessageId() {
    return `msg_${Date.now()}_${randomBytes(8).toString('hex')}`;
}
/** 创建用户消息 */
export function createUserMessage(text, source) {
    return {
        id: generateMessageId(), // MessageId 是 branded type
        role: 'user',
        content: [
            {
                type: 'text',
                text,
            },
        ],
        source: source || {
            kind: 'user',
        },
    };
}
/** 创建带通知的用户消息 */
export function createNoticeUserMessage(text, summary) {
    return {
        id: generateMessageId(),
        role: 'user',
        content: [
            {
                type: 'text',
                text,
            },
        ],
        source: {
            kind: 'user',
            form: 'notice',
            summary: summary.slice(0, 120), // 限制长度
        },
    };
}
//# sourceMappingURL=message-utils.js.map