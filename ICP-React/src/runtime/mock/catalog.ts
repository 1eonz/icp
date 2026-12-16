/**
 * 按固定的 10 个业务域读取脱敏样例，以真实 dispatch.<domain>.<method> 作为入口。
 * 重复记录保留为独立行并提示差异，绝不以对象赋值的方式静默覆盖。
 */
import type { ApiEntry, MockModuleFile } from '@/contracts/mock';

const domains = ['auth', 'ai', 'sms', 'gis', 'voice', 'video', 'group', 'query', 'device', 'conf'];
const CALL_PATTERN = /^cloudICP\.dispatch\.([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)(?:\(param\))?$/;
const catalogs = new Map<string, Promise<ApiEntry[]>>();

/** 以当前多页地址推导同源 mock 资源目录，可用于根路径和带子路径部署。 */
function getMockBase(): URL {
  return new URL('../../mock/data/', document.baseURI);
}

/** 按需读取各业务域文件，保留原始 JSON 类型以及调用方/操作编号。 */
function readDomain(domain: string): Promise<MockModuleFile> {
  return fetch(new URL(domain + '.json', getMockBase()))
    .then((response) => {
      if (!response.ok) throw new Error('无法读取脱敏 mock 样例 ' + domain + '.json（HTTP ' + response.status + '）');
      return response.json() as Promise<MockModuleFile>;
    })
    .then((file) => {
      if (file.domain !== domain || !Array.isArray(file.records))
        throw new Error('mock 样例结构无效 ' + domain + '.json');
      return file;
    });
}

/**
 * 将样例整理成稳定目录。域以实际调用表达式为准，原文件所属域仅用于溯源。
 * 重复样例按输入顺序编号。拒绝将原型方法和未知调用表达式作为 SDK 服务执行。
 */
export function indexCatalog(files: MockModuleFile[]): ApiEntry[] {
  const occurrences = new Map<string, number>();
  const entries: ApiEntry[] = [];
  for (const file of files) {
    for (const sample of file.records) {
      const matched = sample.call.match(CALL_PATTERN);
      const domain = matched?.[1];
      const method = matched?.[2];
      if (!domain || !method || domain in Object.prototype || method in Object.prototype)
        throw new Error('无法识别的样例调用');
      const baseId = domain + '.' + method;
      const occurrence = (occurrences.get(baseId) ?? 0) + 1;
      occurrences.set(baseId, occurrence);
      entries.push({
        id: baseId + '#' + occurrence,
        sourceDomain: file.domain,
        domain,
        method,
        call: sample.call,
        occurrence,
        sample,
        sourceConfidence: sample.source.includes('有实测依据') ? 'captured' : 'inferred',
      });
    }
  }
  return entries;
}

/** 延迟加载后复用一个页面内目录请求，失败时清掉缓存以允许用户重试。 */
export function loadCatalog(profile: string): Promise<ApiEntry[]> {
  const cached = catalogs.get(profile);
  if (cached) return cached;

  const pending = Promise.all(domains.map(readDomain))
    .then(indexCatalog)
    .catch((error: unknown) => {
      catalogs.delete(profile);
      throw error;
    });

  catalogs.set(profile, pending);
  return pending;
}

/** 返回调用名称对应的全部记录，让 UI 与自动化测试都能看见重复样例。 */
export function findDuplicates(entries: ApiEntry[]): Map<string, ApiEntry[]> {
  const matches = new Map<string, ApiEntry[]>();
  for (const entry of entries) {
    matches.set(entry.domain + '.' + entry.method, [...(matches.get(entry.domain + '.' + entry.method) ?? []), entry]);
  }
  return new Map(Array.from(matches).filter(([, rows]) => rows.length > 1));
}

/** 按用户输入或调用表达式过滤，不改变原目录顺序。 */
export function filterCatalog(entries: ApiEntry[], search: string): ApiEntry[] {
  const normalized = search.trim().toLowerCase();
  if (!normalized) return entries;
  return entries.filter((entry) =>
    [entry.domain, entry.method, entry.call, entry.sample.summary].some((item) =>
      item.toLowerCase().includes(normalized),
    ),
  );
}
