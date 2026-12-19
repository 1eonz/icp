/** 离线调度的受控表单。只维护目标、通话号、终端列表和短信正文，不访问 SDK、设备权限或媒体挂载点。 */
import { Input } from 'antd';
import {
  dispatchIssue,
  dispatchMethods,
  gisUsers,
  smsLength,
  type DispatchDraft,
  type DispatchKind,
} from '@/services/dispatch';
import styles from '../index.module.less';

interface Props {
  kind: DispatchKind;
  values: DispatchDraft;
  onChange: (next: DispatchDraft) => void;
}

/** 操作和提示只描述锁定的离线样例。受理、后续通知、设备结果与真实订阅状态分别说明。 */
export const dispatchLabels = {
  voice: ['语音号码', '回放语音点呼', '回放呼出、振铃和接通通知，不打开麦克风。'],
  hangup: ['语音通话号', '回放语音挂断', '按 cid 回放 voiceNotify 释放通知，不操作监控画面。'],
  group: ['群组号码', '回放加入组呼', '回放加入正在进行的组呼，查看 moduleNotify 通知。'],
  leave: ['组呼通话号', '回放退出组呼', '请填通话号 cid。退出回放使用 groupCallNotify 通知。'],
  sms: ['收件号码', '回放发送短信', '仅回放 msNotify。请使用模拟数据，发送间隔须大于 1 秒。'],
  volume: ['音量通话号', '回放音量查询', '填 -1 查询全部。样例只回放受理结果，不读取声音设备或修改音量。'],
  subscribe: ['订阅终端号码', '回放位置订阅', '回放受理和两条 gisNotify，位置通知沿用脱敏样例，不会持续定位。'],
  unsubscribe: ['取消订阅终端号码', '回放取消位置订阅', '独立回放取消订阅和 gisNotify，不改变真实订阅状态。'],
} satisfies Record<DispatchKind, [string, string, string]>;

/** 即时提示与共享线程使用相同的字段检查。保留执行按钮用于重现拒绝回执，修改字段不会自动发起调用。 */
function DispatchFields({ kind, values, onChange }: Props) {
  const { target, content } = values;
  const sms = kind === 'sms';
  const [label, , note] = dispatchLabels[kind];
  const gis = kind === 'subscribe' || kind === 'unsubscribe';
  const issue = dispatchIssue(dispatchMethods[kind], {
    to: target,
    grpid: target,
    dest: target,
    cid: target,
    content,
    uelist: gis ? gisUsers(target) : undefined,
  });
  return (
    <div className={styles.dispatch}>
      <label>
        <span>
          {label}
          {(sms || gis) && <small>多个号码用英文分号隔开</small>}
        </span>
        <Input
          aria-label={label}
          value={target}
          onChange={(event) => onChange({ ...values, target: event.target.value })}
        />
      </label>
      {sms && (
        <label>
          <span>
            短信正文<small>SDK 计数 {smsLength(content) ?? '无法编码'} / 10000</small>
          </span>
          <Input.TextArea
            aria-label="短信正文"
            value={content}
            rows={3}
            onChange={(event) => onChange({ ...values, content: event.target.value })}
          />
        </label>
      )}
      <p aria-live="polite" data-invalid={!!issue}>
        {issue || note}
      </p>
    </div>
  );
}

export default DispatchFields;
