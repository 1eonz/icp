/** 选中的接口保留原签名，参数编辑、重置和触发互相独立，展示原样例依据与适用模式。 */
import { useState } from 'react';
import { Button, Input, Select } from 'antd';
import { CaretRightOutlined, CodeOutlined, ReloadOutlined, StopOutlined } from '@ant-design/icons';
import type { ApiEntry } from '@/contracts/mock';
import { eventsFor } from '@/contracts/events';
import type { Action, Fields } from '@/contracts/runtime';
import { isActive, isCameraQuery, type Snapshot } from '@/session';
import type { Services } from '@/services';
import { methodOf, monitorHosts, monitorInput, parseInput } from '@/services/monitor';
import { dispatchDraft, dispatchInput, dispatchKind, type DispatchDraft, type DispatchKind } from '@/services/dispatch';
import { latestDispatch } from '@/session/dispatch-progress';
import DispatchFields, { dispatchLabels } from './dispatch-fields';
import MediaStatus from './media-status';
import { menuGroups, menuTitle } from '../menu-titles';
import { canLocateCamera } from '../monitor-selection';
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
  onSlot: (slot: number) => void;
  /** 只定位已经存在的播放窗口。与下拉框改变下一次调用的目标窗口分开。 */
  onLocate: (slot: number) => void;
  onLogin: () => void;
  onShowDevices: () => void;
  onNumber: (number: string) => void;
  number?: string;
  onAdvanced: (advanced: boolean) => void;
  advanced: boolean;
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
  onSlot,
  onLocate,
  onLogin,
  onShowDevices,
  onNumber,
  number,
  onAdvanced,
  advanced,
  onError,
}: Props) {
  const [scenario, setScenario] = useState<Action['scenario']>('normal');
  const [text, setText] = useState(() => draft ?? JSON.stringify(entry.sample.input, null, 2));
  const method = methodOf(entry);
  const monitor = method === 'video.monitorVideo';
  const poll = method === 'video.videoPoll';
  const mock = state.source === 'mock';
  // 真机和插件始终使用原 JSON 接口。只有明确选择免插件离线演练才把接通和结束与校准画面关联。
  const rehearse = mock && state.mode === 'explore_more';
  const phone = rehearse && method === 'video.dialVideo';
  const conference = rehearse && method === 'conf.joinConf';
  const initialNumber = String(entry.sample.input.to ?? entry.sample.input.confId ?? '');
  const mediaNumber = number ?? initialNumber;
  const dispatch = mock ? dispatchKind(method) : undefined;
  const progress = dispatch && latestDispatch(state.dispatch, dispatch);
  const values = dispatchValues ?? dispatchDraft(entry);
  const media = monitor || phone || conference;
  const quick = media || !!dispatch;
  const destination = monitor ? target : mediaNumber;
  const hosts = monitorHosts(state);
  const occupied = new Map(state.calls.filter(isActive).map((call) => [call.container, call]));
  const current = occupied.get(hosts[slot]!);
  const showStop =
    current &&
    (monitor ? !current.preview : phone ? current.preview === 'video' : conference && current.preview === 'conference');
  const cameraQuery = isCameraQuery(method);
  // 切到另一种查询时仍可看上次的设备列表，但不能把旧数量写成当前表单的返回结果。
  const hasDevices =
    cameraQuery &&
    state.queryStatus === 'complete' &&
    state.cameras.length > 0 &&
    state.queryId === state.latestOperations[entry.id];
  // 离线多窗口查询后，先展示可以执行的下一步。调试人员仍可直接修改原 JSON 并再次发送。
  const guideDevices = hasDevices && canLocateCamera(state);
  const allowed = entry.sample.modes.includes(state.mode);
  // 二次拨号和透传开关的事件随模式而异。工作台展示与实际登记共用同一模式判断。
  const events = eventsFor(entry, state.mode);
  const simple = quick && !advanced;
  // 已在本格通话时，优先突出实际结束动作。仍保留重复调用入口，便于按旧版复现容器冲突的回执。
  const emphasizeStop = simple && !!showStop && canLocateCamera(state);
  // 目标号码可以手改，停止只认当前窗口。满屏时尤其要说明将关闭哪一路，避免误停别的摄像头。
  const differentCamera =
    simple && monitor && canLocateCamera(state) && current && !current.preview && current.target !== target.trim();
  const availableSlot = differentCamera ? hosts.findIndex((host) => !occupied.has(host)) : -1;
  // 短信回放只触发离线样例。真实入口保留原来的 JSON 编辑和明确的调用动作。
  let executeLabel = mock ? '发送' : '调用原接口';
  if (simple && dispatch) executeLabel = dispatchLabels[dispatch][1];
  else if (simple) executeLabel = monitor ? '开始监控' : phone ? '发起点呼' : '加入会议';
  // 本地 DNS 由已连接的 SDK 实例直接处理，首次登录前就可能需要安装。其余真实接口仍遵守登录限制。
  const beforeLogin = !mock && state.profile === 'sdk' && method === 'auth.configSdkserverDNS';
  const disabled = state.status !== 'ready' || (!mock && !state.isLoggedIn && !beforeLogin) || !allowed || poll;
  /** 首次展开 JSON 时带上用户的窗口和目标，后续切换保留手工参数，重新填充由用户主动触发。 */
  const [hasDraft, setHasDraft] = useState(draft !== undefined);
  function populate() {
    let input = entry.sample.input;
    if (monitor) input = monitorInput(entry, target, slot, state.mode, fmt);
    if (dispatch) input = dispatchInput(entry, values);
    if (phone || conference)
      input = services.video.rehearsalInput(phone ? 'video' : 'conference', mediaNumber, slot, fmt);
    const json = JSON.stringify(input, null, 2);
    setText(json);
    onDraft(json);
    setHasDraft(true);
  }
  /** 重置当前输入，不覆盖另一种编辑方式的草稿。真机监控目标保持空白，不把模拟号带到原版表单。 */
  function reset() {
    onError('');
    setScenario('normal');
    if (!simple) {
      const json = JSON.stringify(
        monitor ? monitorInput(entry, mock ? '8801001' : '', 0, state.mode) : entry.sample.input,
        null,
        2,
      );
      setText(json);
      onDraft(json);
      setHasDraft(true);
      return;
    }
    if (dispatch) onDispatchChange(dispatchDraft(entry));
    if (media) {
      onFormat('1080P');
      onSlot(0);
      if (monitor) onTarget(mock ? initialNumber : '');
      else onNumber(initialNumber);
    }
  }
  /** 只在首次打开 JSON 时从快捷表单填充，避免切换时静默丢弃手改内容。 */
  function toggleAdvanced() {
    if (!advanced && !hasDraft) populate();
    onAdvanced(!advanced);
    onError('');
  }
  /** 快捷入口才组合业务缺省；手工输入经过语法与关联字段检查后保持原类型。 */
  function execute() {
    try {
      onError('');
      if (simple && dispatch) services.invoke(entry, dispatchInput(entry, values), scenario);
      else if (simple && monitor) services.video.monitor(target.trim(), slot, fmt, scenario);
      else if (simple) services.video.rehearse(phone ? 'video' : 'conference', mediaNumber.trim(), slot, fmt, scenario);
      else {
        const input: Fields = parseInput(text);
        services.invoke(entry, input, scenario);
      }
    } catch (error) {
      onError((error as Error).message);
    }
  }

  return (
    <section className={styles.editor} aria-label="接口参数">
      <div className={styles.heading}>
        <h2 className={styles.methodTitle}>
          <span>{menuGroups[entry.sourceDomain]} /</span> {menuTitle(entry)}
        </h2>
        <div className={styles.actions}>
          {quick && (
            <Button size="small" type="text" icon={<CodeOutlined aria-hidden="true" />} onClick={toggleAdvanced}>
              {advanced ? '快捷参数' : '编辑 JSON'}
            </Button>
          )}
          {quick && !simple && (
            <Button size="small" type="text" onClick={populate}>
              按快捷参数重填
            </Button>
          )}
        </div>
      </div>
      <div className={styles.signature}>
        <code>{state.profile === 'ump' && !mock && monitor ? 'ump.monitor.dial(…)' : entry.call}</code>
        <span>{entry.sample.toWorker ? 'ID ' + entry.sample.toWorker.operateId : '页面处理'}</span>
      </div>
      {guideDevices && (
        <div className={styles.cameraReady}>
          <span role="status">
            <strong>已查到 {state.cameras.length} 台摄像头</strong>
            在设备目录点一个名称，再确认窗口并开始监控。
          </span>
          <Button id="view-camera-results" onClick={onShowDevices} aria-controls="device-directory">
            查看设备
          </Button>
        </div>
      )}
      <div className={styles.inputBar}>
        <h3>输入{simple ? '' : ' · JSON'}</h3>
        {monitor && simple && (
          <Button type="link" size="small" onClick={onShowDevices}>
            从设备目录选择
          </Button>
        )}
        <Button size="small" type="text" icon={<ReloadOutlined aria-hidden="true" />} onClick={reset}>
          重置
        </Button>
      </div>
      {monitor && advanced && (
        <p className={styles.info}>本次以 JSON 中的号码和容器为准。更换设备后可点击「按快捷参数重填」。</p>
      )}
      {!mock && state.profile === 'sdk' && method === 'device.sendDTMF' && state.mode === 'explore_more' && (
        <p className={styles.info}>
          当前免插件版即使没有可用录音器也可能返回成功，连续拨号可能返回 -4。请核实对端是否收到按键。
        </p>
      )}
      {(phone || conference) && (
        <p className={styles.info}>
          {advanced
            ? '手工 JSON 仅回放接口样例。切回快捷参数可演练接通与释放。'
            : phone
              ? '发起后约 6 秒接通，可随时挂断。离线演练不使用麦克风和摄像头。'
              : '加入后约 2 秒接通，离会只退出本端。离线演练不使用麦克风和摄像头。'}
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
              id={monitor && canLocateCamera(state) ? 'monitor-target' : undefined}
              aria-label={conference ? '会议号码' : '目标号码'}
              value={destination}
              onChange={(e) => (monitor ? onTarget(e.target.value) : onNumber(e.target.value))}
              placeholder={monitor ? '选择设备或输入号码' : '输入模拟号码'}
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
            播放窗口
            <select
              className={styles.windowSelect}
              aria-label="播放窗口"
              value={slot}
              onChange={(event) => onSlot(Number(event.target.value))}
            >
              {hosts.map((host, index) => (
                <option key={host} value={index}>
                  窗口 {index + 1} · {occupied.has(host) ? '使用中' : '空闲'} · {host}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : (
        <>
          {!quick && (
            <p className={styles.info} title={entry.sample.summary}>
              {method === 'query.queryCameras'
                ? '按旧版方式一次查询可见设备。需要分批读取时，选择「查询摄像头（分页）」。'
                : entry.sample.summary}
            </p>
          )}
          <Input.TextArea
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              onDraft(e.target.value);
            }}
            aria-label="接口参数 JSON"
            spellCheck={false}
            rows={cameraQuery ? 4 : 8}
            className={styles.json}
          />
        </>
      )}
      {!state.isLoggedIn && beforeLogin && (
        <div className={styles.loginPrompt}>
          {state.status === 'ready' ? 'SDK 已连接，可在登录前调用本地 DNS 接口。' : '请返回登录页，先完成 SDK 连接。'}
          <Button type="link" size="small" onClick={onLogin}>
            返回登录页
          </Button>
        </div>
      )}
      {!state.isLoggedIn && !beforeLogin && (
        <div className={styles.loginPrompt}>
          {state.pageRole === 'secondary' ? (
            '请在主标签页登录。'
          ) : (
            <>
              登录后即可使用业务功能。
              <Button type="link" size="small" onClick={onLogin}>
                去登录
              </Button>
            </>
          )}
        </div>
      )}
      {differentCamera && (
        <div id="monitor-occupant" className={styles.windowNotice} role="status">
          <span>
            窗口 {slot + 1} 已被占用。「停止监控」会关闭
            {state.cameras.find((camera) => camera.target === current.target)?.name || '当前画面'}。
            {availableSlot < 0 && '暂无空闲窗口，请先释放一路。'}
          </span>
          {availableSlot >= 0 && (
            <Button size="small" type="link" onClick={() => onSlot(availableSlot)}>
              切到空闲窗口 {availableSlot + 1}
            </Button>
          )}
        </div>
      )}
      {simple && (phone || conference) && !showStop && (occupied.size > 0 || state.poll.phase !== 'idle') && (
        <p className={styles.warning}>请先停止轮巡、释放当前画面或结束通话，再开始演练。</p>
      )}
      {poll && <p className={styles.warning}>视频轮巡仅在多窗口 SDK 的免插件模式 explore_more 中可用。</p>}
      <div className={styles.execute}>
        {mock && (
          <Select
            aria-label="回放情景"
            value={scenario}
            options={media ? scenarios : scenarios.slice(0, 2)}
            onChange={setScenario}
          />
        )}
        {/* 离线快捷演练直接说明选中的设备和真实进度。JSON、插件和原版仍展示原样例来源及适用范围。 */}
        {simple && media && allowed && canLocateCamera(state) && state.isLoggedIn ? (
          <MediaStatus
            state={state}
            slot={slot}
            preview={phone ? 'video' : conference ? 'conference' : undefined}
            target={destination.trim()}
            source={entry.sample.source.join(' · ')}
            onLocate={onLocate}
          />
        ) : (
          <span title={entry.sample.source.join(' · ')}>{allowed ? entry.sample.source[0] : '此模式不可用'}</span>
        )}
        {simple && showStop && current && (
          <Button
            type={emphasizeStop ? 'primary' : 'default'}
            danger
            icon={<StopOutlined aria-hidden="true" />}
            aria-describedby={differentCamera ? 'monitor-occupant' : undefined}
            disabled={current.stopRequested}
            onClick={() => services.video.stop(current)}
          >
            {conference ? '离开会议' : phone ? '挂断点呼' : '停止监控'}
          </Button>
        )}
        <Button
          type={emphasizeStop ? 'default' : 'primary'}
          title={emphasizeStop ? '当前窗口正在使用。重复调用可查看拒绝回执。' : undefined}
          icon={<CaretRightOutlined aria-hidden="true" />}
          disabled={disabled || (simple && (!state.isLoggedIn || (media && !destination.trim())))}
          onClick={execute}
        >
          {executeLabel}
        </Button>
      </div>
      {hasDevices && !guideDevices && (
        <div className={styles.loginPrompt}>
          已载入 {state.cameras.length} 台摄像头，选择设备后即可开始监控。
          <Button type="link" size="small" onClick={onShowDevices}>
            查看设备
          </Button>
        </div>
      )}
      {events.length > 0 && (
        <details className={styles.conditions}>
          <summary>相关事件（{events.length}）</summary>
          <p>
            {mock
              ? '以下是原接口可能产生的事件。离线样例只回放已记录的通知，实际顺序见事件日志。'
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
