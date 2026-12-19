/** 选中的接口保留原签名，参数编辑、重置和触发互相独立，展示原样例依据与适用模式。 */
import { useState } from 'react';
import { Button, Input, Select } from 'antd';
import { CaretRightOutlined, CodeOutlined } from '@ant-design/icons';
import type { ApiEntry } from '@/contracts/mock';
import { eventsFor } from '@/contracts/events';
import type { Action, Fields } from '@/contracts/runtime';
import type { Snapshot } from '@/session';
import type { Services } from '@/services';
import { containers, methodOf, monitorInput, parseInput } from '@/services/monitor';
import { dispatchDraft, dispatchInput, dispatchKind, type DispatchDraft, type DispatchKind } from '@/services/dispatch';
import { latestDispatch } from '@/session/dispatch-progress';
import DispatchFields, { dispatchLabels } from './dispatch-fields';
import styles from '../index.module.less';

interface Props {
  state: Snapshot;
  entry: ApiEntry;
  services: Services;
  slot: number;
  target: string;
  fmt: string;
  draft?: string;
  dispatchValues?: DispatchDraft;
  onRelated: (kind: DispatchKind) => void;
  onDispatchChange: (next: DispatchDraft) => void;
  onDraft: (value: string) => void;
  onTarget: (to: string) => void;
  onFormat: (fmt: string) => void;
  onError: (message: string) => void;
}

const scenarios = [
  { value: 'normal', label: '正常回放' },
  { value: 'failure', label: '失败回执' },
  { value: 'no-frame', label: '接通无首帧' },
  { value: 'disconnect', label: '接通后断流' },
];

/** 原菜单仍提供完整接口。这里只给离线演练提供可逆的表单导航，按钮不发送命令或复制敏感数据。 */
const related: Record<DispatchKind, [DispatchKind, string][]> = {
  voice: [
    ['hangup', '挂断参数'],
    ['volume', '查音量'],
  ],
  hangup: [['voice', '语音点呼']],
  group: [['leave', '退出参数']],
  leave: [['group', '加入组呼']],
  sms: [],
  volume: [['voice', '语音点呼']],
  subscribe: [['unsubscribe', '取消订阅参数']],
  unsubscribe: [['subscribe', '位置订阅']],
};

