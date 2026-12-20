/**
 * 鉴权在原菜单使用独立表单。离线登录只收模拟账号，原版用户名和口令只由 Connection 处理。
 * 登录成功后保留本次回执，查询设备与发起呼叫都须再次明确操作，不隐式登录或重复开流。
 */
import { useState, type FormEvent } from 'react';
import { Button, Input, Select } from 'antd';
import { CheckCircleFilled, CodeOutlined, LoginOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import type { ApiEntry } from '@/contracts/mock';
import type { Snapshot } from '@/session';
import type { Services } from '@/services';
import { parseInput } from '@/services/monitor';
import { menuTitle } from '../menu-titles';
import styles from '../index.module.less';

interface Props {
  entry: ApiEntry;
  state: Snapshot;
  services: Services;
  /** 设备目录自身有查询按钮，展开时不再显示第二份入口。 */
  onQuery?: () => void;
  /** 只有手动提交登录后才管理下一步焦点。字段校验失败或在其他标签登录时不触发。 */
  onLoginSent?: () => void;
  onLogin: () => void;
  onError: (message: string) => void;
}

/** 离线保留 JSON 拒绝演练和字符串类型。任何认证草稿都只跟随当前表单，离开该接口立即丢弃。 */
function SessionForm({ entry, state, services, onQuery, onLoginSent, onLogin, onError }: Props) {
  const login = entry.method === 'unifiedLogin';
  const mock = state.source === 'mock';
  const owner = state.pageRole !== 'secondary';
  const initial = String(entry.sample.input.user ?? '');
  const [user, setUser] = useState(initial);
  const [json, setJson] = useState<string>();
  const [advanced, setAdvanced] = useState(false);
  const [failure, setFailure] = useState(false);
  const canSubmit = state.status === 'ready' && !state.authBusy && owner;
  const complete = login === state.isLoggedIn;

  /** 模拟登录无需口令。传给会话的仍是旧版字段，真实登出始终沿用原适配层。 */
  function submit(event: FormEvent) {
    event.preventDefault();
    if (complete || !canSubmit || (!mock && login)) return;
    onError('');
    try {
      if (!mock) {
        services.auth.logout();
        return;
      }
      const input = advanced ? parseInput(json ?? '') : login ? { ...entry.sample.input, user: user.trim() } : {};
      if (input.password) throw new Error('离线登录无需密码，请留空后再发送。');
      if (login && !advanced && !user.trim()) throw new Error('请填写模拟账号。');
      services.invoke(entry, input, failure ? 'failure' : 'normal');
      if (login) onLoginSent?.();
    } catch (error) {
      onError((error as Error).message);
    }
  }

  /** 重置只恢复当前输入，不清除其它接口的回执，不改变登录状态。 */
  function reset() {
    setUser(initial);
    setJson(JSON.stringify(entry.sample.input, null, 2));
    setFailure(false);
    onError('');
  }

  // 真实认证切换到独立连接组件。其默认阶段只提供本机脚本加载，不从样例自动填入任何登录信息。
  if (!mock && login && !complete) return null;
  return (
    <section className={styles.editor} aria-label="接口参数">
      <div className={styles.heading}>
        <h2 className={styles.methodTitle}>
          <span>鉴权 /</span> {menuTitle(entry)}
        </h2>
        {mock && !complete && (
          <Button
            type="text"
            size="small"
            icon={<CodeOutlined aria-hidden="true" />}
            onClick={() => {
              if (json === undefined) {
                const input = login ? { ...entry.sample.input, user } : entry.sample.input;
                setJson(JSON.stringify(input, null, 2));
              }
              setAdvanced(!advanced);
              onError('');
            }}
          >
            {advanced ? '快捷参数' : '编辑 JSON'}
          </Button>
        )}
      </div>
      <div className={styles.signature}>
        <code>{entry.call}</code>
        {entry.sample.toWorker && <span>ID {entry.sample.toWorker.operateId}</span>}
      </div>
      {complete ? (
        <div className={styles.nextStep}>
          <div>
            <strong>
              {login && <CheckCircleFilled aria-hidden="true" />}
              {login ? '登录成功' : '当前尚未登录'}
            </strong>
            <p>{login ? '查询摄像头后，从设备目录选一路监控。也可以直接选择其他业务。' : '请先进入统一登录。'}</p>
          </div>
          {login ? (
            onQuery && (
              <Button
                id="query-after-login"
                type="primary"
                onClick={onQuery}
                icon={<SearchOutlined aria-hidden="true" />}
                loading={state.queryStatus === 'loading'}
                disabled={state.authBusy || state.status !== 'ready'}
              >
                查询摄像头
              </Button>
            )
          ) : (
            <Button onClick={onLogin}>去登录</Button>
          )}
        </div>
      ) : (
        <form onSubmit={submit} autoComplete="off">
          <div className={styles.inputBar}>
            <h3>输入</h3>
            {mock && (
              <Button size="small" type="text" icon={<ReloadOutlined aria-hidden="true" />} onClick={reset}>
                重置
              </Button>
            )}
          </div>
          {advanced ? (
            <Input.TextArea
              aria-label="接口参数 JSON"
              rows={5}
              className={styles.json}
              value={json}
              spellCheck={false}
              onChange={(event) => setJson(event.target.value)}
            />
          ) : login ? (
            <label className={styles.account}>
              模拟账号（ISDN）
              <Input value={user} onChange={(event) => setUser(event.target.value)} required autoComplete="off" />
            </label>
          ) : (
            <p className={styles.info}>登出将结束当前共享会话。只想关闭一路画面时，请使用对应窗口的释放按钮。</p>
          )}
          <p className={styles.authHint} aria-live="polite">
            {state.status === 'starting'
              ? '正在准备离线会话…'
              : !owner
                ? '请在主标签页操作。此页与主标签页共享登录状态。'
                : login
                  ? '用预填账号免密登录，再点「查询摄像头」。'
                  : ''}
          </p>
          <div className={styles.execute}>
            {mock && (
              <Select
                aria-label="回放情景"
                value={failure ? 'failure' : 'normal'}
                options={[
                  { value: 'normal', label: '正常回放' },
                  { value: 'failure', label: '失败回执' },
                ]}
                onChange={(value) => setFailure(value === 'failure')}
              />
            )}
            <Button
              htmlType="submit"
              type="primary"
              danger={!login}
              loading={state.authBusy}
              disabled={!canSubmit}
              icon={login ? <LoginOutlined aria-hidden="true" /> : undefined}
            >
              {login ? '离线登录' : '确认登出'}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

export default SessionForm;
