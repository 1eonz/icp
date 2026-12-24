/**
 * 直接在独立 Node 进程的真实 Worker 编解码供件中回放合成包。
 * 解码器持有自己的帧和参数，测试只检查缺参数告警、原统计、超时及释放，不保留任何现场字节。
 */
import assert from 'node:assert/strict';
import type { ModuleApi } from '../e2e/wasm-codec.ts';

/**
 * 人工推进 Emscripten 使用的单调钟，使一秒滑窗和五秒边界不受本机负载影响。
 * 实例已加载，以下操作均为同步调用。退出前必须归还时钟属性、原生输入区和统计表。
 */
export function verifyWorkerStart(wasm: ModuleApi, diagnostics: () => number) {
  const cid = 77;
  const pointer = wasm._malloc(20);
  assert.ok(pointer);
  let nowMs = 100;
  const descriptor = Object.getOwnPropertyDescriptor(performance, 'now');
  const bytes = new Uint8Array(20);
  const view = new DataView(bytes.buffer);

  /** 输入 90 kHz 时标和 16 位序号。每次按原 API 重新读取 HEAP8，按值取出静态字符串。 */
  function send(pt: number, unit: number[], seq: number, stamp: number) {
    bytes.fill(0);
    bytes.set([0x80, pt | 0x80]);
    view.setUint16(2, seq);
    view.setUint32(4, stamp);
    bytes.set(unit, 12);
    wasm.HEAP8.set(bytes, pointer);
    wasm._PushVideoRTPPacket(cid, pointer, bytes.length);
    return wasm.UTF8ToString(wasm._GetVideoStatistics(cid));
  }

  /** 纯起播阶段可能完全没有组帧缓存。Stop 也必须释放已经建立的统计表。 */
  function stop() {
    wasm._StopRTPParse(cid);
    assert.equal(wasm.UTF8ToString(wasm._GetVideoStatistics(cid)), 'cid not found (cid:77)');
  }

  try {
    Object.defineProperty(performance, 'now', { configurable: true, value: () => nowMs });
    for (const pt of [102, 104]) {
      const slice = pt === 102 ? [65, 0x9a, 0, 0, 0xff] : [2, 1, 0xd0, 0, 0xff];
      const start = pt === 102 ? [0x7c, 0x81, 0x9a] : [98, 1, 0x81, 0xd0];
      const end = pt === 102 ? [0x7c, 0x41, 0xff] : [98, 1, 0x41, 0xff];
      wasm._InitDecoder(0, 0, 0, 0);
      let before = diagnostics();
      // v1 同样输入的实测输出。序号回绕后故意空一个包，20 字节 × 4 包 / 300 ms。
      // 既不能把起播跳过的切片当作丢包，也不能在收到第一组参数之前让统计消失。
      assert.equal(send(pt, slice, 65534, 3600), '77|0.00|0.00|0.00');
      nowMs += 100;
      assert.equal(send(pt, slice, 65535, 7200), '77|0.00|25.00|0.00');
      nowMs += 100;
      assert.equal(send(pt, slice, 0, 10800), '77|2.40|25.00|0.00');
      nowMs += 100;
      assert.equal(send(pt, slice, 2, 14400), '77|2.13|25.00|20.00');
      assert.equal(diagnostics(), before);
      stop();

      // 已跳过首分片的同一张图不能只送尾片。新时标过期后回到原路径，
      // 用已知会报缺参数的合成块证明诊断没有被整体关闭。
      nowMs += 100;
      wasm._InitDecoder(0, 0, 0, 0);
      send(pt, slice, 1, 0);
      nowMs += 5000;
      send(pt, start, 2, 3600);
      nowMs++;
      send(pt, end, 3, 3600);
      send(pt, slice, 4, 7200);
      assert.equal(diagnostics(), before);
      send(pt, slice, 5, 10800);
      assert.ok(diagnostics() > before);
      stop();

      // 参数与切片可以共用一个时标。即便这组人工参数本身不能解出图，也必须交给原组帧器。
      nowMs += 100;
      wasm._InitDecoder(0, 0, 0, 0);
      before = diagnostics();
      send(pt, slice, 1, 3600);
      send(pt, pt === 102 ? [0x67] : [64, 1], 2, 3600);
      send(pt, slice, 3, 7200);
      send(pt, slice, 4, 10800);
      assert.ok(diagnostics() > before);
      stop();
    }
  } finally {
    if (descriptor) Object.defineProperty(performance, 'now', descriptor);
    else Reflect.deleteProperty(performance, 'now');
    wasm._StopRTPParse(cid);
    wasm._free(pointer);
  }
}
