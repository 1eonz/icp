/**
 * 在内存副本中模拟版本混用、改号和删分支，保证检查能识别真实漂移，也保留原本不对称的角色能力。
 * 不改动锁文件，不执行 SDK，不向页面或 Worker 写入新枚举。
 */
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { checkMediaRoutes, inspectMediaMessages } from '../../build/media-protocol';
import { mediaMessages } from '@/sdk/protocol/media-messages';

const page = readFileSync('vendor/sdk/js/huaweiSDK/ICPSDK_ALL.js', 'utf8');
const transport = readFileSync('vendor/sdk/js/worker/rtp.handle.worker.js', 'utf8');
const decoder = readFileSync('vendor/sdk/js/worker/video.play.worker.js', 'utf8');
const constants = readFileSync('vendor/sdk/js/worker/constants.js', 'utf8');

/** 分开读三端，允许测试只修改其中一个接收分支或发送引用。 */
function routes(pageCode = page, decoderCode = decoder) {
  checkMediaRoutes('sdk', {
    page: inspectMediaMessages('sdk', 'page', pageCode),
    decoder: inspectMediaMessages('sdk', 'decoder', decoderCode),
    transport: inspectMediaMessages('sdk', 'transport', transport),
  });
}

test('公共字典没有重复编号，保留历史拼写和三套不同的扩展能力', () => {
  const values = Object.values(mediaMessages.DATA_TYPE);
  expect(new Set(values).size).toBe(values.length);
  expect(mediaMessages.DATA_TYPE.WEBSOCKET_TO_BDC_GET_ONPEN).toBe(5);
  expect(() => routes()).not.toThrow();
  expect(() => inspectMediaMessages('nested', 'constants', constants)).toThrow('未登记字段 YUV_DATA_ACK');
  expect(() => inspectMediaMessages('ump', 'decoder', decoder)).toThrow('未登记字段 DEMUX_DATA_ACK');
});

test('改号、同值字符串、重复字段和未核实的新编号都需要重新审查', () => {
  for (const changed of ['AUDIO_DATA: 115', "AUDIO_DATA: '114'", 'AUDIO_DATA: 114, AUDIO_DATA: 114']) {
    const code = constants.replace('AUDIO_DATA: 114', changed);
    expect(() => inspectMediaMessages('sdk', 'constants', code)).toThrow('AUDIO_DATA');
  }
  const extra = constants.replace('AUDIO_DATA: 114', 'AUDIO_DATA: 114, NEW_MESSAGE: 132');
  expect(() => inspectMediaMessages('sdk', 'constants', extra)).toThrow('未登记字段 NEW_MESSAGE');
});

test('只读静态对象，拒绝多份声明和动态初始化，绝不执行源代码', () => {
  expect(() => inspectMediaMessages('sdk', 'constants', constants + '\n' + constants)).toThrow('必须唯一');
  const dynamic = constants.replace('AUDIO_DATA: 114', 'AUDIO_DATA: getValue()');
  expect(() => inspectMediaMessages('sdk', 'constants', dynamic)).toThrow('AUDIO_DATA');
  expect(() => inspectMediaMessages('sdk', 'player', 'const table = {};')).toThrow('必须唯一');
});

test('表未变化时仍能发现接收分支丢失、注释冒充发送和被动确认被意外开启', () => {
  const command = 'case ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP:';
  expect(() => routes(page, decoder.replace(command, '/* ' + command + ' */ case -1:'))).toThrow('CMD_STOP');
  const ack = 'type: ACTION_MSG_TYPE.DATA_TYPE.YUV_DATA_ACK';
  expect(() => routes(page.replace(ack, '/* ' + ack + ' */ type: -1'))).toThrow('YUV_DATA_ACK');
  expect(() => routes(page + '\npostMessage({type: ACTION_MSG_TYPE.DATA_TYPE.DEMUX_DATA_ACK});')).toThrow(
    'DEMUX_DATA_ACK',
  );
});
