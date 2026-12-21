/**
 * 页端、收包和解码各在一个作用域内运行，源码按职责分片。按构建顺序检查每个分片，
 * 仅报告当前文件中的错误并换算成本地行号。这样既能识别跨片调用，又能抓住拼写错误和未用声明。
 */
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { basename } from 'node:path';
import globals from 'globals';
import { modules } from './fragments.ts';

/** 拼接文本只用于静态检查。两个片段间的独立分号和实际交付一致，避免自动分号插入改变语义。 */
function sharedScope(role, names, external) {
  const parts = names.map((name) =>
    readFileSync(new URL(`../../src/sdk/noplugin/${role}/${name}.js`, import.meta.url), 'utf8'),
  );
  const positions = new Map();
  return {
    files: [`src/sdk/noplugin/${role}/{${names.join(',')}}.js`],
    languageOptions: {
      sourceType: role === 'decoder' ? 'module' : 'script',
      globals: { ...(role === 'page' ? globals.browser : globals.worker), ...external },
    },
    processor: {
      // 仅在这里写入本次待检查内容，保证在编辑器中未保存的修改也能立刻检查。
      preprocess(text, filename) {
        const index = names.indexOf(basename(filename, '.js'));
        if (index === -1) throw new Error('未登记的分片 ' + filename);
        const source = parts.slice();
        source[index] = text;
        const offset = source.slice(0, index).reduce((lines, part) => lines + part.split('\n').length + 1, 0);
        positions.set(filename, { offset, end: offset + text.split('\n').length });
        return [source.join('\n;\n')];
      },
      // 禁止把整份拼接脚本的修复坐标直接应用到单个文件。
      postprocess([messages], filename) {
        const { offset, end } = positions.get(filename);
        positions.delete(filename);
        return messages
          .filter((m) => m.line > offset && m.line <= end)
          .map((m) => ({
            ...m,
            line: m.line - offset,
            endLine: m.endLine && m.endLine - offset,
            fix: undefined,
            suggestions: undefined,
          }));
      },
      supportsAutofix: false,
    },
  };
}

/** 只列出组合入口提供的依赖。保留旧原型函数的形参个数和顺序，仍检查未使用的局部值。 */
export const mediaLint = [
  {
    files: ['src/sdk/noplugin/**/*.js'],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
    },
  },
  {
    files: ['src/sdk/noplugin/player/**/*.js', 'src/sdk/noplugin/decoder/webcodecs.js'],
    languageOptions: { globals: { ...globals.browser, AMR: 'readonly', cloudICP: 'readonly' } },
  },
  sharedScope('page', modules.page, {
    icpMediaLifecycle: 'readonly',
    ICP_Dispatch_Util: 'readonly',
    cloudICP: 'readonly',
    _mediaWssMap: 'readonly',
    // ICPSDK_ALL、公共函数以及早期单窗口分支提供的全局符号。
    sendMsg2Page: 'readonly',
    MessageType: 'readonly',
    serverLogger: 'readonly',
    sendEvent2Page: 'readonly',
    json2String: 'readonly',
    VideoCapture: 'readonly',
    getMicAudioConstraintsSafe: 'readonly',
    webcodecsNotSupportFuncId: 'readonly',
    webcodecsSupportFuncId: 'readonly',
    funcMap: 'readonly',
    mediadataFuncId: 'readonly',
    tabPageId: 'readonly',
  }),
  sharedScope('rtp', modules.rtp, { icpTransportLifecycle: 'readonly', MozWebSocket: 'readonly' }),
  sharedScope('decoder', modules.decoder, { icpDecoderLifecycle: 'readonly' }),
];