/** 文本区只在切换接口或主动重置时回填。真实认证由单独表单完成，避免口令进入通用编辑器。 */
export default function Editor({
  state,
  entry,
  services,
  slot,
  target,
  fmt,
  draft,
  dispatchValues,
  onRelated,
  onDispatchChange,
  onDraft,
  onTarget,
  onFormat,
  onError,
}: Props) {
  const [scenario, setScenario] = useState<Action['scenario']>('normal');
  const [text, setText] = useState(() => draft ?? JSON.stringify(entry.sample.input, null, 2));
  const [advanced, setAdvanced] = useState(false);
  const method = methodOf(entry);
  const monitor = method === 'video.monitorVideo';
  const poll = method === 'video.videoPoll';
  const mock = state.source === 'mock';
  // 真机和插件始终使用原 JSON 接口。只有明确选择免插件离线演练才把接通和结束与校准画面关联。
  const rehearse = mock && state.mode === 'explore_more';
  const phone = rehearse && method === 'video.dialVideo';
  const conference = rehearse && method === 'conf.joinConf';
  const [number, setNumber] = useState(() => String(entry.sample.input.to ?? entry.sample.input.confId ?? ''));
  const dispatch = mock ? dispatchKind(method) : undefined;
  const progress = dispatch && latestDispatch(state.dispatch, dispatch);
  const values = dispatchValues ?? dispatchDraft(entry);
  const media = monitor || phone || conference;
  const quick = media || !!dispatch;
  const destination = monitor ? target : number;
  const isAuth = method === 'auth.unifiedLogin' || method === 'auth.unifiedLogout';
  const allowed = entry.sample.modes.includes(state.mode);
  const events = eventsFor(entry);
  const simple = quick && !advanced;
  // 短信回放只触发离线样例。真实入口保留原来的 JSON 编辑和明确的调用动作。
  let executeLabel = mock ? '回放接口' : '调用原接口';
  if (simple && dispatch) executeLabel = dispatchLabels[dispatch][1];
  else if (simple) executeLabel = monitor ? '开始监控' : phone ? '发起点呼' : '加入会议';
  const disabled = state.status !== 'ready' || (!mock && !state.isLoggedIn) || !allowed || (!mock && isAuth) || poll;
  /** 首次展开 JSON 时带上用户的窗口和目标，后续切换保留手工参数，重新填充由用户主动触发。 */
  const [hasDraft, setHasDraft] = useState(draft !== undefined);
  function populate() {
    let input = entry.sample.input;
    if (monitor) input = monitorInput(entry, target, slot, state.mode, fmt);
    if (dispatch) input = dispatchInput(entry, values);
    if (phone || conference) input = services.video.rehearsalInput(phone ? 'video' : 'conference', number, slot, fmt);
    const json = JSON.stringify(input, null, 2);
    setText(json);
    onDraft(json);
    setHasDraft(true);
  }
  function toggleAdvanced() {
    if (!advanced && !hasDraft) populate();
    setAdvanced(!advanced);
  }
  /** 快捷入口才组合业务缺省；手工输入经过语法与关联字段检查后保持原类型。 */
  function execute() {
    try {
      onError('');
      if (simple && dispatch) services.invoke(entry, dispatchInput(entry, values), scenario);
      else if (simple && monitor) services.video.monitor(target.trim(), slot, fmt, scenario);
      else if (simple) services.video.rehearse(phone ? 'video' : 'conference', number.trim(), slot, fmt, scenario);
      else {
        const input: Fields = parseInput(text);
        if (mock && isAuth && input.password) throw new Error('离线回放不需要密码，请留空。');
        services.invoke(entry, input, scenario);
      }
    } catch (error) {
      onError((error as Error).message);
    }
  }

  return (
    <section className={styles.editor} aria-label="接口参数">
      <div className={styles.heading}>
        <h2>{simple ? '调用参数' : '接口参数'}</h2>
        <div className={styles.actions}>
          {quick && (
            <Button size="small" type="text" icon={<CodeOutlined aria-hidden="true" />} onClick={toggleAdvanced}>
              {advanced ? '快捷参数' : '编辑 JSON'}
            </Button>
          )}
          {!simple && (
            <Button size="small" type="text" onClick={populate}>
              {quick ? '按快捷参数重填' : '恢复样例'}
            </Button>
          )}
        </div>
      </div>
      <div className={styles.signature}>
        <code>{state.profile === 'ump' && !mock && monitor ? 'ump.monitor.dial(…)' : entry.call}</code>
        <span>{entry.sample.toWorker ? 'ID ' + entry.sample.toWorker.operateId : '页面处理'}</span>
      </div>
      {monitor && advanced && (
        <p className={styles.info}>本次以 JSON 中的号码和容器为准。更换设备后可点击「按快捷参数重填」。</p>
      )}
      {(phone || conference) && (
        <p className={styles.info}>
          {advanced
            ? '手工 JSON 仅回放接口样例。切回快捷参数可演练接通与释放。'
            : '离线演练使用校准图，不访问麦克风和摄像头。请先释放其他通话。'}
        </p>
      )}
      {!mock && state.profile === 'ump' && monitor && (
        <p className={styles.info}>
          UMP 按原位置参数接收号码、分辨率、静音、确认、摄像头和容器，其余监控选项由组件内部管理。
        </p>
      )}
      {dispatch && advanced && (
        <p className={styles.info}>当前按 JSON 回放。要同步刚修改的快捷字段，请选择「按快捷参数重填」。</p>
      )}
      {simple && dispatch ? (
        <>
          <div className={styles.followUp}>
            <span role="status" data-phase={progress?.phase}>
              {progress ? (
                <>
                  <code>{progress.id}</code>
                  {dispatchLabels[progress.kind][1].replace(/^回放/, '')} · {progress.message}
                  {progress.cid && <b>通话号 {progress.cid}</b>}
                </>
              ) : (
                '尚未回放'
              )}
            </span>
            {related[dispatch].map(([kind, label]) => (
              <Button key={kind} type="link" size="small" onClick={() => onRelated(kind)}>
                {label}
              </Button>
            ))}
          </div>
          <DispatchFields kind={dispatch} values={values} onChange={onDispatchChange} />
        </>
      ) : simple ? (
        <div className={styles.parameters}>
          <label>
            {conference ? '会议号码' : '目标号码'}
            <Input
              aria-label={conference ? '会议号码' : '目标号码'}
              value={destination}
              onChange={(e) => (monitor ? onTarget(e.target.value) : setNumber(e.target.value))}
              placeholder="选择设备或输入号码"
            />
          </label>
          <label>
            请求分辨率
            <Select
              aria-label="请求分辨率"
              value={fmt}
              onChange={onFormat}
              options={['4K', '2K', '1080P', '720P', 'D1', 'CIF', 'QCIF', 'GCIF'].map((value) => ({
                value,
                label: value,
              }))}
            />
          </label>
          <label>
            播放容器
            <Input aria-label="播放容器" value={containers[slot]} readOnly />
          </label>
        </div>
      ) : (
        <>
          <p className={styles.info}>{entry.sample.summary}</p>
          <Input.TextArea
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              onDraft(e.target.value);
            }}
            aria-label="接口参数 JSON"
            spellCheck={false}
            rows={6}
            className={styles.json}
          />
        </>
      )}
      <div className={styles.execute}>
        {mock && (
          <Select
            aria-label="回放情景"
            value={scenario}
            options={media ? scenarios : scenarios.slice(0, 2)}
            onChange={setScenario}
          />
        )}
        <span title={entry.sample.source.join(' · ')}>{allowed ? entry.sample.source[0] : '此模式不可用'}</span>
        <Button
          type="primary"
          icon={<CaretRightOutlined aria-hidden="true" />}
          disabled={disabled || (simple && (!state.isLoggedIn || (media && !destination.trim())))}
          onClick={execute}
        >
          {executeLabel}
        </Button>
      </div>
      {!mock && isAuth && <p className={styles.info}>请在上方使用专用登录或登出操作。</p>}
      {events.length > 0 && (
        <details className={styles.conditions}>
          <summary>相关事件（{events.length}）</summary>
          <p>
            {mock
              ? '以下是原接口可能产生的事件。离线样例只回放已记录的通知，实际顺序见调试记录。'
              : '调用前登记当前入口支持的事件。接口回执和后续通知分别记录。'}
          </p>
          <ol>
            {events.map(({ eventType, eventName, forwardedByUmp }) => (
              <li key={eventType + eventName}>
                <code>
                  {eventType}.{eventName}
                </code>
                {state.profile === 'ump' && !forwardedByUmp && ' · 未核实 UMP 转发'}
              </li>
            ))}
          </ol>
        </details>
      )}
      {entry.sample.localErrors.length > 0 && (
        <details className={styles.conditions}>
          <summary>本地拒绝条件（{entry.sample.localErrors.length}）</summary>
          <ol>
            {entry.sample.localErrors.map((error, i) => (
              <li key={i}>{error.when}</li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
