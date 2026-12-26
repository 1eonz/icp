/**
 * 本机单路回放的透传核验。整个函数由 Playwright 在已隔离的回放页执行，只交回计数。
 * 这里没有登录或共享业务端口，使用原 EVENT_LIST 持续出口。公开 register 另在独立宿主用合成包验证。
 */
type Notice = {
  eventName: string;
  rsp: string;
  value: { cid: number; format: string; data: Uint8Array | Int8Array };
};
type RecordingDispatch = {
  event: { EVENT_LIST: { MSPNotify: { onMediaNotify: (event: Notice) => void } } };
  noplugin: { setMediaMode: (param: object) => void };
};
// 经典脚本的顶层 const 不是 window 属性。只借阅当前回放的合成编号和线程，绝不解析原现场编号。
declare const _mediaWssMap: ReadonlyMap<number, { videoDecodeWorker?: Worker }>;

/** 从本代线程登记完成开始比对 114、124 与上级收到的格式、字节和次数。早于订阅的块不计入此次观测。 */
export async function observeMediaDelivery(pt: number) {
  const deadline = performance.now() + 15000;
  while (typeof _mediaWssMap === 'undefined' || !_mediaWssMap.values().next().value?.videoDecodeWorker) {
    if (performance.now() >= deadline) throw new Error('没有可供核验的回放解码线程');
    await new Promise((done) => setTimeout(done, 10));
  }
  if (_mediaWssMap.size !== 1) throw new Error('媒体订阅只支持单路观测');
  const [cid, entry] = _mediaWssMap.entries().next().value!;
  const worker = entry.videoDecodeWorker!;
  const { dispatch } = (window as unknown as { cloudICP: { dispatch: RecordingDispatch } }).cloudICP;
  const events = dispatch.event.EVENT_LIST.MSPNotify;
  const previous = events.onMediaNotify;
  const counts = { pcm: 0, compressed: 0, delivered: 0, invalid: 0 };
  const codec = pt === 102 ? 'H264' : 'H265';
  let expected: { bytes: Uint8Array | Int8Array; format: string } | undefined;

  /** 只借用同步回调期间的有效区，不把媒体字节放进报告。 */
  function observe({ data }: MessageEvent) {
    if (data.cid !== cid) return;
    if (data.type === 114) {
      counts.pcm++;
      if (!(data.start instanceof Uint8Array) || data.start.byteLength !== 320) counts.invalid++;
      expected = { bytes: data.start, format: 'PCM' };
    } else if (data.type === 124) {
      counts.compressed++;
      if (!(data.data instanceof Int8Array) || !data.data.byteLength) counts.invalid++;
      expected = { bytes: data.data, format: codec };
    }
  }
  // Worker 不是 DOM 节点，后加的捕获监听可能晚于既有 onmessage。临时包住本代入口以保证比对同一包，
  // 保留原始 this、target、返回值和异常。关闭后不恢复被 SDK 主动清空的监听。
  const original = worker.onmessage;
  if (!original) throw new Error('未取得本代解码消息入口');
  const forward = function (this: Worker, message: MessageEvent) {
    observe(message);
    try {
      return original.call(this, message);
    } finally {
      if (expected) counts.invalid++;
      expected = undefined;
    }
  };
  worker.onmessage = forward;
  events.onMediaNotify = ({ eventName, rsp, value }) => {
    counts.delivered++;
    const current = expected;
    expected = undefined;
    if (
      !current ||
      eventName !== 'onMediaNotify' ||
      rsp !== '0' ||
      value.cid !== cid ||
      value.format !== current.format ||
      value.data?.constructor !== current.bytes.constructor ||
      value.data.byteLength !== current.bytes.byteLength
    ) {
      counts.invalid++;
      return;
    }
    // 压缩输出可以交给订阅者独占，PCM 仍需交给本地播放。检查后者为不同存储上的同一串字节。
    if (current.format === 'PCM' && value.data.buffer === current.bytes.buffer) counts.invalid++;
    if (value.data !== current.bytes && !value.data.every((byte, index) => byte === current.bytes[index]))
      counts.invalid++;
  };
  dispatch.noplugin.setMediaMode({ value: { cid, type: '2', switch: '1' } });
  // 回放页正常停止后再读取。只解除测试监听，不干预业务层挂断、解码器回收与 ACK。
  return () => {
    if (worker.onmessage === forward) worker.onmessage = original;
    events.onMediaNotify = previous;
    return counts;
  };
}
