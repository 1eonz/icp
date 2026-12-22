/** 专用线程自愈与多线程加载协调。暂存按字节受限，旧代回调不得重启已取消的解码器。 */
// 第一阶段交付的专用线程使用单线程 WASM，不会额外创建线程池。普通初始化失败和连续送包失败仍可触发恢复。
// 下述兼容分支仅适用于创建 em-pthread 子线程的多线程胶水。子线程加载 worker/wasm/sdk.js 时可能失败
// （由浏览器和部署环境决定），浏览器只在 Worker 对象上派发一个不带任何信息的 error 事件。失败有两种表现：
//   A) 慢失败(创建后约 1 秒)：此时胶水层(sdk.js)已给线程池 worker 挂上 onerror -> 抛出 -> 进入 self.onerror
//   B) 快失败(创建后几十毫秒)：胶水层还没挂 onerror(要等主 wasm 实例化完成才挂) -> 错误事件丢失 ->
//      胶水层的 Promise.all 永远等不到 loaded -> wasm 加载永久挂住，没有任何报错
// 原行为：A 直接关闭解码 worker（画面永久黑屏），B 永久挂住。
// 现行为：A 走 self.onerror，B 由下面的 Worker 包装直接捕获加载失败事件，二者都复位解码器：
//   保存配置 -> CMD_STOP 清理 -> INIT_WORKER_VIDEO_DECODER 重新初始化；wasm 加载超时(8s)只兜未知的挂住。
// 另有一种 C) 脚本加载卡住（不成功也不报错）：解码线程没启动，wasm 主线程在送第一个完整帧时等它而卡死，
// 之后本 worker 内任何定时器和消息都不再执行，无法自愈。现行为：线程没全部 loaded 之前先暂存 RTP 包不送解码，
// 超过 4s 仍未 loaded 则在主线程还没卡死时走恢复（见下方 pthreadHoldTimeout）。
// 正常播放路径不经过恢复逻辑。连续故障最多在本线程内恢复 3 次，再失败则先发 133 和旧退出通知再关闭。
// 页端仅对当前连接额外尝试一次替换，不能把新线程的预算计入旧线程。
// 例外是 C 的 4s 超时：次数用尽后继续等线程加载（暂存有上限），不放行也不关闭 worker。
// 解码器稳定运行（距上次恢复超过 60s）后再出故障，重新计数。
const WORKER_ERROR_RECOVER_MAX = 3;
const WORKER_INIT_WASM_TIMEOUT_MS = 8000;
const RECOVER_COUNT_RESET_INTERVAL_MS = 60000;
const PTHREAD_LOAD_WAIT_MS = 4000; // 线程池 worker 脚本加载等待上限（实测正常 50~150ms 内全部 loaded）
const RTP_PUSH_ERR_MAX = 100; // 连续 push RTP 失败达到该次数即触发恢复（成功一次清零）
let g_workerErrorRecoverCount = 0; // 已执行的恢复次数
let g_rtpPushErrCount = 0; // 连续 push RTP 失败计数（成功一次清零）
let g_workerErrorRecoverPending = false; // 恢复中（新一轮初始化尚未就绪）
let g_initGeneration = 0; // 初始化代数：每次停止或自愈 +1，用于识别被取代的加载和上一代 worker 的迟到事件
let g_lastRecoverAtMs = 0; // 上一次恢复的起始时刻，用于判断之后是否稳定运行
let g_pthreadLoadErrorTimer = null;
// 本次初始化创建的线程池 worker 记录（{ gen, loaded, worker }），loaded 后仍保留，恢复时统一终止；本路停止时清空
const g_ptWorkers = [];
// 等待线程 loaded 期间暂存的 RTP 包。等待期间码流不会停，超过上限丢最旧的包
const PTHREAD_HOLD_MAX_BYTES = 4 * 1024 * 1024;
let g_ptHoldBuf = [];
let g_ptHoldBytes = 0;
let g_ptHoldTimer = null;
let g_ptHoldStartT = 0;

