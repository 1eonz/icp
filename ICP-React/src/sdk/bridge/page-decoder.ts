/**
 * .090 页端 WebCodecs 解码器的退出边界。构建时嵌入同一播放器模块，和解码 Worker 分开管理。
 * 每次新建播放器都有独立的包装对象，浏览器能力查询和解码出错后的恢复只能为存活的包装对象工作。
 */
interface PageVideoDecoder {
  decoder: VideoDecoder | null;
  isConfigured: boolean;
  keyFrameReceived: boolean;
}

/** 只记已退出的实例身份。它们可随页面释放，不用可能重复的 cid 判断是否仍在播放。 */
export function createPageDecoders() {
  const retired = new WeakSet<object>();

  /** 在能力查询恢复、解码器输出和错误恢复位置同步判断，过期画面仍由原 finally 负责关闭。 */
  function stopped(owner: object) {
    return retired.has(owner);
  }

  /**
   * 在任何 await 之前标记退出。即使正在等待 isConfigSupported、还没有原生对象也不能跳过。
   * 沿用先 flush 再 close，期间只操作当时取到的对象。父级 stop 为同步入口，不等待这里的 Promise，
   * 因此排空失败要就地处理并继续关闭，不能让拒绝中断后续释放或冒成页面未处理异常。
   */
  async function close(owner: PageVideoDecoder) {
    if (stopped(owner)) return;
    retired.add(owner);
    const decoder = owner.decoder;
    if (!decoder) return;
    try {
      if (decoder.state !== 'closed') await decoder.flush();
    } catch (error) {
      console.warn('停止页端解码时排空失败', error);
    } finally {
      try {
        if (decoder.state !== 'closed') decoder.close();
      } catch (error) {
        console.warn('关闭页端解码器失败', error);
      }
      if (owner.decoder === decoder) {
        owner.decoder = null;
        owner.isConfigured = false;
        owner.keyFrameReceived = false;
      }
    }
  }

  return { stopped, close };
}
