/**
 * 多窗口 .090 播放器上行装配。只在经过摘要校验、已装配采集生命周期的完整候选中执行。
 * 原始构造参数、硬编码分包、YUV 转换、静默补流和上传回调均沿用锁定实现。
 */
import { createCameraStreams } from '../src/sdk/bridge/camera-stream.ts';
import { replaceOnce } from './replace-once.ts';

/** 将改动限制在 VideoCapture 类内。锚点漂移、重复装配或缺失既有采集保护均拒绝构建。 */
export function withCameraStreams(source: string) {
  const start = source.indexOf('const e=class e{constructor({lang:');
  const end = source.indexOf('};uA=new WeakSet,Cg=async function()', start);
  if (start < 0 || end <= start || source.includes('icpCamera')) throw new Error('摄像头采集器边界不匹配');
  const original = source.slice(start, end);
  let body = original;
  const check = 'if(!icpInput.active)return;';

  /** 精确替换单一片段，避免把同名音频或下行播放逻辑一起修改。 */
  function replace(anchor: string, next: string) {
    body = replaceOnce(body, anchor, next);
  }

  // 两个输出流必须沿用原构造函数，尤其是 H.264 的时间戳、NAL 拆包与标记位。
  // 在每次实际交付前核对本代，第一包内同步挂断也不能继续发送余下分片。
  const soft = 'this.outputSoftEncodeVideoStream=new WritableStream(';
  replace(soft, 'icpCamera.sinks(this,icpGate=>{' + soft);
  replace(',AA}}),this.enc_aggregate=', ',AA}})}),this.enc_aggregate=');
  replace('0<n.byteLength&&this.onData(n)', 'icpGate.enabled&&0<n.byteLength&&this.onData(n)');
  replace('this.onData(b.buffer)', 'icpGate.enabled&&this.onData(b.buffer)');

  // 一次管道打开对应一次输入。先判断浏览器是否需画布降级，再进入轨道处理，避免两次创建。
  const track = 'const I=new MediaStreamTrackProcessor({track:B});';
  replace(track, 'const icpInput=icpCamera.begin(this);try{' + track);
  replace(
    'try{(await VideoEncoder.isConfigSupported(o)).supported||',
    'try{const icpProbe=await VideoEncoder.isConfigSupported(o);' + check + 'icpProbe.supported||',
  );
  for (const kind of ['Hard', 'Soft']) {
    const pipe = 'pipeThrough(this.' + kind + 'EncodeVideoStream(o))';
    replace(pipe, 'pipeThrough(this.' + kind + 'EncodeVideoStream(o),{signal:icpInput.abort.signal})');
    const open = kind + 'EncodeVideoStream(B){return new TransformStream({';
    replace(open, kind + 'EncodeVideoStream(B){const icpInput=icpCamera.current(this);return new TransformStream({');
  }
  const leave = 'async processVideoStreamByCanvas(){';
  replace(leave, 'finally{icpCamera.finish(this,icpInput)}}' + leave);

  // 编码器实际位于 transformer 内，不在外层 this.videoEncoder。先关旧写端，后续帧仍须逐个 close。
  const encoder = 'this.encoder=this.videoEncoder=new VideoEncoder({output:(i,o)=>{';
  replace(encoder, 'icpInput.encoder=' + encoder + 'if(!icpInput.active||icpInput.encoder!==this.encoder)return;');
  const configure = 'const i=await VideoEncoder.isConfigSupported(B);';
  replace(configure, configure + 'if(!icpInput.active||icpInput.encoder!==this.encoder)return;');
  replace(
    'transform(I,i){if(this.pending_outputs<=30)',
    'flush(){icpCamera.closeEncoder(icpInput)},transform(I,i){if(icpInput.active&&this.pending_outputs<=30)',
  );

  // 内联 WASM 的回调只能由登记时的模块回收。公共回调还要服务语音和静默保活，生命周期长于单条视频。
  const register = 'this.wasmInstance.addFunction(this.handleRtpData,"vii")';
  const bind = 'icpCamera.bind(this,this.wasmInstance,this.handleRtpData)';
  replace('const F=' + register + ';if(!F)', 'const F=' + bind + ';if(!F)');
  const remove =
    'this._rtpCbPtr!==null&&this._rtpCbOwner===this.wasmInstance&&this.wasmInstance&&' +
    'typeof this.wasmInstance.removeFunction=="function")try{this.wasmInstance.removeFunction(this._rtpCbPtr)}catch{}';
  replace(
    'const J=' + register + ';if(' + remove.replace('&&this.wasmInstance&&', '&&this._rtpCbPtr!==J&&'),
    'const J=' + bind + ';',
  );
  replace('if(this.pcmChunks8000=[],this.pcmChunks44100=[]', 'this.pcmChunks8000=[],this.pcmChunks44100=[]');
  replace('this._stopCanvasFallbackCapture(),' + remove, 'this._stopCanvasFallbackCapture();');
  const softLoad = 'if(window[GA.wasmInstance]?i=window[GA.wasmInstance]:i=await dA(),!i){';
  replace(softLoad, 'i=window[GA.wasmInstance]||await dA();' + check + 'if(!i){');
  replace('const o=' + register, 'const o=icpCamera.attach(icpInput,this.wasmInstance,this.handleRtpData)');
  replace('if(!this.wasmInstance){I&&I.close()', 'if(!icpInput.active||!this.wasmInstance){I&&I.close()');
  replace(
    'const o=new OffscreenCanvas(I.displayWidth,I.displayHeight)',
    'const o=icpCamera.surface(icpInput,I.displayWidth,I.displayHeight)',
  );
  replace(
    'const R=this.wasmInstance._malloc(F.length);this.wasmInstance.HEAP8.set(F,R),this.wasmInstance._YUVToRTP(R,F.length,this.ssrcVideo),this.wasmInstance._free(R),',
    'icpCamera.encode(this.wasmInstance,F,this.ssrcVideo);',
  );

  // 画布可能在加载模块、等待自动播放或排队的定时器中被关闭。由同一代持有隐藏视频和第二个回调。
  const load = 'const B=this.wasmInstance||window[GA.wasmInstance]||await dA();';
  replace(leave + load, leave + 'const icpInput=icpCamera.begin(this,true);try{' + load + check);
  replace('this.wasmInstance=B,this._stopCanvasFallbackCapture();', 'this.wasmInstance=B;');
  replace('K=this.wasmInstance.addFunction(H,"vii")', 'K=icpCamera.attach(icpInput,B,H)');
  const ready = 'if(!icpInput.active||this.fallbackVideoEl!==R)return;';
  replace('await R.play().catch(()=>{}),', 'await R.play().catch(()=>{});' + ready);
  const timer = 'this.fallbackTimerId=setInterval(()=>{try{';
  replace(timer, timer + ready);
  replace(
    'const u=this.wasmInstance._malloc(t.length);this.wasmInstance.HEAP8.set(t,u),this.wasmInstance._YUVToRTP(u,t.length,this.ssrcVideo),this.wasmInstance._free(u)',
    'icpCamera.encode(B,t,this.ssrcVideo)',
  );
  replace(
    '},F)}showConverterYUV(B)',
    '},F)}catch(icpError){icpCamera.finish(this,icpInput);throw icpError}}showConverterYUV(B)',
  );
  const clear = '_stopCanvasFallbackCapture(){if(this.fallbackTimerId!=null&&(';
  replace(clear, '_stopCanvasFallbackCapture(){icpCamera.clearCanvas(this);if(this.fallbackTimerId!=null){');
  replace(
    'this.fallbackTimerId=null,console.log("[videoCapture] fallback canvas capture loop stopped.")),this._canvasRtpCbPtr!==null&&this.wasmInstance&&typeof this.wasmInstance.removeFunction=="function")try{this.wasmInstance.removeFunction(this._canvasRtpCbPtr)}catch{}',
    'this.fallbackTimerId=null,console.log("[videoCapture] fallback canvas capture loop stopped.")}',
  );

  // 成功换流才撤销前一次输入，不影响设备权限失败时仍可使用的旧流。静默保活沿用原基础回调。
  // 摄像头自然掉线后，静默画面会改用公共回调。此时旧轨道可能还在等待原生探测或 WASM，
  // 需撤销真正的采集输入，不能让迟到的结果再次 InitEncoder 并覆盖已生效的保活输出。
  const silent = 'this.wasmInstance._InitEncoder(this._rtpCbPtr,o,D,this.encodeFrameRate||lI)';
  replace(silent, silent + ';icpCamera.finish(this)');
  const accept = 'this.mediaStream=K,this._bindMediaTrackGuard(K)';
  replace(accept, 'icpCamera.finish(this);icpCamera.unlink(this.videoElement);' + accept);
  const change = 'icpCaptureGuard.unbindStream(this);';
  replace(change, 'icpCamera.finish(this);icpCamera.unlink(this.videoElement);' + change);
  const stop = 'icpCaptureGuard.release(this);';
  replace(stop, stop + 'icpCamera.release(this);');
  return replaceOnce(source, original, 'const icpCamera=(' + createCameraStreams.toString() + ')();\n' + body);
}
