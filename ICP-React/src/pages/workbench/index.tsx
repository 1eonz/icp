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
import { profileModes, type ApiEntry, type MultiMode } from '@/contracts/mock';
import { useWorkbench } from '@/hooks/use-workbench';
import { useDemo } from '@/hooks/use-demo';
import { isActive, type PageSession } from '@/session';
import { demoSlots, monitorHosts, methodOf } from '@/services/monitor';
import { dispatchMethods, type DispatchDraft } from '@/services/dispatch';
import Directory from './components/directory';
import Connection from './components/connection';
import MonitorWall from './components/monitor-wall';
import MonitorSteps from './components/monitor-steps';
import PollPanel from './components/poll-panel';
import LogPanel from './components/log-panel';
import Editor from './components/editor';
import ResponsePanel from './components/response-panel';
import SessionForm from './components/session-form';
import OperationGuide, { type GuideTarget } from './components/operation-guide';
import { canLocateCamera, selectCameraWindow } from './monitor-selection';
import styles from './index.module.less';

interface Props {
  session: PageSession;
  runtime: Runtime;
  demo: boolean;
}

/** 文案说明模式差别，select 的 value 仍为 SDK 原枚举，不能把中文标签写到参数里。 */
const modeNames: Record<MultiMode, string> = {
  explore_more: '免插件多窗口',
  window: '插件弹窗',
  wssflow: '插件取流',
};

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

