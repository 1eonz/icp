/**
 * 仅给多窗口离线快捷表单显示本页进度。接口受理、接通和首次绘制分开提示，
 * 不读取视频帧，不创建定时器，不以模拟接通时间推断出图或替上级补发请求。
 */
import { isActive, type Monitor, type Snapshot } from '@/session';
import { containers } from '@/services/monitor';
import styles from '../index.module.less';

interface Props {
  state: Snapshot;
  /** 窗口从零编号，显示时才加一。preview 缺省表示普通监控。 */
  slot: number;
  preview: Monitor['preview'];
  target: string;
  /** 保留原执行栏可悬停核对的样例来源。 */
  source: string;
  onLocate: (slot: number) => void;
}

/** 已退出的窗口仍保留最后一次结果。无首帧演练要明确原因，不能把接通直接写成已播放。 */
function describe(call: Monitor) {
  switch (call.status) {
    case 'calling':
      return '等待回执';
    case 'accepted':
      return '已受理，等待接通';
    case 'connected':
      if (call.scenario === 'no-frame') return '已接通，模拟无首帧';
      return call.firstDraw === undefined ? '已接通，等待首帧' : '已绘制首帧';
    case 'stopping':
      return '正在释放';
    case 'released':
      return '已释放';
    case 'failed':
      return '调用失败，请查看输出';
  }
}

/** 按业务和挂载点查找。切到另一格时仍可找回正在进行的电话或会议，不复用轮巡的状态。 */
function MediaStatus({ state, slot, target, preview, source, onLocate }: Props) {
  const selected = state.calls.find((call) => call.container === containers[slot]);
  const matches = (call: Monitor) => call.preview === preview && (preview !== undefined || call.target === target);
  const active = state.calls.find((call) => isActive(call) && matches(call) && containers.includes(call.container));
  // 输入新号码后不显示旧失败。普通监控只针对同一号码定位，电话和会议的结束按钮则始终针对实际通话。
  const previous = selected && matches(selected) && selected.target === target ? selected : undefined;
  const call = active ?? previous;
  const index = call ? containers.indexOf(call.container) : slot;
  const camera = !preview && state.cameras.find((row) => row.target === target);
  let text = camera ? camera.name + ' → 窗口 ' + (slot + 1) : '已选窗口 ' + (slot + 1);
  if (call) {
    const name = preview === 'conference' ? '会议' : preview === 'video' ? '电话' : camera && camera.name;
    text = (name ? name + ' · ' : '') + '窗口 ' + (index + 1) + ' ' + describe(call);
  } else if (selected && isActive(selected)) {
    text = '窗口 ' + (slot + 1) + ' 使用中';
  } else if (!target) {
    text = preview ? '请填写模拟号码' : '请选设备或输入号码';
  }
  return (
    <span className={styles.mediaStatus}>
      <span role="status" aria-label="播放进度" data-phase={call?.status} title={source}>
        {text}
      </span>
      {active && (
        <button type="button" aria-controls="monitor-wall" onClick={() => onLocate(index)}>
          {index === slot ? '定位画面' : '回到窗口 ' + (index + 1)}
        </button>
      )}
    </span>
  );
}

export default MediaStatus;
