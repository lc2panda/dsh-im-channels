// Input:  client/composer-attach.tsx（TS 源，单一事实源）
// Output: lib/client.js(+.map) —— window.__ModuleLoader__.load({id, factory}) 工厂形态，
//         与官方 @deepseek-ai/dsh-session-log-export/lib/client.js 产物形态逐位对齐
// Pos:    本包唯一 client 构建入口；产物路径被 package.json exports["./client"] 指向，
//         由 @deepseek-ai/dsh-client-modules node 半区扫描、哈希进 window.__DSH_BOOT__ 并伺服
//         /plugins/dsh-im-plugin/client.js。一旦修改本文件，同步更新 client/README.md。
//
// 形态要点：
// - format=cjs + external：外部依赖保持 bare require(...)，由加载器工厂参数 require 解析
//   （react/jsx-runtime、react-dom、@deepseek-ai/dsh-client-ui-primitives 均为 shell 静态种子表成员）。
// - banner/footer 复刻官方产物包裹：factory 内定义 var module/exports，尾部 return module.exports。
import { build } from 'esbuild'

const external = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-ui-primitives',
]

await build({
  entryPoints: ['client/composer-attach.tsx'],
  outfile: 'lib/client.js',
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  sourcemap: true,
  sourcesContent: false,
  legalComments: 'none',
  external,
  banner: {
    js: [
      'window.__ModuleLoader__.load({',
      '\tid: "dsh-im-plugin",',
      '\tfactory: (require) => {',
      '\t\tvar module = { exports: {} };',
      '\t\tvar exports = module.exports;',
      '\t\tObject.defineProperty(exports, Symbol.toStringTag, { value: "Module" });',
    ].join('\n'),
  },
  footer: {
    js: ['\t\treturn module.exports;', '\t}', '});'].join('\n'),
  },
  logLevel: 'info',
})
