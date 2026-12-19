/**
 * 仅在本机独占的模块 Worker 中运行。对比同一份合成音视频经过原件和复编件得到的 RTP、PCM、I420。
 * 不保存原始媒体，不经服务器。每次编码返回以后才将包送回解码器，避免重入 C++ 的全局状态。
 */
export type ModuleApi = {
  HEAP8: Int8Array;
  _InitDecoder: (mode: number, video: number, audio: number, demux: number) => void;
  _InitEncoder: (send: number, width: number, height: number, fps: number) => number;
  _SetWasmLogFlag: (group: number, enabled: number) => void;
  _EncodePcm: (ptr: number, bytes: number, ssrc: number, format: number) => void;
  _YUVToRTP: (ptr: number, bytes: number, ssrc: number) => void;
  _PushVideoRTPPacket: (cid: number, ptr: number, bytes: number) => void;
  _StopRTPParse: (cid: number) => void;
  _GetVideoStatistics: (cid: number) => number;
  _malloc: (bytes: number) => number;
  _free: (ptr: number) => void;
  UTF8ToString: (ptr: number) => string;
  addFunction: (callback: (...args: number[]) => void, signature: string) => number;
  removeFunction: (ptr: number) => void;
};

/**
 * 测试线程加载同目录 JS 与 WASM 后执行。每组独占一份实例，增长时只临时申请空间，不写满整块。
 * 观察实际堆大小和旧视图脱离，继续使用同一编码与解码状态，验证增长没有破坏已有指针和回调。
 */
