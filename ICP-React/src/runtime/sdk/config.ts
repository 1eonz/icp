/**
 * 多窗口联调台的 config.js 等价入口。仅保存连接设置，登录资料、回调与 SDK 实例不进入浏览器存储。
 * 自动连接与手工保存共用相同的校验，损坏的旧配置留给表单修正，不偷偷改用另一台服务器。
 */
import { profileModes } from '@/contracts/mock';
import type { Environment, Fields, Runtime } from '@/contracts/runtime';

const storageKey = 'icp.sdkConfig';
const defaults = {
  mode: 'explore_more',
  serverAddress: 'sdkserver.cloudicp.huawei.com',
  serverHttpPort: '8002',
  serverWSPort: '8002',
  debugMode: 'false',
  ringFlag: '0',
  ssl_enable: true,
  HDVideoMode: false,
  videoConfLocalWindow: true,
  isDownloadMediaData: false,
  websocketLinkCheckEnable: false,
  silentConfig: { enable: true, audio: { type: 'silence', content: null }, video: { image: null, fps: 5 } },
  encryptType: '',
  encryptServer: '',
};
export const defaultConfigText = JSON.stringify(defaults, null, 2);
let connectedConfigText: string | undefined;

/** 文档首次进入时固定一份输入。其它标签修改同源存储后，本页重新打开登录表单仍显示本页连接所用配置。 */
export function documentConfigText() {
  return (connectedConfigText ??= savedConfigText());
}

/** 浏览器禁用存储时仍可使用默认配置；保存失败时由表单提示，不能刷新丢失草稿。 */
export function savedConfigText() {
  try {
    return localStorage.getItem(storageKey) ?? defaultConfigText;
  } catch {
    return defaultConfigText;
  }
}

/** 只接受旧配置声明的对象形状，防止把登录资料或任意嵌套参数当作可持久化配置。 */
function checkedFields(value: unknown, allowed: string[], label: string): Fields {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(label + ' 应为 JSON 对象');
  if (Object.keys(value).some((key) => !allowed.includes(key)))
    throw new Error(label + ' 含不支持的字段，请按默认配置填写，不要保存登录资料。');
  return value as Fields;
}

