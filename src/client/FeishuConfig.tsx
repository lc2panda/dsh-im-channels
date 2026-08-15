/**
 * 飞书频道配置组件 - 表单输入
 */

import React, { useState } from 'react'

interface FeishuConfigState {
  appId: string
  appSecret: string
  domain: 'feishu' | 'lark'
  status: 'idle' | 'submitting' | 'success' | 'error'
  errorMsg: string
}

export function FeishuConfig() {
  const [state, setState] = useState<FeishuConfigState>({
    appId: '',
    appSecret: '',
    domain: 'feishu',
    status: 'idle',
    errorMsg: '',
  })
  
  // 处理表单提交
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    
    // 验证输入
    if (!state.appId.trim()) {
      setState(prev => ({ 
        ...prev, 
        status: 'error', 
        errorMsg: '请输入 App ID' 
      }))
      return
    }
    
    if (!state.appId.startsWith('cli_')) {
      setState(prev => ({ 
        ...prev, 
        status: 'error', 
        errorMsg: 'App ID 格式错误，应以 cli_ 开头' 
      }))
      return
    }
    
    if (!state.appSecret.trim()) {
      setState(prev => ({ 
        ...prev, 
        status: 'error', 
        errorMsg: '请输入 App Secret' 
      }))
      return
    }
    
    if (state.appSecret.length < 16) {
      setState(prev => ({ 
        ...prev, 
        status: 'error', 
        errorMsg: 'App Secret 长度过短，请检查' 
      }))
      return
    }
    
    setState(prev => ({ ...prev, status: 'submitting' }))
    
    try {
      // 调用 Host RPC 保存配置
      const result = await (window as any).host.call('im-channels.saveFeishuConfig', {
        appId: state.appId.trim(),
        appSecret: state.appSecret.trim(),
        domain: state.domain,
      })
      
      if (result.success) {
        setState(prev => ({ ...prev, status: 'success' }))
      } else {
        setState(prev => ({ 
          ...prev, 
          status: 'error', 
          errorMsg: result.error || '配置失败' 
        }))
      }
    } catch (error: any) {
      setState(prev => ({ 
        ...prev, 
        status: 'error', 
        errorMsg: error.message || '保存配置失败' 
      }))
    }
  }
  
  // 重置状态
  const reset = () => {
    setState({
      appId: '',
      appSecret: '',
      domain: 'feishu',
      status: 'idle',
      errorMsg: '',
    })
  }
  
  return React.createElement('div', { className: 'feishu-config' },
    React.createElement('div', { className: 'config-header' },
      React.createElement('h3', null, '飞书频道'),
      React.createElement('p', null, '输入飞书应用凭据完成配置')
    ),
    
    React.createElement('div', { className: 'config-body' },
      // 成功状态
      state.status === 'success' ? React.createElement('div', { className: 'success-state' },
        React.createElement('div', { className: 'success-icon' }, '✅'),
        React.createElement('h4', null, '配置成功！'),
        React.createElement('p', null, '飞书凭据已保存并验证通过，插件将自动激活。'),
        React.createElement('div', { className: 'next-steps' },
          React.createElement('h5', null, '后续步骤：'),
          React.createElement('ol', null,
            React.createElement('li', null, '在飞书开放平台「事件订阅」中配置回调地址'),
            React.createElement('li', null, '订阅「接收消息」事件 (im.message.receive_v1)'),
            React.createElement('li', null, '发布应用版本')
          )
        ),
        React.createElement('button', {
          className: 'primary-button',
          onClick: reset
        }, '重新配置')
      ) :
      
      // 配置表单
      React.createElement('form', { 
        className: 'feishu-form',
        onSubmit: handleSubmit 
      },
        React.createElement('div', { className: 'form-help' },
          React.createElement('p', null, '📖 如何获取凭据：'),
          React.createElement('ol', null,
            React.createElement('li', null, 
              '访问 ',
              React.createElement('a', { 
                href: 'https://open.feishu.cn/app/', 
                target: '_blank',
                rel: 'noopener noreferrer'
              }, '飞书开放平台')
            ),
            React.createElement('li', null, '创建或选择一个「自建应用」'),
            React.createElement('li', null, '进入「凭证与基础信息」页面'),
            React.createElement('li', null, '复制「App ID」和「App Secret」'),
            React.createElement('li', null, '在「权限管理」中开启消息相关权限')
          )
        ),
        
        React.createElement('div', { className: 'form-field' },
          React.createElement('label', { htmlFor: 'appId' }, 'App ID'),
          React.createElement('input', {
            id: 'appId',
            type: 'text',
            placeholder: 'cli_xxx',
            value: state.appId,
            onChange: (e: any) => setState(prev => ({ ...prev, appId: e.target.value })),
            disabled: state.status === 'submitting'
          })
        ),
        
        React.createElement('div', { className: 'form-field' },
          React.createElement('label', { htmlFor: 'appSecret' }, 'App Secret'),
          React.createElement('input', {
            id: 'appSecret',
            type: 'password',
            placeholder: '输入 App Secret',
            value: state.appSecret,
            onChange: (e: any) => setState(prev => ({ ...prev, appSecret: e.target.value })),
            disabled: state.status === 'submitting'
          })
        ),
        
        React.createElement('div', { className: 'form-field' },
          React.createElement('label', { htmlFor: 'domain' }, '飞书版本'),
          React.createElement('select', {
            id: 'domain',
            value: state.domain,
            onChange: (e: any) => setState(prev => ({ ...prev, domain: e.target.value })),
            disabled: state.status === 'submitting'
          },
            React.createElement('option', { value: 'feishu' }, '国内版 (feishu.cn)'),
            React.createElement('option', { value: 'lark' }, '国际版 Lark (larksuite.com)')
          )
        ),
        
        // 错误提示
        state.status === 'error' && React.createElement('div', { className: 'error-message' },
          React.createElement('span', null, '❌ '),
          React.createElement('span', null, state.errorMsg)
        ),
        
        // 提交按钮
        React.createElement('button', {
          type: 'submit',
          className: 'primary-button',
          disabled: state.status === 'submitting'
        }, state.status === 'submitting' ? '验证中...' : '保存配置')
      )
    )
  )
}
