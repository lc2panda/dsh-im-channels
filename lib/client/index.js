/**
 * dsh-im-channels - Client 插件入口
 *
 * 在 DSH Web UI 设置页面中注册配置界面
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { SettingsPage } from './SettingsPage.js';
export const name = '@lc2panda/dsh-im-channels/client';
// 获取当前文件目录
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
export function apply(ctx) {
    const logger = ctx.logger('im-channels-client');
    // 动态注入 CSS
    try {
        const cssPath = join(__dirname, 'styles.css');
        const cssContent = readFileSync(cssPath, 'utf-8');
        // 创建 style 标签并注入
        if (typeof document !== 'undefined') {
            const styleEl = document.createElement('style');
            styleEl.id = 'im-channels-styles';
            styleEl.textContent = cssContent;
            document.head.appendChild(styleEl);
            logger.info('CSS 样式已注入');
        }
    }
    catch (error) {
        logger.warn('CSS 加载失败:', error.message);
    }
    // 注册设置页面到 settings.section Slot
    const slotService = ctx.get('slot');
    if (slotService) {
        slotService('settings.section', {
            id: 'im-channels',
            label: 'IM 频道配置',
            order: 25,
        }, SettingsPage);
        logger.info('IM 频道配置页面已注册');
    }
    else {
        logger.error('slot 服务不可用');
    }
    ctx.effect(() => {
        return () => {
            // 移除注入的样式
            if (typeof document !== 'undefined') {
                const styleEl = document.getElementById('im-channels-styles');
                if (styleEl) {
                    styleEl.remove();
                }
            }
            logger.info('IM 频道配置页面已卸载');
        };
    });
}
//# sourceMappingURL=index.js.map