/**
 * 多窗口 .090 的页面 112 消费。每路只有一个待绘位置，保存解码线程转来的紧凑 I420 字节。
 * 该模块在原定时绘制边界内工作，原 WebGL、2D 绘制和统计由构建器传入，不改变 RTP 或页端通知。
 */
interface YuvLink {
  bitmap: object | null;
  renderingFlag: boolean;
  closedByRelease?: boolean;
  cancelPendingYuv?: () => void;
}

/**
 * 原页端通过忙碌检查并登记 bitmap 后调用。acknowledge 绑定发送端与原序号，只投递一次 130。
 * 释放时取消尚未启动的任务，立即撤销像素引用。已进入绘制则由同步调用栈在最后一位读者返回时清理。
 * 仅使用参数和原生时钟，便于作为独立函数装配到旧经典脚本。
 */
export function queueYuvDraw(link: YuvLink, draw: (owner: YuvLink) => void, acknowledge: () => void) {
  const packet = link.bitmap;
  let timer: number | undefined;
  let finished = false;

  /** 停止和正常绘制共享收尾。只操作自己的待绘位置，旧任务不能擦掉下一帧或重复回传确认。 */
  function finish() {
    if (finished) return;
    finished = true;
    if (link.cancelPendingYuv === cancel) delete link.cancelPendingYuv;
    if (link.bitmap === packet) {
      link.bitmap = null;
      link.renderingFlag = false;
    }
    acknowledge();
  }

  /** 在原 101 停止消息前交还这次 112 的消费权，后台标签的计时器可能很久都不会被唤醒。 */
  function cancel() {
    if (finished || link.cancelPendingYuv !== cancel) return;
    window.clearTimeout(timer);
    finish();
  }

  /** 绘制开始后不允许同步重入的 stop 提前清空像素，异常仍按原调用栈传播。 */
  function consume() {
    if (finished) return;
    if (link.cancelPendingYuv === cancel) delete link.cancelPendingYuv;
    try {
      if (!link.closedByRelease && link.bitmap === packet) draw(link);
    } finally {
      finish();
    }
  }

  link.cancelPendingYuv = cancel;
  try {
    timer = window.setTimeout(consume, 0);
  } catch (error) {
    finish();
    throw error;
  }
}