/** 日志排到下方时，分区跳转只移动焦点和滚动位置，避免换页误触发旧 SDK 注销与主标签移交。 */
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
  // 按旧版默认先打开鉴权。唯有主动进入的一键演示和已继承登录的页面直接打开监控。
  const [apiDirectory, setApiDirectory] = useState(!demo);
  // 点击查看时记录本次操作表。发起新调用会替换表对象，迟到回执和持续事件都不会抢走筛选。
  const [inspection, setInspection] = useState<{ id: string; operations: typeof state.latestOperations }>();
  const operation = inspection?.operations === state.latestOperations ? inspection.id : undefined;
  const [selected, setSelected] = useState('');
  const [target, setTarget] = useState(mock ? '8801001' : '');
  const [fmt, setFmt] = useState('1080P');
  const [selectedSlot, setSlot] = useState(0);
  // 仅引用选中的 React 选窗按钮，不读取或替换 SDK 托管的子节点。
  const selectedButton = useRef<HTMLButtonElement>(null);
  // 两栏时目录和分区导航会同时吸顶。读取实际可见高度，避免与样式断点、字体缩放维护两套尺寸。
  const sectionNav = useRef<HTMLElement>(null);
  // 只记录手动流程即将消失的控件对应的本地操作号，不留登录参数，也不把焦点绑定到异步通知次数。
  const pendingStep = useRef<{ id: string; after: 'login' | 'query' } | null>(null);
  // 连接前允许切换运行模式。若先选了第 16 路再连接插件，参数和宿主必须同时退回可用窗口。
  const slot = monitorHosts(state)[selectedSlot] ? selectedSlot : 0;
  const [expanded, setExpanded] = useState(false);
  const previousView = useRef<{ top: number; button: HTMLElement } | null>(null);
  const [issue, setIssue] = useState('');
  // 仅保留本次离线文档内非认证 JSON，按目录记录（含重复序号）独立存放。不会写入浏览器存储。
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // 快捷参数和手改 JSON 按接口独立保存，页面退出后不保留正文。
  const [dispatchDrafts, setDispatchDrafts] = useState<Record<string, DispatchDraft>>({});
  // 离线点呼和会议号码分开保存，切换业务时不能把会议号填入点呼。选择设备时回到可见的快捷字段。
  const [numbers, setNumbers] = useState<Record<string, string>>({});
  const [advanced, setAdvanced] = useState(false);
  const { running, begin } = useDemo(state, services, demo);
  const monitor = catalog.find((entry) => methodOf(entry) === 'video.monitorVideo');
  const login = catalog.find((item) => methodOf(item) === 'auth.unifiedLogin');
  // 继承主标签登录只决定初次选中项。将它固定为普通选择，避免接任主标签时切回鉴权、丢失编辑焦点。
  if (!selected && monitor && state.isLoggedIn && state.pageRole === 'secondary') setSelected(monitor.id);
  const entry = catalog.find((row) => row.id === selected) ?? (demo ? monitor : login);
  const method = entry ? methodOf(entry) : '';
  const isLogin = method === 'auth.unifiedLogin';
  const isLogout = method === 'auth.unifiedLogout';
  const mediaEntry = ['video.monitorVideo', 'video.dialVideo', 'conf.joinConf'].includes(method);
  // 仅隐藏多窗口未登录时的画面区域，宿主节点始终挂载。独立 UMP 和离线演练沿用原显示规则。
  const showWall = mock
    ? mediaEntry ||
      expanded ||
      state.calls.some((call) => isActive(call) && monitorHosts(state).includes(call.container))
    : state.profile === 'ump' || state.isLoggedIn;
  const showPoll = entry?.method === 'videoPoll' && state.profile === 'sdk' && state.mode === 'explore_more';
  const polling = state.poll.phase !== 'idle';
  const role = { main: '主标签页', secondary: '次标签页', sdk: 'SDK 管理' }[state.pageRole];
  const title = state.profile === 'sdk' ? '多窗口 SDK' : '独立 UMP';

  /**
   * 登录表单和查询按钮成功后会卸载。仅当焦点因此回到文档、仍是同一次操作且下一步可见时移交。
   * 如果用户已去查看日志、修改参数或切换业务，迟到的回执不能把焦点拉回。失败后也不保留旧意图。
   */
  useLayoutEffect(() => {
    const step = pendingStep.current;
    if (!step) return;
    const loginStep = step.after === 'login';
    const sameOperation = entry && state.latestOperations[entry.id] === step.id;
    // 共享线程先回复登录，再单独广播会话状态。仅凭 authBusy 变为 false 会在两条消息之间丢掉焦点意图。
    const waiting = loginStep ? state.authBusy || !state.isLoggedIn : state.queryStatus === 'loading';
    if (sameOperation && waiting && !state.error && state.status === 'ready') return;
    pendingStep.current = null;
    if (!sameOperation || state.error || !state.isLoggedIn || document.activeElement !== document.body) return;
    if (!loginStep && (state.queryStatus !== 'complete' || state.queryId !== step.id)) return;
    document.getElementById(loginStep ? 'query-after-login' : 'view-camera-results')?.focus();
  }, [entry, state]);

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
    if (item.id !== entry?.id) setAdvanced(false);
    setSelected(item.id);
    setIssue('');
    if (reveal) {
      const region = document.getElementById('operation');
      if (window.matchMedia('(max-width: 760px)').matches) revealSection('operation');
      else if (region && region.getBoundingClientRect().top < (sectionNav.current?.offsetHeight ?? 0))
        region.scrollIntoView({ block: 'start' });
    }
  }
  /** 按原菜单选择，不拼接脚本表达式。查询、呼叫和登录仍要经过独立的执行动作。 */
  function chooseMethod(method: string) {
    const item = catalog.find((row) => methodOf(row) === method);
    if (item) selectApi(item, false);
  }

  /** 从登录结果或设备目录查询走历史 queryCameras。仅用户主动查询时切换到列表，不代为打开视频。 */
  function queryDevices() {
    if (!services || !state.isLoggedIn || state.queryStatus === 'loading') return;
    setApiDirectory(false);
    if (isLogin || isLogout) chooseMethod('query.queryCameras');
    const id = services.query.cameras();
    // 目录本身的查询按钮会一直存在。小屏直接定位设备列表，避免异步返回时再次跳回参数区。
    const narrow = window.matchMedia('(max-width: 760px)').matches;
    if (id && isLogin && apiDirectory && !narrow && canLocateCamera(state))
      pendingStep.current = { id, after: 'query' };
    // 先等待登录表单换为查询表单。窄屏的设备目录在其下方，过早滚动会定位在旧高度上。
    if (narrow) requestAnimationFrame(() => revealSection('device-directory'));
  }

  /** 点击演示明确切回监控参数，保证示例首路与表单窗口一致。手填 JSON 继续独立保存。 */
  function startDemo() {
    setAdvanced(false);
    setApiDirectory(false);
    setSlot(0);
    setTarget('8801001');
    setFmt('1080P');
    chooseMethod('video.monitorVideo');
    begin();
  }

  /** 查看记录只限定在发起下一次操作之前。移动端把焦点交给记录区，保留当前播放器。 */
  function inspect(id: string) {
    setInspection({ id, operations: state.latestOperations });
    requestAnimationFrame(() => revealSection('debug-log'));
  }

  /** 主动查看查询结果时，把焦点送到第一条可见明细。筛选为空或尚未查询时仍可从目录搜索或查询。 */
  function showDevices() {
    setApiDirectory(false);
    if (!canLocateCamera(state)) {
      revealSection('device-directory');
      return;
    }
    // 从接口目录切过来时要等设备行真正挂载。只聚焦，不模拟点击或改写上次的搜索词。
    requestAnimationFrame(() => {
      const first = document.querySelector<HTMLButtonElement>('#camera-options button');
      if (!first) return revealSection('device-directory');
      first.focus({ preventScroll: true });
      first.scrollIntoView({ block: 'nearest' });
    });
  }

  /**
   * 指引入口只选择已有的目录、表单或画面。不调用服务，不改手填号码、JSON 草稿和日志筛选。
   * 明确返回点呼或会议时带回其实际窗口，让用户能找到对应的挂断或离会按钮。
   */
  function jumpFromGuide(target: GuideTarget) {
    let section = 'operation';
    if (target === 'directory' || target === 'devices') {
      setApiDirectory(target === 'directory');
      section = 'device-directory';
    } else if (target === 'logs') {
      section = 'debug-log';
    } else if (target === 'wall') {
      // 已有画面时无需切换当前编辑的接口。只有墙被收起时才通过原监控表单使它可见。
      if (!showWall) chooseMethod('video.monitorVideo');
      section = 'monitor-wall';
    } else if (target === 'login') {
      setApiDirectory(true);
      chooseMethod('auth.unifiedLogin');
    } else {
      setAdvanced(false);
      if (target === 'monitor') chooseMethod('video.monitorVideo');
      else {
        const phone = target === 'phone';
        const call = state.calls.find((row) => isActive(row) && row.preview === (phone ? 'video' : 'conference'));
        const index = call ? monitorHosts(state).indexOf(call.container) : -1;
        if (index >= 0) setSlot(index);
        chooseMethod(phone ? 'video.dialVideo' : 'conf.joinConf');
      }
    }
    // 等 React 完成隐藏区切换，再按新布局定位。移动端和桌面都把键盘焦点交给目标分区。
    requestAnimationFrame(() => revealSection(section));
  }

  /** 目录和表单共享同一个定位动作。跨组选择时旧格子仍可能隐藏，等选框更新再滚动到整格。 */
  function locateWindow(index: number) {
    setSlot(index);
    requestAnimationFrame(() => {
      const button = selectedButton.current;
      button?.focus({ preventScroll: true });
      button?.parentElement?.scrollIntoView({ block: 'nearest' });
    });
  }

  /** 从目录选择设备只更新监控表单与选框。重复点击可回到原路，不自动发起或释放业务。 */
  function chooseDevice(to: string, revealWindow: boolean, keyboard: boolean) {
    setAdvanced(false);
    setTarget(to);
    if (monitor) selectApi(monitor, !revealWindow);
    const next = selectCameraWindow(state, slot, to);
    if (revealWindow) return locateWindow(next);
    setSlot(next);
    // 桌面键盘选新设备后，可直接核对或修改号码，避免跨过剩余设备和整排快捷导航。
    // 小屏仍以参数区为焦点，防止弹出软键盘遮挡窗口与开始按钮。
    if (keyboard && canLocateCamera(state) && !window.matchMedia('(max-width: 760px)').matches)
      requestAnimationFrame(() => document.getElementById('monitor-target')?.focus());
  }

  /** 轮巡有独立表单。普通表单以样例 ID 隔离输入，鉴权再按登录状态重建以丢弃认证草稿。 */
  function renderParameters() {
    if (showPoll) return null;
    if (!entry || !services)
      return <p className={styles.empty}>{error ? '请在上方重试加载目录。' : '正在读取接口样例…'}</p>;
    if (isLogin || isLogout) {
      return (
        <SessionForm
          key={entry.id + (state.isLoggedIn ? '-ready' : '-guest')}
          entry={entry}
          state={state}
          services={services}
          onLogin={() => chooseMethod('auth.unifiedLogin')}
          onLoginSent={() => {
            // 调用后读取会话刚登记的操作号，不能使用本次渲染前的旧快照。非手动入口沿用原焦点。
            const id = session.getSnapshot().latestOperations[entry.id];
            if (id && apiDirectory && canLocateCamera(state)) pendingStep.current = { id, after: 'login' };
          }}
          onQuery={apiDirectory ? queryDevices : undefined}
          onError={setIssue}
        />
      );
    }
    return (
      <Editor
        key={entry.id}
        entry={entry}
        services={services}
        state={state}
        slot={slot}
        target={target}
        fmt={fmt}
        number={numbers[entry.id]}
        onNumber={(value) => setNumbers((previous) => ({ ...previous, [entry.id]: value }))}
        advanced={advanced}
        onAdvanced={setAdvanced}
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
        onSlot={setSlot}
        onLocate={locateWindow}
        onLogin={() => chooseMethod('auth.unifiedLogin')}
        onShowDevices={showDevices}
        onError={setIssue}
      />
    );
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
          {mock ? '离线演示' : '原运行时'}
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
          login &&
          !isLogin &&
          !error && (
            <Button
              onClick={() => (mock ? services?.auth.login('8800001', '') : selectApi(login))}
              disabled={!services || state.authBusy || (mock && state.pageRole !== 'main')}
              title={mock ? '使用默认模拟账号登录，保留当前参数' : '返回原版连接和登录表单'}
            >
              {mock ? '离线登录' : '返回登录'}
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
                {modeNames[mode]} · {mode}
              </option>
            ))}
          </select>
        ) : (
          <span>{state.mode}</span>
        )}
        <div className={styles.modeHint}>
          {canLocateCamera(state) && services && (
            <OperationGuide state={state} monitorSelected={method === 'video.monitorVideo'} onJump={jumpFromGuide} />
          )}
          <span>
            {mock
              ? '本地样例，不连接服务器或 MSP。切换模式将刷新。'
              : '原版联调可能连接真实服务，仅使用获准的测试环境。'}
          </span>
        </div>
        <div className={styles.spacer} />
        {mock && (
          <Button
            type="default"
            icon={<PlayCircleOutlined aria-hidden="true" />}
            onClick={startDemo}
            loading={running}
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
        {!mock && state.profile === 'sdk' && state.mode === 'explore_more' && state.status === 'ready' && (
          <Button
            aria-pressed={!!state.fakeCamera}
            title="后续视频采集使用 640×360 彩条，音频仍按原设置采集"
            onClick={() => {
              try {
                runtime.setFakeCamera?.(!state.fakeCamera);
                setIssue('');
              } catch {
                setIssue('模拟摄像头不可用，请检查浏览器的媒体设备和画布采集支持。');
              }
            }}
          >
            模拟摄像头 · {state.fakeCamera ? '开' : '关'}
          </Button>
        )}
        {state.profile === 'sdk' && (
          <a href="./mock-monitor.html" target="_blank" rel="noreferrer">
            <ExperimentOutlined /> 解码实验
          </a>
        )}
        {/* 只有组合预览提供独立的本地套接字与文件校验线程。新文档不接管当前工作台的登录或播放器。 */}
        {mock && state.profile === 'sdk' && document.getElementById('root')?.dataset.recording === '1' && (
          <a href="../recording/" target="_blank" rel="noreferrer">
            录制回放
          </a>
        )}
        <a href={mock ? './index.html?runtime=original' : './index.html'}>
          <SwapOutlined />
          {mock ? '原版联调' : '返回离线演示'}
        </a>
      </div>
      {mock && state.profile === 'ump' && (
        <div className={styles.note}>
          独立 UMP 提供 4 个窗口。要按旧版 Multi-Window 操作或查看 16 路监控，请在新标签页打开
          <a href="../../sdk/multi/index.html" target="_blank" rel="noreferrer">
            多窗口 SDK ↗
          </a>
          。
        </div>
      )}
      {error && <Alert type="error" title={error} action={<Button onClick={retry}>重试</Button>} />}
      {state.error && !issue && (
        <Alert
          showIcon
          type="warning"
          title={state.error}
          closable
          onClose={session.dismiss}
          action={
            mock && state.status === 'failed' ? <Button onClick={() => location.reload()}>重新进入</Button> : undefined
          }
        />
      )}
      <nav ref={sectionNav} className={styles.jump} aria-label="工作台分区">
        {destinations
          .filter(([id]) => id !== 'monitor-wall' || showWall)
          .map(([id, text, Icon]) => (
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
          selected={entry}
          api={apiDirectory}
          onChange={setApiDirectory}
          onSelect={selectApi}
          onTarget={chooseDevice}
          onQuery={queryDevices}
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
            {/* 自动演示自行推进，手动步骤只出现在离线多窗口对应接口。提示与下方表单分开，状态变化不重建输入。 */}
            {entry && !running && !demo && (
              <MonitorSteps state={state} entry={entry} advanced={advanced} target={target} />
            )}
            {/* 原配置表单单独持有输入内容，浏览接口时只隐藏，避免丢失服务器配置或重建 SDK。 */}
            {!mock && !state.isLoggedIn && (
              <div hidden={!isLogin && state.status !== 'failed'}>
                <Connection
                  state={state}
                  services={services}
                  runtime={runtime}
                  onDns={() => chooseMethod('auth.configSdkserverDNS')}
                />
              </div>
            )}
            {/* JSON 语法和字段错误放在当前操作旁，避免窄屏跳转后只能在页首查找原因。 */}
            {issue && <Alert showIcon type="warning" title={issue} closable onClose={() => setIssue('')} />}
            {renderParameters()}
            {entry && !showPoll && (
              <ResponsePanel
                key={'response-' + entry.id + (advanced ? '-json' : '')}
                session={session}
                entry={entry}
                compact={mediaEntry && !advanced}
                onInspect={inspect}
              />
            )}
          </div>
          {/* 切换到其他接口时保留所有轮巡宿主和停止入口。关闭轮巡并确认释放后才可以卸载。 */}
          {services && (showPoll || polling) && (
            <PollPanel state={state} services={services} onFirstDraw={session.noteFirstDraw} />
          )}
          <MonitorWall
            hidden={!showWall}
            state={state}
            expanded={expanded}
            onToggle={mock && !polling ? toggleWall : undefined}
            onFill={services && !running && demoSlots(state).length ? () => services.video.fillDemo(fmt) : undefined}
            selected={slot}
            selectedButton={selectedButton}
            onSelect={setSlot}
            onStop={(call) => services?.video.stop(call)}
            onFirstDraw={session.noteFirstDraw}
          />
        </div>
        <LogPanel
          key={operation ?? 'all'}
          session={session}
          operation={operation}
          onShowAll={() => setInspection(undefined)}
          onClear={session.clear}
        />
      </div>
    </main>
  );
}
