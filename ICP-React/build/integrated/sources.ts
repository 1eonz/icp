/**
 * 定义多窗口旧 SDK 的来源与用途。这里的顺序来自 build_ump.bat 的三个 type 步骤。
 * 不执行旧批处理，也不在常规构建中枚举旧目录。新增文件必须先由维护者判断职责。
 */
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import ts from 'typescript';
import { project, sha256, within } from '../runtime.ts';
import { eventSource, withPttIdleCid } from './ptt-idle.ts';

export const library = 'WEB_PLAYER/jssdk_media_wasm-player/lib/';
export const api = 'JS_SDK/JSSDK_interface/ICPSDK_ALL.js';
export const forwarding = 'JS_SDK/JSSDK_interface/ICPSDK_Noplugin_Util.js';
export const common = 'JS_SDK/ICPSDK_Common.js';
export const pageGlue = library + 'wasm/sdk.js';
export const pageBinary = library + 'wasm/sdk.wasm';
export const snapshotRoot = within(project, 'vendor/legacy-source');
export const manifestPath = within(project, 'build/integrated/source-lock.json');

/** 共享线程与页面属于两个作用域，共用 Common 的同一份字节。保留原命名与加载顺序。 */
export const signaling = [
  'Auth',
  'Common',
  'Dispatch_AI',
  'Dispatch_BroadCastInfo',
  'Dispatch_Conf',
  'Dispatch_Device',
  'Dispatch_Event',
  'Dispatch_GIS',
  'Dispatch_Group',
  'Dispatch_Query',
  'Dispatch_SMS',
  'Dispatch_Video',
  'Dispatch_Voice',
  'Dispatch_WebSocket',
  'KmcClient',
  'UMP',
  'Util',
  'Validator',
  'Worker',
].map((name) => 'JS_SDK/ICPSDK_' + name + '.js');

/** 旧免插件源码仅作升级差异对照。即使后续旧工程重新出包，这些实现也不能混入第一阶段运行树。 */
const references = [
  'JS_SDK/NoPlugin/ICPSDK_Dispatch_NoPlugin.js',
  ...['rtp.handle.worker', 'video.play.worker', 'webcodecs', 'constants'].map(
    (name) => 'JS_SDK/NoPlugin/install/worker/' + name + '.js',
  ),
  ...[
    'main',
    'decoder/PCMPlayer',
    'decoder/webcodecs',
    'player/audio-recorder',
    'player/video-player',
    'player/video-capture',
    'player/constants',
    'utils/common',
    'utils/log',
    'utils/webgl',
    'worker/constants',
  ].map((name) => library + name + '.js'),
];

export const roles = new Map([
  [api, 'public'],
  [forwarding, 'forwarding'],
  ...signaling.map((name) => [name, name === common ? 'shared' : 'signaling'] as const),
  [pageGlue, 'page-glue'],
  [pageBinary, 'page-wasm'],
  ...references.map((name) => [name, 'reference'] as const),
] as const);

export interface Snapshot {
  revision: string;
  files: { path: string; role: string; bytes: number; sha256: string }[];
}

/** 只读普通文件，拒绝链接和目录逃逸。导入与构建返回同一份已读字节，避免校验后重新打开另一个版本。 */
export function readSource(root: string, name: string) {
  const file = within(root, name);
  if (realpathSync(file) !== file || !lstatSync(file).isFile()) throw new Error('非普通源码文件 ' + name);
  return readFileSync(file);
}

/** 版本和目录只承认完整的 Git 提交号，阻止清单将读取范围扩展到其它目录。 */
export function versionRoot(revision: string) {
  if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error('需要旧工程完整提交号');
  return within(snapshotRoot, revision);
}

/** 只锁定方法名和顺序，允许已审阅的公共实现随版本更新。startMedia 虽挂在公共工具上，仍属于新媒体实现。 */
const publicMethods = [
  'initFuncMap',
  'setLanguage',
  'workerRequestValueInvalid',
  'scanVideo',
  'getDeciveDetail',
  'checkVideoDecodeSupport',
  'pauseMonitorVideo',
  'buildWebsocketCon',
  'receiveRTPData',
  'closeMspPlayerAndDom',
  'createDom',
  'createRtp',
  'playRingtone',
  'closeRingtone',
  'setStoneVolume',
  'getFmt',
  'getSoundDevice_wrequst',
  'getVolume_wrequst',
  'setVolume_wrequst',
  'setRingVolume_wrequst',
  'muteSpeaker_wrequst',
  'unmuteSpeaker_wrequst',
  'muteGroup_wrequst',
  'unmuteGroup_wrequst',
  'setGroupVolume_wrequst',
  'muteMic_wrequst',
  'unmuteMic_wrequst',
  'querySoundDevice_wrequst',
  'switchAudioDevice_wrequst',
  'sendDTMF_wrequst',
  'queryCameraAbility_wrequst',
  'getSessionID',
];
const mediaMethods = [
  'startMedia',
  'hanndleData_3003_3006',
  'hanndleData_1006',
  'hanndleData_1011',
  'hanndleData_2003_2007',
  'hanndleData_2045',
  'stopAllRingingAndCloseConnections_wrequst',
  'sendDTMF_wrequst',
  'getAudioDeviceList_wrequst',
  'getSoundDevice_wrequst',
  'getVolume_wrequst',
  'setVolume_wrequst',
  'setRingVolume_wrequst',
  'muteSpeaker_wrequst',
  'unmuteSpeaker_wrequst',
  'muteGroup_wrequst',
  'unmuteGroup_wrequst',
  'setGroupVolume_wrequst',
  'muteMic_wrequst',
  'unmuteMic_wrequst',
  'querySoundDevice_wrequst',
  'switchAudioDevice_wrequst',
  'stopAllRingtones_wrequst',
  'stopCaptureByCid_wrequst',
  'queryCameraAbility_wrequst',
  'funcMap_callback',
];

