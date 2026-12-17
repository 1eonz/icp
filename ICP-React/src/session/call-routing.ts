/**
 * 只负责选择原 SDK 持续通知对应的监控。原通话号 cid 在信令到达后才能得知，
 * 查询结果里的设备号码只用于首次关联，同一设备重新打开时不能被上一通话的结束通知误关。
 */
import type { Monitor } from './index';

// 每页最多四个画面。保留最近 64 个已结束的通话号防止短时间内旧消息回流，不缓存设备名、帧或原始通知。
const historyLimit = 64;

/** 一个实例只属于一个页面会话。登出后清理历史，允许新会话从相同编号开始。 */
export class CallRouting {
  private readonly finished = new Set<string>();

  /** 回执和结束事件可能交错。重复的结束通知不会挤掉另一通话的记录。 */
  remember(cid: string) {
    if (!cid) return;
    this.finished.add(cid);
    if (this.finished.size > historyLimit) {
      const oldest = this.finished.values().next().value;
      if (oldest !== undefined) this.finished.delete(oldest);
    }
  }

  /** 生命周期切换只丢弃关联记录，不发出任何额外的释放请求。 */
  clear() {
    this.finished.clear();
  }

  /**
   * 先找已绑定 cid 的窗口。尚未拿到 cid 时，按同一目标的发起次序匹配一条，不能用一次事件推进多个窗口。
   * 原协议没有页面操作号。同一会话重用旧 cid 时，只有新的呼出进度 3004 提供明确的重新绑定机会。
   */
  find(active: Monitor[], name: string, cid: string, target: string) {
    const known = cid ? active.find((call) => call.cid === cid) : undefined;
    if (known) return known;
    if (!target) return;
    const candidate = active.find((call) => !call.cid && call.target === target);
    if (!candidate) return;
    if (cid && this.finished.has(cid)) {
      if (name !== 'OnDialOutProceeding') return;
      this.finished.delete(cid);
    }
    return candidate;
  }
}
