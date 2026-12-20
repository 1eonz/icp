/**
 * 显式的独立 SDK 上行或页端编解码复编实验。仅在本机将核验过的整对 JS/WASM 放回原播放器的内部工厂位置。
 * 播放器入口、相对文件、脚本类型、公开导出名和加载时机不变。禁止把测试计量接口、其它组胶水或外部 URL 带入候选。
 */
import { createNativeCamera } from '../src/sdk/bridge/native-camera.ts';
import { cameraPair, originalCameraBinary } from './camera-pair.ts';
import { replaceOnce } from './replace-once.ts';

/** 对照组的名字同时用于查找已验证的胶水和二进制。计量组只可独立测试，永不进入 SDK。 */
export type NativeCameraMode = 'camera' | 'page' | 'page64';

/** 页端编码与两种容量的完整编解码实验各自对应整套二进制和 JS，禁止一轮中选择两套。 */
export function nativeCameraMode(camera = false, page = false, compact = false): NativeCameraMode | undefined {
  if ([camera, page, compact].filter(Boolean).length > 1)
    throw new Error('--camera、--page-codec 与 --page-codec-64 必须分开对照');
  if (compact) return 'page64';
  if (page) return 'page';
  if (camera) return 'camera';
  return undefined;
}

/** 候选先按原规则核验锁定播放器及采集装配，额外替换之前必须核对其内联二进制。 */
export function withNativeCamera(source: string, group: NativeCameraMode = 'camera') {
  const first = 'var pB=(()=>{var U=import.meta.url;';
  const last = 'return rI(),I.ready}})();';
  const start = source.indexOf(first);
  const end = source.indexOf(last);
  if (start < 0 || end <= start || source.includes('icpNativeCamera')) throw new Error('未确认页端编码器工厂');
  const original = source.slice(start, end + last.length);
  const marker = 'data:application/wasm;base64,';
  const index = original.indexOf(marker);
  const encoded = original.slice(index + marker.length, original.indexOf('"', index));
  if (index < 0 || !Buffer.from(encoded, 'base64').equals(originalCameraBinary()))
    throw new Error('页端与旧单线程模块基线不一致');
  const { glue, binary } = cameraPair(group);
  const text = glue.toString('utf8').trim();
  if (!text.startsWith('var Module =') || !text.endsWith('export default Module;'))
    throw new Error('无法核对内部工厂形态');
  // 只有原页面真正启动加载器时才解码，并将字节交给配对的 Emscripten 胶水，不增加 HTTP 请求。
  // 生成工厂保留在闭包中，导出仍为原来的 loadWasm，旧全局预热和外部提供的模块不重新装配。
  const factory = replaceOnce(text, 'export default Module;', 'return Module;');
  const loader = [
    'const icpNativeCamera=(' + createNativeCamera.toString() + ')();',
    'var pB=(()=>{const create=(()=>{' + factory + '})();',
    'return function(options){const raw=atob("' + binary.toString('base64') + '");',
    'const bytes=new Uint8Array(raw.length);for(let i=0;i<bytes.length;i++)bytes[i]=raw.charCodeAt(i);',
    'return create({...options,wasmBinary:bytes})}})();',
  ].join('\n');
  let result = replaceOnce(source, original, loader);
  const loaded = 'const U=await pB({print:()=>{},printErr:()=>{}});';
  result = replaceOnce(result, loaded, loaded + 'icpNativeCamera.prepare(U);');
  result = replaceOnce(
    result,
    'return (address, bytes) => slot.send?.(address, bytes);',
    'return (address,bytes)=>icpNativeCamera.forward(slot,address,bytes);',
  );
  if (group === 'page' || group === 'page64') {
    // 页端解码器原本就在同一模块中按当前消费者分发。在原上级同步异常冒泡之前，必须让 FFmpeg 完成收尾。
    for (const [handler, args] of [
      ['handleYUVData', 'a, b, c, d, e, f'],
      ['handleAudioData', 'a, b, c'],
      ['handleDemuxData', 'a, b, c, d'],
    ]) {
      const callback = '(' + args + ') => slot.current?.' + handler + '(' + args + ')';
      result = replaceOnce(result, callback, 'icpNativeCamera.receiver(wasm,' + callback + ')');
    }
    // Ig 可能已恢复上一位播放器。只有当前槽仍指向退出者，才可释放最后一份解码资源。
    result = replaceOnce(
      result,
      'if (slot?.current === player) slot.current = undefined;',
      'if(slot?.current===player){slot.current=undefined;icpNativeCamera.release(wasm)}',
    );
  }
  const detach = 'slot.module.removeFunction?.(slot.pointer);';
  return replaceOnce(result, detach, 'try{icpNativeCamera.retire(slot.module,slot.pointer)}finally{' + detach + '}');
}