export async function roundTripCodec(load: () => Promise<ModuleApi>) {
  const before = performance.now();
  const wasm = await load();
  const loadMs = performance.now() - before;
  const initial = wasm.HEAP8.byteLength;
  const width = 320;
  const height = 192;
  const cid = 714;
  const ssrc = 93061;
  const audio: Uint8Array<ArrayBuffer>[] = [];
  const video: Uint8Array<ArrayBuffer>[] = [];
  const packets: Uint8Array<ArrayBuffer>[] = [];
  const times: number[] = [];
  const registered: number[] = [];
  let invalid = 0;

  /** 回调中的原始指针只在本次调用有效，在返回前复制所需字节。不能让视图跨越下一次增长。 */
  function copy(ptr: number, size: number) {
    if (!ptr || size < 1 || ptr + size > wasm.HEAP8.byteLength) throw new Error('编解码回调数据不可用');
    return new Uint8Array(wasm.HEAP8.slice(ptr, ptr + size).buffer);
  }
  /** 依照 .090 Worker 的参数数量和类型绑定，结束时逐个归还表项。 */
  function bind(callback: (...args: number[]) => void, signature: string) {
    const ptr = wasm.addFunction(callback, signature);
    registered.push(ptr);
    return ptr;
  }
  /** 申请后再读取 HEAP8。编码和解码均为同步调用，失败也交还当前帧或包所占的空间。 */
  function push(data: Uint8Array, use: (ptr: number) => void) {
    const ptr = wasm._malloc(data.length);
    if (!ptr) throw new Error('测试媒体块申请失败');
    try {
      wasm.HEAP8.set(data, ptr);
      use(ptr);
    } finally {
      wasm._free(ptr);
    }
  }
  /** 用完整媒体和独立长度序列比较，避免把包拆分、合并或改序误当作相同结果。 */
  async function summary(blocks: Uint8Array<ArrayBuffer>[]) {
    const bytes = await new Blob(blocks).arrayBuffer();
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return {
      sizes: blocks.map((item) => item.length),
      sha256: Array.from(hash, (value) => value.toString(16).padStart(2, '0')).join(''),
    };
  }
  const output: {
    type: number;
    packets: Awaited<ReturnType<typeof summary>>;
    pcmOrYuv: Awaited<ReturnType<typeof summary>>;
  }[] = [];
  const pictureSize = (width * height * 3) / 2;

  /** 每批音频为连续 8 个 20 ms 单声道正弦包，视频为 8 帧移动亮度条。负载号沿用原 0、8、114、102。 */
  async function batch(type: number, pass: number) {
    const encoded = packets.length;
    const decoded = type === 102 ? video : audio;
    const count = decoded.length;
    for (let frame = 0; frame < 8; frame++) {
      const start = packets.length;
      const index = pass * 8 + frame;
      if (type === 102) {
        const image = new Uint8Array(pictureSize).fill(128);
        for (let y = 0; y < height; y++) {
          const x = y * width + ((index * 11) % (width - 48));
          image.fill(40 + (y % 150), x, x + 48);
        }
        push(image, (ptr) => wasm._YUVToRTP(ptr, image.length, ssrc));
      } else {
        const samples = Int16Array.from({ length: 160 }, (_, n) =>
          Math.round(Math.sin((2 * Math.PI * (index * 160 + n) * 440) / 8000) * 6000),
        );
        push(new Uint8Array(samples.buffer), (ptr) => wasm._EncodePcm(ptr, samples.byteLength, ssrc, type));
      }
      // 一张视频可产生多个 RTP 包。将真实回调给出的全部分片按原顺序交给同一 cid。
      if (start === packets.length) invalid++;
      for (const data of packets.slice(start)) {
        const header = new DataView(data.buffer);
        if (data[0]! >> 6 !== 2 || (data[1]! & 127) !== type || header.getUint32(8) !== ssrc) invalid++;
        push(data, (ptr) => wasm._PushVideoRTPPacket(cid, ptr, data.length));
      }
    }
    output.push({
      type,
      packets: await summary(packets.slice(encoded)),
      pcmOrYuv: await summary(decoded.slice(count)),
    });
  }
  try {
    for (const group of [101, 102, 103]) wasm._SetWasmLogFlag(group, 0);
    const picture = bind((ptr, bytes, _pts, w, h, time) => {
      if (bytes !== pictureSize || w !== width || h !== height) invalid++;
      times.push(time);
      video.push(copy(ptr, bytes));
    }, 'viiiiii');
    const pcm = bind((ptr, bytes, id) => {
      if (bytes !== 320 || id !== cid) invalid++;
      audio.push(copy(ptr, bytes));
    }, 'viii');
    // 软解模式直接输出 I420，回到 JS 解复用分支说明模式不符。
    const demux = bind(() => invalid++, 'viiii');
    const send = bind((ptr, bytes) => packets.push(copy(ptr, bytes)), 'vii');
    wasm._InitDecoder(0, picture, pcm, demux);
    if (wasm._InitEncoder(send, width, height, 25) !== 0) throw new Error('编码器初始化失败');
    for (const type of [0, 8, 114, 102]) await batch(type, 0);
    // 小内存组须增长，两个 512 MiB 组只作同样的申请与归还。两组都检查原内容的首尾标记。
    const held = wasm._malloc(32);
    if (!held) throw new Error('无法创建增长前的检查标记');
    const old = wasm.HEAP8;
    const from = old.byteLength;
    try {
      old[held] = 17;
      old[held + 31] = -8;
      const temporary = wasm._malloc(64 * 1024 * 1024);
      if (!temporary) throw new Error('增长验证未分配到空间');
      wasm._free(temporary);
      if (wasm.HEAP8[held] !== 17 || wasm.HEAP8[held + 31] !== -8) invalid++;
    } finally {
      wasm._free(held);
    }
    const growth = { from, to: wasm.HEAP8.byteLength, detached: old.byteLength === 0 };
    for (const type of [0, 8, 114, 102]) await batch(type, 1);
    const stats = wasm.UTF8ToString(wasm._GetVideoStatistics(cid));
    if (!stats.startsWith(cid + '|') || stats.split('|').length !== 4) invalid++;
    wasm._StopRTPParse(cid);
    const released = wasm.UTF8ToString(wasm._GetVideoStatistics(cid));
    return { initial, growth, loadMs, invalid, audio: audio.length, video: video.length, output, times, released };
  } finally {
    for (const ptr of registered) wasm.removeFunction(ptr);
  }
}

export type CodecResult = Awaited<ReturnType<typeof roundTripCodec>>;

/** 在与生产一致的模块 Worker 环境里加载 JS 工厂。只带回数值和摘要，成功、失败和超时均释放脚本与线程。 */
export async function runCodec<T = CodecResult>({ path, source }: { path: string; source: string }) {
  const script = [
    'import load from ' + JSON.stringify(path) + ';',
    '(' + source + ')(load).then(data => self.postMessage({data}),',
    'error => self.postMessage({error:String(error).slice(0,120)}));',
  ].join('\n');
  const url = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }));
  let worker: Worker | undefined;
  let deadline: number | undefined;
  try {
    const instance = new Worker(url, { type: 'module' });
    worker = instance;
    return await new Promise<T>((resolve, reject) => {
      deadline = window.setTimeout(() => reject(new Error('编解码对照超时')), 30000);
      instance.onmessage = ({ data }) => (data.error ? reject(new Error(data.error)) : resolve(data.data));
      instance.onerror = (event) => reject(new Error('编解码线程失败 ' + event.message.slice(0, 120)));
    });
  } finally {
    window.clearTimeout(deadline);
    worker?.terminate();
    URL.revokeObjectURL(url);
  }
}
