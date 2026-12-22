/**
 * 单连接的同步显示入口。112 使用解码器独占的 I420 三平面字节，115 使用移交给页面的 VideoFrame。
 * 两类消息分别回 130、131，序号原样带回产生该帧的 Worker；绝不按可复用的 cid 寻找回执目标。
 */

/** 档位通知先于软解帧到达。存量播放器原位切换，新增窗口在首帧再按本路档位选择通道。 */
function applyDecodeTier(link, sender, tier) {
  if (!link || link.closedByRelease || link.videoDecodeWorker !== sender || (tier !== 1 && tier !== 2)) return;
  const mode = tier === 2 ? 'gl-yuv' : 'gl-frame';
  // 132 的档位 2 代表 WASM 输出，原位降级没有触发换线程，也须归还该路硬件偏好名额。
  if (tier === 2) releaseDecodeAcceleration(link);
  link.__renderMode = mode;
  for (const player of link.videoPlayers || []) {
    try {
      switchPlayerRenderToGL(player, mode);
    } catch (error) {
      handlePlayerRenderError(player, error);
    }
  }
}

/** 画布仍存在时浏览器也可能静默丢弃绘制。缺少状态查询的旧浏览器沿用原绘制行为。 */
function canDrawCanvas2D(player) {
  return !!player.canvasCtx && !player.canvasCtx.isContextLost?.();
}

/** 旧接口允许用户提供独立的绘制方法。仅内建画布需要切换 GL；纯函数消费者沿用原始数据。 */
function drawWindow(link, player, packet, frame) {
  const item = _mediaWssMap.get(player.rtpCID);
  if (item && (!item.connect || item.connect === link || item.player === player)) {
    item.width = frame ? frame.displayWidth : packet.width;
    item.height = frame ? frame.displayHeight : packet.height;
  }
  if (frame) {
    if (
      player.canvas &&
      link.__renderMode === 'gl-frame' &&
      !switchPlayerRenderToGL(player, 'gl-frame') &&
      !canDrawCanvas2D(player)
    )
      return false;
    if (player.canvasCtx && !canDrawCanvas2D(player)) return false;
    // false 表示只借用，不为每个窗口复制句柄。分发层在最后一个同步读者返回后统一关闭。
    player.handleFrame(frame, false);
    return !player.stopStatus && (!player.canvas || canDrawCanvas2D(player) || isPlayerGLUsable(player));
  }
  if (player.canvas && !switchPlayerRenderToGL(player, 'gl-yuv') && !canDrawCanvas2D(player)) return false;
  player.handleYUVData(packet.data, packet.size, packet.pts, packet.width, packet.height, 0, 1);
  // 取得 2D 上下文本身不保证浏览器接受 I420，要等播放器完成本张绘制。
  return (
    !player.stopStatus &&
    (!player.canvas || isPlayerGLUsable(player) || !!(player.canvasCtx && player.__planarFrameDrawn))
  );
}

/** 统计取单调时钟，仅每百帧输出一次。首窗回调即便同步挂断，也只更新原连接的本地统计。 */
function noteRenderTime(link, startedMs, pageId) {
  link.renderTimeTotal += performance.now() - startedMs;
  if (link.renderCountTotal < 100) return;
  cloudICP.util.log(pageId, {
    logLevel: 'info',
    logMsg:
      '[Efficiency_Statistics][video.render] cid: ' +
      link.cid +
      ' , afterDecode render one pic use time:' +
      link.renderTimeTotal / link.renderCountTotal +
      'ms',
  });
  link.renderTimeTotal = 0;
  link.renderCountTotal = 0;
}

/**
 * 页面消息回调传入捕获的连接及事件。失效输入、旧端口在途消息、无读者和绘制抛错都走同一个归还出口。
 * 只在多读者时快照列表，逐项重验仍在列表；同步增删不能跳过幸存者，也不能让新窗口收到加入前的帧。
 */
function deliverDecodedFrame(link, event, pageId) {
  const packet = event.data;
  const sender = event.target;
  const native = packet.type === ACTION_MSG_TYPE.DATA_TYPE.DEMUX_DATA;
  const frame = native ? packet.frameDecData : null;
  let drawing = false;
  try {
    if (!link || link.closedByRelease || sender !== link.videoDecodeWorker) return;
    if (native ? typeof frame?.close !== 'function' : !packet.data) return;
    const first = native ? 'firstDemuxdata' : 'firstYuvdata';
    if (sender[first]) {
      sender[first] = false;
      cloudICP.util.log(pageId, {
        logLevel: 'info',
        logMsg: native ? 'webcodecs over, render pic now.' : 'decode over, render pic now.',
      });
    }
    const players = link.videoPlayers;
    if (!players?.length || link.renderingFlag) return;
    const startedMs = performance.now();
    link.renderStartTime = startedMs;
    link.renderCountTotal++;
    link.renderingFlag = drawing = true;
    link.bitmap = packet;
    const readers = players.length === 1 ? players : players.slice();
    const count = readers.length;
    let drawn = false;
    for (let i = 0; i < count; i++) {
      const player = readers[i];
      if (!player || player.stopStatus || (readers !== players && !link.videoPlayers?.includes(player))) continue;
      try {
        if (drawWindow(link, player, packet, frame)) drawn = true;
      } catch (error) {
        // 延续组合基线的单窗错误处理。异常只写一次诊断，GL 丢失时另行恢复，不阻止同批其余读者。
        handlePlayerRenderError(player, error);
      }
    }
    // 收到数据并不代表出图。没有读者、GL 恢复中或所有窗口都抛错时继续等待，finally 仍须回 ACK。
    if (drawn && !link.closedByRelease && link.videoDecodeWorker === sender) link.mediaRebuildProbe?.firstFrame();
    noteRenderTime(link, startedMs, pageId);
  } finally {
    if (drawing) {
      link.bitmap = null;
      link.renderingFlag = false;
      if (link.closedByRelease) link.videoPlayers = [];
    }
    try {
      frame?.close?.();
    } catch {
      // 外部渲染器可能提前撤销原生句柄。即便浏览器拒绝 close 也不能吞掉确认。
    }
    try {
      if (native) sender?.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.DEMUX_DATA_ACK, seq: packet.seq });
      else sender?.postMessage({ type: ACTION_MSG_TYPE.DATA_TYPE.YUV_DATA_ACK, seq: packet.seq });
    } catch (error) {
      cloudICP.util.log(pageId, { logLevel: 'warn', logMsg: 'ack frame consumed failed: ' + error?.message });
    }
  }
}
