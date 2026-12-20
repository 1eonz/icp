/**
 * 仅在已核对的多窗口 .090 采集候选中保护音视频保活。沿用原判断、20 ms 间隔、帧率、
 * 文件降级和序号算法。上级同步停止时，只退出已经失去归属的那一层调用，不重试或补发。
 */
import { replaceOnce } from './replace-once.ts';

/** 由采集生命周期装配器传入带 icpCaptureGuard 的正文。所有定位点必须唯一，防止错误修改同名分支。 */
export function withSilentCapture(source: string) {
  if (!source.includes('const icpCaptureGuard=') || source.includes('icpCaptureGuard.beginSilent(this)'))
    throw new Error('保活保护需要唯一的采集生命周期装配');
  let script = source;
  /** 每一步都以刚刚核对过的字符串为输入。新基线的函数结构不同则直接中止构建。 */
  function replace(anchor: string, next: string) {
    script = replaceOnce(script, anchor, next);
  }
  // 第一包在 setInterval 之前同步发送。onData 可能已经停掉本轮、重开了同一个采集器，
  // 即使新一轮拿到相同指针且 active 再次为真，旧栈也不能登记第二个定时器或覆盖新句柄。
  const zero = '_startSilentAudioZeroPcm(B){if(this.silentAudioTimerId!=null)return;';
  const begin = 'const icpSilent=icpCaptureGuard.beginSilent(this);';
  const skip = 'if(!icpSilent())return;';
  replace(zero, zero + begin);
  replace('stopSilentAudio(B){', 'stopSilentAudio(B){icpCaptureGuard.endSilent(this);');
  replace(
    'if(this._audioSilentActive&&this._canSendSilent())try{',
    'if(icpSilent()&&this._audioSilentActive&&this._canSendSilent()&&icpSilent())try{',
  );
  const timer = 'this.silentAudioTimerId=setInterval(i,20)';
  replace('i(),' + timer, 'i();' + skip + timer);

  // 文件回放失败时可能另开零音源。旧成功或失败不能停止新录音器。单批输入可能包含多个包，
  // 每次同步编码返回后都要检查身份，再决定是否继续使用这一轮分配的地址及保存不足一包的尾部。
  const file = '_startSilentAudioFromSource(B){';
  replace(file, file + begin);
  for (const [prefix, log] of [
    ['onError:o=>{', 'audio source error'],
    ['},o=>{', 'audio source open failed'],
  ] as const) {
    const anchor = 'this._silentLog("warn","' + log + ', fallback to zero pcm: "';
    replace(prefix + anchor, prefix + skip + anchor);
  }
  const encode = '_encodeSilentPcm(B){';
  replace(encode, encode + 'const icpSilent=icpCaptureGuard.currentSilent(this);');
  replace('!this._canSendSilent())return;const I=uI,', '!this._canSendSilent()||!icpSilent())return;const I=uI,');
  const next = 'D+=I}this._silentAudioRemainder=o.slice(D)';
  replace(next, skip + next);

  // 静默视频本已有会话号。发送许可和每个缓存分片都能同步进入上级，必须在返回后复核。
  // 直接沿用原会话号，不按播放容器或可复用的函数编号判断新旧帧。
  const outdated = 'o!==this._silentVideoSession';
  const gate = '!this._videoSilentActive||' + outdated + '||!this._canSendSilent()';
  replace(gate, gate + '||' + outdated);
  const send = 'this.handleRtpData(V.buffer,V.byteLength,1)';
  replace(send, send + ';if(' + outdated + ')return');
  // 尚未填满缓存时，原生编码器会在一次调用里多次回送 RTP。只停保活不会撤销语音也要用的公共回调，
  // 因此在计数、改写序号或交付上级之前，先核对每个视频分片仍属于发起此次同步编码的保活会话。
  const live = 'this.wasmInstance._YUVToRTP(this._silentVideoYuvPtr,D,this.ssrcVideo)';
  replace(live, 'icpCaptureGuard.encodeSilentVideo(this,D,o)');
  const count = '2<I&&(D[1]&128)>0&&this.picCacheSize++;';
  const video = 'const w=(D&&D.byteLength>=2?D[1]&127:-1)===eB;';
  replace(count + video, video + 'if(i===0&&w&&!icpCaptureGuard.acceptSilentVideo(this))return;' + count);
  const deliver = 'this.onData(D),w&&this._videoSilentActive&&this._captureSilentVideoPacket(D)';
  replace(
    deliver,
    'const icpSession=this._silentVideoSession;this.onData(D),w&&this._videoSilentActive&&' +
      'icpSession===this._silentVideoSession&&this._captureSilentVideoPacket(D)',
  );
  return script;
}
