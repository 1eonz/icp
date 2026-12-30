/** 可见日志的唯一入口。限制深度、宽度和总字节，遇到媒体或鉴权数据只显示类型摘要。 */
const secret =
  /password|passcode|passwd|pwd|session|token|secret|authorization|cookie|key$|credential|binary|sdp|payload|audioData|videoData|base64/i;
const identity =
  /^(.*isdn|user|username|userid|name|alias|phone|caller|callee|dest|to|from|contact|address|ip|ws|url|server.*|location|content|message|text|.*uri)$/i;
const encoder = new TextEncoder();
const maxBytes = 192 * 1024;
export interface LogEntry {
  key: number;
  id: string;
  phase: string;
  /** 仅用于输出区区分拒绝和普通回执。与会话的错误判断保持一致，不留存原始返回对象。 */
  rejected?: boolean;
  title: string;
  content: string;
  time: string;
  bytes: number;
}

/** 仅允许本地 DNS 回执展示不含凭据、查询串和片段的安装包地址。只显示文本，不自动下载。 */
function isDnsPackage(value: string) {
  try {
    const url = new URL(value);
    return (
      /^https?:$/.test(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      /\.(?:exe|deb)$/i.test(url.pathname) &&
      !/[\s?#]/.test(value)
    );
  } catch {
    return false;
  }
}

/** 真机请求和独立 UMP 保留原白名单。SDK 回执与事件允许查看业务字段，口令、消息正文和媒体仍统一脱敏。 */
export function stringifyForDisplay(data: unknown, real = false, output?: 'sdk' | 'dns') {
  const seen = new WeakSet<object>();
  let remaining = 420;
  function visit(value: unknown, key = '', depth = 0): unknown {
    if (secret.test(key)) return '••••';
    // 离线短信和二次拨号也可能来自手填。按字段隐藏正文、接收方和按键，包括插件返回的数字与字符串。
    // 原始参数仍交给 SDK，仅在展示与复制日志这一侧脱敏。
    if (/^(content|dest|locationshare|function|functionCode)$/i.test(key)) return '已隐藏';
    if (real && !output && identity.test(key)) return '已隐藏';
    if (depth > 7 || --remaining < 0) return '…';
    if (typeof value === 'string') {
      if (output === 'dns' && depth === 1 && key === 'downloadUrl' && isDnsPackage(value)) return value.slice(0, 1800);
      if (
        real &&
        !output &&
        !/^(rsp|status|mode|moduleType|calltype|eventName|eventType|fmt|camera|mute|confirm|videooffer|cmd|method|phase|count|summary|loginStatus)$/.test(
          key,
        )
      )
        return value ? '已隐藏' : '';
      return value
        .slice(0, 1800)
        .replace(/\b(?:https?|wss?):\/\/\S+|(?:\d{1,3}\.){3}\d{1,3}|(?:bearer\s+)\S+/gi, '[已隐藏]');
    }
    if (!value || typeof value !== 'object') return value;
    if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return '[二进制 ' + value.byteLength + ' B]';
    if (typeof VideoFrame !== 'undefined' && value instanceof VideoFrame) return '[视频帧]';
    if (seen.has(value)) return '[重复引用]';
    seen.add(value);
    if (Array.isArray(value)) return value.slice(0, 18).map((child) => visit(child, key, depth + 1));
    const safe: Record<string, unknown> = Object.create(null);
    for (const field of Object.keys(value).slice(0, 60)) {
      if (remaining < 0) break;
      safe[field] = visit((value as Record<string, unknown>)[field], field, depth + 1);
    }
    return safe;
  }
  try {
    const json = JSON.stringify(visit(data), null, 2) ?? 'null';
    return json.length > 12000 ? json.slice(0, 12000) + '\n… 已截断' : json;
  } catch {
    return '数据无法安全展示';
  }
}

/** 保持新记录在前，使用实际 UTF-8 长度限制中文日志占用，避免长时间联调无限增长。 */
export function appendLog(previous: LogEntry[], entry: Omit<LogEntry, 'time' | 'bytes'>): LogEntry[] {
  const stamp = new Date();
  const time = stamp.toTimeString().slice(0, 8) + '.' + String(stamp.getMilliseconds()).padStart(3, '0');
  let bytes = encoder.encode(entry.content + entry.title).byteLength;
  const result = [{ ...entry, bytes, time }];
  for (const item of previous) {
    if (result.length >= 200 || bytes + item.bytes > maxBytes) break;
    bytes += item.bytes;
    result.push(item);
  }
  return result;
}
