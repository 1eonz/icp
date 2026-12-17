/** 离线调度的受控表单。只维护号码和短信正文，不访问 SDK、设备权限或媒体挂载点。 */
import { Input } from 'antd';
import { dispatchIssue, smsLength, type DispatchDraft, type DispatchKind } from '@/services/dispatch';
import styles from '../index.module.less';

interface Props {
  kind: DispatchKind;
  values: DispatchDraft;
  onChange: (next: DispatchDraft) => void;
}

/** 即时提示与共享线程使用相同的字段检查。保留执行按钮用于重现拒绝回执，修改字段不会自动发起调用。 */
function DispatchFields({ kind, values, onChange }: Props) {
  const { target, content } = values;
  const sms = kind === 'sms';
  const label = { voice: '语音号码', group: '群组号码', sms: '收件号码' }[kind];
  const note = {
    voice: '回放呼出、振铃和接通通知，不打开麦克风。',
    group: '回放加入正在进行的组呼，查看 moduleNotify 通知。',
    sms: '仅回放 msNotify。请使用模拟数据，发送间隔须大于 1 秒。',
  }[kind];
  const method = { voice: 'voice.dial', group: 'group.joinTalkingGroup', sms: 'sms.sendDispSMS' }[kind];
  const issue = dispatchIssue(method, { to: target, grpid: target, dest: target, content });
  return (
    <div className={styles.dispatch}>
      <label>
        <span>
          {label}
          {sms && <small>多个号码用英文分号隔开</small>}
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
