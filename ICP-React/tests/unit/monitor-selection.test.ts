/**
 * 设备目录的选路只读页面快照。覆盖无空位、前导零、释放中、不同媒体类型和原版兼容，
 * 不启动浏览器、Worker 或真实通话，窗口下标一律从零开始。
 */
import { expect, test } from 'vitest';
import type { Monitor } from '@/session';
import { containers } from '@/services/monitor';
import { pollHosts } from '@/session/video-polling';
import { canLocateCamera, selectCameraWindow } from '@/pages/workbench/monitor-selection';

const mode = { source: 'mock', profile: 'sdk', mode: 'explore_more' } as const;

/** 普通窗口和轮巡使用不同容器；允许单独变更状态来模拟等待回执或请求释放。 */
function monitor(index: number, changes: Partial<Monitor> = {}): Monitor {
  return {
    id: 'sample' + index,
    target: '00' + index,
    container: containers[index]!,
    cid: String(index),
    scenario: 'normal',
    started: 0,
    status: 'connected',
    ...changes,
  };
}

test('同一设备先定位原窗口，待接通和正在释放期间也不跳到空位，失败和释放后可另选', () => {
  for (const status of ['calling', 'accepted', 'connected', 'stopping', 'released', 'failed'] as const) {
    const state = { ...mode, calls: [monitor(15, { status })] };
    const done = status === 'released' || status === 'failed';
    expect(selectCameraWindow(state, 2, '0015')).toBe(done ? 2 : 15);
    expect(selectCameraWindow(state, 2, '15')).toBe(2);
  }
});

test('新设备优先空位，满屏时保留当前选择，不把同号轮巡、会议和点呼当作监控', () => {
  const calls = [
    monitor(0, { preview: 'video' }),
    monitor(1, { preview: 'conference' }),
    monitor(2, { container: pollHosts[0]! }),
  ];
  const state = { ...mode, calls };
  for (const to of ['000', '001', '002']) expect(selectCameraWindow(state, 8, to)).toBe(8);
  expect(selectCameraWindow(state, 1, '009')).toBe(2);
  expect(selectCameraWindow(state, -1, '009')).toBe(2);
  const full = { ...mode, calls: containers.map((_, index) => monitor(index)) };
  expect(selectCameraWindow(full, 11, 'new')).toBe(11);
  expect(selectCameraWindow(full, 11, '0015')).toBe(15);
});

test('原运行时、UMP 和插件保留原先的选空位规则，用户仍可显式检验重复目标', () => {
  for (const variant of [
    { source: 'original' },
    { profile: 'ump' },
    { mode: 'window' },
    { mode: 'wssflow' },
  ] as const) {
    const state = { ...mode, ...variant, calls: [monitor(0)] };
    expect(canLocateCamera(state)).toBe(false);
    expect(selectCameraWindow(state, 0, '000')).toBe(1);
  }
});
