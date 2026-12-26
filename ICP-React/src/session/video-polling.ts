/**
 * 多窗口免插件轮巡。页面会话负责登记通话、接收事件和补发提前停止，调度器只持有本轮操作号和一个定时器。
 * 启动、回执、播放、等待释放按顺序执行。倒计时用单调时钟，后台页恢复时也不会集中补发错过的请求。
 */
import type { ApiEntry } from '@/contracts/mock';
import { isActive, type PageSession } from './index';

export const pollHosts = Array.from({ length: 16 }, (_, index) => 'pollCell' + (index + 1));
export const pollFormats = ['1080P', '720P', 'D1'];
export interface PollInput {
  numbers: string;
  count: number;
  intervalSeconds: number;
  format: string;
}

export interface PollState {
  phase: 'idle' | 'starting' | 'running' | 'releasing' | 'blocked';
  cycle: number;
  launched: number;
  remainingSeconds: number;
  restart: boolean;
  message: string;
}
export const idlePoll: PollState = {
  phase: 'idle',
  cycle: 0,
  launched: 0,
  remainingSeconds: 0,
  restart: false,
  message: '待启动',
};

// 旧 Demo 最后一路等待回执 8 秒，释放信令 3 秒，容器清理再等 6 秒。超时仍占用时暂停复用。
const staggerMs = 1000;
const replyWaitMs = 8000;
const releaseWaitMs = 3000;
const cleanupWaitMs = 6000;
const checkMs = 300;

/** 每次启动重新拆分，保留 ISDN 前导零。旧 Demo 允许中英文逗号、空格和换行。 */
function validate(input: PollInput) {
  const { count, numbers, intervalSeconds, format } = input;
  const targets = numbers.split(/[,，\s]+/).filter(Boolean);
  if (!Number.isInteger(count) || count < 1 || count > pollHosts.length) throw new Error('轮巡路数须为 1 至 16 路');
  if (targets.length !== count) throw new Error('需要 ' + count + ' 个 ISDN，当前 ' + targets.length + ' 个');
  if (new Set(targets).size !== count) throw new Error('ISDN 重复，请检查设备列表');
  if (!Number.isSafeInteger(intervalSeconds) || intervalSeconds < 5) throw new Error('轮巡间隔至少为 5 秒，请输入整数');
  if (!pollFormats.includes(format)) throw new Error('请选择支持的分辨率');
  return targets;
}

interface Plan {
  targets: string[];
  format: string;
  intervalSeconds: number;
  monitor: ApiEntry;
  release: ApiEntry;
  /** 同步回执可能在 invoke 返回操作号之前要求停止。等登记本路后立即释放，不遗漏在途成员。 */
  invoking?: boolean;
  stopAfterInvoke?: boolean;
  stopReason?: string;
}

/** 一个页面仅持有一份计划。低频进度并入会话快照，不额外注册 SDK 事件。 */
export class VideoPolling {
  private timer?: ReturnType<typeof setTimeout>;
  private plan?: Plan;
  private readonly ids = new Set<string>();
  private deadline = 0;
  private generation = 0;
  private readonly session: PageSession;
  private readonly publish: (state: PollState) => void;
  private readonly free: (hosts: readonly string[]) => boolean;

  constructor(session: PageSession, publish: (state: PollState) => void, free: (hosts: readonly string[]) => boolean) {
    this.session = session;
    this.publish = publish;
    this.free = free;
  }

  /** 只由工作台显式启动，沿用原版多窗口标签归属，不接管同目标的普通监控、电话或其他标签。 */
  start(input: PollInput, monitor: ApiEntry, release: ApiEntry) {
    const state = this.session.getSnapshot();
    if (state.profile !== 'sdk' || state.mode !== 'explore_more') throw new Error('仅支持多窗口 SDK 免插件模式');
    if (!state.isLoggedIn || state.status !== 'ready' || state.authBusy) throw new Error('请等待登录完成');
    if (this.plan) throw new Error('请先停止当前轮巡');
    const targets = validate(input);
    if (state.calls.some((call) => isActive(call) && (call.preview || targets.includes(call.target))))
      throw new Error('请先释放同号监控、视频电话或会议');
    if (!this.free(pollHosts.slice(0, targets.length))) throw new Error('轮巡挂载点未就绪或仍被播放器占用');
    this.plan = { targets, monitor, release, format: input.format, intervalSeconds: input.intervalSeconds };
    this.begin(1);
  }

  /** 单个定时器串行推进；清理时即使旧回调已出队也不会进入下一代计划。 */
  private schedule(delayMs: number, step: () => void) {
    clearTimeout(this.timer);
    const generation = this.generation;
    this.timer = setTimeout(() => {
      if (this.plan && generation === this.generation) step();
    }, delayMs);
  }

  /** 登出或离页直接撤销页面调度，原运行时自行处理页面注销，不给共享线程发送额外登出。 */
  reset() {
    this.generation++;
    clearTimeout(this.timer);
    this.plan = undefined;
    this.ids.clear();
  }

  /** 只根据操作号挑出本轮成员，上一轮失败或被复用的窗口不能参与本轮释放。 */
  private members() {
    return this.session.getSnapshot().calls.filter((call) => this.ids.has(call.id));
  }

  /** 外部订阅可以在发布状态时同步停止、登出或重启。原操作栈不再调度，避免覆盖新一代的释放定时器。 */
  private publishProgress(next: PollState) {
    const generation = this.generation;
    this.publish(next);
    return this.plan && generation === this.generation;
  }

  /** 新一轮只从已清空的挂载点开始。每次调度只发一路，避免同时实例化多份解码器。 */
  private begin(cycle: number) {
    this.ids.clear();
    if (this.publishProgress({ ...idlePoll, phase: 'starting', cycle, message: '逐路启动中' })) this.launch();
  }