/** 保活资源只接受页面相对路径，不保存 URL 凭据和查询参数。帧率单位为帧每秒。 */
function silentOptions(value: unknown) {
  const base = defaults.silentConfig;
  const silent = checkedFields(value, Object.keys(base), 'silentConfig');
  const audio = { ...base.audio, ...checkedFields(silent.audio ?? {}, Object.keys(base.audio), 'silentConfig.audio') };
  const video = { ...base.video, ...checkedFields(silent.video ?? {}, Object.keys(base.video), 'silentConfig.video') };
  if (silent.enable !== undefined && typeof silent.enable !== 'boolean')
    throw new Error('silentConfig.enable 应为布尔值');
  if (!['silence', 'file'].includes(audio.type)) throw new Error('静默音源类型必须为 silence 或 file');
  if (!Number.isInteger(video.fps) || video.fps < 1 || video.fps > 25)
    throw new Error('静默视频帧率须为 1 至 25 的整数');
  for (const path of [audio.content, video.image] as unknown[]) {
    if (path !== null && (typeof path !== 'string' || /^[\\/]|[:?#\\]/.test(path.trim())))
      throw new Error('保活音频和图片请使用页面相对路径或 null');
  }
  return { enable: silent.enable ?? base.enable, audio, video };
}

/** 地址和证书域名单独传入 SDK，不能混入协议、路径或端口。 */
function host(value: unknown, label: string) {
  if (
    typeof value !== 'string' ||
    !value
      .trim()
      .split('.')
      .every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part))
  )
    throw new Error(label + ' 必须为 IP 或域名，不含协议、路径和端口');
  const address = value.trim();
  if (
    /^[0-9.]+$/.test(address) &&
    (address.split('.').length !== 4 || address.split('.').some((part) => part.length > 3 || Number(part) > 255))
  )
    throw new Error(label + ' 不是有效的 IPv4 地址');
  return address;
}

/** 端口允许旧配置字符串或整数输入，传给构造器时维持字符串类型。 */
function port(value: unknown, label: string) {
  if (
    (typeof value !== 'number' && typeof value !== 'string') ||
    !/^\d{1,5}$/.test(String(value)) ||
    Number(value) < 1 ||
    Number(value) > 65535
  )
    throw new Error(label + ' 必须是 1 到 65535 之间的端口号');
  return String(value);
}

/** 检查 JSON 后分离构造参数。插件模式不传免插件的解码偏好，缺省时交给原 SDK 选择。 */
export function readEnvironment(text: string): Environment {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('配置不是合法的 JSON，请检查引号、逗号和括号。');
  }
  const input = checkedFields(raw, [...Object.keys(defaults), 'decodeType', 'serverDomain'], 'SDK 配置');
  const {
    serverAddress,
    serverDomain,
    serverHttpPort,
    serverWSPort,
    decodeType,
    mode: configuredMode,
    ...rest
  } = input;
  const mode = profileModes.sdk.find((item) => item === configuredMode);
  if (!mode) throw new Error('mode 仅支持 explore_more、window、wssflow');
  if (decodeType !== undefined && decodeType !== 0 && decodeType !== 1)
    throw new Error('decodeType 请填数字 0 或 1，或省略此项');
  const address = host(serverAddress, '服务地址');
  for (const [key, value] of Object.entries(rest)) {
    if (typeof value !== typeof defaults[key as keyof typeof defaults]) throw new Error(key + ' 类型与默认配置不一致');
  }
  if (rest.debugMode !== undefined && !['true', 'false'].includes(String(rest.debugMode)))
    throw new Error('debugMode 请填字符串 true 或 false');
  if (rest.ringFlag !== undefined && !/^[01]$/.test(String(rest.ringFlag)))
    throw new Error('ringFlag 请填字符串 0 或 1');
  if (rest.encryptType && !['E2EE', 'SRTP'].includes(String(rest.encryptType)))
    throw new Error('encryptType 请填 E2EE、SRTP 或空字符串');
  if (rest.encryptServer) {
    const match = /^https:\/\/([a-z0-9.-]+)(?::(\d+))?\/?$/i.exec(String(rest.encryptServer));
    if (!match) throw new Error('encryptServer 请填 HTTPS 服务地址，不含用户信息和路径');
    host(match[1], '加密服务地址');
    if (match[2]) port(match[2], '加密端口');
  }
  return {
    mode,
    serverAddress: address,
    serverDomain: serverDomain === undefined || serverDomain === '' ? address : host(serverDomain, '证书域名'),
    serverHttpPort: port(serverHttpPort, 'serverHttpPort'),
    serverWSPort: port(serverWSPort, 'serverWSPort'),
    ...(mode === 'explore_more' && decodeType !== undefined ? { decodeType } : {}),
    config: {
      ...rest,
      silentConfig: silentOptions(rest.silentConfig === undefined ? defaults.silentConfig : rest.silentConfig),
    },
  };
}

/** 持久化前先校验。只存用户显式填写的配置文本，避免把省略的 decodeType 固化成当前电脑的值。 */
export function saveConfigText(text: string) {
  readEnvironment(text);
  try {
    localStorage.setItem(storageKey, JSON.stringify(JSON.parse(text), null, 2));
  } catch {
    throw new Error('浏览器未能保存 SDK 配置，请检查本站存储权限或可用空间。');
  }
}

/** 只由原版多窗口文档入口调用一次。脚本加载失败交给运行时；配置错误由表单展示，等待修正后刷新。 */
export function autoConnect(runtime: Runtime, text: string) {
  let environment: Environment;
  try {
    environment = readEnvironment(text);
  } catch {
    return;
  }
  return runtime.load?.().then(() => runtime.connect?.(environment));
}