// 包装 Worker 构造函数：创建行为不变，只多挂 error / message 监听。
//   error：兜住胶水层挂 onerror 之前发生的加载失败（见 B）
//   message：记录线程池 worker 是否 loaded（见 C）
// 解码 worker 内只有 wasm 胶水层会 new Worker。
try {
  const NativeWorker = self.Worker;
  self.Worker = new Proxy(NativeWorker, {
    /** 仅在本路 Worker 中登记由 WASM 创建的子线程，供初始化保护和退出时统一回收。 */
    construct(target, args, newTarget) {
      const w = new target(...args);
      const bornGen = g_initGeneration; // 记录创建时所属的初始化代数
      const ptRec = { gen: bornGen, loaded: false, worker: w };
      g_ptWorkers.push(ptRec);
      w.addEventListener('message', (e) => {
        const d = e.data;
        if (!d || d.cmd !== 'loaded') {
          return;
        } // 胶水层加载完 wasm 后回给主线程的消息
        if (bornGen !== g_initGeneration) return;
        ptRec.loaded = true;
        pthreadOnWorkerLoaded();
      });
      w.addEventListener('error', (e) => {
        // 脚本加载失败是纯 error 事件（无 message），运行时异常是带 message 的 ErrorEvent
        console.error(
          '[' + getCurrentDate() + '][W.Decoder] pthread worker error, cid:',
          g_cid,
          ', gen:',
          bornGen,
          ', message:',
          e.message,
          ', source:',
          e.filename + ':' + e.lineno + ':' + e.colno,
        );
        // 仅处理初始化阶段的失败；解码器就绪后的错误由胶水层抛出 -> self.onerror 处理。
        // 上一代 worker 的 error 事件可能晚于新一代初始化才到达，按代数排除
        if (!g_rtpDecoderIsInit && bornGen === g_initGeneration) {
          // 同一批失败会连发多个事件，延迟一点再处理，只触发一次；期间又来新事件则重新计时
          clearTimeout(g_pthreadLoadErrorTimer);
          g_pthreadLoadErrorTimer = setTimeout(() => {
            g_pthreadLoadErrorTimer = null;
            // 已就绪 / 期间已开始新一轮初始化 / 本路已被上层停止：都不处理
            if (g_rtpDecoderIsInit || bornGen !== g_initGeneration || !mspPlayConfig) {
              return;
            }
            g_workerErrorRecoverPending = false; // 上一次恢复的初始化已确定失败
            startWorkerRecovery('pthread worker load failed');
          }, 200);
        }
      });
      return w;
    },
  });
} catch (proxyErr) {
  console.warn('[' + getCurrentDate() + '][W.Decoder] install Worker proxy failed:', proxyErr && proxyErr.message);
}

// ===== 线程池 worker 脚本加载卡住（上面 C）的保护 =====
// 当前初始化代数里还没 loaded 的线程池 worker 数
function pthreadPendingCount() {
  let n = 0;
  for (let i = 0; i < g_ptWorkers.length; i++) {
    if (!g_ptWorkers[i].loaded && g_ptWorkers[i].gen === g_initGeneration) {
      n++;
    }
  }
  return n;
}

// 清空暂存和等待定时器，并丢弃未 loaded 的线程记录。本路停止 / 恢复流程清理（CMD_STOP）时调用
function pthreadResetHold() {
  if (null !== g_ptHoldTimer) {
    clearTimeout(g_ptHoldTimer);
    g_ptHoldTimer = null;
  }
  g_ptHoldBuf = [];
  g_ptHoldBytes = 0;
  g_ptWorkers.length = 0;
}

// 仅实际等待旧线程池时分配包装，不能在重放时把等待过的首片当成新到达。
function pthreadHoldPacket(data, receivedAtMs) {
  g_ptHoldBuf.push({ data, receivedAtMs });
  g_ptHoldBytes += data.byteLength;
  // 小包除字节上限外还按条数限量，避免长时间等候时积累大量数组和封装对象。
  while (g_ptHoldBytes > PTHREAD_HOLD_MAX_BYTES || g_ptHoldBuf.length > 4096) {
    g_ptHoldBytes -= g_ptHoldBuf.shift().data.byteLength;
  }
}

// 暂存一个包，并在还没开始计时的情况下启动等待超时。收到 RTP 时和排队包真正送入 wasm 前都会调用
function pthreadReholdPacket(data, receivedAtMs) {
  pthreadHoldPacket(data, receivedAtMs);
  if (null === g_ptHoldTimer) {
    g_ptHoldStartT = Date.now();
    g_ptHoldTimer = setTimeout(pthreadHoldTimeout, PTHREAD_LOAD_WAIT_MS);
    console.warn(
      '[' + getCurrentDate() + '][W.Decoder] pthread workers not loaded yet, hold rtp packets. pending:',
      pthreadPendingCount(),
      ', cid:',
      g_cid,
    );
  }
}

