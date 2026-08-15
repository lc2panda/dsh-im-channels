/**
 * Host 端 RPC 处理器 - 供 Client 调用
 */
import { writeFileSync, existsSync, mkdirSync } from 'fs';
import { join } from 'path';
export function setupRPCHandlers(ctx, harness, config) {
    const logger = ctx.logger('im-channels-rpc');
    /**
     * 获取微信登录二维码
     */
    harness.handle('im-channels.getWechatQRCode', async () => {
        logger.info('Client 请求获取微信登录二维码');
        try {
            const baseUrl = 'https://ilinkai.weixin.qq.com';
            const res = await fetch(`${baseUrl}/ilink/bot/getloginurl`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    client_version: 132102, // v2.4.6
                }),
            });
            const data = await res.json();
            if (data.ret !== 0 || !data.login_url) {
                throw new Error(`获取登录 URL 失败: ${data.errmsg || data.ret}`);
            }
            logger.info('微信登录二维码已生成');
            return {
                login_url: data.login_url,
                login_token: data.login_token,
            };
        }
        catch (error) {
            logger.error('获取微信二维码失败:', error.message);
            return {
                error: error.message || '获取二维码失败，请稍后重试'
            };
        }
    });
    /**
     * 检查微信登录状态
     */
    harness.handle('im-channels.checkWechatLogin', async ({ token }) => {
        try {
            const baseUrl = 'https://ilinkai.weixin.qq.com';
            const res = await fetch(`${baseUrl}/ilink/bot/checklogin`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    login_token: token,
                }),
            });
            const data = await res.json();
            if (data.ret === 0 && data.bot_token) {
                // 登录成功，保存凭据
                const wechatConfig = config.channels?.find((c) => c.type === 'wechat');
                const stateDir = wechatConfig?.config?.stateDir || `${process.env.DSH_HOME || process.env.HOME + '/.dsh'}/channels/wechat`;
                await saveWechatCredentials(stateDir, data.bot_token, baseUrl);
                logger.info('微信登录成功，凭据已保存');
                return { status: 'success' };
            }
            else if (data.ret === 1002) {
                // 已扫码，等待确认
                return { status: 'scanned' };
            }
            else if (data.ret === 1001) {
                // 等待扫码
                return { status: 'waiting' };
            }
            else {
                throw new Error(`登录检查失败: ${data.errmsg || data.ret}`);
            }
        }
        catch (error) {
            logger.error('检查微信登录状态失败:', error.message);
            return {
                status: 'error',
                error: error.message || '检查登录状态失败'
            };
        }
    });
    /**
     * 保存飞书配置
     */
    harness.handle('im-channels.saveFeishuConfig', async ({ appId, appSecret, domain }) => {
        logger.info('Client 请求保存飞书配置');
        try {
            // 验证凭据
            const authUrl = domain === 'feishu'
                ? 'https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal'
                : 'https://open.larksuite.com/open-apis/auth/v3/tenant_access_token/internal';
            const res = await fetch(authUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    app_id: appId,
                    app_secret: appSecret,
                }),
            });
            const data = await res.json();
            if (data.code !== 0) {
                throw new Error(data.msg || '凭据验证失败');
            }
            // 保存凭据
            const feishuConfig = config.channels?.find((c) => c.type === 'feishu');
            const stateDir = feishuConfig?.config?.stateDir || `${process.env.DSH_HOME || process.env.HOME + '/.dsh'}/channels/feishu`;
            await saveFeishuCredentials(stateDir, { appId, appSecret, domain });
            logger.info('飞书凭据已保存并验证通过');
            return { success: true };
        }
        catch (error) {
            logger.error('保存飞书配置失败:', error.message);
            return {
                success: false,
                error: error.message || '凭据验证失败，请检查输入'
            };
        }
    });
    logger.info('RPC 处理器已注册');
}
/**
 * 保存微信凭据
 */
async function saveWechatCredentials(stateDir, token, baseUrl) {
    const credsFile = join(stateDir, 'credentials.json');
    const credentials = {
        token,
        baseUrl,
        loginTime: new Date().toISOString(),
    };
    if (!existsSync(stateDir)) {
        mkdirSync(stateDir, { recursive: true });
    }
    writeFileSync(credsFile, JSON.stringify(credentials, null, 2), { mode: 0o600 });
}
/**
 * 保存飞书凭据
 */
async function saveFeishuCredentials(stateDir, credentials) {
    const credsFile = join(stateDir, 'credentials.json');
    if (!existsSync(stateDir)) {
        mkdirSync(stateDir, { recursive: true });
    }
    writeFileSync(credsFile, JSON.stringify(credentials, null, 2), { mode: 0o600 });
}
//# sourceMappingURL=rpc-handlers.js.map