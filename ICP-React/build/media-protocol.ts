/**
 * 只读检查锁定的页面、RTP、解码、常量与播放器五类消息表，并核对关键字面量收发分支。
 * 使用 TypeScript 语法树读取普通对象，绝不执行 SDK，避免登录、创建线程或解析播放器内联的整段 WASM。
 * 静态引用只能证明分支存在，运行顺序、数据格式和回调次数仍由离线浏览器测试核对。
 */
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { mediaMessages, type MediaMessageName } from '../src/sdk/protocol/media-messages.ts';
import { resources, verifyResource } from './runtime.ts';

/** 基线对应首次登记资源的本仓提交，单窗口仅有模板，不以其它入口的脚本代替。 */
const sdkVersions = { sdk: '026.100.090', ump: '026.100.090', nested: '026.100.070' } as const;
const files = {
  page: 'js/huaweiSDK/ICPSDK_ALL.js',
  transport: 'js/worker/rtp.handle.worker.js',
  decoder: 'js/worker/video.play.worker.js',
  constants: 'js/worker/constants.js',
  player: 'js/msp-plugin.js',
} as const;
type Entry = keyof typeof sdkVersions | 'integrated';
type Role = keyof typeof files;
type Direction = 'outgoing' | 'incoming';
type Branches = Record<Direction, Set<string>>;
const entries = Object.keys(sdkVersions) as (keyof typeof sdkVersions)[];
const roles = Object.keys(files) as Role[];

/** 126 以后各角色独立演进。RTP 线程也声明 130，但没有参与页面与解码器间的 YUV 确认。 */
function extensions(entry: Entry, role: Role): MediaMessageName[] {
  const extras: MediaMessageName[] = [];
  if (role === 'decoder') extras.push('REALTIME_DIAG');
  if (role === 'transport' || role === 'decoder') extras.push('DECODE_WAIT_KEY_FRAME');
  if (role === 'page' || role === 'decoder') extras.push('REQUEST_WASM_FALLBACK', 'DEGRADE_LOG');
  if (entry !== 'nested' && role !== 'player') extras.push('YUV_DATA_ACK');
  if (entry === 'sdk' && role === 'decoder') extras.push('DEMUX_DATA_ACK');
  // 只有源码组合的 RTP 私有端口识别 133，不能将其写入旧 UMP 或外部消息表。
  if (entry === 'integrated' && role === 'transport') extras.push('DECODER_RECOVERY_EXHAUSTED');
  if (entry === 'integrated' && (role === 'page' || role === 'decoder'))
    extras.push('DEMUX_DATA_ACK', 'DECODE_TIER_CHANGED', 'DECODER_RECOVERY_EXHAUSTED');
  return extras;
}

/** 只接受静态对象和不重复的直接属性，拒绝展开、访问器和运行时计算出的值。 */
function properties(node: ts.Expression, label: string) {
  if (!ts.isObjectLiteralExpression(node)) throw new Error(label + ' 应为静态对象');
  const fields = new Map<string, ts.Expression>();
  for (const property of node.properties) {
    if (!ts.isPropertyAssignment(property) || !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)))
      throw new Error(label + ' 出现动态字段');
    const name = property.name.text;
    if (fields.has(name)) throw new Error(label + ' 重复字段 ' + name);
    fields.set(name, property.initializer);
  }
  return fields;
}

/** 锁定的压缩播放器已改名，以完整表结构定位唯一片段。缺失、重复或超出长度限制时停止检查。 */
function playerTable(source: string) {
  const matches = [...source.matchAll(/\{\s*LOADING\s*:\s*\{[^{}]{1,500}\}\s*,\s*DATA_TYPE\s*:/g)];
  if (matches.length !== 1) throw new Error('播放器消息表必须唯一');
  const fragment = source.slice(matches[0]!.index, matches[0]!.index + 8192);
  const table = fragment.match(/^\{[^{}]*\{[^{}]*\}[^{}]*\{[^{}]*\}[^{}]*\{[^{}]*\}\s*\}/);
  if (!table) throw new Error('无法解析播放器消息表');
  return 'const ACTION_MSG_TYPE = ' + table[0] + ';';
}

/**
 * 检查一份旧脚本的表和关键收发引用。只识别明确的 type 属性和 case 分支，忽略注释与无关字符串。
 * 返回引用集合供入口级核对使用。断言失败带上入口和角色，便于区分缺表、错号和缺接收端。
 */
export function inspectMediaMessages(entry: Entry, role: Role, source: string): Branches {
  const label = entry + '/' + role;
  const code = role === 'player' ? playerTable(source) : source;
  const file = ts.createSourceFile(files[role], code, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  const declarations: ts.Expression[] = [];
  const branches: Branches = { outgoing: new Set(), incoming: new Set() };

  /** 只认直接引用消息字典的表达式。相同数字可能是其它协议的负载类型或错误码。 */
  function track(direction: Direction, value: ts.Expression) {
    if (!ts.isPropertyAccessExpression(value) || value.expression.getText(file) !== 'ACTION_MSG_TYPE.DATA_TYPE') return;
    branches[direction].add(value.name.text);
  }

  /** 递归遍历声明和收发分支，不会执行源文件或读取运行时配置。 */
  function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(file) === 'ACTION_MSG_TYPE' && node.initializer)
      declarations.push(node.initializer);
    if (ts.isCaseClause(node)) track('incoming', node.expression);
    if (ts.isPropertyAssignment(node) && node.name.getText(file) === 'type') track('outgoing', node.initializer);
    ts.forEachChild(node, visit);
  }
  visit(file);
  if (declarations.length !== 1) throw new Error(label + ' 消息表必须唯一');

  const extras = new Set<string>(extensions(entry, role));
  const groups = properties(declarations[0]!, label);
  for (const [group, expected] of Object.entries(mediaMessages)) {
    const object = groups.get(group);
    if (!object) throw new Error(label + ' 缺少 ' + group);
    groups.delete(group);
    const values = properties(object, label + '/' + group);
    for (const [name, value] of Object.entries(expected)) {
      if (typeof value === 'number' && value >= 126 && !extras.has(name)) continue;
      const field = values.get(name);
      if (!field) throw new Error(label + ' 缺少 ' + name);
      const correct =
        typeof value === 'number'
          ? ts.isNumericLiteral(field) && Number(field.text) === value
          : ts.isStringLiteral(field) && field.text === value;
      if (!correct) throw new Error(label + ' ' + name + ' 应为 ' + value);
      values.delete(name);
    }
    if (values.size) throw new Error(label + ' 未登记字段 ' + [...values.keys()].join(', '));
  }
  if (groups.size) throw new Error(label + ' 未登记分组 ' + [...groups.keys()].join(', '));
  return branches;
}

