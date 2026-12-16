/**
 * 只读转换用户提供的十个业务域。仅处理 data 下固定文件，不读抓包、脚本或握手配置。
 * 输出保留字段结构、类型、回调和通知顺序。标识、终端名称等换成虚构值，来源只留核实标记。
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ApiSample, MockModuleFile } from '../src/contracts/mock.ts';

const project = resolve(import.meta.dirname, '..');
const argument = process.argv.find((arg) => arg.startsWith('--source='))?.slice(9);
if (!argument) throw new Error('提供 --source=包含 data 的目录');
let source = resolve(argument);
if (!existsSync(resolve(source, 'data'))) source = resolve(source, 'mock');
const domains = ['ai', 'auth', 'conf', 'device', 'gis', 'group', 'query', 'sms', 'video', 'voice'];
const aliases = new Map<string, string>();

/** 同一标识在各域中得到同一虚构号码，展示关联关系，无需保存原值映射表。 */
function alias(value: string) {
  if (!aliases.has(value)) aliases.set(value, String(8800000 + aliases.size));
  return aliases.get(value)!;
}

/**
 * 默认不保留载荷中的任意文本。只留必要枚举、参数模板和短数值，
 * 禁止把路径外的任意地址或不透明大段内容带进浏览器。
 */
function clean(value: unknown, key = ''): unknown {
  if (Array.isArray(value)) return value.map((item) => clean(item, key));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([name]) => !['__proto__', 'constructor', 'prototype'].includes(name))
        .map(([name, item]) => [name, clean(item, name)]),
    );
  }
  if (typeof value === 'number') return Math.abs(value) > 99999 ? 1 : value;
  if (typeof value !== 'string' || !value) return value;
  if (/^\{(?:input\.[\w.-]+|tabPageId|isdn|cid|timestamp|loginUserName|sdkVersion|config\.\w+)\}$/.test(value))
    return value;
  if (key === 'rsp' && /^-?\d{1,6}$/.test(value)) return value;
  if (/password|passwd|pwd|session|secret|token|authorization|cookie|key$|url$|address|ws$|localip|serverip/i.test(key))
    return '';
  if (
    /^(?:user|to|from|caller|callee|dest|username|userid|.*isdn|phone|target|ueid|grpid|deviceid)$/i.test(key) &&
    value !== '-1'
  )
    return alias(value);
  if (/^(?:name|alias|.*name|location|description|text|content|subject)$/i.test(key)) return '离线样例';
  if (
    /^-?\d{1,4}$|^(?:true|false|explore_one|explore_more|window|wssflow|[24]K|1080P|720P|D1|CIF|QCIF|GCIF|H26[45]|NO|monitor|video|voice|playerDiv\d+)$/.test(
      value,
    )
  )
    return value;
  if (
    /^(?:opt|statustype|statusvalue|action|type|operation|operationtype|cmd|mode)$/i.test(key) &&
    /^[A-Za-z_][\w.-]{0,32}$/.test(value)
  )
    return value;
  if (/^\d+$/.test(value)) return alias(value);
  return '';
}

/** 说明文字仅保留与接口有关的部分；网络地址、较长实值和用户目录不可落盘。 */
function note(text: string) {
  return text.replace(/(?:https?|wss?):\/\/\S+|(?:\d+\.){3}\d+|[a-z]:[\\/]\S+|\d{6,}|[\da-f]{24,}/gi, '[样例]');
}

/** 独立保留“有实测依据”和“仍需核对”两项，同一记录可同时具有两种属性。 */
function convert(record: ApiSample): ApiSample {
  if (!/^cloudICP\.dispatch\.\w+\.\w+(?:\(param\))?$/.test(record.call)) throw new Error('未知接口格式');
  const source = record.source;
  const safe = clean(record) as ApiSample;
  const sample = {
    name: record.name,
    call: record.call,
    summary: note(record.summary),
    modes: record.modes,
    input: safe.input,
    toWorker: record.toWorker,
    localErrors: record.localErrors.map((e) => ({ when: note(e.when), callback: clean(e.callback) })),
    http: record.http.map((h) => {
      // 通讯录等外部服务只保留方法，不在本地站点展示真实地址。
      const safePath = h.path.startsWith('https:') ? '[外部通讯录地址已隐藏]' : note(h.path);
      return {
        method: h.method,
        path: safePath,
        opt: clean(h.opt, 'opt'),
        body: clean(h.body),
        ok: clean(h.ok),
        fail: clean(h.fail),
      };
    }),
    callback: safe.callback,
    notifications: record.notifications.map((n) => ({
      afterMs: n.afterMs,
      cmd: n.cmd,
      rsp: n.rsp,
      value: clean(n.value),
    })),
    events: record.events,
    source: [
      ...(source.some((item) => item.startsWith('线上实测')) ? ['有实测依据'] : ['源码推导']),
      ...(source.some((item) => item.startsWith('未确认')) ? ['待确认'] : []),
      ...(source.some((item) => item.startsWith('顶层字段')) ? ['顶层字段'] : []),
    ],
  } as ApiSample;
  // 五行取样与接口返回的总数分开。页面显示独立的示例设备名，不能误当成真实点位。
  if (record.name === 'queryCameras') {
    for (const data of [sample.callback, sample.http[0]?.ok]) {
      const result = data as { list?: Record<string, unknown>[] };
      result?.list?.forEach((row, i) => {
        row.isdn = String(8801001 + i);
        row.name = ['东门入口', '园区大道', '西侧通道', '访客大厅', '南门出口'][i] || '示例点位 ' + (i + 1);
        row.alias = row.name;
      });
    }
  }
  if (record.name === 'monitorVideo') sample.input.to = '8801001';
  if (record.name === 'unifiedLogin') sample.input.user = '8800001';
  return sample;
}

// 所有记录转换成功后才写输出；与原始 mock 完全分离，便于将来换一份资料后重新生成。
const converted = new Map<string, Buffer>();
let total = 0;
for (const domain of domains) {
  const raw = readFileSync(resolve(source, 'data', domain + '.json'), 'utf8').replace(/^\uFEFF/, '');
  const file = JSON.parse(raw) as MockModuleFile;
  if (file.domain !== domain || !Array.isArray(file.records)) throw new Error('业务域结构异常 ' + domain);
  total += file.records.length;
  converted.set(
    'data/' + domain + '.json',
    Buffer.from(JSON.stringify({ domain, records: file.records.map(convert) }) + '\n'),
  );
}
if (total !== 209) throw new Error('本批数据与预期的 209 条记录不符，请核对版本');
const path = resolve(project, 'build/runtime-lock.json');
const lock = JSON.parse(readFileSync(path, 'utf8'));
lock.mock = {};
mkdirSync(resolve(project, 'mock/data'), { recursive: true });
for (const [name, bytes] of converted) {
  writeFileSync(resolve(project, 'mock', name), bytes);
  lock.mock[name] = [bytes.length, createHash('sha256').update(bytes).digest('hex')];
}
writeFileSync(path, JSON.stringify(lock, null, 2) + '\n');
console.log('已生成', total, '条离线业务样例。');
