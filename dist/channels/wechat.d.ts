import { type DownloadedMedia } from '@wechatbot/wechatbot';
import type { ImChannel } from '../types.js';
export interface WechatChannelConfig {
    /** 登录凭证与状态持久化目录 */
    storageDir?: string;
    /** SDK 日志级别 */
    logLevel?: 'debug' | 'info' | 'warn' | 'error' | 'silent';
    /** 随每个请求发送的 base_info.bot_agent 标识 */
    botAgent?: string;
    /** 是否下载入站媒体（图片/文件/语音/视频）交给桥接；缺省 true */
    downloadMedia?: boolean;
}
/** 创建微信通道（单用户：二维码渲染到终端，配对码走 SDK 默认 stdin 提示） */
export declare function createWechatChannel(config: WechatChannelConfig): ImChannel;
export type { DownloadedMedia };
//# sourceMappingURL=wechat.d.ts.map