/**
 * 工作台只协调页面选择、快捷操作和错误反馈。业务参数在 services 组装，实际会话由页面入口持有。
 * 选择目录和日志不会改变播放墙的 React key，避免 SDK 容器被重建。
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { Button, Alert } from 'antd';
import {
  ExperimentOutlined,
  SwapOutlined,
  PlayCircleOutlined,
  VideoCameraOutlined,
  SyncOutlined,
  PhoneOutlined,
  TeamOutlined,
  AudioOutlined,
  MessageOutlined,
  UsergroupAddOutlined,
  UnorderedListOutlined,
  ControlOutlined,
  AppstoreOutlined,
  FileTextOutlined,
  SoundOutlined,
  EnvironmentOutlined,
} from '@ant-design/icons';
import Brand from '@/components/brand';
import type { Runtime } from '@/contracts/runtime';
import { profileModes, type ApiEntry } from '@/contracts/mock';
import { useWorkbench } from '@/hooks/use-workbench';
import { useDemo } from '@/hooks/use-demo';
import { isActive, type PageSession } from '@/session';
import { demoSlots, monitorHosts, methodOf } from '@/services/monitor';
import { dispatchMethods, type DispatchDraft } from '@/services/dispatch';
import Directory from './components/directory';
import Connection from './components/connection';
import MonitorWall from './components/monitor-wall';
import PollPanel from './components/poll-panel';
import LogPanel from './components/log-panel';
import Editor from './components/editor';
import styles from './index.module.less';

interface Props {
  session: PageSession;
  runtime: Runtime;
  demo: boolean;
}

/** 常用操作指向原目录的精确方法。点击仅选择，必须再次确认执行，不会因切换标签自动呼叫。 */
const shortcuts = [
  ['video.monitorVideo', '监控', VideoCameraOutlined],
  ['video.videoPoll', '轮巡', SyncOutlined],
  ['video.dialVideo', '视频电话', PhoneOutlined],
  ['conf.joinConf', '视频会议', TeamOutlined],
  ['voice.dial', '语音', AudioOutlined],
  ['group.joinTalkingGroup', '群组', UsergroupAddOutlined],
  ['sms.sendDispSMS', '短信', MessageOutlined],
  ['device.getVolume', '音量', SoundOutlined],
  ['gis.subscribeGIS', '位置', EnvironmentOutlined],
] as const;

/** 窄屏跳转只移动焦点和滚动位置。避免改 URL 或换页，防止误触发旧 SDK 注销与主标签移交。 */
const destinations = [
  ['device-directory', '目录', UnorderedListOutlined],
  ['operation', '参数', ControlOutlined],
  ['monitor-wall', '画面', AppstoreOutlined],
  ['debug-log', '记录', FileTextOutlined],
] as const;

/** 先聚焦语义区域，再按可见区定位。焦点落到区域后按 Tab 可直接操作该区的第一个控件。 */
function revealSection(id: string) {
  const section = document.getElementById(id);
  section?.focus({ preventScroll: true });
  section?.scrollIntoView({ block: 'start' });
}

