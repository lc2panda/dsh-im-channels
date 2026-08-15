/**
 * 飞书登录工具 - 引导用户输入凭据
 */
interface FeishuCredentials {
    appId: string;
    appSecret: string;
    domain: 'feishu' | 'lark';
}
/** 飞书凭据配置 - 交互式输入 */
export declare function feishuLogin(stateDir: string): Promise<FeishuCredentials>;
/** 独立运行配置脚本 */
export declare function runFeishuLogin(stateDir?: string): Promise<void>;
export {};
//# sourceMappingURL=feishu-login.d.ts.map