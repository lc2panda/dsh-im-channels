// Input:  lib/client.js 构建产物
// Output: 单元级验证报告——工厂形态、导出面、apply 注册行为（席位名/locale/priority/组件）
// Pos:    client 产物的最小单元测试；部署前回归入口（node scripts/verify-client.mjs）。
//         一旦修改 composer-attach.tsx 或构建脚本，请重跑本测试并更新 client/README.md。
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const code = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

// —— 浏览器桩 ——
const registered = { loader: null, cssTags: [], locale: [], slotInjects: [] }
const sandbox = {
  window: {},
  document: {
    querySelector: () => null,
    createElement: () => ({ dataset: {}, textContent: '' }),
    head: { appendChild: (tag) => registered.cssTags.push(tag.dataset.pluginCss) },
    body: {},
    activeElement: null,
    documentElement: {},
  },
}
sandbox.window.__ModuleLoader__ = {
  load(registration) {
    registered.loader = registration
  },
}
vm.createContext(sandbox)
new vm.Script(code, { filename: 'lib/client.js' }).runInContext(sandbox)

let failed = 0
const assert = (cond, label) => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${label}`)
  if (!cond) failed++
}

assert(registered.loader !== null, '1) 产物执行即向 __ModuleLoader__.load 注册')
assert(registered.loader?.id === 'dsh-im-plugin', '2) 注册 id = 包名 dsh-im-plugin（graphRow.id 一致性）')

// —— 工具化 require 桩：仅允许静态种子表成员 ——
const seeds = ['react', 'react/jsx-runtime', 'react-dom', '@deepseek-ai/cordis', '@deepseek-ai/dsh-client-ui-primitives']
const fakeRequire = (spec) => {
  assert(seeds.includes(spec), `4) require 仅命中 shell 静态表: ${spec}`)
  if (spec === 'react') return { useRef: () => ({ current: null }), useState: (v) => [v, () => {}], useEffect: () => {}, useMemo: (fn) => fn() }
  if (spec === 'react-dom') return { createPortal: (el) => el }
  return new Proxy({}, { get: (t, p) => (typeof p === 'string' ? `${spec}:${p}` : undefined) })
}
const exports_ = registered.loader.factory(fakeRequire)
assert(typeof exports_.apply === 'function', '5) 导出 apply（cordis 插件形态红线 1）')
assert(Array.isArray(exports_.inject) && exports_.inject.join() === 'slots,locale', '6) 导出 inject = [slots, locale]（红线 2）')
assert(registered.cssTags.includes('dsh-im-plugin/composer-attach.css'), '3b) CSS 幂等注入发生于工厂物化期（lazy CJS 语义）')

// —— apply(ctx) 行为断言 ——
const ctx = {
  effect: (fn) => {
    fn()
    return () => {}
  },
  locale: {
    register: (ns, dicts) => {
      registered.locale.push({ ns, dicts })
      return () => {}
    },
  },
  slots: {
    inject: (key, callback) => {
      registered.slotInjects.push({ key, callback })
      return () => {}
    },
    register: (options, component) => ({ options, component }),
  },
}
exports_.apply(ctx)

assert(registered.locale.length === 1 && registered.locale[0].ns === 'im-composer-attach', '7) 词典命名空间 im-composer-attach 已注册')
const dicts = registered.locale[0]?.dicts ?? {}
assert(dicts.zh && dicts.en && Object.keys(dicts.zh).length === Object.keys(dicts.en).length && Object.keys(dicts.zh).length >= 9, '8) zh/en 词典双语平衡且键数完整')

assert(registered.slotInjects.length === 1 && registered.slotInjects[0].key === 'conversation.input.attachments', '9) slots.inject 目标席位 = conversation.input.attachments')
const regResult = registered.slotInjects[0].callback()
assert(regResult.options.name === 'conversation.input.attachments', '10) register options.name 正确')
assert(regResult.options.locale === 'im-composer-attach', '11) register 绑定本模块词典命名空间')
assert(regResult.options.priority === -1, '12) priority=-1 遮蔽官方 occupant(0)，卸载自动回归')
assert(typeof regResult.component === 'function', '13) occupant 为函数组件')

console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