// 终止一组线程池 worker。它们不会自行退出，不终止的话每次恢复都会遗留一批线程和它们持有的 wasm 内存，
// 直到本路关闭。恢复流程在 CMD_STOP 清理完旧实例之后调用（顺序不能反：清理要在实例的线程还完整时做）
function pthreadTerminateAll(list) {
  for (let i = 0; i < list.length; i++) {
    try {
      list[i].worker.terminate();
    } catch (e) {
      /* 已退出的 worker 忽略 */
    }
  }
}

// 把暂存的包按原顺序送入解码
function pthreadFlushHold() {
  const held = g_ptHoldBuf;
  g_ptHoldBuf = [];
  g_ptHoldBytes = 0;
  for (let i = 0; i < held.length; i++) {
    if (pthreadPendingCount() > 0) {
      // 送入过程中 wasm 又新建了线程：剩下的继续暂存
      g_ptHoldBuf = held.slice(i);
      g_ptHoldBytes = 0;
      for (let j = i; j < held.length; j++) {
        g_ptHoldBytes += held[j].data.byteLength;
      }
      g_ptHoldStartT = Date.now();
      g_ptHoldTimer = setTimeout(pthreadHoldTimeout, PTHREAD_LOAD_WAIT_MS);
      return;
    }
    if (!workerPort) return;
    receiveDecoderPacket(held[i].data, held[i].receivedAtMs);
  }
}

// 等待超时：线程脚本一直没加载出来。此时主线程还没送帧、没有卡死，可以直接走恢复
function pthreadHoldTimeout() {
  g_ptHoldTimer = null;
  const pending = pthreadPendingCount();
  if (pending <= 0) {
    return;
  }
  if (g_workerErrorRecoverCount >= WORKER_ERROR_RECOVER_MAX) {
    // 恢复次数已用完：不再重新初始化，也不关闭 worker，继续等线程加载（线程晚到时画面可恢复）。
    // 不能在这里强制放行：线程没启动时送帧会让 wasm 主线程卡死（见 C）。暂存有上限，不会无限增长
    console.warn(
      '[' +
        getCurrentDate() +
        '][W.Decoder] pthread worker load stalled: ' +
        pending +
        ' not loaded after ' +
        (Date.now() - g_ptHoldStartT) +
        'ms, recover count used up, keep waiting. held:',
      g_ptHoldBuf.length,
      ', bytes:',
      g_ptHoldBytes,
      ', cid:',
      g_cid,
    );
    return;
  }
  console.warn(
    '[' +
      getCurrentDate() +
      '][W.Decoder] pthread worker load stalled: ' +
      pending +
      ' not loaded after ' +
      (Date.now() - g_ptHoldStartT) +
      'ms, held:',
    g_ptHoldBuf.length,
    ', cid:',
    g_cid,
  );
  g_workerErrorRecoverPending = false; // 上一次恢复的初始化已确定失败
  startWorkerRecovery('pthread worker load stalled');
}

// 每个线程池 worker loaded 后调用：全部 loaded 时把暂存的包送入解码
function pthreadOnWorkerLoaded() {
  if (pthreadPendingCount() > 0) {
    return;
  }
  // 恢复次数用尽后继续等待期间没有定时器，此时有暂存包也要送出
  if (null !== g_ptHoldTimer) {
    clearTimeout(g_ptHoldTimer);
    g_ptHoldTimer = null;
  }
  if (g_ptHoldBuf.length > 0) {
    console.warn(
      '[' +
        getCurrentDate() +
        '][W.Decoder] all pthread workers loaded, flush ' +
        g_ptHoldBuf.length +
        ' held rtp packets, waited ' +
        (Date.now() - g_ptHoldStartT) +
        'ms, cid:',
      g_cid,
    );
  }
  pthreadFlushHold();
}

