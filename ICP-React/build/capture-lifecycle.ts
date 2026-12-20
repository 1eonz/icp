/**
 * 在 .090 已锁定的免插件播放器中接入采集保护。仅替换具名的时序边界，保留浏览器降级判断、
 * 上行编码器、语音文件内容、增益、静默补流与外部调用。输入摘要由 preparePlayerCandidate 先核验。
 */
import { createCaptureLifecycle } from '../src/sdk/bridge/capture-lifecycle.ts';
import { replaceOnce } from './replace-once.ts';
import { withSilentCapture } from './silent-capture.ts';

/** 每个定位点必须唯一。升级到包含同类修正的新包时须先核查真实实现，不能对同一生命周期重复装配。 */
export function withCaptureLifecycle(source: string) {
  if (source.includes('icpCaptureGuard')) throw new Error('重复装配采集保护');
  const owner = 'class zI{constructor(B={})';
  const begin = 'async open(B,I){try{const i=this.config.sourceStream;';
  const current = 'if(!icpCurrent())return;';
  let script = replaceOnce(
    source,
    owner,
    'const icpCaptureGuard=(' + createCaptureLifecycle.toString() + ')();\n' + owner,
  );
  /** 限定在该包已经核对过的唯一代码片段，任一缺失都中止整个候选生成。 */
  function replace(anchor: string, next: string) {
    script = replaceOnce(script, anchor, next);
  }
  replace(begin, 'async open(B,I){const icpCurrent=icpCaptureGuard.open(this);try{const i=this.config.sourceStream;');
  // 真实设备的模块拒绝仍进入原 ScriptProcessor 回退。仅关闭后迟到的成功与失败都直接退出。
  replace(
    'if(await this.audioContext.audioWorklet.addModule(D),this.captureNode=',
    'await this.audioContext.audioWorklet.addModule(D);' + current + 'if(this.captureNode=',
  );
  const fallback = 'catch(D){console.warn("[AudioRecorder] AudioWorklet unavailable (';
  replace(fallback, 'catch(D){' + current + 'console.warn("[AudioRecorder] AudioWorklet unavailable (');
  // 两个分支都有 status 检查，但旧消息可能到下一次打开才执行，此时状态已经重新变成 recording。
  for (const handler of ['this.captureNode.port.onmessage=w=>{', 'this.scriptProcessor.onaudioprocess=D=>{']) {
    replace(handler, handler + current);
  }

  // 文件请求已经发出时仍允许它按原方式结束。停流后不再解码、重建节点或回调上一代的失败处理。
  const wave =
    'fetch(this.audioSourceContent).then(D=>D.arrayBuffer()).then(D=>this.audioContext.decodeAudioData(D)).then(D=>{this.processAndSendPcmFloat32(D)}).catch(D=>{';
  replace(
    wave,
    'fetch(this.audioSourceContent).then(D=>icpCurrent()?D.arrayBuffer():undefined).then(D=>icpCurrent()?this.audioContext.decodeAudioData(D):undefined).then(D=>{if(icpCurrent())this.processAndSendPcmFloat32(D)}).catch(D=>{' +
      current,
  );
  const decode = 'const F=await new AMR().decode(w),R=this.audioContext.createBuffer(';
  replace(decode, 'const F=await new AMR().decode(w);' + current + 'const R=this.audioContext.createBuffer(');
  const error = 'this.processAndSendPcmFloat32(R)}catch(D){';
  replace(error, error + current);
  const ready = '_armSilentSourceReady(B,I){this._pcmSeen=';
  replace(ready, '_armSilentSourceReady(B,I){const icpCurrent=icpCaptureGuard.observe(this);this._pcmSeen=');
  const watchdog = 'this._pcmWatchdog=setTimeout(()=>{';
  replace(watchdog, watchdog + current);
  for (const timer of ['this.sendWavTime=setInterval(()=>{', 'this.sendWavTime=setInterval(async()=>{']) {
    replace(timer, timer + current);
  }
  // 文件可以循环播放。已排队的旧音频块和播放结束通知不能使新一轮提早开始，或在挂断后再编码。
  const process = 'processAndSendPcmFloat32(B,I=32){';
  replace(process, process + 'const icpCurrent=icpCaptureGuard.observe(this);');
  const output = 'this.sendWavScriptNode.onaudioprocess=i=>{';
  replace(output, output + 'if(!icpCurrent()||i.target!==this.sendWavScriptNode)return;');
  replace(
    'this.sendWavSource.onended=this.playWavAgain.bind(this)',
    'this.sendWavSource.onended=icpEvent=>{if(icpCurrent()&&this.sendWavSource===icpEvent.target)this.playWavAgain()}',
  );
  const resume = 'this.audioContext.resume().catch(o=>{this._pendingSuccessCb=null';
  replace(resume, 'this.audioContext.resume().catch(o=>{' + current + 'this._pendingSuccessCb=null');
  replace('close(){if(this.sendWavSource&&', 'close(){icpCaptureGuard.close(this);if(this.sendWavSource&&');

  // 流替换或挂断主动撤销旧监听。正在使用的设备自然结束时，仍执行旧的音频或视频静默保活分支。
  const bind = '_bindMediaTrackGuard(B){if(B)try{';
  replace(bind, bind + 'icpCaptureGuard.bind(this,B);');
  replace('B.addEventListener("removetrack",i=>{', 'icpCaptureGuard.listen(this,B,"removetrack",i=>{');
  replace('i.addEventListener("ended",()=>{i.kind===', 'icpCaptureGuard.listen(this,i,"ended",()=>{i.kind===');
  const stop = 'async stop(){var I;this.showTips(e.MESSAGES[this.lang].STOP_RECORDING';
  replace(stop, 'async stop(){var I;icpCaptureGuard.release(this);this.showTips(e.MESSAGES[this.lang].STOP_RECORDING');

  // 上行初始化原本并行加载 WASM 和设备。旁听现有 Promise，避免先到的设备在另一项等待或失败时失去归属。
  const loader = 'const R=FA(this,uA,Cg).call(this),a={video:B?';
  replace(loader, 'const icpSelected=icpCaptureGuard.select(this);' + loader);
  const acquire = 'const h=this._acquireMediaStream(a,B!==!1,I!==!1),';
  replace(acquire, acquire + 'icpCommit=icpCaptureGuard.prepare(this,icpSelected,R,h),');
  const loaded = '[H,K]=await Promise.all([R,h]);';
  const unavailable = 'return this.handleError("LOADING_WASM_FAILED"),!1;';
  replace(
    loaded + 'if(!this.wasmInstance)' + unavailable,
    loaded + 'if(!icpCommit(!!this.wasmInstance)){if(!icpSelected())return false;' + unavailable + '}',
  );
  const failed =
    'catch(h){return this.handleMediaError(h),console.log("[init_debug] VideoCapture.init() end, get exception';
  replace(failed, failed.replace('catch(h){', 'catch(h){if(!icpSelected())return false;'));
  // 兼容原设备不可用时按视频、音频分别重试的顺序。仅当已经挂断或被取代时不再申请下一项设备。
  const permission = 'async _acquireMediaStream(B,I,i){const o=D=>navigator.mediaDevices.getUserMedia(D);';
  replace(
    permission,
    'async _acquireMediaStream(B,I,i){const icpSelected=icpCaptureGuard.selection(this);const o=D=>icpSelected()?navigator.mediaDevices.getUserMedia(D):Promise.resolve(new MediaStream);',
  );

  // 枚举结束前先核对代次，避免挂断后再请求硬件。已发出的设备请求无法撤销，只回收其迟到的独占轨道。
  const switching = 'async switchMicrophone(B){var I,i,o,D,w;try{';
  replace(switching, switching + 'const icpSelected=icpCaptureGuard.select(this);');
  replace(
    'if(!(await navigator.mediaDevices.enumerateDevices()).filter(a=>a.kind==="audioinput")',
    'const icpDevices=await navigator.mediaDevices.enumerateDevices();if(!icpSelected())return false;if(!icpDevices.filter(a=>a.kind==="audioinput")',
  );
  const stopOld =
    'if(this.mediaStream&&(this.mediaStream.getTracks().forEach(a=>a.stop()),this.mediaStream=null),this.recorder)';
  replace(stopOld, 'icpCaptureGuard.unbindStream(this);' + stopOld);
  replace(
    'return this.mediaStream=await navigator.mediaDevices.getUserMedia(R),this._bindMediaTrackGuard(this.mediaStream)',
    'const icpNext=await navigator.mediaDevices.getUserMedia(R);if(!icpCaptureGuard.accept(this,icpSelected,icpNext))return false;return this.mediaStream=icpNext,this._bindMediaTrackGuard(this.mediaStream)',
  );

  // 旧代码对暂未就绪的轨道等待 300 ms。定时器照常完成，只有旧的启动请求不能再创建录音器。
  const startInput = 'async processAudioStream(){var B,I,i,o;try{';
  replace(startInput, startInput + 'const icpInput=icpCaptureGuard.input(this);');
  const wait = 'await new Promise(R=>setTimeout(R,300)));const w=D.getSettings();';
  replace(wait, 'await new Promise(R=>setTimeout(R,300)));if(!icpInput())return;const w=D.getSettings();');
  // 旧录音器交给外层的处理函数也可能已被取走。必须在它写入调试录音和分包前识别旧代。
  const processAudio = 'onProcess:(R,a,h,H,K)=>{try{const J=R[0];';
  replace(processAudio, 'onProcess:(R,a,h,H,K)=>{if(!icpInput())return;try{const J=R[0];');
  return withSilentCapture(script);
}
