import type { Context } from '@deepseek-ai/cordis';
import { type Session } from '@deepseek-ai/dsh-session';
import type { Config } from './config.js';
import type { ImChannel, ImMessage } from './types.js';
/** 会话 → 回复路由目标 */
export interface SessionTarget {
    userId: string;
    channel: ImChannel;
    /** 所属 workspace 标题（用于 UI 提示） */
    workspaceTitle?: string;
}
/** 每会话的回复聚合缓冲 */
export interface ReplyBuffer {
    text: string;
}
/** /chat 列表一览条目 */
export interface ChatRow {
    index: number;
    id: string;
    /** 会话名字（与 web 端一致：sessionTitle 服务的 session/title 快照；无则 fallback） */
    title: string;
    /** 会话事件总数 */
    events: number;
    /** 该 agent 是否当前 live */
    live: boolean;
    /** 是否当前绑定 */
    bound: boolean;
}
export interface Bridge {
    /** 收到一条 IM 消息：命令则执行，否则 followup 到绑定或按 workspace 派生的 session */
    ingest(msg: ImMessage, channel: ImChannel): Promise<void>;
    /** 会话到回复目标的解析（供事件订阅路由） */
    resolve(session: Session): SessionTarget | undefined;
    /** 会话的回复缓冲（chunk 聚合） */
    bufferOf(sessionId: string): ReplyBuffer;
    /** 完成一个轮次：取出剩余聚合文本并清缓冲 */
    settle(sessionId: string): string;
}
export declare function createBridge(ctx: Context, config: Config): Bridge;
/** bridge 附带的命令路由辅助 */
export interface BridgeCommands {
    listWorkspaces(channel: ImChannel, userId: string): Promise<Array<{
        index: number;
        id: string;
        title: string;
        path: string;
        sessions: number;
        active: boolean;
    }>>;
    useWorkspace(channel: ImChannel, userId: string, ref: string): Promise<import('@deepseek-ai/dsh-workspace').Workspace | undefined>;
    addWorkspace(dir: string, title: string): Promise<import('@deepseek-ai/dsh-workspace').Workspace>;
    activeWorkspaceOf(channel: ImChannel, userId: string): Promise<import('@deepseek-ai/dsh-workspace').Workspace>;
    listChats(channel: ImChannel, userId: string): Promise<ChatRow[]>;
    /** 绑定可能抛出接管失败的原因文本 */
    bindChat(channel: ImChannel, userId: string, ref: string): Promise<{
        id: string;
        title: string;
    }>;
    unbindChat(channel: ImChannel, userId: string): Promise<boolean>;
    newChat(channel: ImChannel, userId: string): Promise<void>;
    currentBindOf(channel: ImChannel, userId: string): string | undefined;
    liveSessionIdsOf(ws: import('@deepseek-ai/dsh-workspace').Workspace): string[];
}
/** 内置使用手册（与仓库根 USAGE.md 内容一致；微信端发送原文 markdown） */
export declare const MANUAL: string;
//# sourceMappingURL=bridge.d.ts.map