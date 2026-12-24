/**
 * WebCodecs 录制尾帧对照，限单路整段测试。真实监控在挂断时直接停止，普通回放也不做排空。
 * 仅在经过校验的独立浏览器测试响应末尾加入一次性观测，不写入站点、SDK、播放器或任何录像。
 */
const marker = 'ICP_RECORDING_TAIL=';
// 每次快照依次记录提交尝试、输出回调、待解码、投递和在途丢弃，前后两份顺序相同。
type Counts = [calls: number, frames: number, queued: number, sent: number, dropped: number];

/**
 * 全部 110 已到解码线程后，等正常解码、缓存和确认都静止再调用一次 flush。
 * 复用解码线程自己的单调时钟，避免与主线程或录制时钟混算。排空会要求后续输入从关键帧开始，
 * 因此不能用于直播、暂停、开停、循环、降级或任何还有新包要送的情形。
 */
export function installTailProbe(files: Map<string, Buffer>, packets: number) {
  const path = 'sdk/recording/js/worker/video.play.worker.js';
  const source = files.get(path);
  if (!source || !Number.isSafeInteger(packets) || packets <= 0 || source.includes(marker))
    throw new Error('尾帧对照需要单份已核验的录制解码线程和完整包数');
  // 等待条件不满足时不主动排空。线程随回放结束自行退出，外层验收将报告没有测到有效结果。
  // 排空失败也不回传异常正文，以免诊断中出现文件或媒体内容。仅成功的数值样本才会通过外层检查。
  const probe = [
    'const endProbe = setInterval(() => {',
    '  if (recordingInputs !== ' + packets + ' || performance.now() - g_lastDemuxMs < 500) return;',
    '  const decoder = webVideoCodecsDecoder;',
    '  if (!decoder?.readyFlag || g_demuxInFlight || g_rtpCacheBuffer.length || decoder.getDecodeQueueSize()) return;',
    '  const native = decoder.decoder;',
    '  if (native?.state !== "configured") return;',
    '  clearInterval(endProbe);',
    '  const sample = () => [decoder.webcodecDecodeCount, decoder.decodingStats.totalFrames,',
    '    decoder.getDecodeQueueSize(), g_demuxSeq, recordingDrops];',
    '  const initial = sample();',
    '  decoder.flush().then(() => {',
    '    if (decoder === webVideoCodecsDecoder && decoder.readyFlag && native === decoder.decoder)',
    '      console.warn("' + marker + '" + initial.concat(sample()).join(","));',
    '  }).catch(() => {});',
    '}, 100);',
  ].join('\n');
  files.set(path, Buffer.concat([source, Buffer.from('\n' + probe + '\n')]));
}

/** 只接受配对的十个非负计数。普通控制台日志、异常内容和原始媒体一律不返回给测试报告。 */
export function readTailProbe(line: string) {
  if (!line.startsWith(marker)) return;
  const payload = line.slice(marker.length);
  if (!/^\d+(?:,\d+){9}$/.test(payload)) return;
  const values = payload.split(',').map(Number);
  if (!values.every(Number.isSafeInteger)) return;
  const [calls, before, queue, sent, dropped, finalCalls, after, finalQueue, finalSent, finalDropped] = values as [
    ...Counts,
    ...Counts,
  ];
  // queue 为零只说明浏览器接走了输入，不能说明所有帧都已回调。排空不能额外提交压缩帧。
  if (
    calls !== finalCalls ||
    !calls ||
    !before ||
    !after ||
    queue ||
    finalQueue ||
    after < before ||
    sent + dropped !== before ||
    finalSent + finalDropped !== after ||
    finalSent < sent ||
    finalDropped < dropped
  )
    return;
  return { calls, before, after, extra: after - before, sent: finalSent - sent, dropped: finalDropped - dropped };
}
