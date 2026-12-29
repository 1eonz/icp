/**
 * .090 多窗口免插件的可选实验。原 3003 / 3006 在等 DOM、采集与解码探测时先创建两个 Worker，
 * 完成后才登记播放器。若原本地释放入口先被调用，会因为没有登记而直接返回。
 * 完整组合标记可撤销的异步等待，主动挂断不必等采集授权或解码探测返回。已开始构造播放器时仍先完成登记。
 * 保存每次建链的对象身份，成功登记后走原本地清理，失败或取消时仅回收未登记的专用资源。不会调用 video.release，
 * 不发送第二次信令，不替换旧脚本、播放器、Worker、浏览器原型，也不接管别的标签。
 */
type Cid = string | number;
interface MediaParams {
  cid: Cid;
  rsp?: string | number;
}
interface Link {
  readyState?: number;
  closedByRelease?: boolean;
  /** 仅在建链已取消，且尚未投递编解码初始化时标记。组合候选跳过启动并直接回收闲置解码线程。 */
  skipDecoderStart?: boolean;
  /** 由组合候选或隔离测试在异步边界调用，原运行文件不识别此属性。 */
  checkOpening?: (capture?: Capture | null, phase?: 'wait' | 'commit', preview?: Preview) => boolean;
  onclose?: (event: unknown) => void;
  onerror?: (event: unknown) => void;
}
type Capture = { stop: () => unknown };
// 只有本次 SDK 新建的本地预览才能在未登记挂断时撤下。记录节点本身，不通过 id 重新查找。
type Preview = { parent: Element; node: Element };
type CreatePlayer = (connection: Link, data: MediaParams, config: unknown) => Promise<unknown>;
interface LocalMedia {
  buildWebsocketCon: (params: MediaParams, type: string, create: CreatePlayer) => Link | undefined;
  closeMspPlayerAndDom: (cid: Cid) => void;
}
interface Opening {
  requested: boolean;
  retired?: boolean;
  connection?: Link;
  capture?: Capture;
  registered?: boolean;
  expiry?: number;
  deferred?: number;
  /** 仅用于显式接入的语音连接。先挂断时可以取消尚未登记的上行，不改变视频等待策略。 */
  voice?: boolean;
  /** 仅完整视频组合显式声明。进入播放器构造后取消权限交还原有的登记与挂断流程。 */
  videoWaiting?: boolean;
  preview?: Preview;
}

/** 只有 .090 多窗口采集组合提供此判断。1006 本端只建采集，即使返回 null 也属合法接通。 */
export type VoiceRegistration = (cid: Cid, link: Link, capture: Capture | undefined) => boolean;

/**
 * 只对当前页面私有的 noplugin 实例安装。独立候选显式传入适配对象、原释放函数及撤销回调，
 * 浏览器实验省略时从当前 SDK 读取。回收前先让适配层解除本实例的缓存，允许往返缓存恢复后重新建链。
 * 返回撤销函数。原样调用不相关方法，保留原 this、同步返回和异步结果。原页不主动开启实验。
 */
