/**
 * 每路初始化入口。页端在端口握手后发 1 和 2，两条异步路径顺序不定。
 * 编解码共享当前代的模块和超时，不共享回调。降级与自愈只能接管仍属于当前代的结果。
 */
const workerCodec = icpDecoderLifecycle.createWorkerCodec(loadWasm, WORKER_INIT_WASM_TIMEOUT_MS);

/** 默认关闭底层三条输出，避免浏览器开发者工具保留每个音视频包的调用栈。 */
function quietCodec(instance) {
  for (const logType of [101, 102, 103]) instance._SetWasmLogFlag?.(logType, 0);
}

/**
 * 解码就绪 11 只在回调和档位全部安装后发出。WebCodecs 探测失败保留旧的解复用与音频链，
 * WASM 失败走原来的有限次恢复，不给未就绪线程发包。
 */
async function initializeDecoder(data) {
  if (g_rtpDecoderIsInit || mspPlayConfig || !data.mspPlayConfig) return;
  const generation = g_initGeneration;
  mspPlayConfig = data.mspPlayConfig;
  g_iDecodeType = mspPlayConfig.decodeMode == 0 ? 1 : 0;
  g_videoPtType = mspPlayConfig.videoPtType;
  g_systemType = mspPlayConfig.systemType;
  g_startDecodeType = null;
  g_cid = data.cid;
  g_yuvStatTime = performance.now();
  bDebugFlag = data.debug;
  g_workerVerboseLog = data.debug == true;
  if (mspPlayConfig.useWebcodecs) {
    try {
      await initWebCodecsDecoder();
    } catch (error) {
      if (generation !== g_initGeneration || g_decoderRetiring) return;
      // 此时还没有向 WASM 注册解析器，探测超时、拒绝、最终不支持及配置失败都可以直接在本线程解码。
      // 只修改线程的本地配置。页端已归还硬解名额，内部自愈也应保持该档，避免再次争用原生解码器。
      mspPlayConfig = { ...mspPlayConfig, decodeMode: 0, useWebcodecs: false };
      g_iDecodeType = 1;
      notifyDecodeTierChanged(2);
      console.warn('[W.Decoder] WebCodecs 初始化失败，本路使用 WASM', error?.name);
    }
  }
  if (generation !== g_initGeneration || g_decoderRetiring) return;
  const instance = await workerCodec.get();
  if (generation !== g_initGeneration || g_decoderRetiring) return;
  g_workerErrorRecoverPending = false;
  if (!instance || instance === 'WASM_LOAD_TIMEOUT') {
    startWorkerRecovery(instance ? 'wasm load timeout' : 'wasm load failed');
    return;
  }
  wasmInstance = instance;
  try {
    // C 回调表的签名和顺序对应原三类输出。WASM 参数 1 表示使用浏览器解码，和内部枚举相反。
    const video = instance.addFunction(handleYUVData, 'viiiiii');
    const audio = instance.addFunction(handleAudioData, 'viii');
    const demux = instance.addFunction(handleDemuxData, 'viiii');
    instance._InitDecoder(g_iDecodeType === 0 ? 1 : 0, video, audio, demux);
  } catch {
    startWorkerRecovery('decoder registration failed');
    return;
  }
  g_rtpDecoderIsInit = true;
  g_decodeTier = g_iDecodeType === 1 ? 2 : Number(g_startDecodeType === 'prefer-software');
  g_wasmFallbackRequested = false;
  g_degradeTriggered = false;
  resetDecodeHealthStats();
  startDegradeWatchdog();
  if (g_decodeTier === 1) {
    notifyDecodeTierChanged(1);
    degradeLog('[W.Decoder] WebCodecs 软件偏好，切换 WebGL 显示');
  }
  sendDataToRtpWorker({ type: ACTION_MSG_TYPE.DATA_TYPE.DECODE_WORKER_INIT_WASM_OVER, data: {} });
  quietCodec(instance);
  // 这段同步调用在处理下一条端口消息前完成，旧包先于新包。仍走相同的 RTP 和 pthread 检查。
  // 恢复用时超过 200 ms 时只补最近的包，禁止把几秒积压追加到正常点呼后。
  recoveringAudio.flush(performance.timeOrigin + performance.now(), receiveDecoderPacket);
}

/** 首次绑定可能早于摄像头给出宽高，此时等待正式消息。重复消息在 await 返回后还要复核一次。 */
async function initializeCamera(data) {
  if (g_cameraEncoderIsInit || !data.frameWidth || !data.frameHeight) return;
  const generation = g_initGeneration;
  const config = { frameWidth: data.frameWidth, frameHeight: data.frameHeight, encodeFrameRate: data.encodeFrameRate };
  g_cameraConfig = config;
  const instance = wasmInstance || (await workerCodec.get());
  if (
    generation !== g_initGeneration ||
    g_cameraConfig !== config ||
    g_decoderRetiring ||
    g_cameraEncoderIsInit ||
    !instance ||
    instance === 'WASM_LOAD_TIMEOUT'
  )
    return;
  quietCodec(instance);
  // 命令 2 可先于解码器初始化。先在本实例上准备回调和编码器，失败时保留再次下发规格的机会，
  // 不能让 116、117 在原生入口尚未就绪时拿到发送资格。
  const onPacket = instance.addFunction(handleSendRtpData, 'vii');
  if (!Number.isInteger(onPacket) || onPacket <= 0) throw new Error('摄像头回调登记失败');
  let committed = false;
  try {
    const status = instance._InitEncoder(onPacket, config.frameWidth, config.frameHeight, config.encodeFrameRate);
    // 与页端一样兼容不返回状态的旧包装。原生非零数值失败交给命令入口统一做脱敏记录。
    if (typeof status === 'number' && status !== 0) throw new Error('摄像头编码器初始化失败');
    if (generation !== g_initGeneration || g_cameraConfig !== config || g_decoderRetiring) return;
    g_encodeWasmInstance = instance;
    g_cameraEncoderIsInit = true;
    committed = true;
  } finally {
    // 只撤销本次未交接的函数表槽位。Worker 模块不调用页端的 RetireCameraEncoder。
    if (!committed) instance.removeFunction?.(onPacket);
  }
}