  /** 复用旧页面的短参数。嵌套 mode 为窗口选项，全局模式仍是 explore_more。
   * 锁定的 Worker 在 runPolling=true 时可释放其他页同号流，这里保留原监控重复拒绝行为。
   */
  private launch = () => {
    const plan = this.plan!;
    const index = this.ids.size;
    const target = plan.targets[index]!;
    const host = pollHosts[index]!;
    const state = this.session.getSnapshot();
    if (state.status !== 'ready' || !state.isLoggedIn || state.authBusy || state.mode !== 'explore_more')
      return this.block('登录或运行状态已变化，请检查后停止轮巡');
    // 一秒错峰和轮次清理之间，普通监控、电话、会议或旧播放器都可能先占用资源。
    // 只查下一格和关联目标，不能把本轮已播放的窗口视作冲突，更不能代替其它业务挂断。
    const occupied = state.calls.some(
      (call) => isActive(call) && (call.preview || call.target === target || call.container === host),
    );
    if (occupied || !this.free([host])) {
      plan.stopReason = '目标或窗口已被占用，轮巡已停止';
      this.release(false);
      return;
    }
    let id: string | undefined;
    plan.invoking = true;
    try {
      id = this.session.invoke(plan.monitor, {
        to: target,
        playerContainerID: host,
        monitorParam: {
          fmt: plan.format,
          mute: '0',
          confirm: '0',
          camera: '0',
          mode: 'wssflow',
          videooffer: '3',
          videoResizeMode: 0,
        },
      });
    } finally {
      plan.invoking = false;
    }
    if (this.plan !== plan) return;
    if (id) this.ids.add(id);
    if (!id || plan.stopAfterInvoke) return this.release(false);
    if (!this.publishProgress({ ...this.session.getSnapshot().poll, launched: this.ids.size })) return;
    if (this.ids.size < plan.targets.length) return this.schedule(staggerMs, this.launch);
    this.deadline = performance.now() + replyWaitMs;
    this.awaitReplies();
  };

  /** 首次回执或终态才结束启动等待，不能用提前到达的接通事件代替回执。 */
  private awaitReplies = () => {
    const pending = this.members().some((call) => isActive(call) && !call.replied);
    const left = this.deadline - performance.now();
    if (pending && left > 0) return this.schedule(Math.min(checkMs, left), this.awaitReplies);
    this.deadline = performance.now() + this.plan!.intervalSeconds * 1000;
    const current = this.publishProgress({
      ...this.session.getSnapshot().poll,
      phase: 'running',
      message: pending ? '部分回执超时' : '轮巡中',
    });
    if (current) this.countDown();
  };

  /** 按预定结束时间更新整秒显示，避免多次短暂停顿不断延后释放。 */
  private countDown = () => {
    const left = this.deadline - performance.now();
    if (left <= 0) return this.release(true);
    const current = this.publishProgress({
      ...this.session.getSnapshot().poll,
      remainingSeconds: Math.ceil(left / 1000),
    });
    if (current) this.schedule(Math.min(1000, left), this.countDown);
  };

  /** 释放期间点击停止只撤销下一轮。超时后允许手动复查，已有请求仍由会话层去重。 */
  stop = () => {
    if (!this.plan) return;
    if (this.plan.invoking) {
      this.plan.stopAfterInvoke = true;
      return;
    }
    const { poll } = this.session.getSnapshot();
    if (poll.phase === 'releasing') {
      if (poll.restart) this.publish({ ...poll, restart: false });
      return;
    }
    this.release(false);
  };

  /** 无 cid 时由原 stop 记录意图。只在明确拒绝后才可由用户重试，避免等待事件时重复发请求。 */
  private release(restart: boolean) {
    this.generation++;
    clearTimeout(this.timer);
    const { poll } = this.session.getSnapshot();
    if (!this.publishProgress({ ...poll, phase: 'releasing', restart, remainingSeconds: 0, message: '等待释放事件' }))
      return;
    const plan = this.plan!;
    for (const call of this.members()) {
      this.session.stop(call, plan.release);
      if (this.plan !== plan) return;
    }
    this.deadline = performance.now() + releaseWaitMs;
    this.awaitRelease();
  }

  /** 成功回执只表示信令受理。必须等每一路进入终态，再核对媒体映射和宿主节点。 */
  private awaitRelease = () => {
    if (this.members().some(isActive)) {
      if (performance.now() >= this.deadline) return this.block('释放未确认，请检查通话事件');
      return this.schedule(checkMs, this.awaitRelease);
    }
    if (!this.publishProgress({ ...this.session.getSnapshot().poll, message: '等待播放器清理' })) return;
    this.deadline = performance.now() + cleanupWaitMs;
    this.schedule(checkMs, this.awaitCleanup);
  };

  /** 映射清理稍晚于通话释放。超时停止自动重开，避免把旧播放器误认为新一轮的资源。 */
  private awaitCleanup = () => {
    if (!this.free(pollHosts.slice(0, this.ids.size))) {
      if (performance.now() >= this.deadline) return this.block('播放器仍占用轮巡容器');
      return this.schedule(checkMs, this.awaitCleanup);
    }
    const { poll } = this.session.getSnapshot();
    if (poll.restart) return this.begin(poll.cycle + 1);
    const message = this.plan?.stopReason || '已停止';
    this.reset();
    this.publish({ ...idlePoll, message });
  };

  /** 异常时保留操作号和释放入口，不再自动执行任何打开或释放动作。 */
  private block(message: string) {
    this.publish({ ...this.session.getSnapshot().poll, phase: 'blocked', restart: false, message });
  }
}
