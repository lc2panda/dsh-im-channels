/**
 * 微信登录工具 - 扫码获取 token
 */
interface WechatLoginResult {
    token: string;
    baseUrl: string;
}
/** 微信登录 - 扫码获取 token */
export declare function wechatLogin(stateDir: string): Promise<WechatLoginResult>;
/** 独立运行登录脚本 */
export declare function runWechatLogin(stateDir?: string): Promise<void>;
export {};
//# sourceMappingURL=wechat-login.d.ts.map