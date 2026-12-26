/**
 * .090 的业务请求清单。单测用它对照共享线程，独立宿主用同一组原件操作号核对实际发出的合成请求。
 * 只从已锁定的样例提取入口名称，不传递样例参数，不执行源码。新增本地分支或操作号变化需先复核。
 */
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { resources, targets, verifyResource } from '../../build/runtime';
import { indexCatalog } from '../../src/runtime/mock/catalog';

// 读取已校验的十域目录，按真实调用名去重。不会把目录同名的第二条样例误算为新方法。
const samples = resources
  .filter((item) => item.profile === 'mock')
  .map((item) => {
    verifyResource(item);
    return JSON.parse(readFileSync(item.source, 'utf8'));
  });
const catalog = new Set(indexCatalog(samples).map(({ domain, method }) => domain + '.' + method));
// videoPoll 由工作台调度，另外两项由页面直接处理。它们都没有共享线程操作号可供此处校验。
const local = ['ai.audio2text', 'auth.configSdkserverDNS', 'video.videoPoll'];

/** 遍历语法节点而非源字符串，避免把注释中的旧实现、接口说明和演示文本当作有效路由。 */
export function visit(root: ts.Node, inspect: (node: ts.Node) => void) {
  inspect(root);
  ts.forEachChild(root, (child) => visit(child, inspect));
}

/** 只收录 .090 使用的静态标识符、字符串和数字键。下一版出现动态键时需复核，不运行求值。 */
export function properties(node?: ts.Node) {
  if (!node || !ts.isObjectLiteralExpression(node)) throw new Error('预期静态对象');
  const fields = new Map<string, ts.Expression>();
  for (const property of node.properties) {
    if (!ts.isPropertyAssignment(property)) throw new Error('遇到非静态属性');
    const { name, initializer } = property;
    if (!ts.isIdentifier(name) && !ts.isStringLiteral(name) && !ts.isNumericLiteral(name))
      throw new Error('操作表含动态键');
    if (fields.has(name.text)) throw new Error('操作表重复字段 ' + name.text);
    fields.set(name.text, initializer);
  }
  return fields;
}

/** 从各业务的原型方法取真实发送表达式，保留传入的 param。返回操作号到域名和方法名的唯一映射。 */
export function readRequests(source: string) {
  const file = ts.createSourceFile('ICPSDK_ALL.js', source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  const numbers = new Map<string, number>();
  const requests = new Map<string, string>();
  visit(file, (node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(file) === 'ReqEnum') {
      for (const [domain, group] of properties(node.initializer)) {
        for (const [key, value] of properties(group)) {
          if (ts.isNumericLiteral(value)) numbers.set('ReqEnum.' + domain + '.' + key, Number(value.text));
        }
      }
    }
    if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return;
    const match = /^ICP_Dispatch_(\w+)\.prototype\.(\w+)$/.exec(node.left.getText(file));
    if (!match) return;
    const name = match[1]!.toLowerCase() + '.' + match[2];
    if (!catalog.has(name)) return;
    visit(node.right, (call) => {
      if (!ts.isCallExpression(call) || call.expression.getText(file) !== 'sendMsg2ShareWorker') return;
      const [type, key, param] = call.arguments.map((arg) => arg.getText(file));
      if (type !== 'MessageType.REQUEST' || !key || param !== 'param' || call.arguments.length !== 3)
        throw new Error('页端转发参数不符 ' + name);
      if (requests.has(name)) throw new Error('业务存在多处发送 ' + name);
      requests.set(name, key);
    });
  });
  const missing = [...catalog].filter((name) => !requests.has(name)).sort();
  if (missing.join(',') !== local.join(',')) throw new Error('本地业务清单不一致 ' + missing.join(','));
  const routes = new Map<number, string>();
  for (const [name, key] of requests) {
    const code = numbers.get(key);
    if (code === undefined || routes.has(code)) throw new Error('操作号缺失或重复 ' + name);
    routes.set(code, name);
  }
  if (routes.size !== 205 || routes.get(936) !== 'device.setMediaMode') throw new Error('本版操作表不符');
  return routes;
}

/** 独立宿主只对照锁定版页端。排除安装检测，避免实际拉起外部程序，另用缺参路径核验。 */
export function sdkBusinessBatch() {
  const original = targets.get('sdk/multi/js/huaweiSDK/ICPSDK_ALL.js');
  if (!original) throw new Error('未找到 SDK 原件');
  verifyResource(original);
  const routes = readRequests(readFileSync(original.source, 'utf8'));
  const batch = [];
  for (const [op, name] of routes) {
    if (name === 'device.checkMSPIsInstall') continue;
    const [domain, method] = name.split('.');
    if (!domain || !method) throw new Error('无法识别业务名');
    batch.push({ op, domain, method });
  }
  if (batch.length !== 204) throw new Error('本版合成调用数不符');
  return batch;
}
