import type { Context } from '@deepseek-ai/cordis';
import type { ImChannel } from '../types.js';
export interface WebChannelConfig {
    /** 监听端口，默认 3081 */
    port?: number;
    /** 监听地址，默认 127.0.0.1（本地）或 0.0.0.0（所有网卡） */
    host?: string;
    /** 认证 token（缺省自动生成并在启动日志打印） */
    token?: string;
    /** 文件上传大小限制（字节），默认 50MB */
    maxUploadSize?: number;
    /** 是否启用 HTTPS（需提供证书） */
    enableHttps?: boolean;
    /** TLS 证书路径 */
    certPath?: string;
    /** TLS 私钥路径 */
    keyPath?: string;
    /** 是否信任反向代理（X-Forwarded-For 头） */
    trustProxy?: boolean;
    /** CORS 允许来源，默认 '*' */
    corsOrigin?: string;
    /** 附件保存目录（相对进程 cwd），默认 .im-attachments */
    attachmentsDir?: string;
    /**
     * GUI 门户模式：配置目标（如 http://127.0.0.1:3080）后，其余 HTTP/WS 请求经
     * token 门禁校验反向代理到该 GUI；无 token 的页面导航返回门禁输入页。留空关闭。
     * 注意：不要在 dsh web 进程内指向自身端口（自环），供独立网关进程使用。
     */
    guiProxy?: string;
}
/** 会话列表桥接能力：与 Bridge.listChats 同源，保证 /chat bind 序号与本列表索引一致 */
export interface WebChannelBridgeApi {
    listChats(channel: ImChannel, userId: string): Promise<Array<{
        index: number;
        id: string;
        title: string;
        events: number;
        live: boolean;
        bound: boolean;
    }>>;
}
/** 创建 Web 通道（WebSocket + HTTP 服务器；ctx 用于历史查询，bridgeApi 用于会话列表） */
export declare function createWebChannel(config: WebChannelConfig, ctx: Context, bridgeApi?: WebChannelBridgeApi): ImChannel;
//# sourceMappingURL=web.d.ts.map