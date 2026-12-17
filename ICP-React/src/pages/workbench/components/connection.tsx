/** 原运行时的明确入口。脚本预检、服务地址配置和登录是三个独立动作，不从 mock 注入凭据。 */
import { useState, type FormEvent } from 'react';
import { Button, Input, Select } from 'antd';
import { profileModes } from '@/contracts/mock';
import type { Environment, Runtime } from '@/contracts/runtime';
import type { Snapshot } from '@/session';
import type { Services } from '@/services';
import styles from '../index.module.less';

interface Props {
  runtime: Runtime;
  state: Snapshot;
  services?: Services;
}

const defaults: Environment = {
  mode: 'explore_more',
  serverAddress: '',
  serverDomain: '',
  serverHttpPort: '8002',
  serverWSPort: '8002',
};

/** 配置只存在当前组件，口令在发起登录后立即清空。UMP 自行初始化内部 SDK 并管理登录。 */
export default function Connection({ runtime, state, services }: Props) {
  const [env, setEnv] = useState(defaults);
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const ump = state.profile === 'ump';
  const modes = profileModes[state.profile];

  /** 原 UMP 的构造函数收到登录资料即启动。这里只在用户提交登录时传递，不自动复用离线样例。 */
  function submit(event: FormEvent) {
    event.preventDefault();
    if (state.status === 'loaded') {
      // 切换到插件后不携带先前选择的免插件偏好。保留缺省字段的省略语义，数值 0 不能被当成空值。
      const { decodeType, ...base } = env;
      runtime.connect?.({
        ...base,
        ...(env.mode === 'explore_more' && decodeType !== undefined ? { decodeType } : {}),
        serverAddress: env.serverAddress.trim(),
        serverDomain: env.serverDomain.trim() || env.serverAddress.trim(),
      });
    } else if (state.status === 'ready' && user && password) {
      services?.auth.login(user, password);
      setPassword('');
    }
  }
  if (state.isLoggedIn) return null;
  if (state.status === 'failed')
    return (
      <div className={styles.connect}>
        初始化失败或会话已结束，请核对网络、账号和权限。<Button onClick={() => location.reload()}>重新进入</Button>
      </div>
    );
  if (state.status === 'starting') return <div className={styles.connect}>正在准备原运行时…</div>;
  if (state.status === 'idle')
    return (
      <div className={styles.connect}>
        <b>原运行时联调</b> 当前仅检查本地脚本，后续连接会调用真实服务，原脚本可能打印调试信息。
        <Button type="primary" onClick={() => void runtime.load?.()}>
          加载原 {ump ? 'UMP' : 'SDK'} 文件
        </Button>
      </div>
    );
  return (
    <form className={styles.connect} onSubmit={submit} autoComplete="off">
      {state.status === 'loaded' ? (
        <>
          <b>原脚本已就绪</b>
          <Select
            aria-label="接入方式"
            value={env.mode}
            options={modes.map((value) => ({ value, label: value }))}
            onChange={(mode) => setEnv({ ...env, mode })}
          />
          <Input
            required
            aria-label="服务地址"
            placeholder={ump ? 'MDC 地址' : '服务器 IP 或域名'}
            pattern="[A-Za-z0-9.\-]+"
            value={env.serverAddress}
            onChange={(e) => setEnv({ ...env, serverAddress: e.target.value })}
          />
          {!ump && (
            <>
              <Input
                aria-label="证书域名"
                placeholder="域名，默认同地址"
                pattern="[A-Za-z0-9.\-]+"
                value={env.serverDomain}
                onChange={(e) => setEnv({ ...env, serverDomain: e.target.value })}
              />
              {(['serverHttpPort', 'serverWSPort'] as const).map((key) => (
                <label key={key}>
                  {key === 'serverHttpPort' ? 'HTTPS' : 'WSS'}
                  <Input
                    required
                    type="number"
                    min={1}
                    max={65535}
                    value={env[key]}
                    onChange={(e) => setEnv({ ...env, [key]: e.target.value })}
                  />
                </label>
              ))}
              {env.mode === 'explore_more' && (
                <Select<'auto' | 0 | 1>
                  aria-label="解码偏好"
                  value={env.decodeType ?? 'auto'}
                  onChange={(decodeType) =>
                    setEnv({ ...env, decodeType: decodeType === 'auto' ? undefined : decodeType })
                  }
                  options={[
                    { value: 'auto', label: '原 SDK 默认' },
                    { value: 0, label: 'WebCodecs 优先' },
                    { value: 1, label: 'WASM 软解' },
                  ]}
                />
              )}
            </>
          )}
          <Button htmlType="submit" type="primary">
            {ump ? '确认 UMP 配置' : '连接 SDK'}
          </Button>
        </>
      ) : (
        <>
          <b>{ump ? 'UMP 登录将启动原组件' : 'SDK 已就绪'}</b>
          {/* 原 Worker 的 serverLogger 独立于工作台日志。界面能提示风险，不能替调用方改变其通信逻辑。 */}
          {state.mode === 'explore_more' && (
            <p className={styles.loginWarning} role="note">
              原免插件脚本会尝试将包含账号和口令的登录参数发送到内置日志地址。请先核对日志去向，仅使用获准的测试账号。
            </p>
          )}
          <Input
            required
            aria-label="登录账号"
            placeholder="账号"
            value={user}
            onChange={(e) => setUser(e.target.value)}
          />
          <Input.Password
            required
            aria-label="登录密码"
            autoComplete="new-password"
            placeholder="密码"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Button type="primary" htmlType="submit" loading={state.authBusy} disabled={!services}>
            登录真实环境
          </Button>
        </>
      )}
    </form>
  );
}
