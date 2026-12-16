/**
 * 工作台只协调页面选择、快捷操作和错误反馈。业务参数在 services 组装，实际会话由页面入口持有。
 * 选择目录和日志不会改变播放墙的 React key，避免 SDK 容器被重建。
 */
import { useState } from 'react';
import { Button, Alert } from 'antd';
import { ExperimentOutlined, SwapOutlined } from '@ant-design/icons';
import Brand from '@/components/brand';
import type { Runtime } from '@/contracts/runtime';
import { profileModes, type ApiEntry } from '@/contracts/mock';
import { useWorkbench } from '@/hooks/use-workbench';
import { useDemo } from '@/hooks/use-demo';
import { isActive, type PageSession } from '@/session';
import { containers, methodOf } from '@/services/monitor';
import Directory from './components/directory';
import Connection from './components/connection';
import MonitorWall from './components/monitor-wall';
import LogPanel from './components/log-panel';
import Editor from './components/editor';
import styles from './index.module.less';

interface Props {
  session: PageSession;
  runtime: Runtime;
  demo: boolean;
}

/** 同一页面会话协调目录、参数、播放墙和时间线。离线模式按入口分隔，切换页面时释放本页资源。 */
export default function Workbench({ session, runtime, demo }: Props) {
  const { state, catalog, services, error, retry } = useWorkbench(session);
  const mock = state.source === 'mock';
  const [selected, setSelected] = useState('');
  const [target, setTarget] = useState(mock ? '8801001' : '');
  const [fmt, setFmt] = useState('1080P');
  const [slot, setSlot] = useState(0);
  const [issue, setIssue] = useState('');
  const { running, begin } = useDemo(state, services, demo);
  const monitor = catalog.find((entry) => methodOf(entry) === 'video.monitorVideo');
  const entry = catalog.find((row) => row.id === selected) ?? monitor;
  const role = { main: '主标签页', secondary: '次标签页', sdk: 'SDK 管理' }[state.pageRole];
  const title = state.profile === 'sdk' ? '多窗口 SDK' : '独立 UMP';

  /** 仅改变当前编辑的接口，保留监控窗口及事件记录。 */
  function selectApi(item: ApiEntry) {
    setSelected(item.id);
    setIssue('');
    document.getElementById('operation')?.scrollIntoView({ block: 'nearest' });
  }
  /** 优先分配空窗口，避免选择第二个设备时覆盖已接通的第一路。 */
  function chooseDevice(to: string) {
    setTarget(to);
    setSelected(monitor?.id || '');
    const free = (name: string) => !state.calls.some((call) => isActive(call) && call.container === name);
    if (!free(containers[slot]!)) {
      const available = containers.findIndex(free);
      if (available >= 0) setSlot(available);
    }
  }

  return (
    <main className={styles.page}>
      <header className={styles.top}>
        <a href="../../index.html" className={styles.brand}>
          <Brand />
          ICP 联调台
        </a>
        <strong>{title}</strong>
        <span className={styles.source} data-real={!mock}>
          {mock ? '离线 Mock' : '原运行时'}
        </span>
        <div className={styles.spacer} />
        <span className={styles.role} data-testid="page-role">
          {state.status === 'starting' ? '准备中' : role}
          {state.pageCount > 0 ? ' · ' + state.pageCount + ' 页' : ''}
        </span>
        <span className={styles.login} data-ready={state.isLoggedIn}>
          {state.isLoggedIn ? '已登录' : '未登录'}
        </span>
        {state.isLoggedIn ? (
          <Button onClick={() => services?.auth.logout()} disabled={state.pageRole === 'secondary' || state.authBusy}>
            登出
          </Button>
        ) : (
          mock && (
            <Button
              type="primary"
              onClick={() => services?.auth.login('8800001', '')}
              disabled={!services || state.pageRole !== 'main' || state.authBusy}
            >
              Mock 登录
            </Button>
          )
        )}
      </header>
      <div className={styles.bar}>
        {mock ? (
          <select
            className={styles.mode}
            value={state.mode}
            aria-label="离线回放模式"
            disabled={state.status !== 'ready' || running || state.authBusy || state.calls.some(isActive)}
            onChange={(event) => location.assign('./index.html?mode=' + event.target.value)}
          >
            {profileModes[state.profile].map((mode) => (
              <option key={mode} value={mode}>
                {mode}
              </option>
            ))}
          </select>
        ) : (
          <span>{state.mode}</span>
        )}
        <span>
          {mock ? '本地回放不连接 MSP，画面来自浏览器测试源。切换模式将重新进入。' : '原脚本可能连接真实业务环境。'}
        </span>
        <div className={styles.spacer} />
        {mock && (
          <Button
            type="link"
            size="small"
            onClick={begin}
            disabled={
              running ||
              !services ||
              state.status !== 'ready' ||
              (!state.isLoggedIn && state.pageRole !== 'main') ||
              state.calls.some(isActive)
            }
          >
            运行监控演示
          </Button>
        )}
        {state.profile === 'sdk' && (
          <a href="./mock-monitor.html" target="_blank" rel="noreferrer">
            <ExperimentOutlined /> 解码实验
          </a>
        )}
        <a href={mock ? './index.html?runtime=original' : './index.html'}>
          <SwapOutlined />
          {mock ? '原版联调' : '返回 Mock'}
        </a>
      </div>
      {!mock && <Connection state={state} services={services} runtime={runtime} />}
      {mock && state.profile === 'ump' && (
        <div className={styles.note}>当前回放 ICPSDK 底层样例。切换到「原版联调」可加载 UMPSDK 及其独立组件。</div>
      )}
      {error && <Alert type="error" title={error} action={<Button onClick={retry}>重试</Button>} />}
      {(state.error || issue) && (
        <Alert
          showIcon
          type="warning"
          title={issue || state.error}
          closable
          onClose={() => {
            session.dismiss();
            setIssue('');
          }}
          action={state.status === 'failed' ? <Button onClick={() => location.reload()}>重新进入</Button> : undefined}
        />
      )}
      <div className={styles.layout}>
        <Directory
          state={state}
          catalog={catalog}
          selected={entry?.id ?? ''}
          onSelect={selectApi}
          onTarget={chooseDevice}
          onQuery={() => services?.query.cameras()}
          target={target}
        />
        <div className={styles.center}>
          <MonitorWall
            state={state}
            selected={slot}
            onSelect={setSlot}
            onStop={(call) => services?.video.stop(call)}
            onFirstDraw={session.noteFirstDraw}
          />
          <div id="operation">
            {entry && services ? (
              <Editor
                key={entry.id}
                entry={entry}
                services={services}
                state={state}
                slot={slot}
                target={target}
                fmt={fmt}
                onFormat={setFmt}
                onTarget={setTarget}
                onError={setIssue}
              />
            ) : (
              <p className={styles.empty}>正在读取接口样例…</p>
            )}
          </div>
        </div>
        <LogPanel logs={state.logs} onClear={session.clear} />
      </div>
    </main>
  );
}