/**
 * 旧工具文件前半是公共回调表和转发，后半是旧媒体实现。按语法节点逐一核准成员归属，
 * 前半除页端已接管的麦克风转发外保留完整语句。禁止依赖行号或压缩名，避免升级后运行两套处理器。
 */
export function publicForwarders(source: string) {
  const file = ts.createSourceFile(forwarding, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const methods = file.statements.map((node) => {
    if (
      !ts.isExpressionStatement(node) ||
      !ts.isBinaryExpression(node.expression) ||
      node.expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isPropertyAccessExpression(node.expression.left) ||
      !ts.isFunctionExpression(node.expression.right)
    )
      throw new Error('工具文件出现未知语句，请核对公共转发边界');
    return {
      owner: node.expression.left.expression.getText(file),
      name: node.expression.left.name.text,
      start: node.getFullStart(),
      end: node.end,
    };
  });
  const index = publicMethods.length;
  const expected = [...publicMethods, ...mediaMethods];
  const mismatch = methods.findIndex(
    (item, position) =>
      item.name !== expected[position] ||
      item.owner !== (position <= index ? 'ICP_Dispatch_Util.prototype' : 'ICPSDK_Dispatch_NoPlugin.prototype'),
  );
  if (mismatch !== -1 || methods.length !== expected.length)
    throw new Error(
      '公共回调表或免插件方法边界变化，请核对第 ' + (1 + (mismatch < 0 ? methods.length : mismatch)) + ' 项',
    );
  // 26、27 的旧转发在检查前就读取 value.value。由页端 volume.js 提供兼容同签名实现，
  // 此处仅跳过两个完整的原型赋值，保留 initFuncMap 及其余公共转发的原始字节与相对顺序。
  return methods
    .slice(0, index)
    .filter(({ name }) => name !== 'muteMic_wrequst' && name !== 'unmuteMic_wrequst')
    .map(({ start, end }) => source.slice(start, end))
    .join('');
}

/** 清单是有序的构建输入。拒绝重名、额外路径、用途漂移和不完整摘要，校验通过后才能读取文件内容。 */
export function checkSourceManifest(lock: Snapshot) {
  versionRoot(lock.revision);
  const names = [...roles.keys()];
  if (!Array.isArray(lock.files) || lock.files.length !== names.length) throw new Error('旧工程源码清单数量不符');
  lock.files.forEach((item, index) => {
    if (names[index] !== item.path || roles.get(item.path) !== item.role)
      throw new Error('旧工程源码清单顺序或用途不符 ' + item.path);
    if (!Number.isSafeInteger(item.bytes) || item.bytes <= 0 || !/^[0-9a-f]{64}$/.test(item.sha256))
      throw new Error('旧工程源码长度或摘要无效 ' + item.path);
  });
}

/** 每次构建重新核对完整快照。仅暴露允许拼接的四段经典脚本与播放器胶水，调用方拿不到旧媒体正文。 */
export function legacySources() {
  const lock = JSON.parse(readFileSync(manifestPath, 'utf8')) as Snapshot;
  const root = versionRoot(lock.revision);
  const content = new Map<string, string>();
  checkSourceManifest(lock);
  lock.files.forEach((item) => {
    const data = readSource(root, item.path);
    if (data.length !== item.bytes || sha256(data) !== item.sha256) throw new Error('源码快照不匹配 ' + item.path);
    if (item.role !== 'reference' && !item.role.startsWith('page-')) content.set(item.path, data.toString('utf8'));
  });
  return {
    revision: lock.revision,
    page: content.get(api)!,
    forwarders: publicForwarders(content.get(forwarding)!),
    common: content.get(common)!,
    // 共享线程仅适配组呼放权。先核对全部锁定输入，原件、单窗口和 UMP 不走这里。
    worker: signaling
      .map((file) => (file === eventSource ? withPttIdleCid(content.get(file)!) : content.get(file)!))
      .join('\n'),
    // 旧页端模块仅作对照。上游一旦变动，必须重新审阅编解码原生改动，不能静默忽略或直接替换成旧件。
    pageGlueHash: lock.files.find((item) => item.path === pageGlue)!.sha256,
    pageBinaryHash: lock.files.find((item) => item.path === pageBinary)!.sha256,
  };
}
