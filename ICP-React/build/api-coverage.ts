/**
 * 只读核对各入口真实 dispatch 挂载名、原型方法和脱敏样例。在 Node 中解析源文件，不构造旧 SDK。
 * 本报告呈现的是静态声明和样例证据。内部工具也可能出现在原型上，报告不会把它们自动开放为业务按钮。
 */
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { project, resources, verifySources } from './runtime.ts';
import { indexCatalog } from '../src/runtime/mock/catalog.ts';
import type { ApiEntry, MockModuleFile } from '../src/contracts/mock.ts';

interface Declaration {
  line: number;
  parameters: string[];
}

/**
 * 用 TypeScript 解析旧 JS 的语法树，避免把注释、演示字符串里的示例当作接口。
 * 例如 ICP_Dispatch_WebSocket 挂到 webSocket，不能简单地把构造函数名全部转为小写。
 * 有多次赋值时保留每一处行号，不推断哪条路径最终执行。
 */
export function scanDispatch(source: string) {
  const file = ts.createSourceFile('ICPSDK_ALL.js', source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  const aliases = new Map<string, string>();
  const definitions = new Map<string, Declaration[]>();
  function visit(node: ts.Node) {
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const { left, right } = node;
      const name = left.getText(file);
      const mount = /^this\.dispatch\.(\w+)$/.exec(name);
      if (mount && ts.isNewExpression(right)) {
        aliases.set(right.expression.getText(file), mount[1]!);
      }
      const match = /^(ICP_Dispatch_\w+)\.prototype\.(\w+)$/.exec(name);
      if (match && (ts.isFunctionExpression(right) || ts.isArrowFunction(right))) {
        const key = match[1] + '.' + match[2];
        const declarations = definitions.get(key) ?? [];
        declarations.push({
          line: file.getLineAndCharacterOfPosition(left.getStart(file)).line + 1,
          parameters: right.parameters.map((param) => param.getText(file)),
        });
        definitions.set(key, declarations);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  const methods = new Map<string, Declaration[]>();
  for (const [key, declarations] of definitions) {
    const [owner, method] = key.split('.');
    const domain = aliases.get(owner!);
    if (domain) methods.set(domain + '.' + method, declarations);
  }
  return methods;
}

/** 只保留样例标识、原始域、证据类别和模式。报告不含账号、请求正文、媒体或回包。 */
export function compareCatalog(profile: 'sdk' | 'ump' | 'nested', entries: ApiEntry[]) {
  const file = resources.find((item) => item.profile === profile && item.path === 'js/huaweiSDK/ICPSDK_ALL.js');
  if (!file) throw new Error('缺少页端 SDK 清单 ' + profile);
  const methods = scanDispatch(readFileSync(file.source, 'utf8'));
  if (!methods.size) throw new Error('未能识别原型声明，请核对页端 SDK 的实际写法');
  const names = new Set(entries.map((entry) => entry.domain + '.' + entry.method));
  const rows = [...new Set([...methods.keys(), ...names])].sort().map((name) => ({
    name,
    declarations: methods.get(name) ?? [],
    samples: entries
      .filter((entry) => entry.domain + '.' + entry.method === name)
      .map(({ id, sourceDomain, sourceConfidence, sample }) => ({
        id,
        sourceDomain,
        sourceConfidence,
        modes: sample.modes,
      })),
  }));
  return {
    profile,
    sha256: file.sha256,
    summary: {
      methods: methods.size,
      sampleNames: names.size,
      matched: rows.filter((row) => row.samples.length && row.declarations.length).length,
      noSample: rows.filter((row) => !row.samples.length).map((row) => row.name),
      noDeclaration: rows.filter((row) => !row.declarations.length).map((row) => row.name),
    },
    rows,
  };
}

/** 仅在显式运行时生成本机报告。三套组合独立比对，不从旧工程读取未登记脚本。 */
if (import.meta.main) {
  verifySources();
  const files: MockModuleFile[] = resources
    .filter((item) => item.profile === 'mock')
    .map((item) => JSON.parse(readFileSync(item.source, 'utf8')));
  const entries = indexCatalog(files);
  const profiles = (['sdk', 'ump', 'nested'] as const).map((profile) => compareCatalog(profile, entries));
  const dist = resolve(project, 'dist');
  const reports = resolve(dist, 'reports');
  for (const folder of [dist, reports]) {
    mkdirSync(folder, { recursive: true });
    if (lstatSync(folder).isSymbolicLink()) throw new Error('报告目录不能是链接');
  }
  const report = { scope: '仅静态声明与样例比对，不能推定真机通过或对外开放', profiles };
  writeFileSync(resolve(reports, 'api-coverage.json'), JSON.stringify(report, null, 2) + '\n');
  for (const { profile, summary } of profiles) {
    console.log(
      profile,
      '原型方法',
      summary.methods,
      '有样例',
      summary.matched,
      '未配样例',
      summary.noSample.length,
      '仅有样例',
      summary.noDeclaration.join('、') || '无',
    );
  }
}
