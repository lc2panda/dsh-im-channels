import type { Context } from '@deepseek-ai/cordis';
import { type SessionTarget } from './bridge.js';
import { Config } from './config.js';
export { Config } from './config.js';
export declare const name = "dsh-im-plugin";
export declare const inject: string[];
/** 把 agent 回复发回目标通道：可选剥 markdown、按段落切分、极端超长转文件 */
export declare function reply(target: SessionTarget, text: string, config: Config): Promise<void>;
/** 内置 markdown 剥离（默认关闭；微信原生支持 md 渲染，仅在 `stripMarkdown: true` 时使用） */
export declare function stripMarkdown(md: string): string;
export declare function apply(ctx: Context, config: Config): void;
//# sourceMappingURL=index.d.ts.map