export function installOpeningRelease(
  instance?: LocalMedia,
  releaseConnection?: (link: Link) => void,
  onDispose?: () => void,
  registeredVoice?: VoiceRegistration,
) {
  const host = window as unknown as {
    cloudICP?: { dispatch?: { noplugin?: LocalMedia } };
    releaseMediaSdkServerWs?: (connection: Link) => void;
  };
  const runtime = instance ?? host.cloudICP?.dispatch?.noplugin;
  if (!runtime || typeof runtime.buildWebsocketCon !== 'function' || typeof runtime.closeMspPlayerAndDom !== 'function')
    throw new Error('当前 SDK 未提供已核对的本地媒体入口');
  const build = runtime.buildWebsocketCon;
  const close = runtime.closeMspPlayerAndDom;
  const opening = new Map<Cid, Opening>();

  /** 代次比较使用记录本身。旧异步结果即使迟到，也没有权限删除或结束同号新连接。 */
  function forget(cid: Cid, entry: Opening) {
    window.clearTimeout(entry.expiry);
    window.clearTimeout(entry.deferred);
    if (opening.get(cid) === entry) opening.delete(cid);
  }

  /**
   * 取消开通或收回迟到设备时立即停止原实例。公开 stop 的同步异常仍走原 finally，
   * 异步拒绝只作脱敏记录，不延后释放线程。保留在安装函数内以兼容浏览器单独执行此函数。
   */
  function stopPendingCapture(capture?: Capture | null) {
    const stopped = capture?.stop();
    if (stopped == null) return;
    // 宿主可能重写 console.warn。单独接住日志异常，避免停止失败又产生未处理的拒绝。
    void Promise.resolve(stopped)
      .catch(() => console.warn('[ICP][capture] 取消开通时异步停止失败'))
      .catch(() => undefined);
  }

  /** 只回收本次尚未登记的连接。此时按 cid 调原 close 会漏掉本路，甚至误关已复用号码的新路。 */
  function cancel(cid: Cid, entry: Opening) {
    if (opening.get(cid) !== entry) return;
    forget(cid, entry);
    const link = entry.connection;
    if (!link) return;
    if (entry.registered && link.readyState === 1 && !link.closedByRelease) {
      close.call(runtime, cid);
      return;
    }
    // 正常登记后的主动关闭也会同步调用 onclose。只有未登记的取消才提前屏蔽旧事件。
    entry.retired = true;
    // 3003/3006 的外层在处理器返回播放器后才发 1 和 2。换页、同号覆盖、初始化失败都可能早于这一步。
    // 这时 RTP 线程仍需清理网络和计时器，空闲解码线程无需创建停止确认端口。
    if (!entry.registered) link.skipDecoderStart = true;
    link.readyState = 0;
    // 先摘下本代预览，避免 stop 中同步重开时 createDom 复用待删除的旧节点。
    // 上级借给 SDK 的节点没有登记。上级已经挪到别处的预览也不能再删除。
    const preview = entry.preview;
    entry.preview = undefined;
    const capture = entry.capture;
    entry.capture = undefined;
    try {
      if (preview && preview.node.parentNode === preview.parent) preview.node.remove();
    } finally {
      try {
        stopPendingCapture(capture);
      } finally {
        // 原工具函数只结束这两个专用 Worker 和消息端口，不走异常断线的重拨分支。
        if (!link.closedByRelease) {
          if (releaseConnection) releaseConnection(link);
          else host.releaseMediaSdkServerWs?.(link);
        }
      }
    }
  }

  /** 原脚本按 Map 的严格键值登记，绝不把数字 cid、字符串 cid 合并或反向猜测设备。 */
  const request: LocalMedia['closeMspPlayerAndDom'] = function (this: LocalMedia, cid) {
    const pending = opening.get(cid);
    if (!pending) return close.call(this, cid);
    if (pending.requested) return;
    pending.requested = true;
    // 1006 本端等待录音权限时还未入表，但已经收到连接打开事件。直接回收该代可避免设备迟到后开麦。
    // 2003/2007 则先入表、后异步开麦，保留原外层登记和挂断顺序。
    // 3003/3006 在特定 await 期间尚未登记。取消只针对当前连接，迟到结果须在创建或启动前再核对。
    if (!pending.registered && (pending.videoWaiting || (pending.voice && pending.capture))) {
      cancel(cid, pending);
      return;
    }
    // 未到可确认的等待点、其它旧处理器以及构造中的播放器仍使用原 60 秒兜底。重复点击不续期。
    pending.expiry = window.setTimeout(() => cancel(cid, pending), 60000);
  };

  const connect: LocalMedia['buildWebsocketCon'] = function (this: LocalMedia, params, type, create) {
    const cid = params?.cid;
    const voice = !!registeredVoice && type === 'audio' && ['1006', '2003', '2007'].includes(String(params?.rsp));
    const video = type === 'audioAndVideo' && ['3003', '3006'].includes(String(params?.rsp));
    if ((!video && !voice) || cid == null || typeof create !== 'function')
      return build.call(this, params, type, create);
    const old = opening.get(cid);
    if (old) cancel(cid, old);
    const entry: Opening = { requested: false, voice };
    opening.set(cid, entry);
    const observe: CreatePlayer = function (this: unknown, connection, data, config) {
      // 原 SDK 重建媒体时可能复用上次保存的处理器。上一代包装只透传，不能接管重建后的资源。
      if (entry.connection && entry.connection !== connection) return create.call(this, connection, data, config);
      // 建链刚返回即同号重开时，旧 Worker 的打开消息可能还没处理。返回原失败值，禁止再次采集。
      if (opening.get(cid) !== entry || entry.retired) return Promise.resolve(null);
      entry.connection = connection;
      connection.checkOpening = (capture, phase, preview) => {
        if (opening.get(cid) !== entry) {
          // init 可能在 stop 之后才获得设备或创建资源。仅当初始化确实返回时，再收回本代的采集器。
          stopPendingCapture(capture);
          return false;
        }
        // 组呼授权期间换权时，旧采集由原处理器接回并立即停止。显式 null 才移交，普通复查不改变归属。
        if (voice && capture === null) entry.capture = undefined;
        else if (capture) entry.capture = capture;
        // 保留原入口没有标明阶段时的延后释放语义。语音处理器不会收到视频等待点。
        if (video && phase) entry.videoWaiting = phase === 'wait';
        if (video && preview) entry.preview = preview;
        if (entry.requested && (entry.videoWaiting || (voice && capture))) {
          cancel(cid, entry);
          return false;
        }
        if (!entry.retired && connection.readyState === 1 && !connection.closedByRelease) return true;
        // 原 onclose 可在等待采集或解码探测时先执行。迟到的初始化不能再向 map 写入死连接。
        cancel(cid, entry);
        return false;
      };
      let result: Promise<unknown>;
      try {
        result = create.call(this, connection, data, config);
      } catch (error) {
        delete connection.checkOpening;
        cancel(cid, entry);
        throw error;
      }
      // 旁路监听，不改变原 await 的结果或先后。原处理器 resolve 后，外层还要保存线程并 mount。
      // 下一事件循环才执行本地释放，避免在 SDK 继续访问已清空的连接时发生异常。
      result.then(
        (player) => {
          delete connection.checkOpening;
          if (opening.get(cid) !== entry) return;
          // 只保留本代已登记的 1006 讲话人或明确放权的空闲组呼。点呼仍必须返回下行实例。
          const captureOnly =
            voice &&
            String(params.rsp) === '1006' &&
            player === null &&
            registeredVoice?.(cid, connection, entry.capture);
          if (!player && !captureOnly) {
            // 3003/3006 返回 null 表示建链失败。原外层只清 Worker，尚未登记的采集器也必须交还。
            cancel(cid, entry);
            return;
          }
          entry.registered = true;
          // 登记后由播放器的正常视图清理接管预览。等待记录不能再持有 DOM 或参与这次停止。
          entry.videoWaiting = false;
          entry.preview = undefined;
          // 原处理器的外层 await 尚未返回，Worker 的初始化命令还没发出。保留登记与挂断顺序，
          // 让已经请求关闭的这一路避免先冷启动 WASM 再立即终止，正常通话不写入此属性。
          if (entry.requested) connection.skipDecoderStart = true;
          entry.capture = undefined;
          entry.deferred = window.setTimeout(() => {
            if (opening.get(cid) !== entry) return;
            forget(cid, entry);
            if (!entry.requested || connection.readyState !== 1 || connection.closedByRelease) return;
            close.call(runtime, cid);
          }, 0);
        },
        () => {
          delete connection.checkOpening;
          cancel(cid, entry);
        },
      );
      return result;
    };
    try {
      const connection = build.call(this, params, type, observe);
      if (!connection) forget(cid, entry);
      else {
        entry.connection = connection;
        // 重建使用原处理器，避免连续断链时层层包裹。旧入口的拼写沿用 .090。
        const saved = connection as Link & { hanndleData?: CreatePlayer };
        if (saved.hanndleData === observe) saved.hanndleData = create;
        // 原 error 和 close 都会按 cid 查表并释放资源。旧连接已回收后，迟到事件不能触碰同号新路。
        const failed = connection.onerror;
        if (failed) {
          connection.onerror = function (event) {
            if (!entry.retired) return failed.call(this, event);
          };
        }
        const disconnected = connection.onclose;
        if (disconnected) {
          // 先让原 SDK 决定异常重连与通知。若创建仍在等待，补收原 map 查不到的半初始化采集器。
          connection.onclose = function (event) {
            if (entry.retired) return;
            entry.retired = true;
            // 旧 onclose 在尚未入表时就会同步调用 releaseMediaSdkServerWs(this)，不能等 finally 才标记。
            // 已登记分支可能仍在初始化 WebCodecs 或 WASM，必须保留专用确认端口和超时回收。
            if (!entry.registered) connection.skipDecoderStart = true;
            try {
              return disconnected.call(this, event);
            } finally {
              if (!entry.registered) cancel(cid, entry);
            }
          };
        }
      }
      return connection;
    } catch (error) {
      cancel(cid, entry);
      throw error;
    }
  };
  runtime.buildWebsocketCon = connect;
  runtime.closeMspPlayerAndDom = request;
  /** 文档退出时只收回正在建立的本地专用资源。逐路尝试后再抛出首个异常，保留原调用方的失败信号。 */
  const uninstall = () => {
    window.removeEventListener('pagehide', uninstall);
    // 先卸下本实验安装的入口，避免 stop 回调重入时又把新连接加入待清理表。保留其他调用方后来安装的入口。
    if (runtime.buildWebsocketCon === connect) runtime.buildWebsocketCon = build;
    if (runtime.closeMspPlayerAndDom === request) runtime.closeMspPlayerAndDom = close;
    onDispose?.();
    let failure: { error: unknown } | undefined;
    for (const [cid, entry] of opening) {
      try {
        cancel(cid, entry);
      } catch (error) {
        // cancel 已先移除本代记录并在 finally 中尝试回收线程。不能因一路停止失败，跳过后面的会议或电话。
        failure ??= { error };
      }
    }
    if (failure) throw failure.error;
  };
  window.addEventListener('pagehide', uninstall, { once: true });
  return uninstall;
}
