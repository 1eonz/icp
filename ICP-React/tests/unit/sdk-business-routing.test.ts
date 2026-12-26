/**
 * .090 业务目录到共享线程的静态回归。只解析各自的 JS，绝不执行登录、下载、外部请求或设备操作。
 * 页端方法名存在仍可能转发错号。把实际调用的 ReqEnum、treatmentList 和线程业务原型连起来核对。
 * 只检查已经有样例的业务，不把内部工具当成公开方法，也不推断所有模式都能成功调用。
 */
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { expect, test } from 'vitest';
import { legacySources } from '../../build/integrated/sources';
import { properties, readRequests, visit } from '../baseline/business-requests';

/** 按操作号找到实际执行的 action，核对它调用的业务和声明。interfaces 展示文字不能代替实际调用目标。 */
function checkHandlers(source: string, routes: Map<number, string>) {
  const file = ts.createSourceFile('worker.js', source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  const methods = new Set<string>();
  const handlers = new Map<number, string[]>();
  visit(file, (node) => {
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const match = /^ICPSDK_Dispatch_(\w+)\.prototype\.(\w+)$/.exec(node.left.getText(file));
      if (match && ts.isFunctionExpression(node.right)) methods.add(match[1]!.toLowerCase() + '.' + match[2]);
    }
    if (!ts.isVariableDeclaration(node) || node.name.getText(file) !== 'treatmentList') return;
    for (const [domain, group] of properties(node.initializer)) {
      for (const [key, handler] of properties(group)) {
        const code = Number(key);
        const expected = routes.get(code);
        if (!expected) continue;
        if (handlers.has(code) || !expected.startsWith(domain + '.')) throw new Error('操作分组不符 ' + code);
        const action = properties(handler).get('action');
        if (!action || !ts.isFunctionExpression(action)) throw new Error('缺少操作实现 ' + code);
        const targets: string[] = [];
        visit(action, (call) => {
          if (!ts.isCallExpression(call)) return;
          const name = call.expression.getText(file);
          const prefix = 'cloudICP.dispatch.';
          if (name.startsWith(prefix)) targets.push(name.slice(prefix.length));
        });
        handlers.set(code, targets);
      }
    }
  });
  for (const [code, name] of routes) {
    expect(handlers.get(code), String(code)).toEqual([name]);
    expect(methods.has(name), name).toBe(true);
  }
}

/** 各自使用同版页端和共享线程，UMP 只检查内层文件，不代表组件已转发或整站构建已通过。 */
test.each(['sdk', 'ump', 'integrated'])('%s 十域样例的 205 个请求均按原号送往对应业务', (profile) => {
  if (profile === 'integrated') {
    const { page, worker } = legacySources();
    checkHandlers(worker, readRequests(page));
    return;
  }
  const root = 'vendor/' + profile + '/js/huaweiSDK/';
  const requests = readRequests(readFileSync(root + 'ICPSDK_ALL.js', 'utf8'));
  checkHandlers(readFileSync(root + 'worker.js', 'utf8'), requests);
});

/** 只在内存中调换实际调用目标，保留操作号和展示名。此类错接无法靠原型签名或注释比对发现。 */
test('936 保留开关名称但误调用转码时能定位到错误的操作号', () => {
  const root = 'vendor/sdk/js/huaweiSDK/';
  const requests = readRequests(readFileSync(root + 'ICPSDK_ALL.js', 'utf8'));
  const worker = readFileSync(root + 'worker.js', 'utf8').replace(
    'cloudICP.dispatch.device.setMediaMode(recvEDataJsonMsg)',
    'cloudICP.dispatch.device.wavTransferPcm(recvEDataJsonMsg)',
  );
  expect(() => checkHandlers(worker, requests)).toThrow('936');
});
