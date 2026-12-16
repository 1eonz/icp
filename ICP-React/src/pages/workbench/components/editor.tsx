/** 选中的接口保留原签名，参数编辑、重置和触发互相独立，展示原样例依据与适用模式。 */
import { useState } from 'react';
import { Button, Input, Select } from 'antd';
import type { ApiEntry } from '@/contracts/mock';
import type { Action, Fields } from '@/contracts/runtime';
import type { Snapshot } from '@/session';
import type { Services } from '@/services';
import { methodOf, monitorInput, parseInput } from '@/services/monitor';
import styles from '../index.module.less';

interface Props {
  state: Snapshot;
  entry: ApiEntry;
  services: Services;
  slot: number;
  target: string;
  fmt: string;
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

/** 文本区只在切换接口或主动重置时回填。真实认证由单独表单完成，避免口令进入通用编辑器。 */
export default function Editor({ state, entry, services, slot, target, fmt, onTarget, onFormat, onError }: Props) {
  const [scenario, setScenario] = useState<Action['scenario']>('normal');
  const [text, setText] = useState(() => JSON.stringify(entry.sample.input, null, 2));
  const [advanced, setAdvanced] = useState(false);
  const method = methodOf(entry);
  const monitor = method === 'video.monitorVideo';
  const poll = method === 'video.videoPoll';
  const mock = state.source === 'mock';
  const isAuth = method === 'auth.unifiedLogin' || method === 'auth.unifiedLogout';
  const allowed = entry.sample.modes.includes(state.mode);
  const simple = monitor && !advanced;
  const disabled = state.status !== 'ready' || (!mock && !state.isLoggedIn) || !allowed || (!mock && isAuth) || poll;
  /** 首次展开 JSON 时带上用户的窗口和目标，后续切换保留手工参数，重新填充由用户主动触发。 */
  const [hasDraft, setHasDraft] = useState(false);
  function populate() {
    const input = monitor ? monitorInput(entry, target, slot, state.mode, fmt) : entry.sample.input;
    setText(JSON.stringify(input, null, 2));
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
      if (simple) services.video.monitor(target.trim(), slot, fmt, scenario);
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
        <h2>调用参数</h2>
        <div className={styles.actions}>
          {monitor && (
            <Button size="small" type="text" onClick={toggleAdvanced}>
              {advanced ? '快捷参数' : '编辑 JSON'}
            </Button>
          )}
          {!simple && (
            <Button size="small" type="text" onClick={populate}>
              {monitor ? '按快捷参数重填' : '恢复样例'}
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
      {!mock && state.profile === 'ump' && monitor && (
        <p className={styles.info}>
          UMP 按原位置参数接收号码、分辨率、静音、确认、摄像头和容器，其余监控选项由组件内部管理。
        </p>
      )}
      {simple ? (
        <div className={styles.parameters}>
          <label>
            目标号码
            <Input
              aria-label="目标号码"
              value={target}
              onChange={(e) => onTarget(e.target.value)}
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
            <Input aria-label="播放容器" value={'playerDiv' + (slot + 1)} readOnly />
          </label>
        </div>
      ) : (
        <>
          <p className={styles.info}>{entry.sample.summary}</p>
          <Input.TextArea
            value={text}
            onChange={(e) => setText(e.target.value)}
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
            options={monitor ? scenarios : scenarios.slice(0, 2)}
            onChange={setScenario}
          />
        )}
        <span>{allowed ? entry.sample.source.slice(0, 2).join(' · ') : '此模式不可用'}</span>
        <Button type="primary" disabled={disabled || (simple && (!target || !state.isLoggedIn))} onClick={execute}>
          {simple ? '开始监控' : mock ? '回放接口' : '调用原接口'}
        </Button>
      </div>
      {!mock && isAuth && <p className={styles.info}>请在上方使用专用登录或登出操作。</p>}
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
