/**
 * 飞书频道实现
 */
import type { Context } from '@deepseek-ai/cordis';
import type { IChannel, ChannelConfig } from './index.js';
import type { InboundMessage } from '../types/index.js';
export declare class FeishuChannel implements IChannel {
    private ctx;
    private config;
    private onMessage;
    readonly type: "feishu";
    private client;
    private wsClient;
    private creds;
    private access;
    private readonly CREDENTIALS_FILE;
    private readonly ACCESS_FILE;
    private readonly INBOX_DIR;
    constructor(ctx: Context, config: ChannelConfig, onMessage: (msg: InboundMessage) => Promise<void>);
    start(): Promise<void>;
    stop(): Promise<void>;
    sendMessage(_userId: string, text: string, extra?: any): Promise<void>;
    downloadAttachment(attachmentId: string): Promise<Buffer>;
    private handleMessage;
    private extractText;
    private isUserAllowed;
    private handlePairing;
}
//# sourceMappingURL=feishu-channel.d.ts.map