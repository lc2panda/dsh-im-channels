import { createWechatChannel } from './channels/wechat.js';
import { createWebChannel } from './channels/web.js';
import { createBridge, MANUAL } from './bridge.js';
export { Config } from './config.js';
export const name = 'dsh-im-plugin';
export const inject = ['agents', 'sessions', 'workspaceRegistry', 'agentDefaultModel', 'agentPresets', 'commands', 'attachments', 'sessionTitle'];
/** 把 agent 回复发回目标通道：可选剥 markdown、按段落切分、极端超长转文件 */
export async function reply(target, text, config) {
    const body = config.stripMarkdown === true ? stripMarkdown(text) : text;
    const cap = config.maxReplyLength ?? 4000;
    if (body.length <= cap) {
        if (body.trim())
            await target.channel.send(target.userId, body);
        return;
    }
    for (const part of splitByParagraphs(body, cap)) {
        await target.channel.send(target.userId, part);
    }
    // 极端长回帖（仍超过上限的巨文本）也转一份 .txt 文件便于查阅
    if (body.length > cap * 3) {
        await target.channel.send(target.userId, {
            file: Buffer.from(body, 'utf-8'),
            fileName: 'reply.txt',
            caption: `完整回复（${body.length} 字符）`,
        });
    }
}
/** 按空行/标点边界切分长文本，每段不超过 cap */
function splitByParagraphs(text, cap) {
    const out = [];
    let rest = text;
    while (rest.length > cap) {
        const window_ = rest.slice(0, cap);
        const cut = Math.max(window_.lastIndexOf('\n'), window_.lastIndexOf('。'), window_.lastIndexOf('；'), window_.lastIndexOf('.'), window_.lastIndexOf(', '));
        const at = cut > cap * 0.4 ? cut + 1 : cap;
        out.push(rest.slice(0, at).trim());
        rest = rest.slice(at).trim();
    }
    if (rest)
        out.push(rest);
    return out;
}
/** 内置 markdown 剥离（默认关闭；微信原生支持 md 渲染，仅在 `stripMarkdown: true` 时使用） */
export function stripMarkdown(md) {
    return md
        .replace(/```[\s\S]*?```/g, (block) => block.replace(/^```\w*\n?/m, '').replace(/```$/m, '').trim())
        .replace(/`([^`]+)`/g, '$1')
        .replace(/^#{1,6}\s+/gm, '')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\*([^*]+)\*/g, '$1')
        .replace(/__([^_]+)__/g, '$1')
        .replace(/_([^_]+)_/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/!\[[^\]]*\]\([^)]+\)/g, '[图片]')
        .replace(/^\s*[-*+]\s+/gm, '· ')
        .replace(/^\s*\d+\.\s+/gm, '')
        .replace(/^\s*>\s?/gm, '')
        .replace(/^\s*[-*_]{3,}\s*$/gm, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}
/** 插件内建命令注册（GUI 与 IM 通道共用） */
function registerCommands(ctx, bridge) {
    const needTarget = (agent) => {
        const target = bridge.resolve(agent.session);
        return target;
    };
    /** 操作型命令在无 IM 绑定（GUI 原生会话）时的友好提示：保留 kind:'error' 供 GUI 展示，文案去掉系统腔 */
    const imOnlyHint = {
        kind: 'error',
        text: 'ℹ️ 此操作需经 IM 通道（微信/移动端 IM）使用；GUI 内请使用官方侧边栏切换工作空间与会话',
    };
    // /workspace
    ctx.commands.register({
        name: 'workspace',
        description: '列出、切换或新增工作空间：/workspace ｜ /workspace use <序号|标题|路径> ｜ /workspace add <路径> [标题]',
        input: { hint: '[use <ref> | add <path> [title]]' },
        handler: async ({ agent, rawInput }) => {
            const target = needTarget(agent);
            const [cmd, ...rest] = rawInput.trim().split(/\s+/).filter(Boolean);
            try {
                if (cmd === 'use' && rest[0]) {
                    if (!target)
                        return imOnlyHint;
                    const w = await bridge.useWorkspace(target.channel, target.userId, rest[0]);
                    if (!w)
                        return { kind: 'error', text: `⚠️ 找不到工作空间「${rest[0]}」。/workspace 查看列表` };
                    return { kind: 'success', text: `✅ 已切换工作空间：${w.title}\n路径：${w.path}\n（下一条消息进入该空间的新会话）` };
                }
                if (cmd === 'add' && rest[0]) {
                    if (!target)
                        return imOnlyHint;
                    const w = await bridge.addWorkspace(rest[0], rest[1]);
                    return { kind: 'success', text: `✅ 已注册工作空间：${w.title}\n${w.path}\n/workspace use <标题或序号> 切换` };
                }
                if (target) {
                    const list = await bridge.listWorkspaces(target.channel, target.userId);
                    if (!list.length)
                        return { kind: 'success', text: '暂无工作空间。send /workspace add <路径> 注册。' };
                    const lines = list.map((w) => `${w.active ? '👉' : '  '} ${w.index}. ${w.title}（${w.sessions} 会话）\n    ${w.path}`);
                    return { kind: 'success', text: `📂 工作空间：\n${lines.join('\n')}\n\n切换：/workspace use <序号|标题>` };
                }
                // 只读降级（GUI 原生会话，无 IM 绑定）：列出全部工作空间，无「当前激活」标记
                const all = ctx.workspaceRegistry.list();
                if (!all.length)
                    return { kind: 'success', text: '暂无工作空间。经 IM 通道发送 /workspace add <路径> 可注册；GUI 内请使用官方侧边栏添加。' };
                const lines = all.map((w, i) => `  ${i + 1}. ${w.title}（${bridge.liveSessionIdsOf(w).length} 会话）\n    ${w.path}`);
                return { kind: 'success', text: `📂 工作空间：\n${lines.join('\n')}\n\n（切换工作空间请使用 GUI 侧边栏，或经 IM 通道使用 /workspace use）` };
            }
            catch (err) {
                return { kind: 'error', text: `⚠️ 失败：${err.message}` };
            }
        },
    });
    // /chat —— 让 WeChat 无缝接管（或脱离）任意已有会话
    ctx.commands.register({
        name: 'chat',
        description: '接管 dsh 已有对话：/chat 列表 ｜ /chat bind <序号|前缀> ｜ /chat new 开新对话 ｜ /chat bind 失败时返回原因',
        input: { hint: '[bind <n|prefix> | new]' },
        handler: async ({ agent, rawInput }) => {
            const target = needTarget(agent);
            const [cmd, ...rest] = rawInput.trim().split(/\s+/).filter(Boolean);
            try {
                if (cmd === 'bind' && rest[0]) {
                    if (!target)
                        return imOnlyHint;
                    const r = await bridge.bindChat(target.channel, target.userId, rest[0]);
                    return { kind: 'success', text: `✅ 已接管会话：${r.title}\n（下一条消息进入此会话，/chat new 解除）` };
                }
                if (cmd === 'new') {
                    if (!target)
                        return imOnlyHint;
                    await bridge.newChat(target.channel, target.userId);
                    return { kind: 'success', text: '✅ 已开启全新对话（接管已解除），下一条消息进入全新会话' };
                }
                if (target) {
                    const rows = await bridge.listChats(target.channel, target.userId);
                    if (!rows.length)
                        return { kind: 'success', text: '当前工作空间暂无会话，先发一条消息创建' };
                    const lines = rows.map((r) => {
                        // 移除 ID 显示，只保留标题和状态
                        const meta = [
                            `${r.events} 事件`,
                            r.live ? '✅live' : '',
                            r.bound ? '已接管' : ''
                        ].filter(Boolean).join(' · ');
                        return `${r.bound ? '👉' : '  '} ${r.index}. ${r.title}${meta ? `\n    ${meta}` : ''}`;
                    });
                    return { kind: 'success', text: `💬 可接管会话（已剔除归档）：\n${lines.join('\n')}\n\n接管：/chat bind <序号> ｜ 新对话：/chat new` };
                }
                // 列表依赖每用户激活空间与接管态（IM 专属视图），GUI 原生会话给友好提示而非系统腔报错
                return imOnlyHint;
            }
            catch (err) {
                return { kind: 'error', text: `⚠️ 失败：${err.message}` };
            }
        },
    });
    // /status
    ctx.commands.register({
        name: 'status',
        description: '查看当前状态（激活工作空间、绑定会话、预设、模型）',
        handler: async ({ agent }) => {
            const target = needTarget(agent);
            if (!target) {
                // 只读降级（GUI 原生会话，无 IM 绑定）：输出会话自身状态，接管绑定显示「—（非 IM 会话）」
                const session = agent.session;
                const cwd = session.header.cwd ?? '未知';
                const norm = (p) => p.replace(/\/+$/, '');
                const ws = ctx.workspaceRegistry.list().find((w) => norm(w.path) === norm(cwd));
                const guiPreset = ctx.agentPresets.composedPreset(agent.ctx);
                const guiModel = agent.options?.model;
                return {
                    kind: 'success',
                    text: `📊 当前状态\n· 工作空间：${ws?.title ?? cwd}（${cwd}）\n· 会话：${session.id}\n· 接管绑定：—（非 IM 会话）\n· 预设：${guiPreset ?? '无（裸 agent）'}\n· 模型：${guiModel ?? '默认'}\n\n帮助：/help 或 /帮助`,
                };
            }
            const active = await bridge.activeWorkspaceOf(target.channel, target.userId);
            const bind = bridge.currentBindOf(target.channel, target.userId);
            const preset = ctx.agentPresets.composedPreset(agent.ctx);
            const agentModel = agent.options?.model;
            return {
                kind: 'success',
                text: `📊 当前状态\n· 工作空间：${active.title}（${active.path}）\n· 会话：${agent.session.id}\n· 接管绑定：${bind ?? '（无，独立 IM 会话）'}\n· 预设：${preset ?? '无（裸 agent）'}\n· 模型：${agentModel ?? '默认'}\n\n帮助：/help 或 /帮助`,
            };
        },
    });
    // /help —— 内置手册直接返回（只读、零依赖：GUI 与 IM 共用；IM 路径由 bridge.ingest 先行拦截，行为不变）
    ctx.commands.register({
        name: 'help',
        description: '查看 dsh-im-plugin 使用手册（/帮助 同义）',
        handler: async () => ({ kind: 'success', text: MANUAL }),
    });
}
export function apply(ctx, config) {
    const bridge = createBridge(ctx, config);
    const channels = [];
    if (config.channels?.wechat) {
        channels.push(createWechatChannel(config.channels.wechat));
    }
    if (config.channels?.web) {
        channels.push(createWebChannel(config.channels.web, ctx, bridge));
    }
    for (const channel of channels) {
        channel.onMessage((msg) => {
            void bridge.ingest(msg, channel).catch((err) => {
                console.error(`[im/${channel.name}] 入站处理失败：`, err?.message ?? err);
            });
            if (config.typingIndicator !== false) {
                channel.sendTyping?.(msg.userId).catch(() => { });
            }
        });
    }
    ctx.on('session/event', (session, event) => {
        const target = bridge.resolve(session);
        if (!target)
            return;
        if (event.type === 'assistant/chunk') {
            const chunk = event.data.chunk;
            if (chunk?.type === 'text-delta' && chunk.text) {
                bridge.bufferOf(session.id).text += chunk.text;
            }
            return;
        }
        if (event.type === 'turn/end') {
            const text = bridge.settle(session.id);
            const reason = event.data.kind;
            if (text.trim()) {
                void reply(target, text, config);
            }
            else if (reason === 'error' || reason === 'max-tokens') {
                void target.channel.send(target.userId, '⚠️ 处理中断，请重试').catch(() => { });
            }
            if (config.typingIndicator !== false) {
                target.channel.stopTyping?.(target.userId).catch(() => { });
            }
        }
    });
    registerCommands(ctx, bridge);
    ctx.effect(() => {
        for (const channel of channels) {
            void channel.start().catch((err) => {
                console.error(`[im/${channel.name}] 启动失败：`, err);
            });
        }
        return () => {
            for (const channel of channels)
                channel.stop();
        };
    });
}
//# sourceMappingURL=index.js.map