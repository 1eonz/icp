/**
 * 第四次故障退出时收回同路私有端口里尚未解码的声音。正常播放不轮询、不复制、不逐包确认。
 * 收包端收到 pause 后先停发再回复 paused。同一个 MessagePort 内消息有序，所以在 paused 以前
 * 到达这里的 110 一定是已转移、还没进旧解码器的包。之前已送解码的包不能重播。
 */
const AUDIO_HANDOFF_TIMEOUT_MS = 40; // 两个常用语音包周期。失效端口不能拖住换代或阻止正常挂断。
let cancelAudioHandoff = null;

/**
 * 仅在收到过带原始接收时刻的语音后使用。返回 false 表示用户已主动停止，应由 101 独占清理和确认；
 * 其它情况均由 finishFailedDecoder 继续报告退出。没有在途声音时只需一次往返，有声音时再等收回确认，
 * 避免页面先换掉旧的端口。超时或端口异常只放弃本次交接，不再猜测哪些包需要补发。
 */
function returnUndecodedAudio(port) {
  return new Promise((resolve) => {
    let returning = false;
    let finished = false;
    const timer = setTimeout(() => finish(true), AUDIO_HANDOFF_TIMEOUT_MS);
    /** 先撤下临时监听和定时器，恢复、重复确认或同时挂断都不能二次消费这批包。 */
    function finish(reportFailure) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      cancelAudioHandoff = null;
      port.onmessage = null;
      recoveringAudio.clear();
      resolve(reportFailure);
    }
    cancelAudioHandoff = () => finish(false);

    /** 只归还一次原来的独占缓冲，数量和时限与原启动队列相同。控制消息中没有视频、上级参数或日志。 */
    function returnPackets() {
      const packets = recoveringAudio.takeFresh(performance.timeOrigin + performance.now());
      if (!packets.length) return finish(true);
      returning = true;
      try {
        port.postMessage(
          { type: ACTION_MSG_TYPE.DATA_TYPE.DECODER_RECOVERY_EXHAUSTED, phase: 'return', packets },
          packets.map((packet) => packet.bytes),
        );
      } catch {
        finish(true);
      }
    }

    port.onmessage = ({ data }) => {
      if (finished || port !== workerPort) return;
      switch (data.type) {
        case ACTION_MSG_TYPE.DATA_TYPE.RECV_RTP_DATA:
          // 只接受对端确实记录过接收时刻的输入。未标时间的旧端口不延长包龄，不把视频占到语音预算里。
          if (!returning && Number.isFinite(data.receivedAtMs)) holdRecoveryAudio(data.data, data.receivedAtMs);
          break;
        case ACTION_MSG_TYPE.DATA_TYPE.DECODER_RECOVERY_EXHAUSTED:
          if (!returning && data.phase === 'paused') returnPackets();
          else if (returning && data.phase === 'stored') finish(true);
          break;
      }
    };
    try {
      port.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.DECODER_RECOVERY_EXHAUSTED, phase: 'pause' });
    } catch {
      finish(true);
    }
  });
}
