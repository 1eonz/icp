/** 原版登录入口。多窗口在文档入口加载并连接，独立 UMP 仍由用户确认配置后在登录时创建。 */
import { useState, type FormEvent } from 'react';
import { Button, Checkbox, Input, Select } from 'antd';
import { profileModes } from '@/contracts/mock';
import type { Environment, Runtime } from '@/contracts/runtime';
import type { Snapshot } from '@/session';
import type { Services } from '@/services';
import SdkConfig from './sdk-config';
import styles from '../index.module.less';

interface Props {
  runtime: Runtime;
  state: Snapshot;
  services?: Services;
  /** 只切换到原鉴权目录，不替用户发送 DNS 请求。 */
  onDns: () => void;
}

/** 账号和密码只属于当前表单，提交后立即清除密码。Force 仅多窗口支持，重试时不自动升级为强制。 */
function Login({ state, services }: Pick<Props, 'state' | 'services'>) {
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [force, setForce] = useState(false);
  const ump = state.profile === 'ump';

  /** 由会话层关联回执。表单禁用期间不重复发送，也不把上次输入存入连接配置。 */
  function submit(event: FormEvent) {
    event.preventDefault();
    if (state.authBusy || !services || !user || !password) return;
    services.auth.login(user, password, !ump && force);
    setPassword('');
  }
  return (
    <form className={styles.connect} onSubmit={submit} autoComplete="off">
      <b>{ump ? 'UMP 登录将启动原组件' : '登录'}</b>
      {state.mode === 'explore_more' && (
        <p className={styles.loginWarning} role="note">
          原免插件脚本会尝试将包含账号和口令的登录参数发送到内置日志地址。请先核对日志去向，仅使用获准的测试账号。
        </p>
      )}
      <Input required aria-label="登录账号" placeholder="账号" value={user} onChange={(e) => setUser(e.target.value)} />
      <Input.Password
        required
        aria-label="登录密码"
        autoComplete="new-password"
        placeholder="密码"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {!ump && (
        <Checkbox checked={force} disabled={state.authBusy} onChange={(e) => setForce(e.target.checked)}>
          强制登录（Force）
        </Checkbox>
      )}
      <Button type="primary" htmlType="submit" loading={state.authBusy} disabled={!services}>
        登录真实环境
      </Button>
    </form>
  );
}

/** 独立 UMP 不读取 SDK 的本机设置。保留手工加载、选择模式、确认地址和失败后整页重试的顺序。 */
function UmpConfig({ runtime, state }: Pick<Props, 'state' | 'runtime'>) {
  const [mode, setMode] = useState<Environment['mode']>('explore_more');
  const [address, setAddress] = useState('');

  /** UMP 的服务端口仍取旧值，证书域名与输入的 MDC 地址一致。 */
  function submit(event: FormEvent) {
    event.preventDefault();
    runtime.connect?.({
      mode,
      serverAddress: address.trim(),
      serverDomain: address.trim(),
      serverHttpPort: '8002',
      serverWSPort: '8002',
    });
  }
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
          加载原 UMP 文件
        </Button>
      </div>
    );
  return (
    <form className={styles.connect} onSubmit={submit} autoComplete="off">
      <b>原脚本已就绪</b>
      <Select
        aria-label="接入方式"
        value={mode}
        options={profileModes.ump.map((value) => ({ value, label: value }))}
        onChange={setMode}
      />
      <Input
        required
        aria-label="服务地址"
        placeholder="MDC 地址"
        pattern="[A-Za-z0-9.\-]+"
        value={address}
        onChange={(e) => setAddress(e.target.value)}
      />
      <Button htmlType="submit" type="primary">
        确认 UMP 配置
      </Button>
    </form>
  );
}

/** 配置与登录使用不同表单。编辑中的连接参数在整页重连前不生效，避免用户误登到旧环境。 */
export default function Connection({ runtime, state, services, onDns }: Props) {
  const [editing, setEditing] = useState(false);
  if (state.isLoggedIn) return null;
  const connected = state.status === 'ready';
  if (state.profile === 'ump' && !connected) return <UmpConfig runtime={runtime} state={state} />;
  return (
    <>
      {state.profile === 'sdk' && <SdkConfig state={state} editing={editing} onEdit={setEditing} onDns={onDns} />}
      {connected && !editing && <Login state={state} services={services} />}
    </>
  );
}
