/**
 * 微信登录工具 - 扫码获取 token
 */
import QRCode from 'qrcode-terminal';
import { writeFileSync, existsSync, mkdirSync } from 'fs';
import { join } from 'path';
/** 微信登录 - 扫码获取 token */
export async function wechatLogin(stateDir) {
    const credsFile = join(stateDir, 'credentials.json');
    // 如果已有凭据，询问是否重新登录
    if (existsSync(credsFile)) {
        console.log('⚠️  检测到已有微信凭据');
        console.log('如需重新登录，请删除:', credsFile);
        throw new Error('已存在凭据文件，跳过登录');
    }
    console.log('\n🔐 微信登录流程启动...\n');
    // 微信 iLink Bot 登录流程
    const baseUrl = 'https://ilinkai.weixin.qq.com';
    // 1. 获取登录二维码
    console.log('📡 正在获取登录二维码...');
    const loginRes = await fetch(`${baseUrl}/ilink/bot/getloginurl`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            client_version: 132102, // v2.4.6
        }),
    });
    const loginData = await loginRes.json();
    if (loginData.ret !== 0 || !loginData.login_url) {
        throw new Error(`获取登录 URL 失败: ${loginData.errmsg || loginData.ret}`);
    }
    const loginUrl = loginData.login_url;
    const loginToken = loginData.login_token;
    console.log('\n📱 请使用微信扫描下方二维码:\n');
    // 在终端显示二维码
    QRCode.generate(loginUrl, { small: true });
    console.log('\n🔗 或访问链接:', loginUrl);
    console.log('\n⏳ 等待扫码授权...\n');
    // 2. 轮询登录状态
    let token = '';
    let attempts = 0;
    const maxAttempts = 60; // 最多等待 5 分钟（每 5 秒一次）
    while (attempts < maxAttempts) {
        await new Promise(resolve => setTimeout(resolve, 5000)); // 等待 5 秒
        try {
            const statusRes = await fetch(`${baseUrl}/ilink/bot/checklogin`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    login_token: loginToken,
                }),
            });
            const statusData = await statusRes.json();
            if (statusData.ret === 0 && statusData.bot_token) {
                token = statusData.bot_token;
                console.log('✅ 登录成功！');
                break;
            }
            else if (statusData.ret === 1001) {
                // 等待扫码
                process.stdout.write('.');
            }
            else if (statusData.ret === 1002) {
                // 已扫码，等待确认
                console.log('\n📱 已扫码，请在手机上确认...');
            }
            else {
                throw new Error(`登录检查失败: ${statusData.errmsg || statusData.ret}`);
            }
        }
        catch (error) {
            console.error('检查登录状态失败:', error.message);
        }
        attempts++;
    }
    if (!token) {
        throw new Error('登录超时，请重试');
    }
    // 3. 保存凭据
    const credentials = {
        token,
        baseUrl,
        loginTime: new Date().toISOString(),
    };
    if (!existsSync(stateDir)) {
        mkdirSync(stateDir, { recursive: true });
    }
    writeFileSync(credsFile, JSON.stringify(credentials, null, 2), { mode: 0o600 });
    console.log('\n💾 凭据已保存到:', credsFile);
    console.log('\n🎉 微信登录配置完成！\n');
    return { token, baseUrl };
}
/** 独立运行登录脚本 */
export async function runWechatLogin(stateDir) {
    const targetDir = stateDir || process.env.DSH_HOME
        ? `${process.env.DSH_HOME}/channels/wechat`
        : `${process.env.HOME}/.dsh/channels/wechat`;
    console.log('微信 Bot 登录工具');
    console.log('='.repeat(50));
    console.log('目标目录:', targetDir);
    console.log('='.repeat(50));
    try {
        await wechatLogin(targetDir);
    }
    catch (error) {
        console.error('\n❌ 登录失败:', error.message);
        process.exit(1);
    }
}
// 如果作为脚本直接运行
if (import.meta.url === `file://${process.argv[1]}`) {
    runWechatLogin(process.argv[2]);
}
//# sourceMappingURL=wechat-login.js.map