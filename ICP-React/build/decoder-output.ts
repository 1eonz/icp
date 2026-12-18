/**
 * 仅给核过摘要的多窗口 .090 解码 Worker 装配独占转移。定位到同时含 HEAP8 读取和全新数组构造的回调。
 * 限定三个消息表达式，保留 112 序号与 130 确认、两种 114 字段形态以及原异常处理。
 */
import { postDecoderOutput } from '../src/sdk/bridge/decoder-output.ts';
import { replaceOnce } from './replace-once.ts';

/** 原完整表达式必须各出现一次，且均在副本创建之后。其它编码输出和 WebCodecs 转换路径不参与替换。 */
export function withDecoderTransfer(source: string) {
  const yuv = 'const handleYUVData = (start, size, pts, width, height, timestamp) => {';
  const pcm = 'const handleAudioData = (start, size, pts) => {';
  const outputs = [
    {
      start: yuv,
      end: 'function pushAudioRtpToWasm(output)',
      name: 'output',
      packets: [
        '{ type: ACTION_MSG_TYPE.DATA_TYPE.YUV_DATA, seq: g_yuvInFlightSeq, data: output, size: size, pts: pts, width: width, height: height }',
      ],
    },
    {
      start: pcm,
      end: 'const handleFrame =',
      name: 'rawBuffer',
      packets: [
        "{ type: ACTION_MSG_TYPE.DATA_TYPE.AUDIO_DATA, start: rawBuffer, size: size, pts: pts, cid: g_getMediaDataJson.cid, format: 'PCM'}",
        '{ type: ACTION_MSG_TYPE.DATA_TYPE.AUDIO_DATA, start: rawBuffer, size: size, pts: pts }',
      ],
    },
  ];
  if (source.includes('postDecoderOutput')) throw new Error('输出发送器已经存在');
  let result = source;
  for (const { start, end, name, packets } of outputs) {
    const from = result.indexOf(start);
    const to = result.indexOf(end, from);
    if (from < 0 || to <= from) throw new Error('无法确认 WASM 输出边界 ' + name);
    const original = result.slice(from, to);
    const heap = original.indexOf('const u8s = wasmInstance.HEAP8.subarray(start, start + size);');
    const copy = original.indexOf('const ' + name + ' = new Uint8Array(u8s);');
    if (heap < 0 || copy <= heap) throw new Error('缺少 WASM 独立输出副本 ' + name);
    let block = original;
    for (const packet of packets) {
      const call = 'self.postMessage(' + packet + ');';
      if (original.indexOf(call) < copy) throw new Error('无法确认独占输出的发送点 ' + name);
      block = replaceOnce(block, call, 'postDecoderOutput(' + packet + ', wasmInstance.HEAP8.buffer, self);');
    }
    result = replaceOnce(result, original, block);
  }
  return replaceOnce(result, yuv, postDecoderOutput.toString() + '\n' + yuv);
}