/** 同一页面会话协调目录、参数、播放墙和时间线。离线模式按入口分隔，切换页面时释放本页资源。 */
export default function Workbench({ session, runtime, demo }: Props) {
  const { state, catalog, services, error, retry } = useWorkbench(session);
  const mock = state.source === 'mock';
  const [selected, setSelected] = useState('');
  const [target, setTarget] = useState(mock ? '8801001' : '');
  const [fmt, setFmt] = useState('1080P');
  const [selectedSlot, setSlot] = useState(0);
  // 连接前允许切换运行模式。若先选了第 16 路再连接插件，参数和宿主必须同时退回可用窗口。
  const slot = monitorHosts(state)[selectedSlot] ? selectedSlot : 0;
  const [expanded, setExpanded] = useState(false);
  const previousView = useRef<{ top: number; button: HTMLElement } | null>(null);
  const [issue, setIssue] = useState('');
  // 仅保留本次离线文档内非认证 JSON，按目录记录（含重复序号）独立存放。不会写入浏览器存储。
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // 快捷参数和手改 JSON 按接口独立保存，页面退出后不保留正文。
  const [dispatchDrafts, setDispatchDrafts] = useState<Record<string, DispatchDraft>>({});
  const { running, begin } = useDemo(state, services, demo);
  const monitor = catalog.find((entry) => methodOf(entry) === 'video.monitorVideo');
  const entry = catalog.find((row) => row.id === selected) ?? monitor;
  const showPoll = entry?.method === 'videoPoll' && state.profile === 'sdk' && state.mode === 'explore_more';
  const polling = state.poll.phase !== 'idle';
  const role = { main: '主标签页', secondary: '次标签页', sdk: 'SDK 管理' }[state.pageRole];
  const title = state.profile === 'sdk' ? '多窗口 SDK' : '独立 UMP';

  // 仅离线预览切换大图布局。在原树就地放大，不搬移 canvas 和 SDK 容器，不因查看画面重新发起监控。
  // 收起后先恢复进入时的文档位置，再由浏览器处理下一次按键，避免跳到页面顶部或移动到别的窗口。
  useLayoutEffect(() => {
    if (!expanded) {
      // 从选路按钮或停止按钮按 Esc 时也回到原放大入口，保证键盘焦点和恢复后的滚动位置一致。
      const view = previousView.current;
      if (view) {
        view.button.focus({ preventScroll: true });
        window.scrollTo({ top: view.top, behavior: 'instant' });
        previousView.current = null;
      }
      return;
    }
    function leave(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      setExpanded(false);
    }
    document.addEventListener('keydown', leave);
    return () => document.removeEventListener('keydown', leave);
  }, [expanded]);

  /** 轮巡进行中保留停止入口。大图只显示常规宿主，避免把轮巡控制和活动通话藏在屏幕外。 */
  function toggleWall(button: HTMLElement) {
    if (!expanded) previousView.current = { top: window.scrollY, button };
    setExpanded(!expanded);
  }

  /** 仅改变当前编辑的接口，保留监控窗口及事件记录。 */
  function selectApi(item: ApiEntry, reveal = true) {
    setSelected(item.id);
    setIssue('');
    if (reveal) document.getElementById('operation')?.scrollIntoView({ block: 'nearest' });
  }
  /** 优先分配空窗口，避免选择第二个设备时覆盖已接通的第一路。 */
  function chooseDevice(to: string) {
    setTarget(to);
    setSelected(monitor?.id || '');
    const free = (name: string) => !state.calls.some((call) => isActive(call) && call.container === name);
    const containers = monitorHosts(state);
    if (!free(containers[slot]!)) {
      const available = containers.findIndex(free);
      if (available >= 0) setSlot(available);
    }
  }

  return (
    <main className={styles.page} data-expanded={expanded}>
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
            disabled={state.status !== 'ready' || polling || running || state.authBusy || state.calls.some(isActive)}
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
        <span>{mock ? '本地测试源 · 不连接 MSP，切换模式将重新进入' : '原脚本可能连接真实业务环境。'}</span>
        <div className={styles.spacer} />
        {mock && (
          <Button
            type="primary"
            icon={<PlayCircleOutlined aria-hidden="true" />}
            size="small"
            onClick={begin}
            disabled={
              running ||
              polling ||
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
          action={
            mock && state.status === 'failed' ? <Button onClick={() => location.reload()}>重新进入</Button> : undefined
          }
        />
      )}
      <nav className={styles.jump} aria-label="工作台分区">
        {destinations.map(([id, text, Icon]) => (
          <button key={id} type="button" aria-controls={id} onClick={() => revealSection(id)}>
            <Icon aria-hidden="true" />
            {text}
          </button>
        ))}
      </nav>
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
          <div id="operation" tabIndex={-1} role="region" aria-label="业务参数">
            <nav className={styles.shortcuts} aria-label="常用业务">
              {shortcuts.map(([method, name, Icon]) => {
                if (!mock && (method === 'device.getVolume' || method === 'gis.subscribeGIS')) return null;
                if (method === 'video.videoPoll' && (state.profile !== 'sdk' || state.mode !== 'explore_more'))
                  return null;
                const item = catalog.find((row) => methodOf(row) === method);
                return (
                  <button
                    key={method}
                    disabled={!item}
                    aria-pressed={!!item && item === entry}
                    onClick={() => item && selectApi(item, false)}
                  >
                    <Icon aria-hidden="true" />
                    {name}
                  </button>
                );
              })}
            </nav>
            {showPoll ? null : entry && services ? (
              <Editor
                key={entry.id}
                entry={entry}
                services={services}
                state={state}
                slot={slot}
                target={target}
                fmt={fmt}
                draft={drafts[entry.id]}
                dispatchValues={dispatchDrafts[entry.id]}
                onRelated={(kind) => {
                  // 仅切换表单。保留独立草稿，挂断、退出及取消订阅仍须用户明确执行。
                  const next = catalog.find((item) => methodOf(item) === dispatchMethods[kind]);
                  if (next) selectApi(next, false);
                }}
                onDispatchChange={(next) => setDispatchDrafts((previous) => ({ ...previous, [entry.id]: next }))}
                onDraft={(text) => {
                  if (entry.domain !== 'auth' && mock) setDrafts((previous) => ({ ...previous, [entry.id]: text }));
                }}
                onFormat={setFmt}
                onTarget={setTarget}
                onError={setIssue}
              />
            ) : (
              <p className={styles.empty}>正在读取接口样例…</p>
            )}
          </div>
          {/* 切换到其他接口时保留所有轮巡宿主和停止入口。关闭轮巡并确认释放后才可以卸载。 */}
          {services && (showPoll || polling) && (
            <PollPanel state={state} services={services} onFirstDraw={session.noteFirstDraw} />
          )}
          <MonitorWall
            state={state}
            expanded={expanded}
            onToggle={mock && !polling ? toggleWall : undefined}
            onFill={services && !running && demoSlots(state).length ? () => services.video.fillDemo(fmt) : undefined}
            selected={slot}
            onSelect={setSlot}
            onStop={(call) => services?.video.stop(call)}
            onFirstDraw={session.noteFirstDraw}
          />
        </div>
        <LogPanel logs={state.logs} onClear={session.clear} />
      </div>
    </main>
  );
}