/** 用尽本线程预算时先撤销输入、计时器和原生句柄，再报告一次。保留旧字符串供已有诊断监听器识别。 */
async function finishFailedDecoder() {
  if (g_decoderRetiring) return;
  g_decoderRetiring = true;
  // 无语音、旧版端口或首次启动失败时仍可立即退出。只有当前连接收到过带时刻的声音才尝试交还在途包。
  if (workerPort && hasTimedAudio) {
    const reportFailure = await returnUndecodedAudio(workerPort);
    if (!reportFailure) return;
  } else {
    sendDataToRtpWorker({ type: ACTION_MSG_TYPE.DATA_TYPE.DECODER_RECOVERY_EXHAUSTED });
  }
  try {
    await shutdownDecoder({});
  } finally {
    try {
      self.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.DECODER_RECOVERY_EXHAUSTED, cid: g_cid });
      self.postMessage({ type: 'workerShutdownComplete', timestamp: Date.now() });
    } finally {
      self.close();
    }
  }
}

// 复位解码器：复用现有的 CMD_STOP / INIT 消息处理流程，不改动初始化逻辑本身。
// 注意 worker 里 self.postMessage 是发给主线程的，不是发给自己，所以直接调用自身的消息处理函数
// （两个 case 内部都有自己的 try/catch，不会产生未处理的 rejection）
function startWorkerRecovery(reason) {
  if (g_decoderRetiring) return;
  if (g_workerErrorRecoverPending) {
    // 同一次故障会连发多个 error 事件：恢复进行中只记录不计数
    console.warn(
      '[' + getCurrentDate() + '][W.Decoder] error during recovery, ignored. cid=',
      g_cid,
      ', reason=',
      reason,
    );
    return;
  }
  const savedConfig = mspPlayConfig;
  if (!savedConfig) {
    // 最终挂断已在入口拦截。尚未配置即发生不可恢复的内部错误也要让页面知晓。
    finishFailedDecoder();
    return;
  }
  // 距上一次恢复已超过 RECOVER_COUNT_RESET_INTERVAL_MS，说明中间解码器一直在稳定运行：这次是新故障，重新计数。
  // 恢复后的初始化若再次失败，间隔只有几秒，不会清零，所以连续失败仍受 3 次上限约束
  if (g_workerErrorRecoverCount > 0 && Date.now() - g_lastRecoverAtMs >= RECOVER_COUNT_RESET_INTERVAL_MS) {
    console.warn(
      '[' + getCurrentDate() + '][W.Decoder] recover count reset after stable running. cid=',
      g_cid,
      ', from:',
      g_workerErrorRecoverCount,
    );
    g_workerErrorRecoverCount = 0;
  }
  g_lastRecoverAtMs = Date.now();
  if (g_workerErrorRecoverCount >= WORKER_ERROR_RECOVER_MAX) {
    finishFailedDecoder();
    return;
  }
  g_workerErrorRecoverCount++;
  g_workerErrorRecoverPending = true;
  console.warn(
    '[' + getCurrentDate() + '][W.Decoder] worker error, try to recover decoder. cid=',
    g_cid,
    ', reason=',
    reason,
    ', attempt:',
    g_workerErrorRecoverCount + '/' + WORKER_ERROR_RECOVER_MAX,
  );
  // 复位在返回前同步撤下旧实例、递增代号并终止本代子线程。新配置仍按原顺序立即交回初始化入口。
  self.onmessage({ data: { type: ACTION_MSG_TYPE.DATA_TYPE.CMD_STOP } });
  self.onmessage({
    data: {
      type: ACTION_MSG_TYPE.DATA_TYPE.INIT_WORKER_VIDEO_DECODER,
      mspPlayConfig: savedConfig,
      cid: g_cid,
      debug: bDebugFlag,
    },
  });
  // 旧版可将 116/117 送到此线程。与解码共享本代加载器，迟到结果由代号和最新规格共同拦截。
  if (g_cameraConfig) {
    self.onmessage({ data: { type: ACTION_MSG_TYPE.DATA_TYPE.INIT_CAMERA_VIDEO_ENCODER, ...g_cameraConfig } });
  }
  // 自愈期间只在输入端暂存最近的短语音，恢复时按实际年龄过滤。视频不积压，无需 50 ms 轮询。
}

/**
 * WorkerGlobalScope.onerror 返回 true 代表本线程已接管，避免同一次错误再冒泡到页端触发额外重建。
 * 只记发生阶段和本路编号，不记录可能携带业务参数的异常原文、URL 与调用栈。
 */
self.onerror = function () {
  console.error('[W.Decoder] Worker error occurred, cid=', g_cid, 'generation=', g_initGeneration);
  startWorkerRecovery('worker error');
  return true;
};
