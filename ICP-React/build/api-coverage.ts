/**
 * 只读核对各入口真实 dispatch 挂载名、原型方法和脱敏样例。在 Node 中解析源文件，不构造旧 SDK。
 * 本报告呈现的是静态声明和样例证据。内部工具也可能出现在原型上，报告不会把它们自动开放为业务按钮。
 */
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import ts from 'typescript';
import { project, resources, verifySources } from './runtime.ts';
import { indexCatalog } from '../src/runtime/mock/catalog.ts';
import type { ApiEntry, MockModuleFile } from '../src/contracts/mock.ts';

interface Declaration {
  line: number;
  parameters: string[];
  /** 只在独立 SDK 构建时记录。同步方法改成 async 会改变立即返回值，箭头函数也会改变 this。 */
  callable?: { async: boolean; arrow: boolean; generator: boolean };
}

/**
 * 用 TypeScript 解析旧 JS 的语法树，避免把注释、演示字符串里的示例当作接口。
 * 例如 ICP_Dispatch_WebSocket 挂到 webSocket，不能简单地把构造函数名全部转为小写。
 * 有多次赋值时保留每一处行号，不推断哪条路径最终执行。默认只查业务样例的 ICP_Dispatch_*。
 * 构建时额外核对命名不同的 ICPSDK_Dispatch_NoPlugin，不把内部媒体方法加入 Demo 样例统计。
 */
export function scanDispatch(source: string, includeMedia = false) {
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
      const match = /^(ICP_Dispatch_\w+|ICPSDK_Dispatch_NoPlugin)\.prototype\.(\w+)$/.exec(name);
      if (
        match &&
        (includeMedia || match[1] !== 'ICPSDK_Dispatch_NoPlugin') &&
        (ts.isFunctionExpression(right) || ts.isArrowFunction(right))
      ) {
        const key = match[1] + '.' + match[2];
        const declarations = definitions.get(key) ?? [];
        declarations.push({
          line: file.getLineAndCharacterOfPosition(left.getStart(file)).line + 1,
          parameters: right.parameters.map((param) => param.getText(file)),
          callable: includeMedia
            ? {
                async: !!right.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword),
                arrow: ts.isArrowFunction(right),
                generator: !!right.asteriskToken,
              }
            : undefined,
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

/**
 * 独立 SDK 构建时核对 .090 的 dispatch 挂载名、形参顺序、拼写、默认值和重复声明。
 * 文件插入本地适配会改变行号，因此只忽略位置。原型声明不等价于业务验收，仍须在浏览器实测消息。
 */
export function verifyDispatchContract(original: string, assembled: string) {
  const expected = scanDispatch(original, true);
  const actual = scanDispatch(assembled, true);
  // 两类分别计数，防止解析器漏掉整组内部方法而两份清单恰好同样缺失。
  const mediaCount = [...expected.keys()].filter((name) => name.startsWith('noplugin.')).length;
  if (mediaCount !== 52 || expected.size - mediaCount !== 262 || actual.size !== expected.size)
    throw new Error('多窗口 .090 的 dispatch 方法数量不符');
  for (const [name, before] of expected) {
    const after = actual.get(name);
    if (
      !after ||
      !isDeepStrictEqual(
        before.map(({ parameters, callable }) => ({ parameters, callable })),
        after.map(({ parameters, callable }) => ({ parameters, callable })),
      )
    )
      throw new Error('多窗口 .090 的 dispatch 签名不一致 ' + name);
  }
  return expected.size;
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
