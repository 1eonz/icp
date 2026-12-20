/**
 * 多窗口离线演示的操作索引。只从页面快照推导建议位置，不保存另一套登录或呼叫进度。
 * 弹窗只负责说明和定位，实际请求、设备选取、接通与释放仍由原工作台处理。
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { CloseOutlined, QuestionCircleOutlined, RightOutlined } from '@ant-design/icons';
import { isActive, type Snapshot } from '@/session';
import { containers } from '@/services/monitor';
import styles from '../index.module.less';

/** 前四项按旧版手动监控顺序排列。按钮只定位到已存在的控件，文字说明到达后应执行的动作。 */
const steps = [
  ['login', '登录', '保留模拟账号，点「离线登录」。'],
  ['devices', '选择摄像头', '点「查询摄像头」，在设备目录选「园区大道」。'],
  ['monitor', '开始监控', '核对目标号码和空闲窗口，点「开始监控」。'],
  ['wall', '查看或释放画面', '点「补满 16 路演示」开启多路。4×4 切换布局，× 释放单路。'],
] as const;

/** 目录和事件日志不依赖当前选中的业务。电话和会议使用原快捷表单，各有自己的结束入口。 */
const otherTasks = [
  ['directory', '找接口', '搜中文或方法名，改参数后发送。'],
  ['logs', '查回执和事件', '「输出」看接口返回，事件日志看接通等后续通知。'],
  ['phone', '视频电话', '填模拟号码，点「发起点呼」。结束时点「挂断点呼」。'],
  ['meeting', '视频会议', '填会议号码，点「加入会议」。结束时点「离开会议」。'],
] as const;

type GuideItem = (typeof steps)[number] | (typeof otherTasks)[number];
export type GuideTarget = GuideItem[0];

interface Props {
  state: Snapshot;
  /** 仅用于识别用户是否已经在监控表单，不能根据初始号码推断用户已选设备。 */
  monitorSelected: boolean;
  onJump: (target: GuideTarget) => void;
}

/** 通话优先定位实际的业务入口。轮巡有独立的停止按钮，不能把轮巡窗口算成普通监控。 */
function suggestedTarget(state: Snapshot, monitorSelected: boolean): GuideTarget | undefined {
  if (!state.isLoggedIn) return state.pageRole === 'secondary' ? undefined : 'login';
  if (state.poll.phase !== 'idle') return undefined;
  const active = state.calls.find((call) => isActive(call) && containers.includes(call.container));
  if (active?.preview === 'video') return 'phone';
  if (active?.preview === 'conference') return 'meeting';
  if (active) return 'wall';
  if (monitorSelected) return 'monitor';
  return 'devices';
}

/** 使用原生模态框隔离背景操作，Esc 关闭时由浏览器恢复入口焦点；显式跳转才由页面重新定位。 */
function GuideDialog({ state, monitorSelected, onJump, onClose }: Props & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const next = suggestedTarget(state, monitorSelected);
  const secondary = !state.isLoggedIn && state.pageRole === 'secondary';
  const polling = state.poll.phase !== 'idle';

  // 必须等完整内容进入文档后才请求原生焦点管理。开发模式重复执行也只打开一次。
  useLayoutEffect(() => {
    const box = dialog.current;
    if (box && !box.open) box.showModal();
  }, []);

  /** 先解除模态限制，再请求页面切换分区。避免键盘触发时将同一次按键发给新表单。 */
  function jump(target: GuideTarget) {
    dialog.current?.close();
    onJump(target);
  }

  /** 建议位置用文字和底色双重标识。每一行都是一个按钮，说明参与无障碍描述。 */
  function item([target, title, detail]: GuideItem, number?: number) {
    const suggested = target === next;
    return (
      <button
        type="button"
        key={target}
        aria-label={'定位到' + title}
        aria-describedby={'guide-' + target}
        aria-current={suggested ? 'step' : undefined}
        onClick={() => jump(target)}
      >
        {number && <b aria-hidden="true">{number}</b>}
        <span>
          <strong>{title}</strong>
          {suggested && <em>下一步</em>}
          <small id={'guide-' + target}>{detail}</small>
        </span>
        <RightOutlined aria-hidden="true" />
      </button>
    );
  }

  return (
    // 对话框中不让目录的 Ctrl+K 抢焦点。Esc 沿用浏览器行为，不注册页面级键盘监听。
    <dialog
      ref={dialog}
      className={styles.guide}
      aria-labelledby="guide-title"
      aria-describedby="guide-summary"
      onClose={onClose}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className={styles.guideHeader}>
        <h2 id="guide-title">多窗口操作指引</h2>
        <button type="button" aria-label="关闭操作指引" onClick={() => dialog.current?.close()}>
          <CloseOutlined aria-hidden="true" />
        </button>
      </div>
      <p id="guide-summary">{secondary ? '请先在主标签页登录。' : '点击步骤只定位，不发送请求。'}</p>
      <div className={styles.guideSteps}>{steps.map((step, index) => item(step, index + 1))}</div>
      <h3>其他常用操作</h3>
      <p>{polling ? '请先在轮巡区点「停止轮巡」。' : '演练电话或会议前，请先释放监控。'}</p>
      <div className={styles.guideTasks}>{otherTasks.map((task) => item(task))}</div>
    </dialog>
  );
}

/** 只在用户打开时挂载说明，避免隐藏文字与设备名重复或每次会话变化都更新不使用的节点。 */
function OperationGuide(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={styles.guideLink} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <QuestionCircleOutlined aria-hidden="true" />
        操作指引
      </button>
      {open && <GuideDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

export default OperationGuide;