/**
 * 逐个检查有实际收发关系的媒体路径。诊断 126 没有对应页端 case，131 只在组合版本中双向配套。
 * 遇到不对称能力变化必须重新评估，不能为了让检查通过而主动向另一端发送新消息。
 */
export function checkMediaRoutes(
  entry: Entry,
  { page, decoder, transport }: Pick<Record<Role, Branches>, 'page' | 'decoder' | 'transport'>,
) {
  /** 明确检查已知路径两端，即使两端同时误删也能发现。 */
  function route(sender: Branches, receiver: Branches, name: MediaMessageName, sends = true, receives = sends) {
    if (sender.outgoing.has(name) !== sends || receiver.incoming.has(name) !== receives)
      throw new Error(entry + ' 收发能力与基线不符 ' + name);
  }

  route(page, transport, 'CMD_STOP');
  route(page, decoder, 'CMD_STOP');
  route(transport, decoder, 'RECV_RTP_DATA');
  route(transport, decoder, 'DECODE_WAIT_KEY_FRAME');
  route(transport, page, 'ONLY_AUDIO_RTP_PACKET');
  route(decoder, transport, 'DECODE_WORKER_INIT_WASM_OVER');
  for (const name of ['AUDIO_DATA', 'YUV_DATA', 'DEMUX_DATA', 'REQUEST_WASM_FALLBACK', 'DEGRADE_LOG'] as const)
    route(decoder, page, name);
  route(decoder, page, 'REALTIME_DIAG', true, false);
  route(page, decoder, 'YUV_DATA_ACK', entry !== 'nested');
  // 新旧两组不能互换。历史 .090 只有解码器具备 131 的接收能力，组合源码由两端完整消费。
  route(page, decoder, 'DEMUX_DATA_ACK', entry === 'integrated', entry === 'sdk' || entry === 'integrated');
  route(decoder, page, 'DECODE_TIER_CHANGED', entry === 'integrated');
  route(decoder, page, 'DECODER_RECOVERY_EXHAUSTED', entry === 'integrated');
  route(decoder, transport, 'DECODER_RECOVERY_EXHAUSTED', entry === 'integrated');
  route(transport, decoder, 'DECODER_RECOVERY_EXHAUSTED', entry === 'integrated');
}

/** 只接受已登记且摘要一致的文件。版本用于辨认入口，不能替代逐文件字节校验。 */
function readLocked(entry: Entry, path: string) {
  const item = resources.find((resource) => resource.profile === entry && resource.path === path);
  if (!item) throw new Error('运行锁缺少 ' + entry + '/' + path);
  verifyResource(item);
  return readFileSync(item.source, 'utf8');
}

/** 共享线程、页端与 UMP 外壳版本分开检查。内嵌 UMP 外壳版本高于其实际 SDK。 */
export function checkVersion(source: string, label: string, version: string) {
  const versions = [...source.matchAll(/\bvar\s+sdkVersion\s*=\s*['"]([\d.]+)['"]/g)];
  if (versions.length !== 1 || versions[0]![1] !== version) throw new Error(label + ' 版本应为 ' + version);
}

/** 脚本入口，每次核对三份组合，不写回 vendor、版本号或运行锁。 */
export function verifyMediaProtocol() {
  for (const entry of entries) {
    const branches = {} as Record<Role, Branches>;
    for (const role of roles) {
      const source = readLocked(entry, files[role]);
      if (role === 'page') checkVersion(source, entry + '/page', sdkVersions[entry]);
      branches[role] = inspectMediaMessages(entry, role, source);
    }
    checkMediaRoutes(entry, branches);
    checkVersion(readLocked(entry, 'js/huaweiSDK/worker.js'), entry + '/worker', sdkVersions[entry]);
    if (entry !== 'sdk') checkVersion(readLocked(entry, 'js/huaweiSDK/UMP_JS_SDK.js'), entry + '/ump', '026.100.090');
  }
  console.log('免插件协议检查通过，基线 aa38235，3 套组合、15 份消息表及关键收发分支。');
}

if (import.meta.main) verifyMediaProtocol();
