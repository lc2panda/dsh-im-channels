/**
 * dsh-im-channels - 统一的 IM 频道插件
 *
 * 支持微信和飞书双频道，共享核心架构
 */
import type { Context } from '@deepseek-ai/cordis';
import Schema from '@deepseek-ai/schemastery';
export declare const name = "dsh-im-channels";
/** 频道类型 */
export type ChannelType = 'wechat' | 'feishu';
/** 插件配置 */
export interface Config {
    /** 启用的频道列表 */
    channels: Array<{
        /** 频道类型 */
        type: ChannelType;
        /** 频道是否启用 */
        enabled: boolean;
        /** 频道配置 */
        config: ChannelConfig;
    }>;
    /** 全局配置 */
    global?: {
        /** 最大并发用户数（所有频道共享） */
        maxConcurrentUsers?: number;
        /** 用户空闲超时（毫秒） */
        userIdleTimeoutMs?: number;
    };
}
/** 单个频道配置 */
export interface ChannelConfig {
    /** 状态存储目录 */
    stateDir: string;
    /** DM 访问策略 */
    dmPolicy?: 'pairing' | 'allowlist' | 'disabled';
    /** 消息分块上限 */
    textChunkLimit?: number;
    /** 频道特定配置（微信/飞书） */
    [key: string]: any;
}
export declare const Config: Schema<Config>;
/** 服务依赖 */
export declare const inject: readonly ["tools", "agents", "sessions"];
/** 扩展上下文 */
interface IMContext extends Context {
    tools: any;
    agents: any;
    sessions: any;
}
/** 频道接口 */
export interface IChannel {
    readonly type: ChannelType;
    start(): Promise<void>;
    stop(): Promise<void>;
    sendMessage(userId: string, text: string, extra?: any): Promise<void>;
    downloadAttachment(attachmentId: string): Promise<Buffer>;
}
/** 插件主函数 */
export declare function apply(ctx: IMContext, config: Config): void;
export {};
//# sourceMappingURL=index.d.ts.map