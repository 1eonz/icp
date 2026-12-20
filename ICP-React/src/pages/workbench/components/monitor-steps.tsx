/**
 * 手动监控的当前位置提示。只读原页面快照与当前目录项，不维护第二套进度，不引入新的 SDK 调用。
 * 由工作台放在常用业务下方，第一次打开可以先看完整顺序。已有活动窗口后把位置还给监控墙。
 */
import { RightOutlined } from '@ant-design/icons';
import type { ApiEntry } from '@/contracts/mock';
import { isActive, isCameraQuery, type Snapshot } from '@/session';
import { methodOf } from '@/services/monitor';
import { canLocateCamera } from '../monitor-selection';
import styles from '../index.module.less';

interface Props {
  state: Snapshot;
  entry: ApiEntry;
  /** 手工编辑监控 JSON 不一定使用快捷目标或设备目录，不能提示为已选中某台摄像头。 */
  advanced: boolean;
  target: string;
}

const stages = ['登录', '查询摄像头', '选择设备', '开始监控'] as const;

/** 只标注下一项，不假设用户按顺序做完了前几项。切到分页查询时禁止把旧版设备结果当作本次成功。 */
function nextStage({ state, entry, advanced, target }: Props) {
  if (!canLocateCamera(state) || state.status !== 'ready' || state.pageRole !== 'main') return;
  if (state.poll.phase !== 'idle' || state.calls.some(isActive)) return;
  const method = methodOf(entry);
  if (method === 'auth.unifiedLogin') return state.isLoggedIn ? 1 : 0;
  if (!state.isLoggedIn) return;
  const loaded = state.queryStatus === 'complete' && state.cameras.length > 0;
  if (isCameraQuery(method)) return loaded && state.queryId === state.latestOperations[entry.id] ? 2 : 1;
  // 可直接手填号码。没有做过成功查询时不把这种快捷操作误标为已在目录选过设备。
  if (method === 'video.monitorVideo' && loaded && !advanced && target.trim()) return 3;
}

/** 步骤不做成按钮，避免和实际发送入口重名。当前步骤同时用实心编号、粗体和 aria-current 标识。 */
function MonitorSteps(props: Props) {
  const current = nextStage(props);
  if (current === undefined) return null;
  return (
    <div className={styles.monitorSteps}>
      <strong>手动监控</strong>
      <ol aria-label="手动监控步骤">
        {stages.map((stage, index) => (
          <li key={stage} aria-current={current === index ? 'step' : undefined}>
            {index > 0 && <RightOutlined aria-hidden="true" />}
            <b aria-hidden="true">{index + 1}</b>
            {stage}
          </li>
        ))}
      </ol>
    </div>
  );
}

export default MonitorSteps;
