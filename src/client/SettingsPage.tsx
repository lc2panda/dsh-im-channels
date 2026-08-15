/**
 * IM 频道配置 - 设置页面主组件
 */

import React, { useState } from 'react'
import { WechatConfig } from './WechatConfig.js'
import { FeishuConfig } from './FeishuConfig.js'

interface SettingsPageProps {
  close: () => void  // DSH 提供的关闭方法
}

export function SettingsPage({ close }: SettingsPageProps) {
  const [activeTab, setActiveTab] = useState<'wechat' | 'feishu'>('wechat')
  
  return React.createElement('div', { className: 'im-channels-settings' },
    React.createElement('div', { className: 'settings-header' },
      React.createElement('h2', null, 'IM 频道配置'),
      React.createElement('p', { className: 'description' },
        '配置微信和飞书频道的登录凭据，完成后插件将自动激活。'
      )
    ),
    
    React.createElement('div', { className: 'settings-tabs' },
      React.createElement('button', {
        className: activeTab === 'wechat' ? 'tab-button active' : 'tab-button',
        onClick: () => setActiveTab('wechat')
      }, '微信'),
      React.createElement('button', {
        className: activeTab === 'feishu' ? 'tab-button active' : 'tab-button',
        onClick: () => setActiveTab('feishu')
      }, '飞书')
    ),
    
    React.createElement('div', { className: 'settings-content' },
      activeTab === 'wechat' 
        ? React.createElement(WechatConfig, null)
        : React.createElement(FeishuConfig, null)
    )
  )
}
