/** 新代码使用严格的 Hooks 依赖检查。历史脚本、第三方和输出均不参与修复。 */
import { mediaLint } from './build/integrated/fragment-lint.mjs';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import hooks from 'eslint-plugin-react-hooks';

export default [
  { ignores: ['JS_*/**', 'WEB_PLAYER/**', 'dist/**', 'node_modules/**', 'test-results/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...mediaLint,
  {
    files: ['src/**/*.tsx', 'src/hooks/**/*.ts'],
    plugins: { 'react-hooks': hooks },
    rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'error' },
  },
  {
    // 维护依赖方向，避免会话管理、协议类型和原脚本意外带入框架。
    files: ['src/{contracts,runtime,services,session,diagnostics,sdk}/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: ['react', 'react-dom*', 'antd*', '@/pages/*', '@/components/*'] }],
    },
  },
];
