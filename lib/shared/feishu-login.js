/**
 * 飞书登录工具 - 引导用户输入凭据
 */
import { writeFileSync, existsSync, mkdirSync } from 'fs';
import { join } from 'path';
import { createInterface } from 'readline';
/** 创建命令行交互接口 */
function createPrompt() {
    return createInterface({
        input: process.stdin,
        output: process.stdout,
    });
}
/** 询问用户输入 */
function question(rl, prompt) {
    return new Promise(resolve => {
        rl.question(prompt, answer => {
            resolve(answer.trim());
        });
    });
}
/** 飞书凭据配置 - 交互式输入 */
export async function feishuLogin(stateDir) {
    const credsFile = join(stateDir, 'credentials.json');
    // 如果已有凭据，询问是否重新配置
    if (existsSync(credsFile)) {
        console.log('⚠️  检测到已有飞书凭据');
        console.log('如需重新配置，请删除:', credsFile);
        throw new Error('已存在凭据文件，跳过配置');
    }
    console.log('\n🔐 飞书 Bot 配置流程启动...\n');
    console.log('📖 配置指南:');
    console.log('   1. 访问 https://open.feishu.cn/app/');
    console.log('   2. 创建或选择一个「自建应用」（非机器人应用）');
    console.log('   3. 进入「凭证与基础信息」页面');
    console.log('   4. 复制「App ID」和「App Secret」');
    console.log('   5. 在「权限管理」中开启以下权限:');
    console.log('      - im:message (发送消息)');
    console.log('      - im:message.group_msg (接收群消息)');
    console.log('      - im:message.p2p_msg (接收私聊消息)');
    console.log('\n' + '='.repeat(60) + '\n');
    const rl = createPrompt();
    try {
        // 1. 询问 App ID
        let appId = '';
        while (!appId) {
            appId = await question(rl, '请输入飞书 App ID (cli_xxx): ');
            if (!appId.startsWith('cli_')) {
                console.log('❌ App ID 格式错误，应以 cli_ 开头');
                appId = '';
            }
        }
        // 2. 询问 App Secret
        let appSecret = '';
        while (!appSecret) {
            appSecret = await question(rl, '请输入飞书 App Secret: ');
            if (appSecret.length < 16) {
                console.log('❌ App Secret 长度过短，请检查');
                appSecret = '';
            }
        }
        // 3. 询问域名
        console.log('\n选择飞书版本:');
        console.log('  1. 国内版 (feishu.cn)');
        console.log('  2. 国际版 Lark (larksuite.com)');
        let domainChoice = '';
        let domain = 'feishu';
        while (!domainChoice) {
            domainChoice = await question(rl, '\n请选择 (1 或 2，默认 1): ') || '1';
            if (domainChoice === '1') {
                domain = 'feishu';
            }
            else if (domainChoice === '2') {
                domain = 'lark';
            }
            else {
                console.log('❌ 无效选择，请输入 1 或 2');
                domainChoice = '';
            }
        }
        rl.close();
        // 4. 验证凭据（尝试获取 tenant_access_token）
        console.log('\n🔍 验证凭据...');
        const authUrl = domain === 'feishu'
            ? 'https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal'
            : 'https://open.larksuite.com/open-apis/auth/v3/tenant_access_token/internal';
        const authRes = await fetch(authUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                app_id: appId,
                app_secret: appSecret,
            }),
        });
        const authData = await authRes.json();
        if (authData.code !== 0) {
            throw new Error(`凭据验证失败: ${authData.msg}`);
        }
        console.log('✅ 凭据验证成功！');
        // 5. 保存凭据
        const credentials = {
            appId,
            appSecret,
            domain,
        };
        if (!existsSync(stateDir)) {
            mkdirSync(stateDir, { recursive: true });
        }
        writeFileSync(credsFile, JSON.stringify(credentials, null, 2), { mode: 0o600 });
        console.log('\n💾 凭据已保存到:', credsFile);
        console.log('\n📋 后续步骤:');
        console.log('   1. 在飞书开放平台「事件订阅」中配置回调地址');
        console.log('   2. 订阅「接收消息」事件 (im.message.receive_v1)');
        console.log('   3. 发布应用版本');
        console.log('\n🎉 飞书配置完成！\n');
        return credentials;
    }
    catch (error) {
        rl.close();
        throw error;
    }
}
/** 独立运行配置脚本 */
export async function runFeishuLogin(stateDir) {
    const targetDir = stateDir || process.env.DSH_HOME
        ? `${process.env.DSH_HOME}/channels/feishu`
        : `${process.env.HOME}/.dsh/channels/feishu`;
    console.log('飞书 Bot 配置工具');
    console.log('='.repeat(60));
    console.log('目标目录:', targetDir);
    console.log('='.repeat(60));
    try {
        await feishuLogin(targetDir);
    }
    catch (error) {
        console.error('\n❌ 配置失败:', error.message);
        process.exit(1);
    }
}
// 如果作为脚本直接运行
if (import.meta.url === `file://${process.argv[1]}`) {
    runFeishuLogin(process.argv[2]);
}
//# sourceMappingURL=feishu-login.js.map