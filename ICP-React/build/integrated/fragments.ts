/** 分片共享脚本作用域，顺序就是执行次序。禁止依赖文件系统枚举，也不为每个分片新开网络请求。 */
export const modules = {
  page: [
    'dispatch',
    'video-call',
    'voice',
    'tone-control',
    'volume',
    'switch-device',
    'device-control',
    'protocol',
    'render-channel',
    'permissions',
    'release',
    'connection-recovery',
    'reconnect',
    'frames',
    'video-info',
    'decoder-fallback',
    'decoder-routing',
    'connection-target',
    'connection-setup',
    'connection-open',
    'connection-events',
    'connection',
    'windows',
    'container',
    'decode-policy',
    'ringtone',
    'window-routing',
    'install',
  ],
  rtp: ['protocol', 'queue', 'packet', 'transport'],
  decoder: [
    'state',
    'backlog',
    'protocol',
    'decode-policy',
    'output',
    'demux',
    'statistics',
    'input',
    'handoff',
    'recovery',
    'initialize',
    'commands',
    'shutdown',
  ],
} as const;

export type ScriptRole = keyof typeof modules;

/**
 * 分片清单决定执行顺序，磁盘目录只用于比对完整性。解码器还有一个独立交付的 ES 模块，
 * 它必须在目录中且只出现一次，不能因改名或新增同类文件而被静默漏编。
 */
export function checkFragmentNames(role: ScriptRole, files: string[]) {
  const expected = modules[role].map((name) => name + '.js');
  if (role === 'decoder') expected.push('webcodecs.js');
  const names = new Set(expected);
  if (names.size !== expected.length) throw new Error('分片重复登记 ' + role);
  for (const name of files) {
    if (!names.delete(name)) throw new Error('未登记或重复的分片 ' + role + '/' + name);
  }
  if (names.size) throw new Error('分片缺失 ' + role + '/' + [...names].join(', '));
}
