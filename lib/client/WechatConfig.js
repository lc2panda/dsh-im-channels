/**
 * 微信频道配置组件 - 扫码登录
 */
import React, { useState } from 'react';
export function WechatConfig() {
    const [state, setState] = useState({
        status: 'idle',
        qrcodeUrl: '',
        qrcodeSvg: '',
        loginToken: '',
        errorMsg: '',
    });
    // 开始登录
    const startLogin = async () => {
        setState(prev => ({ ...prev, status: 'loading' }));
        try {
            // 调用 Host RPC 获取二维码
            const result = await window.host.call('im-channels.getWechatQRCode');
            if (result.error) {
                setState(prev => ({
                    ...prev,
                    status: 'error',
                    errorMsg: result.error
                }));
                return;
            }
            // 生成二维码 SVG
            const qrcodeSvg = await generateQRCodeSVG(result.login_url);
            setState(prev => ({
                ...prev,
                status: 'waiting',
                qrcodeUrl: result.login_url,
                qrcodeSvg,
                loginToken: result.login_token,
            }));
            // 开始轮询登录状态
            pollLoginStatus(result.login_token);
        }
        catch (error) {
            setState(prev => ({
                ...prev,
                status: 'error',
                errorMsg: error.message || '获取二维码失败'
            }));
        }
    };
    // 轮询登录状态
    const pollLoginStatus = async (token) => {
        let attempts = 0;
        const maxAttempts = 60; // 最多 5 分钟
        const poll = async () => {
            if (attempts >= maxAttempts) {
                setState(prev => ({
                    ...prev,
                    status: 'error',
                    errorMsg: '登录超时，请重试'
                }));
                return;
            }
            try {
                const result = await window.host.call('im-channels.checkWechatLogin', { token });
                if (result.status === 'success') {
                    setState(prev => ({ ...prev, status: 'success' }));
                    return;
                }
                else if (result.status === 'scanned') {
                    setState(prev => ({ ...prev, status: 'scanned' }));
                }
                // 继续轮询
                attempts++;
                setTimeout(poll, 3000);
            }
            catch (error) {
                setState(prev => ({
                    ...prev,
                    status: 'error',
                    errorMsg: error.message || '登录检查失败'
                }));
            }
        };
        poll();
    };
    // 生成二维码 SVG（简化版，使用 data URI）
    const generateQRCodeSVG = async (url) => {
        // 使用 QRCode 库生成（需要动态导入）
        try {
            const QRCode = await import('qrcode');
            const svg = await QRCode.toString(url, {
                type: 'svg',
                width: 256,
                margin: 2,
            });
            return svg;
        }
        catch (error) {
            // 如果 qrcode 库不可用，返回一个链接
            console.error('QRCode generation failed:', error);
            return `<div>请访问链接: <a href="${url}" target="_blank">点击这里</a></div>`;
        }
    };
    // 重置状态
    const reset = () => {
        setState({
            status: 'idle',
            qrcodeUrl: '',
            qrcodeSvg: '',
            loginToken: '',
            errorMsg: '',
        });
    };
    return React.createElement('div', { className: 'wechat-config' }, React.createElement('div', { className: 'config-header' }, React.createElement('h3', null, '微信频道'), React.createElement('p', null, '扫描二维码完成微信 Bot 登录')), React.createElement('div', { className: 'config-body' }, 
    // 空闲状态
    state.status === 'idle' && React.createElement('div', { className: 'idle-state' }, React.createElement('p', null, '点击下方按钮开始登录配置'), React.createElement('button', {
        className: 'primary-button',
        onClick: startLogin
    }, '开始登录')), 
    // 加载状态
    state.status === 'loading' && React.createElement('div', { className: 'loading-state' }, React.createElement('div', { className: 'spinner' }), React.createElement('p', null, '正在获取二维码...')), 
    // 等待扫码状态
    (state.status === 'waiting' || state.status === 'scanned') && React.createElement('div', { className: 'qrcode-state' }, React.createElement('p', { className: 'instruction' }, state.status === 'waiting' ? '请使用微信扫描下方二维码：' : '✅ 已扫码，请在手机上确认授权'), React.createElement('div', {
        className: 'qrcode-container',
        dangerouslySetInnerHTML: { __html: state.qrcodeSvg }
    }), React.createElement('p', { className: 'hint' }, '等待授权中...'), React.createElement('button', {
        className: 'secondary-button',
        onClick: reset
    }, '取消')), 
    // 成功状态
    state.status === 'success' && React.createElement('div', { className: 'success-state' }, React.createElement('div', { className: 'success-icon' }, '✅'), React.createElement('h4', null, '登录成功！'), React.createElement('p', null, '微信凭据已保存，插件将自动激活。'), React.createElement('button', {
        className: 'primary-button',
        onClick: reset
    }, '重新配置')), 
    // 错误状态
    state.status === 'error' && React.createElement('div', { className: 'error-state' }, React.createElement('div', { className: 'error-icon' }, '❌'), React.createElement('h4', null, '配置失败'), React.createElement('p', { className: 'error-message' }, state.errorMsg), React.createElement('button', {
        className: 'primary-button',
        onClick: reset
    }, '重试'))));
}
//# sourceMappingURL=WechatConfig.js.map