import type { Buffer } from 'node:buffer';
/** 入站附件（通道已下载，随消息交给桥接层） */
export interface ImAttachment {
    type: 'image' | 'file' | 'video' | 'voice';
    /** 媒体字节 */
    data: Buffer;
    fileName?: string;
    /** 语音格式：'wav' | 'silk' */
    format?: string;
    /** 原始内容 url（图片占位提示用） */
    url?: string;
    durationMs?: number;
    size?: number;
}
/** 被引用的上下文消息 */
export interface ImQuote {
    title?: string;
    text?: string;
    type?: string;
}
/**
 * 入站 IM 消息（通道无关）。`text` 是模型可读的主体：
 * 文本消息即用户输入；媒体消息时含占位/转写文本，实际媒体字节在 `attachments`。
 */
export interface ImMessage {
    /** 对端用户标识（通道内唯一） */
    userId: string;
    /** 模型可读主体文本 */
    text: string;
    /** 下载好的媒体附件（可选） */
    attachments?: ImAttachment[];
    /** 引用消息（可选） */
    quote?: ImQuote;
    /** 消息主类型（便于桥接做差异化处理） */
    kind?: 'text' | 'image' | 'voice' | 'file' | 'video';
}
/**
 * 出站内容（通道无关，与 wechatbot SendContent 对齐）。
 * `{file,fileName}` 会按扩展名自动路由为图片/视频/普通文件。
 */
export type ImSendContent = string | {
    text: string;
    caption?: string;
} | {
    file: Buffer;
    fileName: string;
    caption?: string;
} | {
    image: Buffer;
    caption?: string;
} | {
    video: Buffer;
    caption?: string;
} | {
    url: string;
    fileName?: string;
    caption?: string;
};
/**
 * IM 通道接口。dsh-im-plugin 通过它把「收发消息」抽象出来，
 * 微信 iLink 是第一个实现，未来钉钉/QQ 等只需再实现本接口。
 */
export interface ImChannel {
    /** 通道标识，用于 sessionId 前缀隔离（如 'wechat'） */
    name: string;
    /** 启动：登录 + 开始接收 */
    start(): Promise<void>;
    /** 停止：优雅关闭 */
    stop(): void;
    /** 注册入站消息处理器 */
    onMessage(handler: (msg: ImMessage) => void): void;
    /** 发送内容给用户 */
    send(userId: string, content: ImSendContent): Promise<void>;
    /** 输入状态指示（可选） */
    sendTyping?(userId: string): Promise<void>;
    stopTyping?(userId: string): Promise<void>;
}
//# sourceMappingURL=types.d.ts.map