/**
 * 微信频道实现
 */
import type { Context } from '@deepseek-ai/cordis';
import type { IChannel, ChannelConfig } from './index.js';
import type { InboundMessage } from '../types/index.js';
export declare class WechatChannel implements IChannel {
    private ctx;
    private config;
    private onMessage;
    readonly type: "wechat";
    private stopped;
    private creds;
    private access;
    private contextTokenMap;
    private pendingAttachments;
    private syncBuf;
    private readonly CREDENTIALS_FILE;
    private readonly ACCESS_FILE;
    private readonly CONTEXT_TOKENS_FILE;
    private readonly SYNC_BUF_FILE;
    private readonly INBOX_DIR;
    constructor(ctx: Context, config: ChannelConfig, onMessage: (msg: InboundMessage) => Promise<void>);
    start(): Promise<void>;
    stop(): Promise<void>;
    sendMessage(userId: string, text: string, extra?: any): Promise<void>;
    downloadAttachment(attachmentId: string): Promise<Buffer>;
    private startPolling;
    private processMessage;
    private extractText;
    private isUserAllowed;
    private handlePairing;
    private apiFetch;
    private buildHeaders;
    private randomWechatUin;
    private encodeClientVersion;
    private persistTimer;
    private debouncedPersist;
    private persistContextTokens;
}
//# sourceMappingURL=wechat-channel.d.ts.map